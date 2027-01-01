//! Autoactualización de SuitHov y desinstalación de aplicaciones.

use crate::catalog::{safe_filename, version_gt};
use crate::installer::{
    download_client, download_to_file, emit_progress_public, is_allowed_download_url,
    remove_dir_all_with_retry, remove_start_menu_shortcut, resolve_expected_hash, TempDirGuard,
};
use crate::models::{ActionResult, InstallOutcome, InstalledApp};
use crate::state::{now_unix, AppState, ActiveJob};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

pub fn current_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

fn ps_quote(value: &str) -> String {
    value.replace('\'', "''")
}

/// Script desacoplado que espera a que SuitHov cierre, instala en silencio y
/// borra el instalador y el propio script.
pub fn build_update_script(installer: &Path, job_dir: &Path, script_path: &Path, pid: u32) -> String {
    let installer = ps_quote(&installer.to_string_lossy());
    let job_dir = ps_quote(&job_dir.to_string_lossy());
    let script_path = ps_quote(&script_path.to_string_lossy());
    let mut s = String::new();
    s.push_str("$ErrorActionPreference = 'SilentlyContinue'\n");
    s.push_str(&format!("$targetPid = {pid}\n"));
    s.push_str("try { Wait-Process -Id $targetPid -Timeout 45 -ErrorAction SilentlyContinue } catch { }\n");
    s.push_str("Start-Sleep -Milliseconds 450\n");
    s.push_str(&format!("Start-Process -FilePath '{installer}' -ArgumentList '/S' -Wait\n"));
    s.push_str("Start-Sleep -Milliseconds 900\n");
    s.push_str(&format!("Remove-Item -LiteralPath '{job_dir}' -Recurse -Force\n"));
    s.push_str(&format!("Remove-Item -LiteralPath '{script_path}' -Force\n"));
    s
}

struct JobReset<'a> {
    state: &'a AppState,
}

impl Drop for JobReset<'_> {
    fn drop(&mut self) {
        let mut slot = self.state.active_job.lock().unwrap_or_else(|e| e.into_inner());
        *slot = None;
    }
}

