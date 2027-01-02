//! Integración con Windows: inicio automático, detección de apps instaladas en
//! el Registro, notificaciones y ajustes de memoria/ventana.

use crate::models::{InstalledApp, Settings};
use std::collections::HashMap;

#[cfg(windows)]
const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
#[cfg(windows)]
const RUN_VALUE: &str = "SuitHov";

pub fn autostart_supported() -> bool {
    cfg!(windows)
}

#[cfg(windows)]
pub fn is_autostart_enabled() -> bool {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    match hkcu.open_subkey(RUN_KEY) {
        Ok(key) => key.get_value::<String, _>(RUN_VALUE).is_ok(),
        Err(_) => false,
    }
}

#[cfg(not(windows))]
pub fn is_autostart_enabled() -> bool {
    false
}

#[cfg(windows)]
pub fn apply_autostart(enabled: bool) -> Result<(), String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (key, _) = hkcu
        .create_subkey(RUN_KEY)
        .map_err(|e| format!("No se pudo abrir el registro de inicio automático: {e}"))?;
    if enabled {
        let exe = std::env::current_exe()
            .map_err(|e| format!("No se pudo obtener la ruta de SuitHov: {e}"))?;
        let command = format!("\"{}\" --startup", exe.to_string_lossy());
        key.set_value(RUN_VALUE, &command)
            .map_err(|e| format!("No se pudo activar el inicio automático: {e}"))?;
    } else {
        match key.delete_value(RUN_VALUE) {
            Ok(()) => {}
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) => return Err(format!("No se pudo desactivar el inicio automático: {err}")),
        }
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn apply_autostart(_enabled: bool) -> Result<(), String> {
    Err("El inicio automático solo está disponible en Windows.".to_string())
}

/// Determina si este arranque debe quedarse en la bandeja sin crear WebView2.
pub fn launched_hidden(args: &[String], settings: &Settings) -> bool {
    let flag = args
        .iter()
        .any(|a| matches!(a.as_str(), "--startup" | "--minimized" | "--minimised" | "--hidden"));
    flag || settings.start_minimized
}

#[cfg(windows)]
pub fn trim_working_set() {
    use windows_sys::Win32::System::ProcessStatus::EmptyWorkingSet;
    use windows_sys::Win32::System::Threading::GetCurrentProcess;
    unsafe {
        let _ = EmptyWorkingSet(GetCurrentProcess());
    }
}

#[cfg(not(windows))]
pub fn trim_working_set() {}

#[cfg(windows)]
pub fn force_foreground<R: tauri::Runtime>(win: &tauri::WebviewWindow<R>) {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE, SW_SHOW,
    };
    let Ok(hwnd) = win.hwnd() else { return };
    let raw = hwnd.0 as isize as HWND;
    unsafe {
        if IsIconic(raw) != 0 {
            ShowWindow(raw, SW_RESTORE);
        }
        ShowWindow(raw, SW_SHOW);
        BringWindowToTop(raw);
        SetForegroundWindow(raw);
    }
}

#[cfg(not(windows))]
pub fn force_foreground<R: tauri::Runtime>(_win: &tauri::WebviewWindow<R>) {}

// ---------------------------------------------------------------------------
// Notificaciones del sistema
// ---------------------------------------------------------------------------

pub fn send_notification(app: &tauri::AppHandle, title: &str, body: &str) {
    use tauri_plugin_notification::NotificationExt;
    if let Err(err) = app.notification().builder().title(title).body(body).show() {
        eprintln!("[SuitHov] No se pudo mostrar la notificación: {err}");
    }
}

// ---------------------------------------------------------------------------
// Detección de aplicaciones instaladas (Registro de Windows)
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq)]
pub struct DetectedApp {
    pub app_id: String,
    pub display_name: String,
    pub version: String,
    pub exe_path: Option<String>,
    pub install_dir: Option<String>,
    pub uninstall_string: Option<String>,
}

fn normalize_display_name(name: &str) -> String {
    name.trim().to_lowercase()
}

