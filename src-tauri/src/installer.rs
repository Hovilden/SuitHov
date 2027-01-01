//! Descarga, verificación e instalación de aplicaciones.
//!
//! Reglas de oro:
//! - Los instaladores viven solo en `%TEMP%\SuitHov\...` y se borran al terminar
//!   (incluso si la instalación falla o se cancela).
//! - Las URLs de descarga deben pertenecer a GitHub/Hovilden.
//! - El hash SHA-256 se verifica cuando el release lo publica.

use crate::catalog::{digest_sha256, parse_sha256sums, safe_filename, version_gt};
use crate::models::{AssetInfo, InstallOutcome, InstalledApp, ProgressEvent, ReleaseInfo};
use crate::state::{lock, now_unix, AppState, ActiveJob};
use crate::system;
use crate::updates;
use base64::Engine;
use qrcode::render::svg;
use qrcode::{Color, EcLevel, QrCode};
use reqwest::blocking::Client;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use url::Url;

pub const CANCEL_ERR: &str = "Instalación cancelada.";
const MAX_ZIP_ENTRIES: usize = 5000;
const MAX_ZIP_TOTAL_BYTES: u64 = 3 * 1024 * 1024 * 1024;

// ---------------------------------------------------------------------------
// QR local
// ---------------------------------------------------------------------------

pub const QR_LANDING_BASE: &str = "https://hovilden.github.io/SuitHov/qr.html";

/// Resultado completo de generar un QR: SVG, contenido y matriz de módulos.
#[derive(Clone, Debug)]
pub struct QrPayload {
    pub data_url: String,
    pub modules: Vec<String>,
    pub module_count: usize,
    pub target_url: String,
}

/// URL que codifica el QR. Para APK apunta a la página de descarga de SuitHov
/// (con botón grande y alternativas si el navegador móvil se atasca con la
/// redirección de GitHub); para el resto de archivos, a la descarga directa.
pub fn qr_target_url(kind: &str, download_url: &str, asset_name: &str, version: &str, size: u64) -> String {
    if kind != "apk" {
        return download_url.to_string();
    }
    match Url::parse(QR_LANDING_BASE) {
        Ok(mut url) => {
            url.query_pairs_mut()
                .append_pair("u", download_url)
                .append_pair("n", asset_name)
                .append_pair("v", version)
                .append_pair("s", &size.to_string());
            url.to_string()
        }
        Err(_) => download_url.to_string(),
    }
}

/// Genera el QR (SVG en data URL) y su matriz de módulos, todo offline.
pub fn make_qr_payload(text: &str) -> Result<QrPayload, String> {
    let code = QrCode::with_error_correction_level(text.as_bytes(), EcLevel::M)
        .map_err(|e| format!("No se pudo generar el código QR: {e}"))?;
    let width = code.width();
    let colors = code.to_colors();
    let mut modules = Vec::with_capacity(width);
    for r in 0..width {
        let mut row = String::with_capacity(width);
        for c in 0..width {
            let dark = colors
                .get(r * width + c)
                .map(|color| *color == Color::Dark)
                .unwrap_or(false);
            row.push(if dark { '1' } else { '0' });
        }
        modules.push(row);
    }
    let image = code
        .render::<svg::Color>()
        .min_dimensions(380, 380)
        .quiet_zone(true)
        .dark_color(svg::Color("#121218"))
        .light_color(svg::Color("#ffffff"))
        .build();
    let encoded = base64::engine::general_purpose::STANDARD.encode(image.as_bytes());
    Ok(QrPayload {
        data_url: format!("data:image/svg+xml;base64,{encoded}"),
        modules,
        module_count: width,
        target_url: text.to_string(),
    })
}

// ---------------------------------------------------------------------------
// Validación de URLs
// ---------------------------------------------------------------------------

fn host_allowed_for_download(url: &Url) -> bool {
    if url.scheme() != "https" {
        return false;
    }
    let Some(host) = url.host_str().map(|h| h.to_ascii_lowercase()) else {
        return false;
    };
    if host == "github.com" {
        let path = url.path().to_ascii_lowercase();
        return path.starts_with("/hovilden/");
    }
    host == "objects.githubusercontent.com"
        || host == "release-assets.githubusercontent.com"
        || host == "github-releases.githubusercontent.com"
}

/// Solo se descargan activos alojados por GitHub bajo el espacio de Hovilden.
pub fn is_allowed_download_url(raw: &str) -> bool {
    match Url::parse(raw) {
        Ok(url) => host_allowed_for_download(&url),
        Err(_) => false,
    }
}

/// Enlaces externos que el frontend puede pedir abrir.
pub fn is_allowed_external_url(raw: &str) -> bool {
    match Url::parse(raw) {
        Ok(url) => match url.scheme() {
            "https" => url.host_str().is_some(),
            "mailto" => raw.len() > 7 && raw.contains('@'),
            _ => false,
        },
        Err(_) => false,
    }
}

