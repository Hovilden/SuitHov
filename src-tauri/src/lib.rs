mod catalog;
mod commands;
mod github;
mod installer;
mod models;
mod state;
mod system;
mod translations;
mod tray;
mod updates;
mod updater;

use crate::state::{lock, now_unix, AppState};
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::{Emitter, Manager, RunEvent, WindowEvent};

/// Hilo ligero que comprueba actualizaciones periódicamente aunque la ventana
/// esté destruida en la bandeja. Solo despierta cada 45 s para mirar el reloj.
fn spawn_background_worker(app: tauri::AppHandle) {
    let _ = std::thread::Builder::new()
        .name("suithov-background".into())
        .spawn(move || loop {
            std::thread::sleep(Duration::from_secs(45));
            let Some(state) = app.try_state::<AppState>() else { continue };
            if state.shutting_down.load(Ordering::SeqCst) {
                break;
            }
            let settings = lock(&state.settings).clone();
            if !settings.auto_check {
                continue;
            }
            let checked_at = lock(&state.catalog).checked_at;
            let now = now_unix();
            let interval_secs = settings.check_interval_hours as u64 * 3600;
            let due = now.saturating_sub(checked_at) >= interval_secs;
            let last_failed = state.last_refresh_failed.load(Ordering::SeqCst);
            let rate_reset_pending = lock(&state.catalog)
                .rate_reset
                .map(|reset| now < reset)
                .unwrap_or(false);
            let retry_due = last_failed
                && !rate_reset_pending
                && lock(&state.last_live_attempt)
                    .map(|t| t.elapsed() >= Duration::from_secs(1800))
                    .unwrap_or(false);
            if !due && !retry_due {
                continue;
            }
            let result = state.refresh_catalog(Some(&app), false);
            // Si la ventana está en la bandeja no hay quien escuche; no pasa nada.
            let _ = app.emit("catalog://updated", result);
        });
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_main(app);
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            commands::bootstrap,
            commands::frontend_ready,
            commands::refresh_catalog,
            commands::save_settings,
            commands::get_snapshot,
            commands::set_background_image,
            commands::clear_background_image,
            commands::acknowledge_new_repo,
            commands::translate_readme,
            commands::generate_qr,
            commands::install_app,
            commands::cancel_install,
            commands::install_launcher_update,
            commands::open_external,
            commands::open_installed_app,
            commands::open_installed_folder,
            commands::uninstall_app,
            commands::redetect_installed,
            commands::reload_langpacks,
            commands::open_langpacks_dir,
            commands::open_data_dir,
            commands::get_storage_info,
            commands::clear_cache,
            commands::cleanup_temp,
            commands::test_notification,
            commands::log_frontend_error,
            commands::hide_to_tray,
            commands::quit_app,
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let state = AppState::initialize(&handle).map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;

            let args: Vec<String> = std::env::args().skip(1).collect();
            let force_show = std::env::var("SUITHOV_FORCE_SHOW").is_ok();
            let settings_for_launch = lock(&state.settings).clone();
            let hidden = system::launched_hidden(&args, &settings_for_launch);
            let launch_hidden = hidden && !force_show;
            state.tray_hidden.store(launch_hidden, Ordering::SeqCst);

            app.manage(state);
            tray::init_window_worker(handle.clone());
            tray::build_tray(&handle)?;

            if !launch_hidden {
                if let Err(err) = tray::create_main_window(&handle) {
                    eprintln!("[SuitHov] {err}");
                    return Err(err.into());
                }
            } else {
                // Arranque directo a bandeja: sin WebView2 y con working set recortado.
                std::thread::spawn(|| {
                    std::thread::sleep(Duration::from_millis(1200));
                    system::trim_working_set();
                });
            }

            spawn_background_worker(handle);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                if let Some(state) = app.try_state::<AppState>() {
                    if state.shutting_down.load(Ordering::SeqCst) {
                        return;
                    }
                    let close_to_tray = lock(&state.settings).close_to_tray;
                    if close_to_tray {
                        api.prevent_close();
                        tray::hide_to_tray(app);
                    } else {
                        state.shutting_down.store(true, Ordering::SeqCst);
                    }
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("No se pudo iniciar SuitHov");

    app.run(|app_handle, event| match event {
        RunEvent::ExitRequested { api, .. } => {
            if let Some(state) = app_handle.try_state::<AppState>() {
                let hidden = state.tray_hidden.load(Ordering::SeqCst);
                let shutting_down = state.shutting_down.load(Ordering::SeqCst);
                if hidden && !shutting_down {
                    api.prevent_exit();
                }
            }
        }
        RunEvent::Exit => {
            if let Some(state) = app_handle.try_state::<AppState>() {
                state.shutting_down.store(true, Ordering::SeqCst);
            }
        }
        _ => {}
    });
}

/// Modo de mantenimiento: genera la semilla del catálogo usando la misma lógica
/// que la app (sin autenticación). Uso: `suithov --build-seed ruta.json`.
pub fn build_seed_cli(output: &str) -> Result<(), String> {
    let mut cache = github::HttpCache::default();
    let mut catalog = github::fetch_catalog(&mut cache, None).map_err(|e| e.message)?;
    catalog.source = "seed".to_string();
    // La semilla no necesita cuota ni marcas de tiempo volátiles.
    catalog.rate_remaining = None;
    catalog.rate_reset = None;
    let json = serde_json::to_string_pretty(&catalog).map_err(|e| e.to_string())?;
    std::fs::write(output, json).map_err(|e| format!("No se pudo escribir {output}: {e}"))?;
    eprintln!("Semilla generada con {} apps en {output}", catalog.apps.len());
    Ok(())
}