/// Extrae la ruta del .exe a partir de `DisplayIcon` o `InstallLocation`.
pub fn extract_exe_from_display_icon(display_icon: &str) -> Option<String> {
    let mut s = display_icon.trim();
    if s.is_empty() {
        return None;
    }
    if let Some(stripped) = s.strip_prefix('"') {
        if let Some(end) = stripped.find('"') {
            s = &stripped[..end];
        } else {
            s = stripped;
        }
    } else {
        // Formato sin comillas: C:\ruta\app.exe,0
        if let Some(pos) = s.rfind(',') {
            let tail = s[pos + 1..].trim();
            if tail.chars().all(|c| c.is_ascii_digit()) {
                s = s[..pos].trim();
            }
        }
    }
    if s.to_ascii_lowercase().ends_with(".exe") {
        Some(s.trim().to_string())
    } else {
        None
    }
}

fn pick_best_exe(names: &[String], app_name: &str) -> Option<String> {
    let target: String = app_name
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect();
    let mut best: Option<(u8, String)> = None;
    for name in names {
        let lower = name.to_ascii_lowercase();
        if !lower.ends_with(".exe") {
            continue;
        }
        let stem = lower.trim_end_matches(".exe");
        if ["uninstall", "unins", "updater", "update", "setup", "crash", "elevate", "notification", "helper"]
            .iter()
            .any(|bad| stem.contains(bad))
        {
            continue;
        }
        let norm: String = stem.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
        let score = if !target.is_empty() && (norm == target || norm.contains(&target) || target.contains(&norm)) {
            0
        } else {
            1
        };
        let candidate = (score, lower.clone());
        if best.as_ref().map(|(s, n)| (score, &lower) < (*s, n)).unwrap_or(true) {
            best = Some(candidate);
        }
    }
    best.map(|(_, lower)| {
        // Devuelve el nombre original con la misma longitud/case plegable.
        names
            .iter()
            .find(|n| n.to_ascii_lowercase() == lower)
            .cloned()
            .unwrap_or(lower)
    })
}

fn resolve_exe_path(display_icon: &str, install_location: &str, display_name: &str) -> Option<String> {
    if let Some(icon_exe) = extract_exe_from_display_icon(display_icon) {
        if std::path::Path::new(&icon_exe).is_file() {
            return Some(icon_exe);
        }
    }
    let loc = install_location.trim().trim_matches('"');
    if loc.is_empty() {
        return None;
    }
    let dir = std::path::Path::new(loc);
    let entries = std::fs::read_dir(dir).ok()?;
    let names: Vec<String> = entries
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_file())
        .filter_map(|e| e.file_name().into_string().ok())
        .collect();
    pick_best_exe(&names, display_name).map(|n| dir.join(n).to_string_lossy().to_string())
}

/// Lee la versión de recurso (`FileVersion`) de un ejecutable en Windows.
/// Sirve de respaldo cuando el Registro no tiene `DisplayVersion` o está
/// desactualizado tras una actualización.
#[cfg(windows)]
pub fn file_version(path: &str) -> Option<String> {
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
    };
    let wide: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
    let mut handle: u32 = 0;
    let size = unsafe { GetFileVersionInfoSizeW(wide.as_ptr(), &mut handle) };
    if size == 0 {
        return None;
    }
    let mut buffer = vec![0u8; size as usize];
    let ok = unsafe { GetFileVersionInfoW(wide.as_ptr(), 0, size, buffer.as_mut_ptr() as *mut _) };
    if ok == 0 {
        return None;
    }
    let sub: Vec<u16> = "\\".encode_utf16().chain(std::iter::once(0)).collect();
    let mut info: *mut std::ffi::c_void = std::ptr::null_mut();
    let mut len: u32 = 0;
    let ok = unsafe { VerQueryValueW(buffer.as_ptr() as *const _, sub.as_ptr(), &mut info, &mut len) };
    if ok == 0 || info.is_null() || len < 16 {
        return None;
    }
    let words = info as *const u32;
    // El puntero devuelto por VerQueryValueW puede no estar alineado a 4 bytes.
    let signature = unsafe { words.read_unaligned() };
    if signature != 0xFEEF_04BD {
        return None;
    }
    let ms = unsafe { words.add(2).read_unaligned() };
    let ls = unsafe { words.add(3).read_unaligned() };
    Some(format!("{}.{}.{}.{}", ms >> 16, ms & 0xFFFF, ls >> 16, ls & 0xFFFF))
}

