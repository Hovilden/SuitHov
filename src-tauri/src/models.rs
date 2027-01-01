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

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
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
            check_interval_hours: 6,
            theme: "dark".to_string(),
            reduced_motion: false,
            sidebar_collapsed: false,
            locale: "es".to_string(),
            readme_lang: "original".to_string(),
            first_run_done: false,
        }
    }
}

impl Settings {
    /// Valida y normaliza valores antes de guardarlos o usarlos.
    pub fn sanitized(mut self) -> Self {
        const INTERVALS: [u32; 5] = [1, 3, 6, 12, 24];
        if !INTERVALS.contains(&self.check_interval_hours) {
            self.check_interval_hours = 6;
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
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bootstrap {
    pub app_version: String,
    pub os: String,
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
    pub url: String,
    pub asset_name: String,
    pub size: u64,
    pub version: String,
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
}
