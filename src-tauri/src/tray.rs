//! Bandeja del sistema y ciclo de vida de la ventana.
//!
//! Cuando SuitHov queda en la bandeja se destruyen la ventana y WebView2; solo
//! permanece el proceso Rust (con su hilo de actualizaciones). Al volver desde la
//! bandeja se recrea la ventana. Todas las operaciones se serializan en un hilo
//! trabajador para evitar ventanas duplicadas por clics rápidos.

use crate::state::AppState;
use std::sync::atomic::Ordering;
use std::sync::mpsc::{self, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Runtime};

pub const MAIN_LABEL: &str = "main";

#[derive(Clone, Copy, Debug)]
enum WindowAction {
    Show,
    Hide,
    Toggle,
}

static WINDOW_TX: OnceLock<Sender<WindowAction>> = OnceLock::new();
static LAST_TOGGLE: Mutex<Option<Instant>> = Mutex::new(None);

pub fn init_window_worker(app: AppHandle) {
    let (tx, rx) = mpsc::channel::<WindowAction>();
    if WINDOW_TX.set(tx).is_err() {
        return;
    }
    let _ = std::thread::Builder::new()
        .name("suithov-window-ops".into())
        .spawn(move || {
            while let Ok(action) = rx.recv() {
                if let Some(state) = app.try_state::<AppState>() {
                    if state.shutting_down.load(Ordering::SeqCst) {
                        break;
                    }
                }
                match action {
                    WindowAction::Show => show_main_now(&app),
                    WindowAction::Hide => hide_to_tray_now(&app),
                    WindowAction::Toggle => {
                        let visible = app
                            .get_webview_window(MAIN_LABEL)
                            .and_then(|w| w.is_visible().ok())
                            .unwrap_or(false);
                        if visible {
                            hide_to_tray_now(&app);
                        } else {
                            show_main_now(&app);
                        }
                    }
                }
            }
        });
}

fn enqueue(action: WindowAction) -> bool {
    match WINDOW_TX.get() {
        Some(tx) => tx.send(action).is_ok(),
        None => false,
    }
}

pub fn create_main_window<R: Runtime>(app: &AppHandle<R>) -> Result<tauri::WebviewWindow<R>, String> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == MAIN_LABEL)
        .cloned()
        .ok_or_else(|| "No se encontró la configuración de la ventana principal.".to_string())?;
    tauri::WebviewWindowBuilder::from_config(app, &config)
        .map_err(|e| format!("No se pudo preparar la ventana principal: {e}"))?
        .build()
        .map_err(|e| format!("No se pudo crear la ventana principal: {e}"))
}

fn show_main_now(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        state.tray_hidden.store(false, Ordering::SeqCst);
    }
    let win = match app.get_webview_window(MAIN_LABEL) {
        Some(win) => win,
        None => match create_main_window(app) {
            Ok(win) => win,
            Err(err) => {
                eprintln!("[SuitHov] {err}");
                return;
            }
        },
    };
    let _ = win.unminimize();
    let _ = win.show();
    crate::system::force_foreground(&win);
    let _ = win.set_focus();
    let _ = app.emit("suithov://window-shown", ());
}

pub fn show_main(app: &AppHandle) {
    if !enqueue(WindowAction::Show) {
        show_main_now(app);
    }
}

/// Alterna visible/oculta desde el icono de bandeja (con antirrebote).
pub fn toggle_main_window(app: &AppHandle) {
    {
        let mut last = LAST_TOGGLE.lock().unwrap_or_else(|e| e.into_inner());
        let now = Instant::now();
        if let Some(prev) = *last {
            if now.duration_since(prev) < Duration::from_millis(350) {
                return;
            }
        }
        *last = Some(now);
    }
    if !enqueue(WindowAction::Toggle) {
        let visible = app
            .get_webview_window(MAIN_LABEL)
            .and_then(|w| w.is_visible().ok())
            .unwrap_or(false);
        if visible {
            hide_to_tray_now(app);
        } else {
            show_main_now(app);
        }
    }
}

fn hide_to_tray_now(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        state.tray_hidden.store(true, Ordering::SeqCst);
    }
    if let Some(win) = app.get_webview_window(MAIN_LABEL) {
        let _ = win.hide();
        let _ = win.destroy();
    }
    // Cuando WebView2 ya terminó, recortar el working set del proceso Rust.
    std::thread::spawn(|| {
        std::thread::sleep(Duration::from_millis(900));
        crate::system::trim_working_set();
    });
}

pub fn hide_to_tray(app: &AppHandle) {
    if !enqueue(WindowAction::Hide) {
        hide_to_tray_now(app);
    }
}

pub fn quit_app(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        state.shutting_down.store(true, Ordering::SeqCst);
    }
    for (_, win) in app.webview_windows() {
        let _ = win.hide();
    }
    app.exit(0);
}

pub fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "tray_show", "Abrir SuitHov", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "tray_quit", "Salir de SuitHov", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_item, &sep, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id("suithov-tray")
        .tooltip("SuitHov — Aplicaciones de Hovilden")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "tray_show" => show_main(app),
            "tray_quit" => quit_app(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
            | TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } => toggle_main_window(tray.app_handle()),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}