#[cfg(not(windows))]
pub fn file_version(_path: &str) -> Option<String> {
    None
}

/// Elige la versión más alta entre la del Registro y la del ejecutable.
pub fn best_version(registry_version: &str, exe_path: Option<&str>) -> String {
    let mut version = registry_version.trim().trim_start_matches(['v', 'V']).to_string();
    if let Some(exe) = exe_path {
        if let Some(from_exe) = file_version(exe) {
            if version.is_empty()
                || version == "0.0.0"
                || crate::catalog::compare_versions(&from_exe, &version) == std::cmp::Ordering::Greater
            {
                version = from_exe;
            }
        }
    }
    version
}

/// Cierra las instancias en ejecución de una app antes de actualizarla.
///
/// Solo se cierran procesos cuyo ejecutable esté dentro de `install_dir`, sea
/// exactamente `exe_path` o coincida con alguno de los nombres indicados por
/// el manifiesto (`close_processes`). Nunca se cierra SuitHov ni procesos del
/// sistema. Devuelve los nombres de los procesos cerrados.
#[cfg(windows)]
pub fn close_running_app(install_dir: Option<&str>, exe_path: Option<&str>, names: &[String]) -> Vec<String> {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, TerminateProcess, WaitForSingleObject,
        PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
    };

    const SYNCHRONIZE_ACCESS: u32 = 0x0010_0000;
    let current_pid = std::process::id();
    let dir_prefix = install_dir
        .map(|d| format!("{}\\", d.trim_end_matches(['\\', '/']).to_ascii_lowercase()));
    let exe_lower = exe_path.map(|e| e.trim_matches('"').to_ascii_lowercase());
    let name_set: Vec<String> = names
        .iter()
        .map(|n| n.trim().to_ascii_lowercase())
        .filter(|n| !n.is_empty() && n != "suithov.exe")
        .collect();
    if dir_prefix.is_none() && exe_lower.is_none() && name_set.is_empty() {
        return Vec::new();
    }

    let mut closed: Vec<String> = Vec::new();
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return closed;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        if Process32FirstW(snapshot, &mut entry) != 0 {
            loop {
                let pid = entry.th32ProcessID;
                if pid != 0 && pid != current_pid {
                    let name_len = entry
                        .szExeFile
                        .iter()
                        .position(|c| *c == 0)
                        .unwrap_or(entry.szExeFile.len());
                    let exe_name = String::from_utf16_lossy(&entry.szExeFile[..name_len]);
                    let exe_lower_name = exe_name.to_ascii_lowercase();
                    if exe_lower_name != "suithov.exe" {
                        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
                        if !handle.is_null() {
                            let mut buf = [0u16; 1024];
                            let mut size = buf.len() as u32;
                            let path_ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut size);
                            let path = if path_ok != 0 {
                                Some(String::from_utf16_lossy(&buf[..size as usize]).to_ascii_lowercase())
                            } else {
                                None
                            };
                            CloseHandle(handle);
                            let mut matched = name_set.contains(&exe_lower_name);
                            if let Some(p) = path.as_deref() {
                                if let Some(prefix) = &dir_prefix {
                                    if p.starts_with(prefix) {
                                        matched = true;
                                    }
                                }
                                if let Some(exe) = &exe_lower {
                                    if p == exe {
                                        matched = true;
                                    }
                                }
                            }
                            if matched {
                                let kill = OpenProcess(
                                    PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE_ACCESS,
                                    0,
                                    pid,
                                );
                                if !kill.is_null() {
                                    if TerminateProcess(kill, 0) != 0 {
                                        let _ = WaitForSingleObject(kill, 3000);
                                        closed.push(exe_name.clone());
                                    }
                                    CloseHandle(kill);
                                }
                            }
                        }
                    }
                }
                if Process32NextW(snapshot, &mut entry) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snapshot);
    }
    closed
}

