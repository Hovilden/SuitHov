//! Lógica pura del catálogo: clasificación de activos, versiones, semántica de
//! repositorios y utilidades de texto. Sin red ni sistema operativo para poder
//! probarla exhaustivamente.

use crate::models::{AssetInfo, OWNER};
use regex::Regex;
use std::sync::LazyLock;

/// Devuelve la base si el nombre termina en `-Releases` (sin distinguir mayúsculas).
pub fn strip_releases_suffix(name: &str) -> Option<&str> {
    let lower = name.to_ascii_lowercase();
    let suffix = "-releases";
    if lower.ends_with(suffix) && name.len() > suffix.len() {
        Some(&name[..name.len() - suffix.len()])
    } else {
        None
    }
}

/// Identificador estable de una app a partir del nombre de su repositorio.
pub fn app_id_from_repo(repo_name: &str) -> String {
    let base = strip_releases_suffix(repo_name).unwrap_or(repo_name);
    base.trim().to_lowercase()
}

pub fn is_launcher_repo(repo_name: &str) -> bool {
    let base = strip_releases_suffix(repo_name).unwrap_or(repo_name);
    base.eq_ignore_ascii_case("suithov")
}

pub fn normalize_version(tag: &str, name: &str) -> String {
    static VER_RE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)(\d+(?:\.\d+){0,3}(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?)").unwrap()
    });
    for candidate in [tag, name] {
        if let Some(caps) = VER_RE.captures(candidate) {
            let v = caps.get(1).map(|m| m.as_str()).unwrap_or("").trim_matches('.');
            if !v.is_empty() {
                return v.to_string();
            }
        }
    }
    tag.trim().trim_start_matches(['v', 'V']).to_string()
}

fn parse_version_parts(version: &str) -> (Vec<u64>, Vec<String>) {
    let cleaned = version.trim().trim_start_matches(['v', 'V']);
    let without_build = cleaned.split('+').next().unwrap_or(cleaned);
    let (core, pre) = match without_build.split_once('-') {
        Some((c, p)) => (c, Some(p)),
        None => (without_build, None),
    };
    let nums = core
        .split('.')
        .map(|part| {
            let digits: String = part.chars().take_while(|c| c.is_ascii_digit()).collect();
            digits.parse::<u64>().unwrap_or(0)
        })
        .collect::<Vec<_>>();
    let pre = pre
        .map(|p| p.split('.').map(|s| s.to_ascii_lowercase()).collect())
        .unwrap_or_default();
    (nums, pre)
}

/// Compara dos versiones de forma tolerante (1.2 == 1.2.0, preestrenos menores).
pub fn compare_versions(a: &str, b: &str) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    let (mut an, ap) = parse_version_parts(a);
    let (mut bn, bp) = parse_version_parts(b);
    let len = an.len().max(bn.len());
    an.resize(len, 0);
    bn.resize(len, 0);
    match an.cmp(&bn) {
        Ordering::Equal => {}
        other => return other,
    }
    match (ap.is_empty(), bp.is_empty()) {
        (true, true) => Ordering::Equal,
        (true, false) => Ordering::Greater,
        (false, true) => Ordering::Less,
        (false, false) => {
            for i in 0..ap.len().max(bp.len()) {
                match (ap.get(i), bp.get(i)) {
                    (Some(x), Some(y)) => {
                        if x == y {
                            continue;
                        }
                        let xn = x.parse::<u64>();
                        let yn = y.parse::<u64>();
                        let ord = match (xn, yn) {
                            (Ok(xv), Ok(yv)) => xv.cmp(&yv),
                            (Ok(_), Err(_)) => Ordering::Less,
                            (Err(_), Ok(_)) => Ordering::Greater,
                            (Err(_), Err(_)) => x.cmp(y),
                        };
                        if ord != Ordering::Equal {
                            return ord;
                        }
                    }
                    (Some(_), None) => return Ordering::Greater,
                    (None, Some(_)) => return Ordering::Less,
                    (None, None) => break,
                }
            }
            Ordering::Equal
        }
    }
}