pub fn download_client() -> Result<Client, String> {
    Client::builder()
        .user_agent(crate::github::USER_AGENT_VALUE)
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(45 * 60))
        .build()
        .map_err(|e| format!("No se pudo preparar la descarga: {e}"))
}

// ---------------------------------------------------------------------------
// Descarga con progreso, cancelación y hash
// ---------------------------------------------------------------------------

/// Descarga `url` en `dest`, calculando SHA-256 y notificando progreso.
/// Devuelve `(sha256_hex, bytes)`.
pub fn download_to_file<F>(
    client: &Client,
    url: &str,
    dest: &Path,
    expected_size: u64,
    cancel: &AtomicBool,
    mut on_progress: F,
) -> Result<(String, u64), String>
where
    F: FnMut(u64, u64, f64),
{
    if !is_allowed_download_url(url) {
        return Err("La URL de descarga no pertenece a los releases de Hovilden.".to_string());
    }
    let response = client
        .get(url)
        .send()
        .map_err(|e| format!("No se pudo conectar para descargar: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("GitHub respondió HTTP {} al descargar el archivo.", response.status().as_u16()));
    }
    if !host_allowed_for_download(response.url()) {
        return Err("La descarga fue redirigida a un servidor no permitido.".to_string());
    }
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("No se pudo crear la carpeta temporal: {e}"))?;
    }
    let total = response
        .content_length()
        .filter(|n| *n > 0)
        .unwrap_or(expected_size);
    let mut file = File::create(dest).map_err(|e| format!("No se pudo crear el archivo temporal: {e}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    let mut downloaded: u64 = 0;
    let mut reader = response;
    let started = Instant::now();
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Err(CANCEL_ERR.to_string());
        }
        let read = reader
            .read(&mut buffer)
            .map_err(|e| format!("La descarga se interrumpió: {e}"))?;
        if read == 0 {
            break;
        }
        file.write_all(&buffer[..read])
            .map_err(|e| format!("No se pudo escribir el archivo temporal: {e}"))?;
        hasher.update(&buffer[..read]);
        downloaded += read as u64;
        let now = Instant::now();
        if now.duration_since(last_emit) >= Duration::from_millis(120) {
            let elapsed = started.elapsed().as_secs_f64().max(0.001);
            on_progress(downloaded, total.max(downloaded), downloaded as f64 / elapsed);
            last_emit = now;
        }
    }
    file.flush().map_err(|e| format!("No se pudo completar el archivo temporal: {e}"))?;
    drop(file);
    let elapsed = started.elapsed().as_secs_f64().max(0.001);
    on_progress(downloaded, total.max(downloaded), downloaded as f64 / elapsed);
    Ok((hex::encode(hasher.finalize()), downloaded))
}

/// Obtiene el SHA-256 esperado del activo: primero `digest` de GitHub y, si no
/// existe, el archivo `SHA256SUMS.txt` del mismo release.
pub fn resolve_expected_hash(client: &Client, asset: &AssetInfo, release: &ReleaseInfo) -> Option<String> {
    if let Some(hash) = asset.digest.as_deref().and_then(digest_sha256) {
        return Some(hash);
    }
    let checksum_asset = release.assets.iter().find(|a| {
        a.kind == "checksum"
            && (a.name.to_ascii_lowercase().contains("sha256") || a.name.to_ascii_lowercase().contains("checksum"))
    })?;
    if !is_allowed_download_url(&checksum_asset.download_url) {
        return None;
    }
    let response = client.get(&checksum_asset.download_url).send().ok()?;
    if !response.status().is_success() {
        return None;
    }
    let text = response.text().ok()?;
    if text.len() > 256 * 1024 {
        return None;
    }
    parse_sha256sums(&text, &asset.name)
}

fn verify_download(sha256: &str, expected: Option<&str>) -> Result<bool, String> {
    match expected {
        Some(expected) => {
            if sha256.eq_ignore_ascii_case(expected) {
                Ok(true)
            } else {
                Err("La verificación SHA-256 del archivo descargado falló. Se descartó por seguridad.".to_string())
            }
        }
        None => Ok(false),
    }
}

// ---------------------------------------------------------------------------
// Limpieza de temporales
// ---------------------------------------------------------------------------

pub fn remove_dir_all_with_retry(path: &Path) {
    for attempt in 0..5 {
        if !path.exists() {
            return;
        }
        if fs::remove_dir_all(path).is_ok() {
            return;
        }
        if attempt < 4 {
            std::thread::sleep(Duration::from_millis(160));
        }
    }
}

pub fn remove_file_with_retry(path: &Path) {
    for attempt in 0..5 {
        if !path.exists() {
            return;
        }
        if fs::remove_file(path).is_ok() {
            return;
        }
        if attempt < 4 {
            std::thread::sleep(Duration::from_millis(160));
        }
    }
}

