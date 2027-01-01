//! Comandos IPC expuestos al frontend. Todo lo privilegiado (red, archivos,
//! ejecución de instaladores, registro) vive aquí y valida sus entradas.

use crate::installer::{
    cancel_active, execute_install, is_allowed_download_url, is_allowed_external_url, make_qr_payload, qr_target_url,
};
use crate::models::{
    ActionResult, Bootstrap, InstallOutcome, LangpackInfo, QrResult, RefreshResult, Settings, Snapshot,
    StorageInfo, TranslationResult,
};
use crate::state::{lock, AppState};
use crate::system;
use crate::tray;
use crate::updater;
use std::io::Write;
use tauri::{AppHandle, Manager, State};

#[tauri::command]
pub fn bootstrap(app: AppHandle, state: State<'_, AppState>) -> Bootstrap {
    state.bootstrap(&app.package_info().version.to_string(), system::autostart_supported())
}

/// El frontend avisa que la interfaz ya está montada. Solo entonces se muestra
/// la ventana si el arranque no fue oculto (evita el destello blanco inicial).
#[tauri::command]
pub fn frontend_ready(app: AppHandle, state: State<'_, AppState>) {
    if state.tray_hidden.load(std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    tray::show_main(&app);
}

#[tauri::command]
pub async fn refresh_catalog(app: AppHandle, force: bool) -> RefreshResult {
    let handle = app.clone();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        let state = handle.state::<AppState>();
        state.refresh_catalog(Some(&handle), force)
    })
    .await;
    match joined {
        Ok(result) => result,
        Err(err) => {
            let state = app.state::<AppState>();
            let snapshot = state.snapshot();
            RefreshResult {
                snapshot,
                ok: false,
                message: Some(format!("La comprobación falló de forma inesperada: {err}")),
                rate_limited: false,
                from_cache: true,
                new_apps: Vec::new(),
                new_updates: Vec::new(),
                checked_at: crate::state::now_unix(),
            }
        }
    }
}

#[tauri::command]
pub fn save_settings(state: State<'_, AppState>, settings: Settings) -> Result<Settings, String> {
    state.save_settings(settings)
}

/// Estado actual en memoria sin volver a consultar GitHub ni el Registro.
#[tauri::command]
pub fn get_snapshot(state: State<'_, AppState>) -> Snapshot {
    state.snapshot()
}

/// Guarda una imagen de fondo personalizada (data URL PNG/JPG/WebP/GIF/BMP).
#[tauri::command]
pub fn set_background_image(state: State<'_, AppState>, data_url: String) -> Result<Snapshot, String> {
    state.set_background_image(&data_url)
}

/// Elimina la imagen de fondo personalizada.
#[tauri::command]
pub fn clear_background_image(state: State<'_, AppState>) -> Result<Snapshot, String> {
    state.clear_background_image()
}

/// Marca como visto un repositorio nuevo para que el héroe de Inicio no vuelva
/// a mostrarlo.
#[tauri::command]
pub fn acknowledge_new_repo(state: State<'_, AppState>, app_id: String) -> Snapshot {
    state.acknowledge_new_repo(&app_id)
}

#[tauri::command]
pub fn translate_readme(
    state: State<'_, AppState>,
    app_id: String,
    target_lang: String,
) -> Result<TranslationResult, String> {
    state.translate_readme(&app_id, &target_lang)
}

#[tauri::command]
pub fn generate_qr(state: State<'_, AppState>, app_id: String, asset_id: u64) -> Result<QrResult, String> {
    let (asset, release_version) = {
        let catalog = lock(&state.catalog);
        let Some((_, release, asset)) = catalog.find_asset(&app_id, asset_id) else {
            return Err("El archivo seleccionado ya no está en el catálogo.".to_string());
        };
        (asset.clone(), release.version.clone())
    };
    if matches!(asset.kind.as_str(), "checksum" | "document" | "image" | "metadata") {
        return Err("Este archivo no es un paquete descargable.".to_string());
    }
    if !is_allowed_download_url(&asset.download_url) {
        return Err("La URL del archivo no pertenece a los releases oficiales de Hovilden.".to_string());
    }
    let target = qr_target_url(&asset.kind, &asset.download_url, &asset.name, &release_version, asset.size);
    let payload = make_qr_payload(&target)?;
    Ok(QrResult {
        data_url: payload.data_url,
        url: payload.target_url,
        asset_name: asset.name,
        size: asset.size,
        version: release_version,
        modules: payload.modules,
        module_count: payload.module_count,
    })
}

#[tauri::command]
pub async fn install_app(app: AppHandle, app_id: String, asset_id: u64) -> Result<InstallOutcome, String> {
    let handle = app.clone();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        let state = handle.state::<AppState>();
        execute_install(&handle, &state, &app_id, asset_id)
    })
    .await;
    joined.map_err(|e| format!("La instalación falló de forma inesperada: {e}"))?
}