pub fn version_gt(a: &str, b: &str) -> bool {
    compare_versions(a, b) == std::cmp::Ordering::Greater
}

/// Clasifica un activo de release por plataforma y tipo.
/// Devuelve `(platform, kind, installable_en_windows)`.
pub fn classify_asset(name: &str) -> (&'static str, &'static str, bool) {
    let lower = name.to_ascii_lowercase();
    let ext = lower.rsplit('.').next().unwrap_or("");

    // Archivos auxiliares
    if lower.starts_with("sha256sums")
        || lower.contains("sha256sum")
        || lower.contains("checksums")
        || ext == "sha256"
        || ext == "sig"
        || ext == "asc"
    {
        return ("other", "checksum", false);
    }
    if matches!(ext, "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg" | "ico" | "bmp") {
        return ("other", "image", false);
    }
    if matches!(ext, "md" | "txt" | "pdf") || lower.starts_with("license") || lower.starts_with("leeme") {
        return ("other", "document", false);
    }
    if matches!(ext, "json" | "yml" | "yaml" | "toml" | "blockmap") || lower.ends_with(".tar.gz.sig") {
        return ("other", "metadata", false);
    }

    // Android
    if ext == "apk" || lower.ends_with(".apk") {
        return ("android", "apk", false);
    }
    if ext == "aab" {
        return ("android", "other", false);
    }

    // Windows
    if ext == "exe" {
        if lower.contains("portable") && !lower.contains("setup") && !lower.contains("install") {
            return ("windows", "other", false);
        }
        return ("windows", "exe", true);
    }
    if ext == "msi" {
        return ("windows", "msi", true);
    }
    if ext == "msix" || ext == "appx" || lower.ends_with(".msixbundle") {
        return ("windows", "msix", true);
    }

    // Linux / macOS específicos
    if ext == "appimage" {
        return ("linux", "appimage", false);
    }
    if ext == "deb" {
        return ("linux", "deb", false);
    }
    if ext == "rpm" {
        return ("linux", "rpm", false);
    }
    if ext == "flatpak" {
        return ("linux", "flatpak", false);
    }
    if ext == "dmg" {
        return ("macos", "dmg", false);
    }
    if ext == "pkg" && !lower.contains("linux") {
        return ("macos", "pkg", false);
    }

    let has_linux = lower.contains("linux") || lower.contains("ubuntu") || lower.contains("fedora")
        || lower.contains("debian") || lower.contains("arch") || lower.contains("appimage");
    let has_mac = lower.contains("macos") || lower.contains("darwin") || lower.contains("osx")
        || lower.contains("mac-") || lower.contains("apple");
    let has_win = lower.contains("windows") || lower.contains("win64") || lower.contains("win32")
        || lower.contains("win-") || lower.contains("x64-setup") || lower.contains("portable");

    if ext == "zip" {
        if has_linux && !has_win {
            return ("linux", "archive", false);
        }
        if has_mac && !has_win {
            return ("macos", "archive", false);
        }
        return ("windows", "portable_zip", true);
    }
    if lower.ends_with(".tar.gz") || lower.ends_with(".tgz") || lower.ends_with(".tar.xz")
        || lower.ends_with(".tar.zst") || lower.ends_with(".tar.bz2")
    {
        if has_mac && !has_linux {
            return ("macos", "archive", false);
        }
        return ("linux", "archive", false);
    }
    if ext == "pkg" {
        return ("linux", "other", false);
    }
    ("other", "other", false)
}

pub fn platform_order(platform: &str) -> u8 {
    match platform {
        "windows" => 0,
        "android" => 1,
        "linux" => 2,
        "macos" => 3,
        _ => 4,
    }
}