/// Borra todo el contenido de una carpeta temporal (sin borrar la carpeta).
pub fn cleanup_dir_contents(dir: &Path) -> usize {
    let mut removed = 0usize;
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    for entry in entries.filter_map(|e| e.ok()) {
        let path = entry.path();
        let result = if path.is_dir() {
            fs::remove_dir_all(&path)
        } else {
            fs::remove_file(&path)
        };
        if result.is_ok() {
            removed += 1;
        }
    }
    removed
}

/// Carpeta temporal con borrado garantizado en `Drop`.
pub struct TempDirGuard {
    path: PathBuf,
    armed: bool,
}

impl TempDirGuard {
    pub fn new(path: PathBuf) -> Self {
        Self { path, armed: true }
    }
    /// El llamador se responsabiliza de borrarla (p. ej. un script desacoplado).
    pub fn disarm(&mut self) {
        self.armed = false;
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        if self.armed {
            remove_dir_all_with_retry(&self.path);
        }
    }
}

// ---------------------------------------------------------------------------
// Ejecución de instaladores
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InstallMode {
    Nsis,
    Msi,
    Msix,
    PortableZip,
}

pub fn install_mode_for_kind(kind: &str) -> Option<InstallMode> {
    match kind {
        "exe" => Some(InstallMode::Nsis),
        "msi" => Some(InstallMode::Msi),
        "msix" => Some(InstallMode::Msix),
        "portable_zip" => Some(InstallMode::PortableZip),
        _ => None,
    }
}

fn ps_quote(value: &str) -> String {
    value.replace('\'', "''")
}

pub fn msi_powershell_command(path: &Path) -> String {
    let p = ps_quote(&path.to_string_lossy());
    format!(
        "$ErrorActionPreference='Stop'; try {{ $p = Start-Process -FilePath 'msiexec.exe' -ArgumentList '/i \"{}\" /qn /norestart' -Verb RunAs -Wait -PassThru; exit $p.ExitCode }} catch {{ exit 1 }}",
        p
    )
}

pub fn msix_powershell_command(path: &Path) -> String {
    let p = ps_quote(&path.to_string_lossy());
    format!(
        "$ErrorActionPreference='Stop'; try {{ Add-AppxPackage -Path '{}' -ErrorAction Stop; exit 0 }} catch {{ Write-Error $_; exit 1 }}",
        p
    )
}

fn run_powershell(script: &str) -> Result<i32, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let status = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("No se pudo iniciar PowerShell: {e}"))?;
        Ok(status.code().unwrap_or(1))
    }
    #[cfg(not(windows))]
    {
        let _ = script;
        Err("La instalación automática solo está disponible en Windows.".to_string())
    }
}

/// Ejecuta el instalador en silencio y espera a que termine. Los argumentos
/// del manifiesto solo se aplican a instaladores NSIS (por defecto `/S`); el
/// resto de modos usa sus propios argumentos silenciosos.
pub fn run_installer_with_args(path: &Path, mode: InstallMode, args: &[String]) -> Result<(), String> {
    match mode {
        InstallMode::Nsis => {
            let mut cmd = std::process::Command::new(path);
            if args.is_empty() {
                cmd.arg("/S");
            } else {
                cmd.args(args);
            }
            let status = cmd
                .status()
                .map_err(|e| format!("No se pudo ejecutar el instalador: {e}"))?;
            if status.success() {
                Ok(())
            } else {
                Err(format!(
                    "El instalador terminó con código {}. Puede que se haya cancelado el permiso de administrador o que el instalador no admita modo silencioso.",
                    status.code().unwrap_or(-1)
                ))
            }
        }
        InstallMode::Msi => {
            let code = run_powershell(&msi_powershell_command(path))?;
            if code == 0 || code == 3010 {
                Ok(())
            } else {
                Err(format!(
                    "Windows Installer terminó con código {code}. Puede que se haya cancelado el permiso de administrador."
                ))
            }
        }
        InstallMode::Msix => {
            let code = run_powershell(&msix_powershell_command(path))?;
            if code == 0 {
                Ok(())
            } else {
                Err("No se pudo registrar el paquete MSIX. Comprueba que esté firmado y sea compatible.".to_string())
            }
        }
        InstallMode::PortableZip => Err("El ZIP portátil se instala con extract_zip_secure.".to_string()),
    }
}

// ---------------------------------------------------------------------------
// Instalación portable (ZIP)
// ---------------------------------------------------------------------------