#[cfg(not(windows))]
pub fn close_running_app(_install_dir: Option<&str>, _exe_path: Option<&str>, _names: &[String]) -> Vec<String> {
    Vec::new()
}

#[cfg(windows)]
fn registry_candidates() -> Vec<DetectedApp> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;

    let mut out: Vec<DetectedApp> = Vec::new();
    let roots = [
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
        (HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
    ];
    for (root, path) in roots {
        let root_key = RegKey::predef(root);
        let Ok(uninstall) = root_key.open_subkey(path) else { continue };
        for sub_name in uninstall.enum_keys().filter_map(|k| k.ok()) {
            let Ok(key) = uninstall.open_subkey(&sub_name) else { continue };
            let display_name: String = key.get_value("DisplayName").unwrap_or_default();
            if display_name.trim().is_empty() {
                continue;
            }
            let registry_version: String = key.get_value("DisplayVersion").unwrap_or_default();
            let display_icon: String = key.get_value("DisplayIcon").unwrap_or_default();
            let install_location: String = key.get_value("InstallLocation").unwrap_or_default();
            let uninstall_string: String = key.get_value("UninstallString").unwrap_or_default();
            let system_component: u32 = key.get_value("SystemComponent").unwrap_or(0);
            if system_component == 1 {
                continue;
            }
            let exe_path = resolve_exe_path(&display_icon, &install_location, display_name.trim());
            let version = best_version(&registry_version, exe_path.as_deref());
            out.push(DetectedApp {
                app_id: String::new(),
                display_name: display_name.trim().to_string(),
                version,
                exe_path,
                install_dir: if install_location.trim().is_empty() {
                    None
                } else {
                    Some(install_location.trim().trim_matches('"').to_string())
                },
                uninstall_string: if uninstall_string.trim().is_empty() {
                    None
                } else {
                    Some(uninstall_string.trim().to_string())
                },
            });
        }
    }
    out
}

#[cfg(not(windows))]
fn registry_candidates() -> Vec<DetectedApp> {
    Vec::new()
}

/// Busca en el Registro las apps Hovilden conocidas.
/// `candidates` contiene pares `(app_id, nombres aceptados separados por '|')`.
pub fn detect_installed(candidates: &[(String, String)]) -> Vec<DetectedApp> {
    if !cfg!(windows) || candidates.is_empty() {
        return Vec::new();
    }
    let mut lookup: HashMap<String, String> = HashMap::new();
    for (id, names) in candidates {
        for name in names.split('|') {
            let norm = normalize_display_name(name);
            if !norm.is_empty() {
                lookup.insert(norm, id.clone());
            }
        }
    }
    let mut found: HashMap<String, DetectedApp> = HashMap::new();
    for mut entry in registry_candidates() {
        let norm = normalize_display_name(&entry.display_name);
        let Some(app_id) = lookup.get(&norm) else { continue };
        entry.app_id = app_id.clone();
        let replace = match found.get(app_id) {
            None => true,
            Some(prev) => {
                (entry.version.len() > prev.version.len() && !entry.version.is_empty())
                    || (prev.exe_path.is_none() && entry.exe_path.is_some())
            }
        };
        if replace {
            found.insert(app_id.clone(), entry);
        }
    }
    let mut list: Vec<DetectedApp> = found.into_values().collect();
    list.sort_by(|a, b| a.app_id.cmp(&b.app_id));
    list
}

