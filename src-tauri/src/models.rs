use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const OWNER: &str = "Hovilden";
pub const LAUNCHER_ID: &str = "suithov";

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    pub owner: String,
    /// Segundos Unix de la última sincronización correcta con GitHub (0 = semilla).
    pub fetched_at: u64,
    /// Segundos Unix del último intento de comprobación (con o sin éxito).
    #[serde(default)]
    pub checked_at: u64,
    pub rate_remaining: Option<u32>,
    pub rate_reset: Option<u64>,
    /// "seed" | "cache" | "live"
    pub source: String,
    #[serde(default)]
    pub warnings: Vec<String>,
    #[serde(default)]
    pub apps: Vec<AppEntry>,
}

impl Catalog {
    pub fn empty_seed() -> Self {
        Self {
            owner: OWNER.to_string(),
            fetched_at: 0,
            checked_at: 0,
            rate_remaining: None,
            rate_reset: None,
            source: "seed".to_string(),
            warnings: Vec::new(),
            apps: Vec::new(),
        }
    }

    pub fn find_app(&self, app_id: &str) -> Option<&AppEntry> {
        self.apps.iter().find(|a| a.id == app_id)
    }

    pub fn find_asset(&self, app_id: &str, asset_id: u64) -> Option<(&AppEntry, &ReleaseInfo, &AssetInfo)> {
        let app = self.find_app(app_id)?;
        for release in &app.releases {
            if let Some(asset) = release.assets.iter().find(|a| a.id == asset_id) {
                return Some((app, release, asset));
            }
        }
        None
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppEntry {
    pub id: String,
    /// Nombre del repositorio principal (o del repo `-Releases` si es el único).
    pub name: String,
    pub display_name: String,
    pub repo: String,
    pub releases_repo: Option<String>,
    pub repo_url: String,
    pub description: String,
    pub category: String,
    pub language: Option<String>,
    pub stars: u32,
    pub topics: Vec<String>,
    pub license: Option<String>,
    pub homepage: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub pushed_at: String,
    pub default_branch: String,
    pub is_launcher: bool,
    pub archived: bool,
    pub is_release_repo: bool,
    pub icon_url: Option<String>,
    pub readme: String,
    pub readme_url: String,
    pub releases: Vec<ReleaseInfo>,
    pub platforms: Vec<String>,
}

impl AppEntry {
    pub fn latest(&self) -> Option<&ReleaseInfo> {
        self.releases.first()
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseInfo {
    pub tag: String,
    pub version: String,
    pub name: String,
    pub body: String,
    pub html_url: String,
    pub published_at: String,
    pub prerelease: bool,
    pub assets: Vec<AssetInfo>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AssetInfo {
    pub id: u64,
    pub name: String,
    pub size: u64,
    pub download_url: String,
    pub content_type: Option<String>,
    pub digest: Option<String>,
    /// "windows" | "android" | "linux" | "macos" | "other"
    pub platform: String,
    /// "exe" | "msi" | "msix" | "portable_zip" | "apk" | "appimage" | "deb" | "rpm"
    /// | "flatpak" | "archive" | "dmg" | "pkg" | "checksum" | "document" | "image" | "metadata" | "other"
    pub kind: String,
    pub installable: bool,
    pub preferred: bool,
    pub download_count: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InstalledApp {
    pub app_id: String,
    pub name: String,
    pub version: String,
    pub installed_at: u64,
    /// "launcher" | "detected" | "portable"
    pub source: String,
    pub asset_name: Option<String>,
    pub exe_path: Option<String>,
    pub install_dir: Option<String>,
    pub uninstall_string: Option<String>,
    pub portable: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub app_id: String,
    pub name: String,
    pub installed_version: String,
    pub latest_version: String,
    pub release_tag: String,
    pub published_at: String,
    pub notes_excerpt: String,
    pub asset_id: Option<u64>,
    pub portable: bool,
}

pub const DEFAULT_ACCENT: &str = "#e03a44";
pub const COLOR_PROFILES: [&str; 9] = [
    "original", "midnight", "amethyst", "rosewood", "ember", "forest", "abyss", "amber",
    "creeper",
];

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub start_with_windows: bool,
    pub start_minimized: bool,
    pub close_to_tray: bool,
    pub notify_updates: bool,
    pub notify_new_projects: bool,
    pub auto_check: bool,
    pub check_interval_hours: u32,
    /// "dark" | "light" | "system"
    pub theme: String,
    /// Perfil de color de las superficies (independiente del acento).
    pub color_profile: String,
    /// Color de acento en formato #rrggbb.
    pub accent: String,
    /// Brillo de las superficies, 60–140 (100 = original).
    pub ui_brightness: u32,
    /// Marco fino integrado con panel de contenido redondeado.
    pub rounded_frame: bool,
    /// Archivo de imagen de fondo dentro de la carpeta de datos (solo nombre).
    pub bg_image: String,
    pub bg_image_enabled: bool,
    /// Brillo de la imagen de fondo, 20–150.
    pub bg_image_brightness: u32,
    /// Transparencia de las tarjetas sobre la imagen, 0–85.
    pub bg_card_transparency: u32,
    /// Difuminado de la imagen de fondo, 0–24 px.
    pub bg_card_blur: u32,
    /// Gatito animado de donación.
    pub show_cat: bool,
    pub reduced_motion: bool,
    pub sidebar_collapsed: bool,
    /// "es" | "en" | "zh"
    pub locale: String,
    /// "original" o código de paquete de idioma (p. ej. "en", "zh")
    pub readme_lang: String,
    pub first_run_done: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            start_with_windows: false,
            start_minimized: false,
            close_to_tray: true,
            notify_updates: true,
            notify_new_projects: true,
            auto_check: true,
            check_interval_hours: 12,
            theme: "dark".to_string(),
            color_profile: "original".to_string(),
            accent: DEFAULT_ACCENT.to_string(),
            ui_brightness: 100,
            rounded_frame: true,
            bg_image: String::new(),
            bg_image_enabled: false,
            bg_image_brightness: 100,
            bg_card_transparency: 12,
            bg_card_blur: 8,
            show_cat: true,
            reduced_motion: false,
            sidebar_collapsed: false,
            locale: "es".to_string(),
            readme_lang: "original".to_string(),
            first_run_done: false,
        }
    }
}

/// Normaliza un color hexadecimal (#rgb o #rrggbb). Devuelve None si no es válido.
pub fn normalize_hex(value: &str) -> Option<String> {
    let raw = value.trim().trim_start_matches('#');
    let full = match raw.len() {
        3 => raw.chars().flat_map(|c| [c, c]).collect::<String>(),
        6 => raw.to_string(),
        _ => return None,
    };
    if full.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(format!("#{}", full.to_ascii_lowercase()))
    } else {
        None
    }
}

/// Deja solo un nombre de archivo seguro (sin rutas ni caracteres raros).
pub fn sanitize_bg_filename(name: &str) -> String {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed.len() > 64 {
        return String::new();
    }
    if !trimmed.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_')) {
        return String::new();
    }
    if trimmed.contains("..") {
        return String::new();
    }
    let ext_ok = ["png", "jpg", "jpeg", "webp", "gif", "bmp"]
        .iter()
        .any(|ext| trimmed.to_ascii_lowercase().ends_with(&format!(".{ext}")));
    if ext_ok {
        trimmed.to_string()
    } else {
        String::new()
    }
}

impl Settings {
    /// Valida y normaliza valores antes de guardarlos o usarlos.
    pub fn sanitized(mut self) -> Self {
        const INTERVALS: [u32; 5] = [1, 3, 6, 12, 24];
        if !INTERVALS.contains(&self.check_interval_hours) {
            self.check_interval_hours = 12;
        }
        if !matches!(self.theme.as_str(), "dark" | "light" | "system") {
            self.theme = "dark".to_string();
        }
        if !matches!(self.locale.as_str(), "es" | "en" | "zh") {
            self.locale = "es".to_string();
        }
        if self.readme_lang.trim().is_empty() {
            self.readme_lang = "original".to_string();
        }
        // Si el inicio con Windows ya está activo, el aviso «Deja SuitHov listo»
        // ya no tiene nada que pedir y no debe volver a mostrarse.
        if self.start_with_windows {
            self.first_run_done = true;
        }
        if !COLOR_PROFILES.contains(&self.color_profile.as_str()) {
            self.color_profile = "original".to_string();
        }
        self.accent = normalize_hex(&self.accent).unwrap_or_else(|| DEFAULT_ACCENT.to_string());
        self.ui_brightness = self.ui_brightness.clamp(60, 140);
        self.bg_image_brightness = self.bg_image_brightness.clamp(20, 150);
        self.bg_card_transparency = self.bg_card_transparency.min(85);
        self.bg_card_blur = self.bg_card_blur.min(24);
        self.bg_image = sanitize_bg_filename(&self.bg_image);
        if self.bg_image.is_empty() {
            self.bg_image_enabled = false;
        }
        self
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LangpackInfo {
    pub code: String,
    pub name: String,
    pub native_name: String,
    pub version: u32,
    pub builtin: bool,
    pub entry_count: usize,
    pub source_languages: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TranslationResult {
    pub app_id: String,
    pub markdown: String,
    pub source_lang: String,
    pub target_lang: String,
    pub translated: bool,
    pub reason: Option<String>,
    pub engine: String,
    pub terms_translated: usize,
    pub cached: bool,
    pub label: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub settings: Settings,
    pub catalog: Catalog,
    pub installed: Vec<InstalledApp>,
    pub updates: Vec<UpdateInfo>,
    pub langpacks: Vec<LangpackInfo>,
    pub autostart_enabled: bool,
    /// Imagen de fondo personalizada como data URL (no se guarda dentro de settings.json).
    #[serde(default)]
    pub background_image: Option<String>,
    /// Repositorios recién descubiertos que aún no se han anunciado en Inicio.
    #[serde(default)]
    pub pending_heroes: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bootstrap {
    pub app_version: String,
    pub os: String,
    /// Arquitectura del proceso (`x86_64`, `aarch64`, `x86`…) para elegir el instalador compatible.
    #[serde(default)]
    pub arch: String,
    pub data_dir: String,
    pub local_dir: String,
    pub temp_dir: String,
    pub autostart_supported: bool,
    pub snapshot: Snapshot,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RefreshResult {
    pub snapshot: Snapshot,
    pub ok: bool,
    pub message: Option<String>,
    pub rate_limited: bool,
    pub from_cache: bool,
    pub new_apps: Vec<String>,
    pub new_updates: Vec<UpdateInfo>,
    pub checked_at: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallOutcome {
    pub app_id: String,
    pub version: String,
    pub asset_name: String,
    pub checksum_verified: bool,
    pub portable: bool,
    pub exe_path: Option<String>,
    pub message: String,
    pub elapsed_ms: u64,
    /// La instalación usó el manifiesto `hovilden-update.json` del release.
    #[serde(default)]
    pub manifest_used: bool,
    /// La versión detectada tras instalar coincide con la esperada.
    #[serde(default)]
    pub version_verified: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub app_id: String,
    pub asset_id: u64,
    pub asset_name: String,
    pub stage: String,
    pub downloaded: u64,
    pub total: u64,
    pub percent: f64,
    pub speed_bps: f64,
    pub message: String,
    pub cancelable: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrResult {
    pub data_url: String,
    /// Contenido real del QR: página de descarga para APK o URL directa para el resto.
    pub url: String,
    pub asset_name: String,
    pub size: u64,
    pub version: String,
    /// Matriz de módulos del QR (filas de '1' oscuro / '0' claro, sin zona de silencio)
    /// para animar el propio código en la interfaz.
    #[serde(default)]
    pub modules: Vec<String>,
    #[serde(default)]
    pub module_count: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageInfo {
    pub data_dir: String,
    pub cache_bytes: u64,
    pub translations_entries: usize,
    pub staging_entries: usize,
    pub langpacks_dir: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionResult {
    pub message: String,
    pub removed: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedState {
    #[serde(default)]
    pub notified_updates: HashMap<String, String>,
    #[serde(default)]
    pub notified_projects: Vec<String>,
    #[serde(default)]
    pub installed: HashMap<String, InstalledApp>,
    /// Repositorios ya contabilizados (base inicial o ya anunciados en Inicio).
    #[serde(default)]
    pub hero_seen: Vec<String>,
    /// Repositorios nuevos pendientes de anunciar una única vez en Inicio.
    #[serde(default)]
    pub pending_heroes: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_old_json_keeps_new_defaults() {
        let parsed: Settings = serde_json::from_str(r#"{"theme":"light","locale":"en"}"#).unwrap();
        assert_eq!(parsed.theme, "light");
        assert_eq!(parsed.color_profile, "original");
        assert_eq!(parsed.accent, DEFAULT_ACCENT);
        assert_eq!(parsed.ui_brightness, 100);
        assert!(parsed.rounded_frame);
        assert!(parsed.show_cat);
        assert!(!parsed.bg_image_enabled);
        assert_eq!(parsed.bg_card_transparency, 12);
        assert_eq!(parsed.bg_card_blur, 8);
        // El sondeo por defecto es cada 12 h (menos consultas a la API pública).
        assert_eq!(parsed.check_interval_hours, 12);
        let invalid = Settings { check_interval_hours: 5, ..Settings::default() }.sanitized();
        assert_eq!(invalid.check_interval_hours, 12);
        // Con el inicio con Windows activo, el aviso de primer uso queda resuelto.
        let auto = Settings { start_with_windows: true, first_run_done: false, ..Settings::default() }.sanitized();
        assert!(auto.first_run_done);
        let manual = Settings { start_with_windows: false, first_run_done: false, ..Settings::default() }.sanitized();
        assert!(!manual.first_run_done);
    }

    #[test]
    fn settings_sanitized_clamps_and_validates() {
        let next = Settings {
            color_profile: "desconocido".into(),
            accent: "naranja".into(),
            ui_brightness: 999,
            rounded_frame: false,
            bg_image: "../evil.png".into(),
            bg_image_enabled: true,
            bg_image_brightness: 5,
            bg_card_transparency: 300,
            bg_card_blur: 99,
            show_cat: true,
            ..Settings::default()
        }
        .sanitized();
        assert_eq!(next.color_profile, "original");
        assert_eq!(next.accent, DEFAULT_ACCENT);
        assert_eq!(next.ui_brightness, 140);
        assert!(!next.rounded_frame);
        assert_eq!(next.bg_image, "");
        assert!(!next.bg_image_enabled);
        assert_eq!(next.bg_image_brightness, 20);
        assert_eq!(next.bg_card_transparency, 85);
        assert_eq!(next.bg_card_blur, 24);

        let ok = Settings {
            color_profile: "abyss".into(),
            accent: "#ABC".into(),
            ui_brightness: 30,
            bg_image: "background.png".into(),
            bg_image_enabled: true,
            bg_image_brightness: 150,
            bg_card_transparency: 0,
            bg_card_blur: 0,
            ..Settings::default()
        }
        .sanitized();
        assert_eq!(ok.color_profile, "abyss");
        assert_eq!(ok.accent, "#aabbcc");
        assert_eq!(ok.ui_brightness, 60);
        assert_eq!(ok.bg_image, "background.png");
        assert!(ok.bg_image_enabled);
        assert_eq!(ok.bg_image_brightness, 150);
    }

    #[test]
    fn hex_and_background_filename_validation() {
        assert_eq!(normalize_hex("#FFAA22").as_deref(), Some("#ffaa22"));
        assert_eq!(normalize_hex("abc").as_deref(), Some("#aabbcc"));
        assert_eq!(normalize_hex("#12345"), None);
        assert_eq!(normalize_hex("red"), None);
        assert_eq!(sanitize_bg_filename("background.webp"), "background.webp");
        assert_eq!(sanitize_bg_filename("mi foto.png"), "");
        assert_eq!(sanitize_bg_filename("../fondo.png"), "");
        assert_eq!(sanitize_bg_filename("fondo.exe"), "");
        assert_eq!(sanitize_bg_filename("fondo.SVG"), "");
    }
}