/// Extrae un ZIP de forma segura (sin Zip Slip, límite de tamaño y entradas).
pub fn extract_zip_secure(zip_path: &Path, dest: &Path) -> Result<u64, String> {
    let file = File::open(zip_path).map_err(|e| format!("No se pudo abrir el ZIP: {e}"))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("El ZIP no es válido: {e}"))?;
    if archive.len() > MAX_ZIP_ENTRIES {
        return Err("El ZIP contiene demasiados archivos.".to_string());
    }
    fs::create_dir_all(dest).map_err(|e| format!("No se pudo crear la carpeta de destino: {e}"))?;
    let mut total: u64 = 0;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| format!("Entrada ZIP inválida: {e}"))?;
        let Some(enclosed) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            return Err("El ZIP contiene una ruta insegura (Zip Slip).".to_string());
        };
        if enclosed.as_os_str().is_empty() {
            continue;
        }
        // Rechazar enlaces simbólicos en sistemas Unix.
        if let Some(mode) = entry.unix_mode() {
            if mode & 0o170000 == 0o120000 {
                return Err("El ZIP contiene enlaces simbólicos no permitidos.".to_string());
            }
        }
        let out_path = dest.join(&enclosed);
        if entry.is_dir() {
            fs::create_dir_all(&out_path).map_err(|e| format!("No se pudo crear la carpeta: {e}"))?;
            continue;
        }
        if entry.size() > MAX_ZIP_TOTAL_BYTES || total + entry.size() > MAX_ZIP_TOTAL_BYTES {
            return Err("El contenido del ZIP supera el tamaño máximo permitido.".to_string());
        }
        if let Some(parent) = out_path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("No se pudo crear la carpeta: {e}"))?;
        }
        let mut out = File::create(&out_path).map_err(|e| format!("No se pudo extraer el archivo: {e}"))?;
        let remaining = MAX_ZIP_TOTAL_BYTES - total;
        let copied = std::io::copy(&mut entry.by_ref().take(remaining + 1), &mut out)
            .map_err(|e| format!("No se pudo extraer el archivo: {e}"))?;
        if copied > remaining {
            return Err("El contenido del ZIP supera el tamaño máximo permitido.".to_string());
        }
        total += copied;
    }
    Ok(total)
}

fn score_portable_exe(rel_path: &Path, app_id: &str, app_name: &str) -> Option<(u8, usize, String)> {
    let file_name = rel_path.file_name()?.to_string_lossy().to_string();
    let lower = file_name.to_ascii_lowercase();
    if !lower.ends_with(".exe") {
        return None;
    }
    let stem = lower.trim_end_matches(".exe").to_string();
    if [
        "uninstall", "unins", "updater", "update", "setup", "crash", "elevate", "vc_redist",
        "dxsetup", "notification", "helper", "install",
    ]
    .iter()
    .any(|bad| stem.contains(bad))
    {
        return None;
    }
    let norm = |s: &str| s.to_lowercase().chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>();
    let stem_n = norm(&stem);
    let id_n = norm(app_id);
    let name_n = norm(app_name);
    let score = if (!id_n.is_empty() && (stem_n == id_n || stem_n.contains(&id_n)))
        || (!name_n.is_empty() && (stem_n == name_n || stem_n.contains(&name_n) || name_n.contains(&stem_n)))
    {
        0
    } else {
        1
    };
    let depth = rel_path.components().count();
    Some((score, depth, rel_path.to_string_lossy().to_lowercase()))
}

fn collect_exes(dir: &Path, base: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth > 4 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.filter_map(|e| e.ok()) {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name == "__MACOSX" {
            continue;
        }
        if path.is_dir() {
            collect_exes(&path, base, depth + 1, out);
        } else if path.is_file() {
            if let Ok(rel) = path.strip_prefix(base) {
                out.push(rel.to_path_buf());
            }
        }
    }
}

/// Busca el ejecutable principal dentro de una carpeta portable extraída.
pub fn find_portable_exe(dir: &Path, app_id: &str, app_name: &str) -> Option<PathBuf> {
    let mut rels: Vec<PathBuf> = Vec::new();
    collect_exes(dir, dir, 0, &mut rels);
    let mut best: Option<((u8, usize, String), PathBuf)> = None;
    for rel in rels {
        if let Some(score) = score_portable_exe(&rel, app_id, app_name) {
            let candidate = (score, rel.clone());
            if best.as_ref().map(|(b, _)| candidate.0 < *b).unwrap_or(true) {
                best = Some(candidate);
            }
        }
    }
    best.map(|(_, rel)| dir.join(rel))
}

// ---------------------------------------------------------------------------
// Accesos directos del menú Inicio
// ---------------------------------------------------------------------------

pub fn start_menu_shortcut_path(app_name: &str) -> Option<PathBuf> {
    let appdata = std::env::var_os("APPDATA")?;
    Some(
        PathBuf::from(appdata)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("SuitHov")
            .join(format!("{}.lnk", safe_filename(app_name))),
    )
}