pub fn kind_order(platform: &str, kind: &str) -> u8 {
    match (platform, kind) {
        ("windows", "exe") => 0,
        ("windows", "msi") => 1,
        ("windows", "msix") => 2,
        ("windows", "portable_zip") => 3,
        ("android", "apk") => 0,
        ("linux", "appimage") => 0,
        ("linux", "deb") => 1,
        ("linux", "rpm") => 2,
        ("linux", "flatpak") => 3,
        ("linux", "archive") => 4,
        ("macos", "dmg") => 0,
        ("macos", "pkg") => 1,
        ("macos", "archive") => 2,
        (_, "checksum") => 10,
        (_, "image") => 11,
        (_, "document") => 12,
        (_, "metadata") => 13,
        _ => 8,
    }
}

/// Arquitectura normalizada del sistema anfitrión ("x64", "arm64", "x86"…).
pub fn host_arch() -> &'static str {
    match std::env::consts::ARCH {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        "x86" => "x86",
        other => other,
    }
}

/// Arquitectura que declara el nombre de un activo de Windows. Si el nombre
/// no la indica se considera `neutral` (compatible con cualquier Windows).
pub fn asset_arch(name: &str) -> &'static str {
    let lower = name.to_ascii_lowercase();
    let tokens: Vec<&str> = lower
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|t| !t.is_empty())
        .collect();
    let has = |candidates: &[&str]| tokens.iter().any(|t| candidates.contains(t));
    if lower.contains("arm64") || lower.contains("aarch64") {
        return "arm64";
    }
    if lower.contains("x86_64") || lower.contains("amd64") || has(&["x64", "win64", "64bit"]) {
        return "x64";
    }
    if lower.contains("arm32") || lower.contains("armv7") || has(&["arm", "arm32", "armv7", "armhf"]) {
        return "arm32";
    }
    if has(&["x86", "ia32", "i386", "i686", "win32", "32bit"]) {
        return "x86";
    }
    "neutral"
}

/// Compatibilidad de arquitectura (0 = incompatible con el sistema).
/// La arquitectura propia y los activos `neutral` (sin arquitectura en el
/// nombre) son los más compatibles; la emulación (x86 en x64, x64/x86 en
/// ARM64) queda por detrás.
pub fn arch_score(asset_arch: &str, host_arch: &str) -> i32 {
    match host_arch {
        "x64" => match asset_arch {
            "x64" => 30,
            "neutral" => 28,
            "x86" => 12,
            _ => 0,
        },
        "arm64" => match asset_arch {
            "arm64" => 30,
            "neutral" => 28,
            "x64" | "x86" => 12,
            _ => 0,
        },
        "x86" => match asset_arch {
            "x86" => 30,
            "neutral" => 28,
            _ => 0,
        },
        other => match asset_arch {
            a if a == other => 30,
            "neutral" => 28,
            _ => 0,
        },
    }
}

/// Preferencia de tipo de instalador: NSIS `.exe` (por usuario, silencioso)
/// por delante de MSI, MSIX y ZIP portable.
pub fn installer_kind_score(kind: &str) -> i32 {
    match kind {
        "exe" => 10,
        "msi" => 7,
        "msix" => 5,
        "portable_zip" => 3,
        _ => 0,
    }
}

/// Puntuación de un instalador de Windows para la arquitectura indicada.
/// Devuelve 0 si es incompatible con el sistema.
pub fn windows_asset_score(asset: &AssetInfo, host_arch: &str) -> i32 {
    let arch = arch_score(asset_arch(&asset.name), host_arch);
    if arch <= 0 {
        return 0;
    }
    arch + installer_kind_score(&asset.kind) + if asset.preferred { 1 } else { 0 }
}

/// Elige el instalador de Windows más compatible con el sistema: primero la
/// arquitectura (x64/ARM64/x86 o neutral), después el tipo (NSIS > MSI > MSIX
/// > portable). Devuelve `None` si no hay ningún instalador compatible.
pub fn pick_windows_asset<'a>(assets: &'a [AssetInfo], host_arch: &str) -> Option<&'a AssetInfo> {
    let mut best: Option<(i32, &AssetInfo)> = None;
    for asset in assets.iter().filter(|a| a.platform == "windows" && a.installable) {
        let score = windows_asset_score(asset, host_arch);
        if score <= 0 {
            continue;
        }
        if best.map(|(s, _)| score > s).unwrap_or(true) {
            best = Some((score, asset));
        }
    }
    best.map(|(_, asset)| asset)
}