/// Fusiona el estado guardado con lo detectado en el Registro.
///
/// - `detected = None` (detección no disponible): conserva lo existente.
/// - Las instalaciones portables propias nunca se pisan con el Registro.
/// - Las instalaciones no portables que ya no están en el Registro se eliminan.
pub fn merge_installed(
    existing: HashMap<String, InstalledApp>,
    detected: Option<&[DetectedApp]>,
    catalog_names: &HashMap<String, String>,
    now: u64,
) -> HashMap<String, InstalledApp> {
    let Some(detected) = detected else {
        return existing;
    };
    let detected_map: HashMap<&str, &DetectedApp> = detected.iter().map(|d| (d.app_id.as_str(), d)).collect();
    let mut out: HashMap<String, InstalledApp> = HashMap::new();

    for (id, mut app) in existing {
        if app.portable {
            out.insert(id, app);
            continue;
        }
        match detected_map.get(id.as_str()) {
            Some(det) => {
                if !det.version.is_empty() {
                    app.version = det.version.clone();
                }
                if det.exe_path.is_some() {
                    app.exe_path = det.exe_path.clone();
                }
                if det.install_dir.is_some() {
                    app.install_dir = det.install_dir.clone();
                }
                if det.uninstall_string.is_some() {
                    app.uninstall_string = det.uninstall_string.clone();
                }
                if app.source != "launcher" {
                    app.source = "detected".to_string();
                }
                out.insert(id, app);
            }
            None => {
                // Desinstalada fuera de SuitHov.
            }
        }
    }
    for det in detected {
        if out.contains_key(&det.app_id) {
            continue;
        }
        let name = catalog_names
            .get(&det.app_id)
            .cloned()
            .unwrap_or_else(|| det.display_name.clone());
        out.insert(
            det.app_id.clone(),
            InstalledApp {
                app_id: det.app_id.clone(),
                name,
                version: if det.version.is_empty() { "0.0.0".to_string() } else { det.version.clone() },
                installed_at: now,
                source: "detected".to_string(),
                asset_name: None,
                exe_path: det.exe_path.clone(),
                install_dir: det.install_dir.clone(),
                uninstall_string: det.uninstall_string.clone(),
                portable: false,
            },
        );
    }
    out
}