/// Descarga el instalador NSIS más reciente de SuitHov, lanza el actualizador y
/// programa el cierre de la aplicación.
pub fn execute_launcher_update(app: &AppHandle, state: &AppState, asset_id: u64) -> Result<InstallOutcome, String> {
    let started = Instant::now();
    let (entry, release, asset) = {
        let catalog = state.catalog.lock().unwrap_or_else(|e| e.into_inner());
        let Some(entry) = catalog.apps.iter().find(|a| a.is_launcher) else {
            return Err("El repositorio de SuitHov todavía no está disponible en el catálogo.".to_string());
        };
        let Some(release) = entry.releases.iter().find(|r| r.assets.iter().any(|a| a.id == asset_id)) else {
            return Err("La actualización de SuitHov ya no está disponible.".to_string());
        };
        let Some(asset) = release.assets.iter().find(|a| a.id == asset_id) else {
            return Err("Activo de actualización no encontrado.".to_string());
        };
        (entry.clone(), release.clone(), asset.clone())
    };
    if asset.platform != "windows" || asset.kind != "exe" || !asset.installable {
        return Err("La actualización de SuitHov debe ser un instalador NSIS para Windows.".to_string());
    }
    if !is_allowed_download_url(&asset.download_url) {
        return Err("La URL de actualización no pertenece a los releases oficiales de Hovilden.".to_string());
    }
    if !version_gt(&release.version, current_version()) {
        return Err(format!("Ya tienes la última versión de SuitHov ({}).", current_version()));
    }

    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut slot = state.active_job.lock().unwrap_or_else(|e| e.into_inner());
        if slot.is_some() {
            return Err("Hay una instalación en curso. Espera a que termine antes de actualizar SuitHov.".to_string());
        }
        *slot = Some(ActiveJob { app_id: entry.id.clone(), asset_id, cancel: cancel.clone() });
    }
    let _reset = JobReset { state };

    fs::create_dir_all(&state.updates_dir).map_err(|e| format!("No se pudo preparar la carpeta de actualización: {e}"))?;
    let stamp = format!("{}-{}", release.version, now_unix());
    let job_dir = state.updates_dir.join(format!("launcher-{stamp}"));
    let _ = fs::remove_dir_all(&job_dir);
    fs::create_dir_all(&job_dir).map_err(|e| format!("No se pudo crear la carpeta de actualización: {e}"))?;
    let mut guard = TempDirGuard::new(job_dir.clone());
    let file_path = job_dir.join(safe_filename(&asset.name));

    let client = download_client()?;
    let expected_hash = resolve_expected_hash(&client, &asset, &release);

    emit_progress_public(app, &entry.id, asset.id, &asset.name, "downloading", 0, asset.size, 0.0, &format!("Descargando SuitHov {}…", release.version), true);
    let (sha256, bytes) = download_to_file(&client, &asset.download_url, &file_path, asset.size, &cancel, |downloaded, total, speed| {
        emit_progress_public(app, &entry.id, asset.id, &asset.name, "downloading", downloaded, total, speed, "Descargando la actualización de SuitHov…", true);
    })?;
    let checksum_verified = match expected_hash.as_deref() {
        Some(expected) if !sha256.eq_ignore_ascii_case(expected) => {
            return Err("La verificación SHA-256 de la actualización de SuitHov falló. Se descartó por seguridad.".to_string());
        }
        Some(_) => true,
        None => false,
    };

    emit_progress_public(app, &entry.id, asset.id, &asset.name, "installing", bytes, bytes.max(asset.size), 0.0, "Preparando el reinicio para actualizar SuitHov…", false);

    let script_path = state.updates_dir.join(format!("apply-suithov-{stamp}.ps1"));
    let script = build_update_script(&file_path, &job_dir, &script_path, std::process::id());
    fs::write(&script_path, script).map_err(|e| format!("No se pudo preparar el script de actualización: {e}"))?;

    let spawn_result = spawn_helper(&script_path);
    if let Err(err) = spawn_result {
        let _ = fs::remove_file(&script_path);
        return Err(err);
    }
    // El script desacoplado se encarga de borrar job_dir y script_path.
    guard.disarm();

    let elapsed_ms = started.elapsed().as_millis() as u64;
    let version = release.version.clone();
    let app_exit = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(900));
        if let Some(state) = app_exit.try_state::<AppState>() {
            state.shutting_down.store(true, std::sync::atomic::Ordering::SeqCst);
        }
        app_exit.exit(0);
    });

    Ok(InstallOutcome {
        app_id: entry.id,
        version,
        asset_name: asset.name,
        checksum_verified,
        portable: false,
        exe_path: None,
        message: "SuitHov se reiniciará para completar la actualización.".to_string(),
        elapsed_ms,
        manifest_used: false,
        version_verified: false,
    })
}

fn spawn_helper(script_path: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
            ])
            .arg(script_path)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("No se pudo iniciar el actualizador de SuitHov: {e}"))
    }
    #[cfg(not(windows))]
    {
        let _ = script_path;
        Err("La autoactualización de SuitHov solo está disponible en Windows.".to_string())
    }
}

fn path_is_inside(child: &Path, parent: &Path) -> bool {
    let (Ok(c), Ok(p)) = (child.canonicalize(), parent.canonicalize()) else {
        return false;
    };
    c.starts_with(&p) && c != p
}