/// Ordena los activos y marca los preferidos (mejor instalador de Windows
/// compatible con este equipo y mejor APK).
pub fn sort_and_mark_assets(assets: &mut [AssetInfo]) {
    assets.sort_by(|a, b| {
        (
            platform_order(&a.platform),
            kind_order(&a.platform, &a.kind),
            a.name.to_ascii_lowercase(),
        )
            .cmp(&(
                platform_order(&b.platform),
                kind_order(&b.platform, &b.kind),
                b.name.to_ascii_lowercase(),
            ))
    });
    for a in assets.iter_mut() {
        a.preferred = false;
    }
    let best_win_id = pick_windows_asset(assets, host_arch()).map(|a| a.id);
    let mut apk_marked = false;
    for a in assets.iter_mut() {
        if a.platform == "windows" && a.installable && Some(a.id) == best_win_id {
            a.preferred = true;
        }
        if a.platform == "android" && a.kind == "apk" && !apk_marked {
            a.preferred = true;
            apk_marked = true;
        }
    }
}

/// Plataformas presentes en los activos (sin contar archivos auxiliares).
pub fn platforms_from_assets(assets: &[AssetInfo]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for p in ["windows", "android", "linux", "macos"] {
        if assets.iter().any(|a| a.platform == p && a.kind != "other" && a.kind != "metadata") {
            out.push(p.to_string());
        }
    }
    if out.is_empty() {
        // Un activo `other` (p. ej. aab) no convierte la app en instalable.
    }
    out
}

/// Busca el SHA-256 de `filename` dentro de un archivo `SHA256SUMS.txt`.
pub fn parse_sha256sums(text: &str, filename: &str) -> Option<String> {
    let wanted = filename.trim().trim_start_matches("./").to_ascii_lowercase();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let mut parts = line.split_whitespace();
        let Some(hash) = parts.next() else { continue };
        if hash.len() != 64 || !hash.chars().all(|c| c.is_ascii_hexdigit()) {
            continue;
        }
        let rest = line[hash.len()..].trim();
        let name = rest.trim_start_matches(['*', ' ']).trim_start_matches("./");
        if name.to_ascii_lowercase() == wanted {
            return Some(hash.to_ascii_lowercase());
        }
    }
    None
}

/// Extrae el hash `sha256:...` del campo `digest` de la API de GitHub.
pub fn digest_sha256(digest: &str) -> Option<String> {
    let d = digest.trim();
    let hex = d.strip_prefix("sha256:")?;
    if hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(hex.to_ascii_lowercase())
    } else {
        None
    }
}

pub fn safe_filename(name: &str) -> String {
    let mut out = String::new();
    for ch in name.chars() {
        if ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | '_' | '+') {
            out.push(ch);
        } else {
            out.push('_');
        }
    }
    let trimmed = out.trim_matches('.').to_string();
    let mut result = if trimmed.is_empty() { "archivo".to_string() } else { trimmed };
    if result.len() > 140 {
        result.truncate(140);
    }
    result
}

pub fn category_for(id: &str, repo_name: &str, description: &str, topics: &[String]) -> String {
    let mut text = format!("{} {} {}", id, repo_name, description).to_ascii_lowercase();
    for t in topics {
        text.push(' ');
        text.push_str(&t.to_ascii_lowercase());
    }
    let known = match id {
        "mohov" => Some("multimedia"),
        "audioh" => Some("audio"),
        "crimson.hov" => Some("streaming"),
        "accessh" | "deskph" | "suithov" => Some("utilities"),
        _ => None,
    };
    if let Some(cat) = known {
        return cat.to_string();
    }
    let rules: &[(&str, &[&str])] = &[
        ("multimedia", &["reproductor", "multimedia", "video", "película", "pelicula", "películas", "player", "media", "cine", "música", "musica"]),
        ("streaming", &["stream", "streamer", "twitch", "kick", "obs", "overlay", "chat", "directo"]),
        ("audio", &["audio", "sonido", "micrófono", "microfono", "music", "música", "musica"]),
        ("games", &["juego", "game", "minecraft", "mod", "dragons"]),
        ("development", &["api", "sdk", "librería", "libreria", "framework", "developer", "desarrollo", "cli"]),
        ("utilities", &["lanzador", "launcher", "utilidad", "herramienta", "panel", "productividad", "monitor", "sismos"]),
    ];
    for (cat, keys) in rules {
        if keys.iter().any(|k| text.contains(k)) {
            return (*cat).to_string();
        }
    }
    "other".to_string()
}