pub fn create_start_menu_shortcut(app_name: &str, exe_path: &Path) -> Result<(), String> {
    #[cfg(not(windows))]
    {
        let _ = (app_name, exe_path);
        return Ok(());
    }
    #[cfg(windows)]
    {
        let lnk = start_menu_shortcut_path(app_name).ok_or_else(|| "No se encontró APPDATA.".to_string())?;
        if let Some(parent) = lnk.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("No se pudo crear la carpeta de accesos directos: {e}"))?;
        }
        let workdir = exe_path.parent().unwrap_or(exe_path);
        let script = format!(
            "$ErrorActionPreference='Stop'; $ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('{}'); $s.TargetPath = '{}'; $s.WorkingDirectory = '{}'; $s.IconLocation = '{},0'; $s.Save()",
            ps_quote(&lnk.to_string_lossy()),
            ps_quote(&exe_path.to_string_lossy()),
            ps_quote(&workdir.to_string_lossy()),
            ps_quote(&exe_path.to_string_lossy())
        );
        let code = run_powershell(&script)?;
        if code == 0 {
            Ok(())
        } else {
            Err("No se pudo crear el acceso directo en el menú Inicio.".to_string())
        }
    }
}

pub fn remove_start_menu_shortcut(app_name: &str) {
    if let Some(lnk) = start_menu_shortcut_path(app_name) {
        remove_file_with_retry(&lnk);
    }
}

// ---------------------------------------------------------------------------
// Flujo completo de instalación desde el catálogo
// ---------------------------------------------------------------------------