#[tauri::command]
pub fn cancel_install(state: State<'_, AppState>) -> bool {
    cancel_active(&state)
}

#[tauri::command]
pub async fn install_launcher_update(app: AppHandle, asset_id: u64) -> Result<InstallOutcome, String> {
    let handle = app.clone();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        let state = handle.state::<AppState>();
        updater::execute_launcher_update(&handle, &state, asset_id)
    })
    .await;
    joined.map_err(|e| format!("La actualización falló de forma inesperada: {e}"))?
}

#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    if !is_allowed_external_url(&url) {
        return Err("Enlace no permitido: solo se abren direcciones https o correo.".to_string());
    }
    open::that(&url).map_err(|e| format!("No se pudo abrir el enlace: {e}"))
}

#[tauri::command]
pub fn open_installed_app(state: State<'_, AppState>, app_id: String) -> Result<(), String> {
    let installed = {
        let map = lock(&state.installed);
        map.get(&app_id).cloned()
    };
    let Some(app) = installed else {
        return Err("La aplicación no figura como instalada.".to_string());
    };
    let Some(exe) = app.exe_path.as_deref().filter(|p| !p.trim().is_empty()) else {
        return Err("No se encontró el ejecutable de la aplicación. Prueba a volver a detectarla.".to_string());
    };
    updater::open_installed_exe(exe)
}

#[tauri::command]
pub fn open_installed_folder(state: State<'_, AppState>, app_id: String) -> Result<(), String> {
    let installed = {
        let map = lock(&state.installed);
        map.get(&app_id).cloned()
    };
    let Some(app) = installed else {
        return Err("La aplicación no figura como instalada.".to_string());
    };
    let dir = app
        .install_dir
        .as_deref()
        .map(std::path::PathBuf::from)
        .filter(|p| p.is_dir())
        .or_else(|| {
            app.exe_path
                .as_deref()
                .and_then(|p| std::path::Path::new(p).parent().map(|d| d.to_path_buf()))
                .filter(|p| p.is_dir())
        })
        .ok_or_else(|| "No se encontró la carpeta de la aplicación.".to_string())?;
    open::that(dir).map_err(|e| format!("No se pudo abrir la carpeta: {e}"))
}

#[tauri::command]
pub fn uninstall_app(state: State<'_, AppState>, app_id: String) -> Result<ActionResult, String> {
    let installed = {
        let map = lock(&state.installed);
        map.get(&app_id).cloned()
    };
    let Some(app) = installed else {
        return Err("La aplicación no figura como instalada.".to_string());
    };
    updater::uninstall_installed(&state, &app)
}

#[tauri::command]
pub fn redetect_installed(state: State<'_, AppState>) -> Snapshot {
    state.sync_installed_from_registry();
    state.snapshot()
}

#[tauri::command]
pub fn reload_langpacks(state: State<'_, AppState>) -> Vec<LangpackInfo> {
    state.reload_langpacks()
}

#[tauri::command]
pub fn open_langpacks_dir(state: State<'_, AppState>) -> Result<String, String> {
    let dir = &state.langpacks_dir;
    std::fs::create_dir_all(dir).map_err(|e| format!("No se pudo crear la carpeta de idiomas: {e}"))?;
    open::that(dir).map_err(|e| format!("No se pudo abrir la carpeta: {e}"))?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
pub fn open_data_dir(state: State<'_, AppState>) -> Result<(), String> {
    open::that(&state.data_dir).map_err(|e| format!("No se pudo abrir la carpeta de datos: {e}"))
}

#[tauri::command]
pub fn get_storage_info(state: State<'_, AppState>) -> StorageInfo {
    state.storage_info()
}

#[tauri::command]
pub fn clear_cache(state: State<'_, AppState>) -> ActionResult {
    state.clear_cache()
}

#[tauri::command]
pub fn cleanup_temp(state: State<'_, AppState>) -> ActionResult {
    state.cleanup_staging_now()
}

#[tauri::command]
pub fn test_notification(app: AppHandle, state: State<'_, AppState>) -> Result<String, String> {
    let locale = lock(&state.settings).locale.clone();
    let body = match locale.as_str() {
        "en" => "Notifications are working correctly.",
        "zh" => "通知功能工作正常。",
        _ => "Las notificaciones funcionan correctamente.",
    };
    system::send_notification(&app, "SuitHov", body);
    Ok("ok".to_string())
}

#[tauri::command]
pub fn log_frontend_error(state: State<'_, AppState>, message: String) {
    let dir = state.data_dir.join("logs");
    if std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    let safe: String = message.chars().take(2000).collect();
    let line = format!("[{}] {}\n", crate::state::now_unix(), safe.replace('\n', " | "));
    if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("frontend.log")) {
        let _ = file.write_all(line.as_bytes());
    }
}

#[tauri::command]
pub fn hide_to_tray(app: AppHandle) {
    tray::hide_to_tray(&app);
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    tray::quit_app(&app);
}