pub fn curated_description(id: &str) -> Option<&'static str> {
    match id {
        "mohov" => Some("Tu biblioteca multimedia local convertida en un cine privado. Sin cuentas, sin servidores y con mejora gráfica en tiempo real."),
        "crimson.hov" => Some("Centro de control local para streamers de Twitch y Kick: chat, alertas, overlays, escenas, bot y OBS en una sola aplicación."),
        "accessh" => Some("Lanzador de aplicaciones moderno y ligero para Windows. Organiza todo lo que tienes instalado y lo abre en un clic."),
        "audioh" => Some("El audio de tu PC en tu teléfono. Emisor para Windows y Linux con receptor Android por red local."),
        "deskph" => Some("Convierte un Android antiguo en un panel táctil para tu PC mediante USB: escritorio Rust + Tauri y app Android nativa."),
        "suithov" => Some("El lanzador de aplicaciones de Hovilden. Descubre, instala, actualiza y explora todos mis proyectos desde un solo lugar."),
        _ => None,
    }
}

pub fn clean_github_description(name: &str, raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let prefix = format!("{}:", name);
    if trimmed.to_ascii_lowercase().starts_with(&prefix.to_ascii_lowercase()) {
        return trimmed[prefix.len()..].trim().to_string();
    }
    trimmed.to_string()
}

pub fn icon_url_for(id: &str) -> Option<String> {
    match id {
        "mohov" => Some(format!("https://raw.githubusercontent.com/{OWNER}/MoHov/HEAD/src-tauri/icons/128x128@2x.png")),
        "accessh" => Some(format!("https://raw.githubusercontent.com/{OWNER}/AccessH/HEAD/src-tauri/icons/128x128@2x.png")),
        "audioh" => Some(format!("https://raw.githubusercontent.com/{OWNER}/AudioH/HEAD/desktop-tauri/src-tauri/icons/128x128@2x.png")),
        "deskph" => Some(format!("https://raw.githubusercontent.com/{OWNER}/DeskPH/HEAD/desktop/src-tauri/icons/128x128@2x.png")),
        "crimson.hov" => Some(format!("https://raw.githubusercontent.com/{OWNER}/SuitHov/HEAD/catalog/icons/crimson-hov.png")),
        "suithov" => Some(format!("https://raw.githubusercontent.com/{OWNER}/SuitHov/HEAD/src-tauri/icons/128x128@2x.png")),
        _ => None,
    }
}

/// Texto plano corto a partir de Markdown (para vista previa de notas de versión).
pub fn excerpt_markdown(md: &str, max_chars: usize) -> String {
    let mut out = String::new();
    let mut in_fence = false;
    for line in md.lines() {
        let t = line.trim();
        if t.starts_with("```") || t.starts_with("~~~") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence || t.is_empty() || t.starts_with("<!--") {
            continue;
        }
        let mut clean = String::new();
        for c in t.chars() {
            match c {
                '*' | '_' | '`' | '#' | '>' | '[' | ']' => {}
                _ => clean.push(c),
            }
        }
        // Conserva el texto del enlace y descarta las URLs entre paréntesis.
        let clean = clean
            .replace("](", " ")
            .replace(")(", " ")
            .trim()
            .to_string();
        if clean.is_empty() {
            continue;
        }
        if !out.is_empty() {
            out.push(' ');
        }
        out.push_str(&clean);
        if out.chars().count() > max_chars + 40 {
            break;
        }
    }
    // Elimina URLs sueltas de imágenes/enlaces Markdown de forma sencilla.
    static URL_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"https?://\S+\)?").unwrap());
    let cleaned = URL_RE.replace_all(&out, "");
    let cleaned = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    if cleaned.chars().count() > max_chars {
        let mut s: String = cleaned.chars().take(max_chars).collect();
        s.push('…');
        s
    } else {
        cleaned
    }
}