#[allow(clippy::too_many_arguments)]
pub fn emit_progress_public(app: &AppHandle, app_id: &str, asset_id: u64, asset_name: &str, stage: &str, downloaded: u64, total: u64, speed_bps: f64, message: &str, cancelable: bool) {
    let percent = if total > 0 {
        ((downloaded as f64 / total as f64) * 100.0).clamp(0.0, 100.0)
    } else if stage == "done" {
        100.0
    } else {
        0.0
    };
    let progress = ProgressEvent {
        app_id: app_id.to_string(),
        asset_id,
        asset_name: asset_name.to_string(),
        stage: stage.to_string(),
        downloaded,
        total,
        percent,
        speed_bps,
        message: message.to_string(),
        cancelable,
    };
    let _ = app.emit("install://progress", progress);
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

/// Descarga el manifiesto `hovilden-update.json` del release si existe.
/// Si falta, no es accesible o está mal formado se ignora y se usa el plan
/// por defecto: el manifiesto es una mejora opcional, nunca un requisito.
fn fetch_update_manifest(client: &Client, release: &ReleaseInfo) -> Option<updates::UpdateManifest> {
    let manifest_asset = updates::manifest_asset(release)?;
    let response = client
        .get(&manifest_asset.download_url)
        .timeout(Duration::from_secs(15))
        .send()
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let mut bytes = Vec::new();
    response
        .take((updates::MAX_MANIFEST_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .ok()?;
    match updates::parse_update_manifest(&bytes) {
        Ok(manifest) => Some(manifest),
        Err(err) => {
            eprintln!("[SuitHov] Manifiesto de actualización ignorado: {err}");
            None
        }
    }
}

/// Descarga e instala (o actualiza) un activo del catálogo: NSIS, MSI, MSIX o
/// ZIP portable. Si el release publica `hovilden-update.json`, se respetan el
/// activo, hash, argumentos, cierre de procesos y relanzado indicados; al
/// terminar se verifica la versión realmente instalada.
pub fn execute_install(app: &AppHandle, state: &AppState, app_id: &str, asset_id: u64) -> Result<InstallOutcome, String> {
    let started = Instant::now();
    let (entry, release, requested_asset) = {
        let catalog = state.catalog.lock().unwrap_or_else(|e| e.into_inner());
        let Some((app, rel, asset)) = catalog.find_asset(app_id, asset_id) else {
            return Err("El activo ya no existe en el catálogo. Actualiza el catálogo e inténtalo de nuevo.".to_string());
        };
        (app.clone(), rel.clone(), asset.clone())
    };
    if entry.is_launcher {
        return Err("SuitHov se actualiza desde la sección Novedades.".to_string());
    }
    if !is_allowed_download_url(&requested_asset.download_url) {
        return Err("La URL del activo no pertenece a los releases oficiales de Hovilden.".to_string());
    }

    let client = download_client()?;
    let launcher_version = app.package_info().version.to_string();
    let manifest = fetch_update_manifest(&client, &release);
    let plan = updates::resolve_plan(&release, manifest.as_ref(), &entry.id, &launcher_version, asset_id)?;
    let asset = plan.asset.clone();
    let mode = plan.mode;

    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut slot = state.active_job.lock().unwrap_or_else(|e| e.into_inner());
        if slot.is_some() {
            return Err("Ya hay una instalación en curso. Espera a que termine o cancélala.".to_string());
        }
        *slot = Some(ActiveJob {
            app_id: entry.id.clone(),
            asset_id: asset.id,
            cancel: cancel.clone(),
        });
    }
    let _reset = JobReset { state };

    let filename = safe_filename(&asset.name);
    let job_dir = state
        .staging_dir
        .join(format!("install-{}-{}-{}", entry.id, asset.id, now_unix()));
    let _ = fs::remove_dir_all(&job_dir);
    fs::create_dir_all(&job_dir).map_err(|e| format!("No se pudo preparar la carpeta temporal: {e}"))?;
    let guard = TempDirGuard::new(job_dir.clone());
    let file_path = job_dir.join(&filename);

    let expected_hash = plan
        .expected_sha256
        .clone()
        .or_else(|| resolve_expected_hash(&client, &asset, &release));

    emit_progress_public(
        app,
        &entry.id,
        asset.id,
        &asset.name,
        "downloading",
        0,
        asset.size,
        0.0,
        &format!("Descargando {}…", asset.name),
        true,
    );

    let (sha256, bytes) = download_to_file(&client, &asset.download_url, &file_path, asset.size, &cancel, |downloaded, total, speed| {
        let message = format!("Descargando {}…", asset.name);
        emit_progress_public(app, &entry.id, asset.id, &asset.name, "downloading", downloaded, total, speed, &message, true);
    })?;
    let checksum_verified = verify_download(&sha256, expected_hash.as_deref())?;

    let installing_msg = match mode {
        InstallMode::PortableZip => "Extrayendo la versión portátil…",
        InstallMode::Nsis | InstallMode::Msi | InstallMode::Msix => "Instalando en silencio… acepta el aviso de Windows si aparece",
    };
    emit_progress_public(app, &entry.id, asset.id, &asset.name, "installing", bytes, bytes.max(asset.size), 0.0, installing_msg, false);

    let now = now_unix();
    let previous = lock(&state.installed).get(&entry.id).cloned();

    // Si la app está abierta, se cierra antes de reemplazarla (los instaladores
    // NSIS/MSI no pueden sobrescribir un .exe en ejecución y los portables
    // fallarían al renombrar la carpeta). Se relanza al finalizar si estaba
    // abierta o si el manifiesto lo pide.
    let closed = system::close_running_app(
        previous.as_ref().and_then(|p| p.install_dir.as_deref()),
        previous.as_ref().and_then(|p| p.exe_path.as_deref()),
        &plan.close_processes,
    );
    let was_running = !closed.is_empty();
    if was_running {
        std::thread::sleep(Duration::from_millis(350));
    }

    let (portable, exe_path, install_dir, uninstall_string, final_version, source, version_verified) = match mode {
        InstallMode::PortableZip => {
            fs::create_dir_all(&state.portables_dir)
                .map_err(|e| format!("No se pudo crear la carpeta de apps portátiles: {e}"))?;
            let final_dir = state.portables_dir.join(&entry.id);
            let new_dir = state.portables_dir.join(format!(".{}-new-{}", entry.id, now));
            remove_dir_all_with_retry(&new_dir);
            if let Err(err) = extract_zip_secure(&file_path, &new_dir) {
                remove_dir_all_with_retry(&new_dir);
                return Err(err);
            }
            let Some(exe_in_new) = find_portable_exe(&new_dir, &entry.id, &entry.display_name) else {
                remove_dir_all_with_retry(&new_dir);
                return Err("El ZIP no contiene un ejecutable reconocible para instalar.".to_string());
            };
            let rel_exe = exe_in_new.strip_prefix(&new_dir).unwrap_or(&exe_in_new).to_path_buf();
            if final_dir.exists() {
                remove_dir_all_with_retry(&final_dir);
            }
            if let Err(err) = fs::rename(&new_dir, &final_dir) {
                remove_dir_all_with_retry(&new_dir);
                return Err(format!("No se pudo colocar la app portátil (¿está abierta?): {err}"));
            }
            let final_exe = final_dir.join(rel_exe);
            if let Err(err) = create_start_menu_shortcut(&entry.display_name, &final_exe) {
                eprintln!("[SuitHov] Acceso directo no creado: {err}");
            }
            (
                true,
                Some(final_exe.to_string_lossy().to_string()),
                Some(final_dir.to_string_lossy().to_string()),
                None,
                release.version.clone(),
                "portable".to_string(),
                true,
            )
        }
        InstallMode::Nsis | InstallMode::Msi | InstallMode::Msix => {
            run_installer_with_args(&file_path, mode, &plan.silent_args)?;
            let det = system::detect_installed(&[(
                entry.id.clone(),
                format!("{}|{}", entry.display_name, entry.name),
            )]);
            let d = det.into_iter().next();
            let detected_version = d
                .as_ref()
                .map(|x| x.version.trim().trim_start_matches(['v', 'V']).to_string())
                .filter(|v| !v.is_empty() && v != "0.0.0");
            let (final_version, verified) = match detected_version {
                Some(version) => {
                    if version_gt(&release.version, &version) {
                        return Err(format!(
                            "El instalador terminó, pero la versión detectada sigue siendo {version} en lugar de {}. Cierra la aplicación e inténtalo de nuevo.",
                            release.version
                        ));
                    }
                    (version, true)
                }
                None => (release.version.clone(), false),
            };
            (
                false,
                d.as_ref().and_then(|x| x.exe_path.clone()),
                d.as_ref().and_then(|x| x.install_dir.clone()),
                d.as_ref().and_then(|x| x.uninstall_string.clone()),
                final_version,
                "launcher".to_string(),
                verified,
            )
        }
    };

    let installed = InstalledApp {
        app_id: entry.id.clone(),
        name: entry.display_name.clone(),
        version: final_version.clone(),
        installed_at: now,
        source,
        asset_name: Some(asset.name.clone()),
        exe_path: exe_path.clone(),
        install_dir: install_dir.clone(),
        uninstall_string: uninstall_string.clone(),
        portable,
    };
    state.record_installed(installed);

    // Borrar el instalador y la carpeta temporal antes de informar del éxito.
    drop(guard);
    let leftover = job_dir.exists();
    let elapsed_ms = started.elapsed().as_millis() as u64;

    // Relanzar la app actualizada si estaba abierta o el manifiesto lo pide.
    let mut relaunched = false;
    if was_running || plan.relaunch {
        if let Some(exe) = exe_path.as_deref() {
            if Path::new(exe).is_file() {
                relaunched = std::process::Command::new(exe).spawn().is_ok();
            }
        }
    }

    emit_progress_public(app, &entry.id, asset.id, &asset.name, "done", bytes, bytes.max(asset.size), 0.0, "Instalación completada", false);

    let action = if previous.is_some() && version_gt(&final_version, &previous.as_ref().map(|p| p.version.clone()).unwrap_or_default()) {
        "actualizado"
    } else {
        "instalado"
    };
    let mut message = if portable {
        format!("{} {} {action} en modo portátil.", entry.display_name, final_version)
    } else {
        format!("{} {} {action} correctamente.", entry.display_name, final_version)
    };
    if plan.used_manifest {
        message.push_str(" Plan de actualización aplicado desde hovilden-update.json.");
    }
    if version_verified && !portable {
        message.push_str(" Versión instalada verificada.");
    }
    if relaunched {
        message.push_str(" Aplicación relanzada.");
    }
    if leftover {
        message.push_str(" Nota: Windows mantiene ocupado el instalador temporal; se eliminará al reiniciar SuitHov.");
    }

    Ok(InstallOutcome {
        app_id: entry.id,
        version: final_version,
        asset_name: asset.name,
        checksum_verified,
        portable,
        exe_path,
        message,
        elapsed_ms,
        manifest_used: plan.used_manifest,
        version_verified,
    })
}

/// Cancela la descarga activa (si existe).
pub fn cancel_active(state: &AppState) -> bool {
    let slot = state.active_job.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(job) = slot.as_ref() {
        job.cancel.store(true, Ordering::SeqCst);
        true
    } else {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn qr_payload_uses_landing_page_for_apk_and_exposes_real_modules() {
        let direct = "https://github.com/Hovilden/MoHov/releases/download/v1.1.8/MoHov-android.apk";
        let landing = qr_target_url("apk", direct, "MoHov-android.apk", "1.1.8", 707026);
        assert!(landing.starts_with("https://hovilden.github.io/SuitHov/qr.html?"));
        assert!(landing.contains("u=https%3A%2F%2Fgithub.com%2FHovilden%2FMoHov"));
        assert!(landing.contains("n=MoHov-android.apk"));
        assert!(landing.contains("v=1.1.8"));
        assert!(landing.contains("s=707026"));
        assert_eq!(
            qr_target_url("portable_zip", direct, "x.zip", "1.0.0", 10),
            direct,
            "los tipos que no son APK mantienen la descarga directa"
        );

        let payload = make_qr_payload(&landing).unwrap();
        assert_eq!(payload.target_url, landing);
        assert!(payload.data_url.starts_with("data:image/svg+xml;base64,"));
        assert_eq!(payload.modules.len(), payload.module_count);
        assert!(payload.modules.iter().all(|row| row.len() == payload.module_count));
        assert!(payload.modules.iter().any(|row| row.contains('1')));
        // Esquina superior izquierda del patrón localizador: 7 módulos oscuros.
        let top: String = payload.modules[0].chars().take(7).collect();
        assert_eq!(top, "1111111");
        // El SVG sigue siendo válido.
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(payload.data_url.trim_start_matches("data:image/svg+xml;base64,"))
            .unwrap();
        assert!(String::from_utf8(decoded).unwrap().contains("<svg"));
    }

    #[test]
    fn validates_download_urls_strictly() {
        assert!(is_allowed_download_url("https://github.com/Hovilden/MoHov/releases/download/v1.1.8/MoHov-android.apk"));
        assert!(is_allowed_download_url("https://objects.githubusercontent.com/github-production-release-asset-2e65be/abc"));
        assert!(is_allowed_download_url("https://release-assets.githubusercontent.com/x"));
        assert!(!is_allowed_download_url("http://github.com/Hovilden/MoHov/releases/download/x"));
        assert!(!is_allowed_download_url("https://github.com/OtraCuenta/MoHov/releases/download/x"));
        assert!(!is_allowed_download_url("https://github.com/Hovilden-evil/x"));
        assert!(!is_allowed_download_url("https://evil.example/Hovilden/x"));
        assert!(!is_allowed_download_url("file:///C:/Windows/System32/cmd.exe"));
        assert!(!is_allowed_download_url("not a url"));
    }

    #[test]
    fn validates_external_urls() {
        assert!(is_allowed_external_url("https://github.com/Hovilden/SuitHov"));
        assert!(is_allowed_external_url("https://linktr.ee/hovil"));
        assert!(is_allowed_external_url("mailto:hola@example.com"));
        assert!(!is_allowed_external_url("http://example.com"));
        assert!(!is_allowed_external_url("javascript:alert(1)"));
        assert!(!is_allowed_external_url("file:///C:/Windows/System32/cmd.exe"));
        assert!(!is_allowed_external_url("ms-settings:appsfeatures"));
    }

    #[test]
    fn builds_powershell_installer_commands() {
        let path = PathBuf::from(r"C:\Temp\O'Brien\App Setup.msi");
        let cmd = msi_powershell_command(&path);
        assert!(cmd.contains("msiexec.exe"));
        assert!(cmd.contains("O''Brien"));
        assert!(cmd.contains("/qn"));
        assert!(cmd.contains("/norestart"));
        assert!(cmd.contains("-Verb RunAs"));
        let cmd2 = msix_powershell_command(&path);
        assert!(cmd2.contains("Add-AppxPackage"));
        assert!(cmd2.contains("O''Brien"));
    }

    #[test]
    fn maps_install_modes() {
        assert_eq!(install_mode_for_kind("exe"), Some(InstallMode::Nsis));
        assert_eq!(install_mode_for_kind("msi"), Some(InstallMode::Msi));
        assert_eq!(install_mode_for_kind("msix"), Some(InstallMode::Msix));
        assert_eq!(install_mode_for_kind("portable_zip"), Some(InstallMode::PortableZip));
        assert_eq!(install_mode_for_kind("apk"), None);
    }

    #[test]
    fn extracts_zip_and_finds_portable_exe() {
        let root = std::env::temp_dir().join(format!("suithov-zip-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        let zip_path = root.join("test.zip");
        {
            let file = File::create(&zip_path).unwrap();
            let mut zip = zip::ZipWriter::new(file);
            let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
            zip.start_file("assets/readme.txt", opts).unwrap();
            zip.write_all(b"hola").unwrap();
            zip.start_file("uninstall.exe", opts).unwrap();
            zip.write_all(b"MZ fake").unwrap();
            zip.start_file("sub/DeskPH.exe", opts).unwrap();
            zip.write_all(b"MZ fake").unwrap();
            zip.finish().unwrap();
        }
        let dest = root.join("out");
        let total = extract_zip_secure(&zip_path, &dest).unwrap();
        assert!(total > 0);
        assert!(dest.join("assets/readme.txt").is_file());
        let exe = find_portable_exe(&dest, "deskph", "DeskPH").unwrap();
        assert_eq!(exe, dest.join("sub/DeskPH.exe"));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_zip_slip_entries() {
        let root = std::env::temp_dir().join(format!("suithov-zipslip-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        let zip_path = root.join("evil.zip");
        {
            let file = File::create(&zip_path).unwrap();
            let mut zip = zip::ZipWriter::new(file);
            let opts = zip::write::SimpleFileOptions::default();
            zip.start_file("../evil.txt", opts).unwrap();
            zip.write_all(b"evil").unwrap();
            zip.finish().unwrap();
        }
        let dest = root.join("out");
        let result = extract_zip_secure(&zip_path, &dest);
        assert!(result.is_err(), "debe rechazar rutas con ..");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn temp_dir_guard_deletes_contents() {
        let dir = std::env::temp_dir().join(format!("suithov-guard-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("installer.exe"), b"data").unwrap();
        {
            let _guard = TempDirGuard::new(dir.clone());
            assert!(dir.exists());
        }
        assert!(!dir.exists());
        fs::create_dir_all(&dir).unwrap();
        let mut guard = TempDirGuard::new(dir.clone());
        guard.disarm();
        drop(guard);
        assert!(dir.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn verifies_download_hash() {
        let good = "a".repeat(64);
        let bad = "b".repeat(64);
        assert!(verify_download(&good, Some(&good)).unwrap());
        assert!(verify_download(&bad, Some(&good)).is_err());
        assert!(!verify_download(&bad, None).unwrap());
    }

    #[test]
    fn cleans_temp_dirs_and_reports() {
        let dir = std::env::temp_dir().join(format!("suithov-clean-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("a")).unwrap();
        fs::write(dir.join("b.txt"), b"x").unwrap();
        assert_eq!(cleanup_dir_contents(&dir), 2);
        assert!(fs::read_dir(&dir).unwrap().next().is_none());
        let _ = fs::remove_dir_all(&dir);
    }

}