/// Candidatos de detección a partir del catálogo y de lo ya guardado.
pub fn detection_candidates(
    catalog: &crate::models::Catalog,
    installed: &HashMap<String, InstalledApp>,
) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    for app in &catalog.apps {
        if app.is_launcher {
            continue;
        }
        let mut names = vec![app.display_name.clone(), app.name.clone()];
        if let Some(base) = crate::catalog::strip_releases_suffix(&app.name) {
            names.push(base.to_string());
        }
        names.sort();
        names.dedup();
        out.push((app.id.clone(), names.join("|")));
    }
    for (id, app) in installed {
        if id == crate::models::LAUNCHER_ID {
            continue;
        }
        if !out.iter().any(|(existing_id, _)| existing_id == id) {
            out.push((id.clone(), format!("{}|{}", app.name, id)));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn installed(id: &str, version: &str, source: &str, portable: bool) -> InstalledApp {
        InstalledApp {
            app_id: id.to_string(),
            name: id.to_string(),
            version: version.to_string(),
            installed_at: 1,
            source: source.to_string(),
            asset_name: None,
            exe_path: None,
            install_dir: None,
            uninstall_string: None,
            portable,
        }
    }

    #[test]
    fn parses_display_icon_variants() {
        assert_eq!(
            extract_exe_from_display_icon("\"C:\\Program Files\\AccessH\\accessh.exe\",0"),
            Some("C:\\Program Files\\AccessH\\accessh.exe".to_string())
        );
        assert_eq!(
            extract_exe_from_display_icon("C:\\Apps\\MoHov\\mohov.exe,0"),
            Some("C:\\Apps\\MoHov\\mohov.exe".to_string())
        );
        assert_eq!(extract_exe_from_display_icon("C:\\Apps\\icon.ico"), None);
        assert_eq!(extract_exe_from_display_icon(""), None);
        assert_eq!(extract_exe_from_display_icon("\"C:\\A, B\\app.exe\""), Some("C:\\A, B\\app.exe".to_string()));
    }

    #[test]
    fn picks_best_exe_name() {
        let names = vec![
            "uninstall.exe".to_string(),
            "updater.exe".to_string(),
            "audioh.exe".to_string(),
            "helper.exe".to_string(),
        ];
        assert_eq!(pick_best_exe(&names, "AudioH").as_deref(), Some("audioh.exe"));
        let names = vec!["DeskPH.exe".to_string(), "other.exe".to_string()];
        assert_eq!(pick_best_exe(&names, "DeskPH").as_deref(), Some("DeskPH.exe"));
        assert_eq!(pick_best_exe(&["uninstall.exe".to_string()], "X"), None);
    }

    #[test]
    fn merges_registry_detection_safely() {
        let mut existing = HashMap::new();
        existing.insert("mohov".to_string(), installed("mohov", "1.1.8", "launcher", false));
        existing.insert("accessh".to_string(), installed("accessh", "0.14.0", "detected", false));
        existing.insert("uninstalled".to_string(), installed("uninstalled", "1.0.0", "detected", false));
        existing.insert("deskph".to_string(), installed("deskph", "1.0.0", "portable", true));
        let detected = vec![
            DetectedApp {
                app_id: "mohov".to_string(),
                display_name: "MoHov".to_string(),
                version: "1.1.8".to_string(),
                exe_path: Some("C:\\MoHov\\mohov.exe".to_string()),
                install_dir: Some("C:\\MoHov".to_string()),
                uninstall_string: Some("C:\\MoHov\\uninstall.exe".to_string()),
            },
            DetectedApp {
                app_id: "accessh".to_string(),
                display_name: "AccessH".to_string(),
                version: "0.15.0".to_string(),
                exe_path: Some("C:\\AccessH\\accessh.exe".to_string()),
                install_dir: None,
                uninstall_string: None,
            },
            DetectedApp {
                app_id: "newapp".to_string(),
                display_name: "NewApp".to_string(),
                version: "2.0.0".to_string(),
                exe_path: None,
                install_dir: None,
                uninstall_string: None,
            },
        ];
        let mut names = HashMap::new();
        names.insert("newapp".to_string(), "New App".to_string());
        let merged = merge_installed(existing, Some(&detected), &names, 999);
        assert_eq!(merged.len(), 4, "uninstalled se elimina; portable se conserva");
        let mohov = merged.get("mohov").unwrap();
        assert_eq!(mohov.version, "1.1.8");
        assert_eq!(mohov.source, "launcher");
        assert_eq!(mohov.exe_path.as_deref(), Some("C:\\MoHov\\mohov.exe"));
        let accessh = merged.get("accessh").unwrap();
        assert_eq!(accessh.version, "0.15.0");
        assert_eq!(accessh.source, "detected");
        assert_eq!(accessh.exe_path.as_deref(), Some("C:\\AccessH\\accessh.exe"));
        assert!(merged.contains_key("deskph"), "lo portable no se toca");
        let newapp = merged.get("newapp").unwrap();
        assert_eq!(newapp.name, "New App");
        assert_eq!(newapp.source, "detected");
        assert_eq!(newapp.installed_at, 999);
        assert!(!merged.contains_key("uninstalled"));
    }

    #[test]
    fn merge_without_detection_keeps_existing() {
        let mut existing = HashMap::new();
        existing.insert("x".to_string(), installed("x", "1.0.0", "detected", false));
        let merged = merge_installed(existing.clone(), None, &HashMap::new(), 5);
        assert_eq!(merged.len(), 1);
        assert!(merged.contains_key("x"));
    }

    #[test]
    fn detects_startup_flags() {
        let mut s = Settings::default();
        assert!(!launched_hidden(&[], &s));
        assert!(launched_hidden(&["--startup".to_string()], &s));
        assert!(launched_hidden(&["--minimized".to_string()], &s));
        s.start_minimized = true;
        assert!(launched_hidden(&[], &s));
    }
}