pub fn validate_owner_repo(value: &str) -> bool {
    let mut parts = value.split('/');
    let (Some(owner), Some(repo), None) = (parts.next(), parts.next(), parts.next()) else {
        return false;
    };
    if !owner.eq_ignore_ascii_case(OWNER) {
        return false;
    }
    !repo.is_empty()
        && repo.len() <= 100
        && repo
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cmp::Ordering;

    fn asset(id: u64, name: &str) -> AssetInfo {
        let (platform, kind, installable) = classify_asset(name);
        AssetInfo {
            id,
            name: name.to_string(),
            size: 10,
            download_url: format!("https://github.com/Hovilden/X/releases/download/v1/{name}"),
            content_type: None,
            digest: None,
            platform: platform.to_string(),
            kind: kind.to_string(),
            installable,
            preferred: false,
            download_count: 0,
        }
    }

    #[test]
    fn asset_arch_detects_real_names() {
        assert_eq!(asset_arch("MoHov_1.1.8_x64-setup.exe"), "x64");
        assert_eq!(asset_arch("Crimson.Hov_0.99.2_x64_en-US.msi"), "x64");
        assert_eq!(asset_arch("AudioH-x86_64.AppImage"), "x64");
        assert_eq!(asset_arch("App_2.0.0_arm64-setup.exe"), "arm64");
        assert_eq!(asset_arch("App_2.0.0_aarch64.msi"), "arm64");
        assert_eq!(asset_arch("App_2.0.0_armv7.exe"), "arm32");
        assert_eq!(asset_arch("App_2.0.0_win32.exe"), "x86");
        assert_eq!(asset_arch("App_2.0.0_x86-setup.exe"), "x86");
        assert_eq!(asset_arch("AudioH-setup.exe"), "neutral");
        assert_eq!(asset_arch("DeskPH-v1.0.0-windows.zip"), "neutral");
    }

    #[test]
    fn picks_most_compatible_windows_installer_per_architecture() {
        let mut assets = vec![
            asset(1, "App_2.0.0_arm64-setup.exe"),
            asset(2, "App_2.0.0_x64-setup.exe"),
            asset(3, "App_2.0.0_x64_en-US.msi"),
            asset(4, "App_2.0.0_portable.zip"),
        ];
        sort_and_mark_assets(&mut assets);
        assert_eq!(pick_windows_asset(&assets, "x64").map(|a| a.id), Some(2));
        assert_eq!(pick_windows_asset(&assets, "arm64").map(|a| a.id), Some(1));
        // En x86 el x64 no es compatible; gana el ZIP neutral.
        assert_eq!(pick_windows_asset(&assets, "x86").map(|a| a.id), Some(4));
        // La marca preferred del catálogo coincide con la arquitectura del host.
        let preferred_id = assets.iter().find(|a| a.preferred).map(|a| a.id);
        let expected_id = pick_windows_asset(&assets, host_arch()).map(|a| a.id);
        assert_eq!(preferred_id, expected_id);

        // Si el x64 es MSI y el ARM64 es EXE, en x64 gana el MSI compatible.
        let mixed = vec![
            asset(10, "App_2.0.0_arm64-setup.exe"),
            asset(11, "App_2.0.0_x64_en-US.msi"),
        ];
        assert_eq!(pick_windows_asset(&mixed, "x64").map(|a| a.id), Some(11));
        // Si solo hay instaladores incompatibles no se elige ninguno.
        let arm_only = vec![asset(20, "App_2.0.0_arm64-setup.exe")];
        assert!(pick_windows_asset(&arm_only, "x64").is_none());
        // El .exe neutral (AudioH-setup.exe) es compatible con x64 y arm64.
        let neutral = vec![
            asset(30, "AudioH-setup.exe"),
            asset(31, "AudioH-windows-x64.zip"),
        ];
        assert_eq!(pick_windows_asset(&neutral, "x64").map(|a| a.id), Some(30));
        assert_eq!(pick_windows_asset(&neutral, "arm64").map(|a| a.id), Some(30));
    }

    #[test]
    fn strips_releases_suffix_only_at_end() {
        assert_eq!(strip_releases_suffix("Crimson.Hov-Releases"), Some("Crimson.Hov"));
        assert_eq!(strip_releases_suffix("my-releases"), Some("my"));
        assert_eq!(strip_releases_suffix("Releases"), None);
        assert_eq!(strip_releases_suffix("-Releases"), None);
        assert_eq!(app_id_from_repo("Crimson.Hov-Releases"), "crimson.hov");
        assert!(is_launcher_repo("SuitHov"));
        assert!(is_launcher_repo("SuitHov-Releases"));
        assert!(!is_launcher_repo("Other"));
    }

    #[test]
    fn classifies_real_hovilden_assets() {
        let cases = [
            ("MoHov_1.1.8_x64-setup.exe", "windows", "exe", true),
            ("MoHov-android.apk", "android", "apk", false),
            ("AccessH_0.15.0_x64_en-US.msi", "windows", "msi", true),
            ("AccessH_0.15.0_portable.zip", "windows", "portable_zip", true),
            ("AudioH-x86_64.AppImage", "linux", "appimage", false),
            ("AudioH-linux-x64.tar.gz", "linux", "archive", false),
            ("AudioH-windows-x64.zip", "windows", "portable_zip", true),
            ("Crimson.Hov_0.99.2_x64-setup.exe", "windows", "exe", true),
            ("DeskPH-v1.0.0-windows.zip", "windows", "portable_zip", true),
            ("DeskPH-android-v1.0.0.apk", "android", "apk", false),
            ("App-mac.dmg", "macos", "dmg", false),
            ("App-macos.zip", "macos", "archive", false),
            ("App-linux.zip", "linux", "archive", false),
            ("SHA256SUMS.txt", "other", "checksum", false),
            ("AudioH-icon.png", "other", "image", false),
            ("LEEME.txt", "other", "document", false),
            ("latest.json", "other", "metadata", false),
            ("something.exe", "windows", "exe", true),
            ("tool-portable.exe", "windows", "other", false),
        ];
        for (name, platform, kind, installable) in cases {
            let got = classify_asset(name);
            assert_eq!(got, (platform, kind, installable), "asset {name}");
        }
    }

    #[test]
    fn sorts_and_marks_preferred_assets() {
        let mut assets = vec![
            asset(1, "App_1.0_x64_en-US.msi"),
            asset(2, "App_1.0_portable.zip"),
            asset(3, "App-android.apk"),
            asset(4, "App_1.0_x64-setup.exe"),
            asset(5, "SHA256SUMS.txt"),
        ];
        sort_and_mark_assets(&mut assets);
        assert_eq!(assets[0].name, "App_1.0_x64-setup.exe");
        assert!(assets[0].preferred);
        assert!(!assets[1].preferred);
        assert_eq!(assets[1].name, "App_1.0_x64_en-US.msi");
        assert!(assets.iter().any(|a| a.kind == "apk" && a.preferred));
        assert_eq!(platforms_from_assets(&assets), vec!["windows", "android"]);
    }

    #[test]
    fn parses_versions_and_compares() {
        assert_eq!(normalize_version("v1.1.8", "MoHov v1.1.8"), "1.1.8");
        assert_eq!(normalize_version("AccessH v0.15.0", ""), "0.15.0");
        assert_eq!(normalize_version("release-2.3.4-beta.1", ""), "2.3.4-beta.1");
        assert_eq!(normalize_version("nightly", "build 7"), "7");
        assert!(version_gt("1.1.8", "1.1.7"));
        assert!(version_gt("0.100.0", "0.99.2"));
        assert!(!version_gt("0.9.10", "0.99.2"));
        assert!(version_gt("1.0.0", "1.0.0-rc.1"));
        assert!(!version_gt("1.0.0-rc.1", "1.0.0"));
        assert!(version_gt("1.0.0-rc.2", "1.0.0-rc.1"));
        assert_eq!(compare_versions("1.2", "1.2.0"), Ordering::Equal);
        assert_eq!(compare_versions("v2.0", "2.0.0"), Ordering::Equal);
        assert!(!version_gt("1.1.8", "1.1.8"));
    }

    #[test]
    fn parses_sha256sums_in_both_formats() {
        let sums = "66f865cd719579665ff8eac480e5716ab3ed2a1796df7ae75905da33076ee466  MoHov_1.1.8_x64-setup.exe\r\n5713C789B1241DEFCC82C0346C07BF609F69683FFF9EA6F790DFC5B902B6C20E *MoHov-android.apk\n";
        assert_eq!(
            parse_sha256sums(sums, "MoHov_1.1.8_x64-setup.exe").as_deref(),
            Some("66f865cd719579665ff8eac480e5716ab3ed2a1796df7ae75905da33076ee466")
        );
        assert_eq!(
            parse_sha256sums(sums, "MoHov-android.apk").as_deref(),
            Some("5713c789b1241defcc82c0346c07bf609f69683fff9ea6f790dfc5b902b6c20e")
        );
        assert_eq!(parse_sha256sums(sums, "missing.exe"), None);
        assert_eq!(parse_sha256sums("not a checksum file", "x"), None);
        assert_eq!(
            digest_sha256("sha256:5713c789b1241defcc82c0346c07bf609f69683fff9ea6f790dfc5b902b6c20e").as_deref(),
            Some("5713c789b1241defcc82c0346c07bf609f69683fff9ea6f790dfc5b902b6c20e")
        );
        assert_eq!(digest_sha256("md5:abc"), None);
    }

    #[test]
    fn sanitizes_filenames() {
        assert_eq!(safe_filename("../../evil.exe"), "_.._evil.exe");
        assert_eq!(safe_filename("MoHov 1.0 (x64).exe"), "MoHov_1.0__x64_.exe");
        assert_eq!(safe_filename("..."), "archivo");
        assert_eq!(safe_filename(""), "archivo");
    }

    #[test]
    fn builds_excerpts_and_categories() {
        let md = "# Novedades\n\n- **Nueva** función `x`\n- Corrige [error](https://example.com/bug)\n\n```js\nnoise()\n```\n";
        let excerpt = excerpt_markdown(md, 200);
        assert!(excerpt.contains("Nueva"));
        assert!(excerpt.contains("función"));
        assert!(!excerpt.contains("noise"));
        assert!(excerpt.chars().count() <= 201);
        assert_eq!(category_for("deskph", "DeskPH", "", &[]), "utilities");
        assert_eq!(category_for("mohov", "MoHov", "", &[]), "multimedia");
        assert_eq!(category_for("nuevo", "SismosMX", "Monitor de sismos en México", &[]), "utilities");
        assert_eq!(category_for("juego", "BookOfDragons", "Mod de Minecraft", &[]), "games");
    }

    #[test]
    fn validates_repos_and_cleans_descriptions() {
        assert!(validate_owner_repo("Hovilden/MoHov"));
        assert!(validate_owner_repo("hovilden/Crimson.Hov-Releases"));
        assert!(!validate_owner_repo("Other/MoHov"));
        assert!(!validate_owner_repo("Hovilden/"));
        assert!(!validate_owner_repo("Hovilden/a/b"));
        assert!(!validate_owner_repo("Hovilden/bad repo"));
        assert_eq!(clean_github_description("MoHov", "MoHov: biblioteca local"), "biblioteca local");
        assert_eq!(clean_github_description("MoHov", "Otra cosa"), "Otra cosa");
        assert!(curated_description("mohov").is_some());
        assert_eq!(curated_description("nuevo"), None);
        assert!(icon_url_for("mohov").unwrap().ends_with("128x128@2x.png"));
        assert!(icon_url_for("nuevo").is_none());
    }
}