/// Desinstala una app portable instalada por SuitHov (borra carpeta y acceso
/// directo) o lanza el desinstalador del Registro para apps normales.
pub fn uninstall_installed(state: &AppState, installed: &InstalledApp) -> Result<ActionResult, String> {
    if installed.portable {
        if let Some(dir) = &installed.install_dir {
            let dir_path = PathBuf::from(dir);
            let parent = state.local_dir.join("portable");
            if dir_path.exists() {
                if !path_is_inside(&dir_path, &parent) {
                    return Err("La carpeta de la app portátil no está dentro del directorio seguro de SuitHov.".to_string());
                }
                fs::create_dir_all(&parent).ok();
                remove_dir_all_with_retry(&dir_path);
                if dir_path.exists() {
                    return Err("No se pudo eliminar la app portátil. Comprueba que no esté abierta.".to_string());
                }
            }
        }
        remove_start_menu_shortcut(&installed.name);
        state.remove_installed(&installed.app_id);
        return Ok(ActionResult {
            message: format!("{} se desinstaló correctamente.", installed.name),
            removed: true,
        });
    }
    let Some(cmd) = installed.uninstall_string.as_deref().filter(|s| !s.trim().is_empty()) else {
        return Err("No se encontró un desinstalador para esta aplicación. Puedes desinstalarla desde Configuración de Windows.".to_string());
    };
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("cmd.exe")
            .args(["/C", "start", "", cmd])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("No se pudo abrir el desinstalador: {e}"))?;
        Ok(ActionResult {
            message: format!("Se abrió el desinstalador de {}. Cuando termine, pulsa «Volver a detectar».", installed.name),
            removed: false,
        })
    }
    #[cfg(not(windows))]
    {
        let _ = cmd;
        Err("La desinstalación desde SuitHov solo está disponible en Windows.".to_string())
    }
}

/// Abre una app instalada a partir de su ejecutable.
pub fn open_installed_exe(exe_path: &str) -> Result<(), String> {
    let path = Path::new(exe_path);
    if !path.is_file() {
        return Err("No se encontró el ejecutable de la aplicación. Vuelve a detectar las apps instaladas.".to_string());
    }
    let mut cmd = std::process::Command::new(path);
    if let Some(parent) = path.parent() {
        cmd.current_dir(parent);
    }
    cmd.spawn().map(|_| ()).map_err(|e| format!("No se pudo abrir la aplicación: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_safe_update_script() {
        let script = build_update_script(
            Path::new(r"C:\Temp\SuitHov\launcher-0.2.0\SuitHov_0.2.0_x64-setup.exe"),
            Path::new(r"C:\Temp\SuitHov\launcher-0.2.0"),
            Path::new(r"C:\Temp\SuitHov\apply-suithov-0.2.0.ps1"),
            4242,
        );
        assert!(script.contains("$targetPid = 4242"));
        assert!(script.contains("Wait-Process -Id $targetPid -Timeout 45"));
        assert!(script.contains("Start-Process -FilePath 'C:\\Temp\\SuitHov\\launcher-0.2.0\\SuitHov_0.2.0_x64-setup.exe' -ArgumentList '/S' -Wait"));
        assert!(script.contains("Remove-Item -LiteralPath 'C:\\Temp\\SuitHov\\launcher-0.2.0' -Recurse -Force"));
        assert!(script.contains("Remove-Item -LiteralPath 'C:\\Temp\\SuitHov\\apply-suithov-0.2.0.ps1' -Force"));
        // Comillas simples escapadas para rutas con apóstrofo.
        let weird = build_update_script(Path::new(r"C:\A'B\setup.exe"), Path::new(r"C:\A'B"), Path::new(r"C:\A'B\x.ps1"), 7);
        assert!(weird.contains("C:\\A''B\\setup.exe"));
    }

    #[test]
    fn version_guard_works() {
        let current = current_version();
        let mut parts = current.split('.');
        let major: u64 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
        let minor: u64 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
        let patch: u64 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
        let next = format!("{}.{}.{}", major, minor + 1, patch);
        assert!(version_gt(&next, current));
        assert!(!version_gt(current, current));
        // La comparación ignora ceros finales (1.2 == 1.2.0).
        assert!(!version_gt("1.2.0", "1.2"));
    }
}
