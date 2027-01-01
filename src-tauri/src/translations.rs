//! Motor de traducción automática 100 % offline para READMEs Markdown.
//!
//! Usa paquetes de idioma JSON (glosario de frases + palabras) y un tokenizador
//! consciente de Markdown que protege bloques de código, código en línea, URLs,
//! enlaces, imágenes, entidades y etiquetas HTML. No realiza ninguna petición
//! de red: todo el conocimiento vive en los paquetes incluidos o en los que el
//! usuario agregue a su carpeta `langpacks`.

use crate::models::LangpackInfo;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

pub const ENGINE_NAME: &str = "offline-glossary-v1";

const BUILTIN_PACKS: &[(&str, &str)] = &[
    ("es", include_str!("../langpacks/es.json")),
    ("en", include_str!("../langpacks/en.json")),
    ("zh", include_str!("../langpacks/zh.json")),
];

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct RawLangpack {
    pub code: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub native_name: String,
    #[serde(default = "default_pack_version")]
    pub version: u32,
    #[serde(default)]
    pub source_languages: HashMap<String, RawGlossary>,
}

fn default_pack_version() -> u32 {
    1
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub struct RawGlossary {
    #[serde(default)]
    pub phrases: HashMap<String, String>,
    #[serde(default)]
    pub words: HashMap<String, String>,
    #[serde(default)]
    pub keep: Vec<String>,
}

#[derive(Clone, Debug, Default)]
pub struct Glossary {
    phrases: HashMap<String, String>,
    words: HashMap<String, String>,
    /// Índices sin acentos solo para claves cuyo equivalente sin tildes es
    /// inequívoco. Evita colisiones como «que»/«qué» o «el»/«él».
    phrases_fallback: HashMap<String, String>,
    words_fallback: HashMap<String, String>,
    keep: HashSet<String>,
    max_phrase_words: usize,
    han_dict: BTreeMap<String, String>,
    max_han_key_chars: usize,
    pub entry_count: usize,
}

fn build_fallback(map: &HashMap<String, String>) -> HashMap<String, String> {
    let mut counts: HashMap<String, usize> = HashMap::new();
    for key in map.keys() {
        *counts.entry(deaccent(key)).or_insert(0) += 1;
    }
    map.iter()
        .filter(|(key, _)| counts.get(&deaccent(key)).copied().unwrap_or(0) == 1)
        .map(|(key, value)| (deaccent(key), value.clone()))
        .collect()
}

impl Glossary {
    fn from_raw(raw: RawGlossary) -> Self {
        let mut phrases = HashMap::new();
        let mut max_phrase_words = 0usize;
        for (key, value) in raw.phrases {
            let norm = normalize_key(&key);
            if norm.is_empty() || value.trim().is_empty() {
                continue;
            }
            max_phrase_words = max_phrase_words.max(norm.split(' ').count());
            phrases.insert(norm, value);
        }
        let mut words = HashMap::new();
        for (key, value) in raw.words {
            let norm = normalize_key(&key);
            if norm.is_empty() || value.trim().is_empty() {
                continue;
            }
            words.insert(norm, value);
        }
        let keep: HashSet<String> = raw
            .keep
            .into_iter()
            .map(|k| normalize_key(&k))
            .filter(|k| !k.is_empty())
            .collect();
        let phrases_fallback = build_fallback(&phrases);
        let words_fallback = build_fallback(&words);

        let mut han_dict = BTreeMap::new();
        let mut max_han_key_chars = 0usize;
        for (k, v) in phrases.iter().chain(words.iter()) {
            if k.chars().any(is_han) {
                let compact: String = k.chars().filter(|c| !c.is_whitespace()).collect();
                max_han_key_chars = max_han_key_chars.max(compact.chars().count());
                han_dict.insert(compact, v.clone());
            }
        }
        let entry_count = phrases.len() + words.len();
        Self {
            phrases,
            words,
            phrases_fallback,
            words_fallback,
            keep,
            max_phrase_words,
            han_dict,
            max_han_key_chars,
            entry_count,
        }
    }

    pub fn phrase(&self, normalized: &str) -> Option<&str> {
        if let Some(found) = self.phrases.get(normalized) {
            return Some(found.as_str());
        }
        self.phrases_fallback
            .get(&deaccent(normalized))
            .map(|s| s.as_str())
    }
    pub fn word(&self, normalized: &str) -> Option<&str> {
        if let Some(found) = self.words.get(normalized) {
            return Some(found.as_str());
        }
        self.words_fallback
            .get(&deaccent(normalized))
            .map(|s| s.as_str())
    }
    fn is_kept(&self, normalized: &str) -> bool {
        self.keep.contains(normalized) || self.keep.contains(&deaccent(normalized))
    }
}

#[derive(Clone, Debug)]
pub struct Langpack {
    pub code: String,
    pub name: String,
    pub native_name: String,
    pub version: u32,
    pub builtin: bool,
    pub sources: HashMap<String, Glossary>,
    pub entry_count: usize,
}

impl Langpack {
    fn from_raw(raw: RawLangpack, builtin: bool) -> Option<Self> {
        let code = raw.code.trim().to_lowercase();
        if !valid_pack_code(&code) {
            return None;
        }
        let sources: HashMap<String, Glossary> = raw
            .source_languages
            .into_iter()
            .map(|(k, v)| (k.trim().to_lowercase(), Glossary::from_raw(v)))
            .collect();
        let entry_count = sources.values().map(|g| g.entry_count).sum();
        if entry_count == 0 {
            return None;
        }
        let name = if raw.name.trim().is_empty() { code.clone() } else { raw.name };
        let native_name = if raw.native_name.trim().is_empty() { name.clone() } else { raw.native_name };
        Some(Self {
            code,
            name,
            native_name,
            version: raw.version,
            builtin,
            sources,
            entry_count,
        })
    }

    fn merge_from(&mut self, raw: RawLangpack) {
        if !raw.name.trim().is_empty() {
            self.name = raw.name;
        }
        if !raw.native_name.trim().is_empty() {
            self.native_name = raw.native_name;
        }
        self.version = self.version.max(raw.version);
        for (src, raw_gloss) in raw.source_languages {
            let src = src.trim().to_lowercase();
            let entry = self.sources.entry(src).or_default();
            for (k, v) in raw_gloss.phrases {
                let norm = normalize_key(&k);
                if !norm.is_empty() && !v.trim().is_empty() {
                    entry.phrases.insert(norm, v);
                }
            }
            for (k, v) in raw_gloss.words {
                let norm = normalize_key(&k);
                if !norm.is_empty() && !v.trim().is_empty() {
                    entry.words.insert(norm, v);
                }
            }
            for k in raw_gloss.keep {
                let norm = normalize_key(&k);
                if !norm.is_empty() {
                    entry.keep.insert(norm);
                }
            }
            let rebuilt_phrases = std::mem::take(&mut entry.phrases);
            let rebuilt_words = std::mem::take(&mut entry.words);
            let rebuilt_keep = std::mem::take(&mut entry.keep);
            *entry = Glossary::from_raw(RawGlossary {
                phrases: rebuilt_phrases,
                words: rebuilt_words,
                keep: rebuilt_keep.into_iter().collect(),
            });
        }
        self.entry_count = self.sources.values().map(|g| g.entry_count).sum();
    }

    pub fn info(&self) -> LangpackInfo {
        let mut source_languages: Vec<String> = self.sources.keys().cloned().collect();
        source_languages.sort();
        LangpackInfo {
            code: self.code.clone(),
            name: self.name.clone(),
            native_name: self.native_name.clone(),
            version: self.version,
            builtin: self.builtin,
            entry_count: self.entry_count,
            source_languages,
        }
    }
}

pub fn valid_pack_code(code: &str) -> bool {
    (2..=12).contains(&code.len())
        && code.chars().next().map(|c| c.is_ascii_alphabetic()).unwrap_or(false)
        && code.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

#[derive(Clone, Debug, Default)]
pub struct LangpackRegistry {
    packs: BTreeMap<String, Langpack>,
    pub errors: Vec<String>,
}

impl LangpackRegistry {
    /// Carga los paquetes incluidos y los del usuario en `data_dir/langpacks`.
    pub fn load(data_dir: &Path) -> Self {
        let mut reg = Self::default();
        for (_, raw) in BUILTIN_PACKS {
            if let Ok(parsed) = serde_json::from_str::<RawLangpack>(raw) {
                if let Some(pack) = Langpack::from_raw(parsed, true) {
                    reg.packs.insert(pack.code.clone(), pack);
                }
            }
        }
        reg.load_user_packs(data_dir);
        reg
    }

    pub fn load_user_packs(&mut self, data_dir: &Path) {
        self.errors.clear();
        let dir = data_dir.join("langpacks");
        let Ok(entries) = std::fs::read_dir(&dir) else {
            return;
        };
        let mut files: Vec<_> = entries
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("json")).unwrap_or(false))
            .collect();
        files.sort();
        for path in files {
            let label = path.file_name().and_then(|n| n.to_str()).unwrap_or("archivo.json").to_string();
            let raw = match std::fs::read_to_string(&path) {
                Ok(r) => r,
                Err(err) => {
                    self.errors.push(format!("{label}: no se pudo leer ({err})"));
                    continue;
                }
            };
            let parsed: RawLangpack = match serde_json::from_str(&raw) {
                Ok(p) => p,
                Err(err) => {
                    self.errors.push(format!("{label}: JSON inválido ({err})"));
                    continue;
                }
            };
            let code = parsed.code.trim().to_lowercase();
            if !valid_pack_code(&code) {
                self.errors.push(format!("{label}: código de idioma inválido"));
                continue;
            }
            if let Some(existing) = self.packs.get_mut(&code) {
                existing.merge_from(parsed);
                existing.builtin = false;
            } else if let Some(new_pack) = Langpack::from_raw(parsed, false) {
                self.packs.insert(code, new_pack);
            } else {
                self.errors.push(format!("{label}: el paquete no tiene entradas"));
            }
        }
    }

    pub fn list(&self) -> Vec<LangpackInfo> {
        let order = |code: &str| match code {
            "es" => 0,
            "en" => 1,
            "zh" => 2,
            _ => 9,
        };
        let mut infos: Vec<LangpackInfo> = self.packs.values().map(|p| p.info()).collect();
        infos.sort_by(|a, b| order(&a.code).cmp(&order(&b.code)).then(a.code.cmp(&b.code)));
        infos
    }

    pub fn get(&self, code: &str) -> Option<&Langpack> {
        self.packs.get(&code.trim().to_lowercase())
    }

    pub fn has(&self, code: &str) -> bool {
        self.get(code).is_some()
    }

    /// Firma determinista del contenido de un paquete. Se usa en la clave de
    /// caché de traducciones para invalidarla cuando el glosario cambia.
    pub fn signature(&self, code: &str) -> String {
        use sha2::{Digest, Sha256};
        let Some(pack) = self.get(code) else {
            return String::new();
        };
        let mut hasher = Sha256::new();
        hasher.update(pack.code.as_bytes());
        hasher.update([0]);
        hasher.update(pack.version.to_le_bytes());
        hasher.update(pack.name.as_bytes());
        hasher.update(pack.native_name.as_bytes());
        let mut sources: Vec<(&String, &Glossary)> = pack.sources.iter().collect();
        sources.sort_by(|a, b| a.0.cmp(b.0));
        for (src, glossary) in sources {
            hasher.update([1]);
            hasher.update(src.as_bytes());
            let mut phrases: Vec<(&String, &String)> = glossary.phrases.iter().collect();
            phrases.sort_by(|a, b| a.0.cmp(b.0));
            for (k, v) in phrases {
                hasher.update([2]);
                hasher.update(k.as_bytes());
                hasher.update([0]);
                hasher.update(v.as_bytes());
            }
            let mut words: Vec<(&String, &String)> = glossary.words.iter().collect();
            words.sort_by(|a, b| a.0.cmp(b.0));
            for (k, v) in words {
                hasher.update([3]);
                hasher.update(k.as_bytes());
                hasher.update([0]);
                hasher.update(v.as_bytes());
            }
            let mut keep: Vec<&String> = glossary.keep.iter().collect();
            keep.sort();
            for k in keep {
                hasher.update([4]);
                hasher.update(k.as_bytes());
            }
        }
        hex::encode(hasher.finalize())
    }

    #[cfg(test)]
    pub fn from_json_strs(packs: &[&str]) -> Self {
        let mut reg = Self::default();
        for raw in packs {
            if let Ok(parsed) = serde_json::from_str::<RawLangpack>(raw) {
                if let Some(pack) = Langpack::from_raw(parsed, true) {
                    reg.packs.insert(pack.code.clone(), pack);
                }
            }
        }
        reg
    }
}

// ---------------------------------------------------------------------------
// Utilidades de texto
// ---------------------------------------------------------------------------

fn deaccent_char(c: char) -> Option<char> {
    let mapped = match c {
        'á' | 'à' | 'ä' | 'â' | 'ã' | 'å' | 'ā' | 'ă' | 'ą' => 'a',
        'é' | 'è' | 'ë' | 'ê' | 'ē' | 'ĕ' | 'ė' | 'ę' | 'ě' => 'e',
        'í' | 'ì' | 'ï' | 'î' | 'ĩ' | 'ī' | 'ĭ' | 'į' | 'ı' => 'i',
        'ó' | 'ò' | 'ö' | 'ô' | 'õ' | 'ø' | 'ō' | 'ŏ' | 'ő' => 'o',
        'ú' | 'ù' | 'ü' | 'û' | 'ũ' | 'ū' | 'ŭ' | 'ů' | 'ű' | 'ų' => 'u',
        'ñ' | 'ń' | 'ň' => 'n',
        'ç' | 'ć' | 'č' => 'c',
        'ý' | 'ÿ' | 'ŷ' => 'y',
        'ž' => 'z',
        'š' => 's',
        'ł' => 'l',
        'ß' => 's',
        _ => return None,
    };
    Some(mapped)
}

fn deaccent(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        if ('\u{0300}'..='\u{036F}').contains(&c) {
            continue;
        }
        out.push(deaccent_char(c).unwrap_or(c));
    }
    out
}

/// Normaliza una clave o palabra conservando las tildes (para distinguir
/// «que» de «qué», «el» de «él», «esta» de «está», etc.). El respaldo sin
/// tildes se gestiona aparte en `Glossary` y solo para claves inequívocas.
pub fn normalize_key(s: &str) -> String {
    s.trim().to_lowercase().split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn is_han(c: char) -> bool {
    matches!(c as u32,
        0x3400..=0x4DBF | 0x4E00..=0x9FFF | 0xF900..=0xFAFF | 0x20000..=0x2A6DF | 0x2A700..=0x2EBEF)
}

fn is_combining(c: char) -> bool {
    ('\u{0300}'..='\u{036F}').contains(&c) || ('\u{1AB0}'..='\u{1AFF}').contains(&c) || ('\u{20D0}'..='\u{20FF}').contains(&c)
}

fn is_fullwidth_punct(c: char) -> bool {
    matches!(c, '，' | '。' | '；' | '：' | '！' | '？' | '（' | '）' | '、' | '《' | '》' | '「' | '」' | '…' | '—')
}

fn first_alpha_upper(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut done = false;
    for c in s.chars() {
        if !done && c.is_alphabetic() {
            for u in c.to_uppercase() {
                out.push(u);
            }
            done = true;
        } else {
            out.push(c);
        }
    }
    out
}

fn adapt_case(source: &str, translation: &str, target: &str, source_lang: &str) -> String {
    if target == "zh" || source_lang == "zh" {
        return translation.to_string();
    }
    let first_alpha = source.chars().find(|c| c.is_alphabetic());
    match first_alpha {
        Some(c) if c.is_uppercase() => first_alpha_upper(translation),
        _ => translation.to_string(),
    }
}

// ---------------------------------------------------------------------------
// Detección de idioma
// ---------------------------------------------------------------------------

const ES_STOPWORDS: &[&str] = &[
    "de", "la", "el", "que", "y", "en", "los", "las", "un", "una", "para", "con", "por", "del",
    "se", "es", "su", "sus", "al", "como", "mas", "pero", "sin", "sobre", "entre", "desde",
    "hasta", "cuando", "donde", "este", "esta", "estos", "estas", "son", "fue", "tiene",
    "puede", "todo", "todos", "tus", "tu", "mi", "mis", "no", "lo", "le", "les", "ya", "muy",
    "tambien", "cada", "otro", "otra", "durante", "segun", "hace", "permite", "desde", "solo",
    "aplicacion", "ventana", "archivo", "archivos", "usuario", "datos", "desde", "interfaz",
];

const EN_STOPWORDS: &[&str] = &[
    "the", "of", "and", "to", "in", "is", "for", "with", "on", "that", "by", "this", "from",
    "as", "are", "or", "be", "it", "an", "at", "can", "you", "your", "not", "will", "has",
    "have", "was", "were", "their", "its", "but", "all", "more", "when", "which", "into",
    "about", "than", "then", "they", "them", "these", "those", "use", "using", "file", "files",
    "window", "application", "data", "user", "with", "without", "should", "also", "only",
];

fn detect_latin_language(lower: &str) -> (i32, i32) {
    let mut es = 0i32;
    let mut en = 0i32;
    let es_set: HashSet<&str> = ES_STOPWORDS.iter().copied().collect();
    let en_set: HashSet<&str> = EN_STOPWORDS.iter().copied().collect();
    let mut word = String::new();
    let flush = |word: &mut String, es: &mut i32, en: &mut i32| {
        if !word.is_empty() {
            if es_set.contains(word.as_str()) {
                *es += 1;
            }
            if en_set.contains(word.as_str()) {
                *en += 1;
            }
            word.clear();
        }
    };
    for c in lower.chars() {
        if c.is_alphabetic() {
            word.push(c);
        } else {
            flush(&mut word, &mut es, &mut en);
        }
    }
    flush(&mut word, &mut es, &mut en);
    (es, en)
}

/// Detecta `es`, `en`, `zh` o `und` en un texto.
pub fn detect_language(text: &str) -> &'static str {
    let han = text.chars().filter(|c| is_han(*c)).count();
    let latin = text.chars().filter(|c| c.is_ascii_alphabetic() || matches!(c, 'á'|'é'|'í'|'ó'|'ú'|'ü'|'ñ'|'Á'|'É'|'Í'|'Ó'|'Ú'|'Ü'|'Ñ')).count();
    let total_letters = han + latin;
    if total_letters == 0 {
        return "und";
    }
    if han >= 8 && (han as f64 / total_letters as f64) >= 0.25 {
        return "zh";
    }
    let lower = text.to_lowercase();
    let flat = deaccent(&lower);
    let (mut es, en) = detect_latin_language(&flat);
    // Acentos y signos propios del español son evidencia fuerte.
    let accents = text
        .chars()
        .filter(|c| matches!(c, 'á'|'é'|'í'|'ó'|'ú'|'ü'|'ñ'|'Á'|'É'|'Í'|'Ó'|'Ú'|'Ü'|'Ñ'|'¿'|'¡'))
        .count();
    es += (accents / 3).min(25) as i32;
    if es >= 3 && es >= en {
        "es"
    } else if en >= 3 && en > es {
        "en"
    } else if es > en {
        "es"
    } else if en > es {
        "en"
    } else {
        "und"
    }
}

// ---------------------------------------------------------------------------
// Tokenizador Markdown en línea
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq)]
enum Tok {
    Space(String),
    Word(String),
    Punct(char),
    Raw(String),
}

fn count_run(chars: &[char], start: usize, target: char) -> usize {
    let mut n = 0;
    while start + n < chars.len() && chars[start + n] == target {
        n += 1;
    }
    n
}

fn matching(chars: &[char], open_idx: usize, open: char, close: char) -> Option<usize> {
    let mut depth = 0usize;
    let mut i = open_idx;
    while i < chars.len() {
        let c = chars[i];
        if c == '\\' {
            i += 2;
            continue;
        }
        if c == open {
            depth += 1;
        } else if c == close {
            depth = depth.saturating_sub(1);
            if depth == 0 {
                return Some(i);
            }
        }
        i += 1;
    }
    None
}

fn is_raw_content_tag(name: &str) -> bool {
    matches!(name, "code" | "pre" | "kbd" | "samp" | "script" | "style")
}

fn parse_html_span(chars: &[char], start: usize) -> Option<usize> {
    let n = chars.len();
    // Comentario HTML
    if chars[start..].starts_with(&['<', '!', '-', '-']) {
        let mut i = start + 4;
        while i + 2 < n {
            if chars[i] == '-' && chars[i + 1] == '-' && chars[i + 2] == '>' {
                return Some(i + 3);
            }
            i += 1;
        }
        return Some(n);
    }
    // Buscar el cierre '>' en la misma línea.
    if start + 1 >= n {
        return None;
    }
    let first = chars[start + 1];
    if !(first == '/' || first == '!' || first == '?' || first.is_ascii_alphabetic()) {
        return None;
    }
    let mut end = None;
    let mut j = start + 1;
    while j < n {
        if chars[j] == '>' {
            end = Some(j);
            break;
        }
        j += 1;
    }
    let tag_end = end?;
    let inner: String = chars[start + 1..tag_end].iter().collect();
    let trimmed = inner.trim();
    // Autolink <https://...> o <correo@dominio>
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") || trimmed.starts_with("mailto:") {
        return Some(tag_end + 1);
    }
    if trimmed.contains('@') && !trimmed.contains(' ') && !trimmed.starts_with('/') {
        return Some(tag_end + 1);
    }
    let closing = trimmed.starts_with('/');
    let name: String = trimmed
        .trim_start_matches('/')
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == ':' || *c == '!')
        .collect::<String>()
        .to_ascii_lowercase();
    if name.is_empty() {
        return None;
    }
    if !closing && is_raw_content_tag(&name) && !trimmed.ends_with('/') {
        let closing_tag = format!("</{name}");
        let rest_lower: String = chars[tag_end + 1..].iter().collect::<String>().to_lowercase();
        if let Some(pos) = rest_lower.find(&closing_tag) {
            // Convertir la posición en bytes a índice de caracteres.
            let char_offset = rest_lower[..pos].chars().count();
            let after_open = tag_end + 1 + char_offset;
            if let Some(close_end) = parse_html_span(chars, after_open) {
                return Some(close_end);
            }
        }
    }
    let _ = closing;
    Some(tag_end + 1)
}

fn is_word_start(c: char) -> bool {
    c.is_alphanumeric()
}

fn push_word(chars: &[char], start: usize, word: &mut String) -> usize {
    let mut i = start;
    while i < chars.len() {
        let c = chars[i];
        if c.is_alphanumeric() || is_combining(c) {
            word.push(c);
            i += 1;
        } else if matches!(c, '\'' | '’' | '-' | '_' | '.') {
            // Solo se conserva dentro de la palabra si le sigue un alfanumérico.
            if i + 1 < chars.len() && (chars[i + 1].is_alphanumeric() || is_combining(chars[i + 1])) {
                word.push(c);
                i += 1;
            } else {
                break;
            }
        } else {
            break;
        }
    }
    i
}

fn tokenize_inline(chars: &[char], depth: usize) -> Vec<Tok> {
    let mut tokens: Vec<Tok> = Vec::new();
    let mut i = 0;
    let n = chars.len();
    while i < n {
        let c = chars[i];

        // Código en línea
        if c == '`' {
            let run = count_run(chars, i, '`');
            let mut j = i + run;
            let mut found = None;
            while j < n {
                if chars[j] == '`' {
                    let close_run = count_run(chars, j, '`');
                    if close_run >= run {
                        found = Some(j + close_run);
                        break;
                    }
                    j += close_run;
                } else {
                    j += 1;
                }
            }
            if let Some(end) = found {
                tokens.push(Tok::Raw(chars[i..end].iter().collect()));
                i = end;
            } else {
                tokens.push(Tok::Raw(chars[i..].iter().collect()));
                break;
            }
            continue;
        }

        // HTML, autolinks y entidades
        if c == '<' {
            if let Some(end) = parse_html_span(chars, i) {
                tokens.push(Tok::Raw(chars[i..end].iter().collect()));
                i = end;
                continue;
            }
        }
        if c == '&' {
            let mut j = i + 1;
            while j < n && j < i + 12 && (chars[j].is_ascii_alphanumeric() || chars[j] == '#') {
                j += 1;
            }
            if j < n && chars[j] == ';' && j > i + 1 {
                tokens.push(Tok::Raw(chars[i..=j].iter().collect()));
                i = j + 1;
                continue;
            }
        }

        // URL desnuda
        if (c == 'h' || c == 'H') && depth < 16 {
            let rest: String = chars[i..n.min(i + 8)].iter().collect::<String>().to_lowercase();
            let is_url = rest.starts_with("http://") || rest.starts_with("https://");
            let boundary = i == 0 || !chars[i - 1].is_alphanumeric();
            if is_url && boundary {
                let mut j = i;
                while j < n && !chars[j].is_whitespace() && !matches!(chars[j], ')' | ']' | '>' | '"' | '\'' | '`') {
                    j += 1;
                }
                while j > i && matches!(chars[j - 1], '.' | ',' | ';' | ':' | '!' | '?') {
                    j -= 1;
                }
                tokens.push(Tok::Raw(chars[i..j].iter().collect()));
                i = j;
                continue;
            }
        }

        // Enlaces e imágenes Markdown: [texto](url), ![alt](url), [texto][ref]
        if (c == '!' && i + 1 < n && chars[i + 1] == '[') || c == '[' {
            let is_image = c == '!';
            let bracket_idx = if is_image { i + 1 } else { i };
            if depth < 16 {
                if let Some(close) = matching(chars, bracket_idx, '[', ']') {
                    let after = close + 1;
                    let tail_end = match chars.get(after) {
                        Some('(') => matching(chars, after, '(', ')'),
                        Some('[') => matching(chars, after, '[', ']'),
                        _ => None,
                    };
                    if let Some(tail_end) = tail_end {
                        let prefix: String = chars[i..=bracket_idx].iter().collect();
                        let inner_chars: Vec<char> = chars[bracket_idx + 1..close].to_vec();
                        let inner_tokens = tokenize_inline(&inner_chars, depth + 1);
                        let tail: String = chars[close..=tail_end].iter().collect();
                        tokens.push(Tok::Raw(prefix));
                        tokens.extend(inner_tokens);
                        tokens.push(Tok::Raw(tail));
                        i = tail_end + 1;
                        continue;
                    }
                }
            }
        }

        // Espacios
        if c.is_whitespace() {
            let mut s = String::new();
            while i < n && chars[i].is_whitespace() {
                s.push(chars[i]);
                i += 1;
            }
            tokens.push(Tok::Space(s));
            continue;
        }

        // Caracteres chinos: un bloque Han es una unidad léxica.
        if is_han(c) {
            let mut w = String::new();
            while i < n && is_han(chars[i]) {
                w.push(chars[i]);
                i += 1;
            }
            tokens.push(Tok::Word(w));
            continue;
        }

        // Palabras latinas / números
        if is_word_start(c) {
            let mut w = String::new();
            let end = push_word(chars, i, &mut w);
            i = end;
            tokens.push(Tok::Word(w));
            continue;
        }

        tokens.push(Tok::Punct(c));
        i += 1;
    }
    tokens
}

// ---------------------------------------------------------------------------
// Traducción de tokens
// ---------------------------------------------------------------------------

fn translate_han_word(word: &str, glossary: &Glossary) -> (String, usize) {
    if glossary.han_dict.is_empty() {
        return (word.to_string(), 0);
    }
    let chars: Vec<char> = word.chars().collect();
    let mut parts: Vec<String> = Vec::new();
    let mut hits = 0usize;
    let mut i = 0usize;
    while i < chars.len() {
        let remaining = chars.len() - i;
        let max_len = glossary.max_han_key_chars.min(remaining);
        let mut matched = false;
        for len in (1..=max_len).rev() {
            let candidate: String = chars[i..i + len].iter().collect::<String>().to_lowercase();
            if let Some(tr) = glossary.han_dict.get(&candidate) {
                parts.push(tr.clone());
                hits += 1;
                i += len;
                matched = true;
                break;
            }
        }
        if !matched {
            parts.push(chars[i].to_string());
            i += 1;
        }
    }
    if hits == 0 {
        return (word.to_string(), 0);
    }
    // Unir piezas: sin espacio entre Han-Han; con espacio si hay Latin.
    let mut out = String::new();
    for part in &parts {
        if out.is_empty() {
            out.push_str(part);
            continue;
        }
        let prev = out.chars().last().unwrap_or(' ');
        let next = part.chars().next().unwrap_or(' ');
        if !(is_han(prev) && is_han(next)) {
            out.push(' ');
        }
        out.push_str(part);
    }
    (out, hits)
}

fn translate_tokens(tokens: Vec<Tok>, glossary: &Glossary, source: &str, target: &str) -> (String, usize) {
    let mut result: Vec<Tok> = Vec::new();
    let mut terms = 0usize;
    let mut i = 0usize;
    while i < tokens.len() {
        let Tok::Word(word) = &tokens[i] else {
            result.push(tokens[i].clone());
            i += 1;
            continue;
        };

        // Chino como origen: segmentación por prefijo más largo con el glosario.
        if source == "zh" && word.chars().any(is_han) {
            let (translated, hits) = translate_han_word(word, glossary);
            terms += hits;
            result.push(if hits > 0 { Tok::Word(translated) } else { Tok::Word(word.clone()) });
            i += 1;
            continue;
        }

        let norm = normalize_key(word);
        if glossary.is_kept(&norm) {
            result.push(Tok::Word(word.clone()));
            i += 1;
            continue;
        }

        // Reunir hasta `max_phrase_words` palabras consecutivas separadas solo por espacios.
        let max_words = glossary.max_phrase_words.clamp(1, 6);
        let mut word_indices: Vec<usize> = vec![i];
        let mut j = i + 1;
        while word_indices.len() < max_words {
            let mut k = j;
            while k < tokens.len() && matches!(tokens[k], Tok::Space(_)) {
                k += 1;
            }
            if k < tokens.len() {
                if let Tok::Word(_) = &tokens[k] {
                    word_indices.push(k);
                    j = k + 1;
                    continue;
                }
            }
            break;
        }
        let norms: Vec<String> = word_indices
            .iter()
            .map(|&idx| match &tokens[idx] {
                Tok::Word(w) => normalize_key(w),
                _ => String::new(),
            })
            .collect();

        let mut applied = false;
        for count in (1..=word_indices.len()).rev() {
            let candidate = norms[..count].join(" ");
            if let Some(tr) = glossary.phrase(&candidate) {
                let adapted = adapt_case(word, tr, target, source);
                result.push(Tok::Word(adapted));
                terms += count;
                i = word_indices[count - 1] + 1;
                applied = true;
                break;
            }
        }
        if applied {
            continue;
        }
        if let Some(tr) = glossary.word(&norm) {
            result.push(Tok::Word(adapt_case(word, tr, target, source)));
            terms += 1;
        } else {
            result.push(Tok::Word(word.clone()));
        }
        i += 1;
    }

    (render_tokens(&result, source, target), terms)
}

/// Carácter alfanumérico ASCII inmediatamente pegado (sin espacios) a un signo.
fn adjacent_ascii_alnum(tokens: &[Tok], idx: usize, side: i8) -> Option<char> {
    if idx == 0 && side < 0 {
        return None;
    }
    let target = if side < 0 { idx.checked_sub(1)? } else { idx + 1 };
    let tok = tokens.get(target)?;
    let ch = match tok {
        Tok::Word(w) | Tok::Raw(w) => {
            if side < 0 { w.chars().last()? } else { w.chars().next()? }
        }
        _ => return None,
    };
    if ch.is_ascii_alphanumeric() { Some(ch) } else { None }
}

fn convert_punct(tokens: &[Tok], source: &str, target: &str) -> Vec<Tok> {
    let mut out = Vec::with_capacity(tokens.len());
    for (idx, tok) in tokens.iter().enumerate() {
        match tok {
            Tok::Punct(c) => {
                let mut ch = *c;
                if target == "zh" && source != "zh" {
                    // Solo se conserva el signo ASCII si está pegado a dígitos/letras
                    // (versiones como v1.2.3, horas como 12:30 o cifras como 1,000).
                    let glued = adjacent_ascii_alnum(tokens, idx, -1).is_some()
                        && adjacent_ascii_alnum(tokens, idx, 1).is_some();
                    ch = match ch {
                        ',' if !glued => '，',
                        '.' if !glued => '。',
                        ';' if !glued => '；',
                        ':' if !glued => '：',
                        '!' => '！',
                        '?' => '？',
                        '(' => '（',
                        ')' => '）',
                        other => other,
                    };
                } else if source == "zh" && target != "zh" {
                    ch = match ch {
                        '，' | '、' => ',',
                        '。' => '.',
                        '；' => ';',
                        '：' => ':',
                        '！' => '!',
                        '？' => '?',
                        '（' | '《' | '「' => '(',
                        '）' | '》' | '」' => ')',
                        '“' | '”' => '"',
                        '‘' | '’' => '\'',
                        '…' => '.',
                        other => other,
                    };
                }
                out.push(Tok::Punct(ch));
            }
            other => out.push(other.clone()),
        }
    }
    out
}

fn render_tokens(tokens: &[Tok], source: &str, target: &str) -> String {
    let converted = convert_punct(tokens, source, target);
    let mut out = String::new();
    let zh_source_to_latin = source == "zh" && target != "zh";

    for (idx, tok) in converted.iter().enumerate() {
        match tok {
            Tok::Space(s) => {
                let mut drop = false;
                if target == "zh" {
                    if let (Some(prev), Some(next)) = (out.chars().last(), next_non_space_char(&converted, idx + 1)) {
                        if (is_han(prev) && (is_han(next) || is_fullwidth_punct(next)))
                            || (is_fullwidth_punct(prev) && (is_han(next) || is_fullwidth_punct(next)))
                            || (is_han(prev) && is_fullwidth_punct(next))
                        {
                            drop = true;
                        }
                    }
                }
                if !drop {
                    out.push_str(s);
                }
            }
            Tok::Word(w) | Tok::Raw(w) => {
                if zh_source_to_latin {
                    if let Some(last) = out.chars().last() {
                        if (last.is_alphanumeric() || matches!(last, ',' | '.' | ';' | ':' | '!' | '?' | ')'))
                            && w.chars().next().map(|c| c.is_alphanumeric() || c == '`').unwrap_or(false)
                        {
                            out.push(' ');
                        }
                    }
                }
                out.push_str(w);
            }
            Tok::Punct(c) => {
                out.push(*c);
            }
        }
    }
    out
}

fn next_non_space_char(tokens: &[Tok], from: usize) -> Option<char> {
    for tok in &tokens[from..] {
        match tok {
            Tok::Space(_) => continue,
            Tok::Word(w) | Tok::Raw(w) => return w.chars().next(),
            Tok::Punct(c) => return Some(*c),
        }
    }
    None
}

fn translate_inline(line: &str, glossary: &Glossary, source: &str, target: &str) -> (String, usize) {
    let chars: Vec<char> = line.chars().collect();
    let tokens = tokenize_inline(&chars, 0);
    translate_tokens(tokens, glossary, source, target)
}

// ---------------------------------------------------------------------------
// Bloques Markdown
// ---------------------------------------------------------------------------

fn opening_fence(trimmed_start: &str) -> Option<(char, usize)> {
    let first = trimmed_start.chars().next()?;
    if first != '`' && first != '~' {
        return None;
    }
    let count = trimmed_start.chars().take_while(|c| *c == first).count();
    if count >= 3 {
        Some((first, count))
    } else {
        None
    }
}

fn closing_fence(trimmed_start: &str, ch: char, len: usize) -> bool {
    let count = trimmed_start.chars().take_while(|c| *c == ch).count();
    count >= len && trimmed_start[count..].trim().is_empty()
}

fn split_line_ending(raw: &str) -> (&str, &str) {
    if let Some(l) = raw.strip_suffix("\r\n") {
        (l, "\r\n")
    } else if let Some(l) = raw.strip_suffix('\n') {
        (l, "\n")
    } else {
        (raw, "")
    }
}

/// Traduce el cuerpo Markdown preservando su estructura.
pub fn translate_markdown_body(
    markdown: &str,
    glossary: &Glossary,
    source: &str,
    target: &str,
) -> (String, usize) {
    let mut out = String::with_capacity(markdown.len() + 64);
    let mut terms = 0usize;
    let mut fence: Option<(char, usize)> = None;
    let mut in_frontmatter = false;
    let mut in_comment = false;
    let mut raw_block_tag: Option<&'static str> = None;
    let mut seen_first_line = false;

    for raw_line in markdown.split_inclusive('\n') {
        let (line, nl) = split_line_ending(raw_line);
        let trimmed_start = line.trim_start();

        if !seen_first_line {
            seen_first_line = true;
            if trimmed_start == "---" && !line.starts_with(' ') {
                in_frontmatter = true;
                out.push_str(raw_line);
                continue;
            }
        }
        if in_frontmatter {
            out.push_str(raw_line);
            if trimmed_start == "---" || trimmed_start == "..." {
                in_frontmatter = false;
            }
            continue;
        }
        if let Some((ch, len)) = fence {
            out.push_str(raw_line);
            if closing_fence(trimmed_start, ch, len) {
                fence = None;
            }
            continue;
        }
        if let Some((ch, len)) = opening_fence(trimmed_start) {
            fence = Some((ch, len));
            out.push_str(raw_line);
            continue;
        }
        if in_comment {
            out.push_str(raw_line);
            if line.contains("-->") {
                in_comment = false;
            }
            continue;
        }
        if trimmed_start.starts_with("<!--") && !line.contains("-->") {
            in_comment = true;
            out.push_str(raw_line);
            continue;
        }
        if let Some(tag) = raw_block_tag {
            out.push_str(raw_line);
            if line.to_ascii_lowercase().contains(&format!("</{tag}>")) {
                raw_block_tag = None;
            }
            continue;
        }
        // Bloques HTML crudos multilínea (<pre>, <code>, <script>, <style>).
        let lower_line = trimmed_start.to_ascii_lowercase();
        let mut opened_raw: Option<&'static str> = None;
        for tag in ["pre", "code", "script", "style"] {
            let open = format!("<{tag}");
            if lower_line.starts_with(&open) && !lower_line.contains(&format!("</{tag}>")) {
                opened_raw = Some(tag);
                break;
            }
        }
        if let Some(tag) = opened_raw {
            raw_block_tag = Some(tag);
            out.push_str(raw_line);
            continue;
        }
        // Código indentado (4 espacios o tabulador): se conserva intacto.
        if line.starts_with("    ") || line.starts_with('\t') {
            out.push_str(raw_line);
            continue;
        }
        if trimmed_start.is_empty() {
            out.push_str(raw_line);
            continue;
        }
        let (translated, count) = translate_inline(line, glossary, source, target);
        terms += count;
        out.push_str(&translated);
        out.push_str(nl);
    }
    (out, terms)
}

#[derive(Clone, Debug)]
pub struct EngineOutput {
    pub markdown: String,
    pub source_lang: String,
    pub target_lang: String,
    pub translated: bool,
    pub reason: Option<String>,
    pub terms_translated: usize,
    pub label: String,
}

/// Traduce un README a `target_lang` con el paquete registrado.
pub fn translate_with_registry(registry: &LangpackRegistry, markdown: &str, target_lang: &str) -> EngineOutput {
    let target = target_lang.trim().to_lowercase();
    let source = detect_language(markdown);
    let untranslated = |reason: &str, label: &str| EngineOutput {
        markdown: markdown.to_string(),
        source_lang: source.to_string(),
        target_lang: target.clone(),
        translated: false,
        reason: Some(reason.to_string()),
        terms_translated: 0,
        label: label.to_string(),
    };
    let Some(pack) = registry.get(&target) else {
        return untranslated("no_pack", "Idioma no disponible");
    };
    if source == "und" {
        return untranslated("unknown_language", "No se pudo detectar el idioma");
    }
    if source == target {
        return untranslated("same_language", "El documento ya está en ese idioma");
    }
    let Some(glossary) = pack.sources.get(source) else {
        return untranslated("no_source_language", "El paquete no incluye ese idioma de origen");
    };
    let (body, terms) = translate_markdown_body(markdown, glossary, source, &target);
    EngineOutput {
        markdown: body,
        source_lang: source.to_string(),
        target_lang: target,
        translated: true,
        reason: None,
        terms_translated: terms,
        label: "Traducción automática offline".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEST_EN: &str = r##"{
      "code": "en", "name": "English", "native_name": "English", "version": 1,
      "source_languages": {
        "es": {
          "phrases": {
            "aplicación de escritorio": "desktop application",
            "sin cuentas": "without accounts",
            "archivos de tu equipo": "files on your computer"
          },
          "words": {
            "reproductor": "player", "música": "music", "vídeo": "video", "vídeos": "videos",
            "hola": "hello", "mundo": "world", "para": "for", "windows": "windows",
            "gratis": "free", "carpetas": "folders", "tus": "your", "tu": "your",
            "es": "is", "una": "a", "y": "and", "de": "of", "en": "in", "con": "with",
            "abre": "opens", "rápido": "fast", "sistema": "system", "se": "itself"
          },
          "keep": ["Tauri"]
        },
        "zh": {
          "phrases": { "没有账户": "without accounts" },
          "words": { "视频": "video", "播放器": "player", "支持": "supports", "和": "and", "本地": "local" }
        }
      }
    }"##;

    const TEST_ES: &str = r##"{
      "code": "es", "name": "Spanish", "native_name": "Español", "version": 1,
      "source_languages": {
        "en": {
          "phrases": { "desktop application": "aplicación de escritorio", "video player": "reproductor de video" },
          "words": { "video": "vídeo", "player": "reproductor", "your": "tu", "music": "música", "the": "el", "of": "de", "a": "un" }
        }
      }
    }"##;

    const TEST_ZH: &str = r##"{
      "code": "zh", "name": "Chinese", "native_name": "中文", "version": 1,
      "source_languages": {
        "es": {
          "phrases": {
            "aplicación de escritorio": "桌面应用",
            "sin cuentas": "无需账户",
            "archivos de tu equipo": "你电脑上的文件"
          },
          "words": {
            "reproductor": "播放器", "música": "音乐", "vídeo": "视频", "vídeos": "视频",
            "hola": "你好", "mundo": "世界", "para": "适用于", "windows": "Windows",
            "gratis": "免费", "carpetas": "文件夹", "tus": "你的", "tu": "你的",
            "es": "是", "una": "一个", "y": "和", "de": "的", "en": "在", "con": "带有",
            "abre": "打开", "rápido": "快速", "sistema": "系统", "se": "自己"
          }
        },
        "en": {
          "phrases": { "video player": "视频播放器" },
          "words": { "video": "视频", "player": "播放器", "your": "你的", "music": "音乐", "the": "这", "of": "的" }
        }
      }
    }"##;

    fn registry() -> LangpackRegistry {
        LangpackRegistry::from_json_strs(&[TEST_EN, TEST_ES, TEST_ZH])
    }

    #[test]
    fn detects_languages() {
        assert_eq!(detect_language("# MoHov\n\nTu biblioteca local con tus carpetas y sin cuentas. Es una aplicación de escritorio para Windows que permite reproducir vídeos."), "es");
        assert_eq!(detect_language("# SuitHov\n\nThe launcher is a desktop application for Windows. It lets you install and update your apps with a single click and no accounts."), "en");
        assert_eq!(detect_language("# 启动器\n\n这是一个桌面应用程序，用于安装和更新应用程序。它支持本地音乐和视频播放器，无需账户。"), "zh");
        assert_eq!(detect_language("12345 !!!"), "und");
    }

    #[test]
    fn accent_collisions_do_not_corrupt_function_words() {
        let dir = std::env::temp_dir().join(format!("suithov-accent-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let reg = LangpackRegistry::load(&dir);
        for code in ["en", "zh"] {
            let pack = reg.get(code).unwrap();
            let g = pack.sources.get("es").unwrap();
            if code == "en" {
                assert_eq!(g.word("que"), Some("that"));
                assert_eq!(g.word("qué"), Some("what"));
                assert_eq!(g.word("el"), Some("the"));
                assert_eq!(g.word("él"), Some("it"));
                assert_eq!(g.word("esta"), Some("this"));
                assert_eq!(g.word("está"), Some("is"));
                assert_eq!(g.word("como"), Some("as"));
                assert_eq!(g.word("cómo"), Some("how"));
                assert_eq!(g.word("si"), Some("if"));
                assert_eq!(g.word("sí"), Some("yes"));
                // Respaldo sin tildes solo cuando no hay colisión.
                assert_eq!(g.word("aplicacion"), Some("application"));
            } else {
                assert_eq!(g.word("que"), Some("可"));
                assert_eq!(g.word("el"), Some("该"));
                assert_eq!(g.word("él"), Some("它"));
                assert_eq!(g.word("esta"), Some("这个"));
                assert_eq!(g.word("está"), Some("位于"));
                assert_eq!(g.word("como"), Some("作为"));
                assert_eq!(g.word("cómo"), Some("如何"));
                assert_eq!(g.word("si"), Some("如果"));
                assert_eq!(g.word("sí"), Some("是"));
            }
        }
        // El texto real debe conservar el significado de las palabras afectadas.
        let src = "El reproductor está en esta ventana y como es una aplicación gratuita, si funciona. ¿Qué hace? Dime qué opinas.";
        let out = translate_with_registry(&reg, src, "en");
        let md = &out.markdown;
        assert!(md.starts_with("The player is in this window and as is an application free, if works."), "{md}");
        assert!(md.contains("What makes?"), "{md}");
        assert!(md.contains("Tell me what you think."), "{md}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn translates_spanish_to_english_with_phrases() {
        let reg = registry();
        let md = "# Reproductor\n\nHola mundo. Es una aplicación de escritorio gratis para Windows con música y vídeos, sin cuentas.";
        let out = translate_with_registry(&reg, md, "en");
        assert!(out.translated);
        assert_eq!(out.source_lang, "es");
        assert_eq!(out.target_lang, "en");
        assert!(out.markdown.contains("# Player"), "{}", out.markdown);
        assert!(out.markdown.contains("Hello world."), "{}", out.markdown);
        assert!(out.markdown.contains("desktop application"), "{}", out.markdown);
        assert!(out.markdown.contains("free for Windows"), "{}", out.markdown);
        assert!(out.markdown.contains("without accounts"), "{}", out.markdown);
        assert!(out.terms_translated > 5);
    }

    #[test]
    fn translates_spanish_to_chinese_and_compacts_spaces() {
        let reg = registry();
        let md = "Hola mundo. Es una aplicación de escritorio gratis para Windows con música y vídeos, sin cuentas.";
        let out = translate_with_registry(&reg, md, "zh");
        assert!(out.translated);
        assert!(out.markdown.contains("桌面应用"), "{}", out.markdown);
        assert!(out.markdown.contains("无需账户"), "{}", out.markdown);
        assert!(out.markdown.contains("你好世界"), "{}", out.markdown);
        assert!(out.markdown.contains('，'), "{}", out.markdown);
        assert!(!out.markdown.contains("你好 世界"), "{}", out.markdown);
    }

    #[test]
    fn protects_code_links_images_and_tables() {
        let reg = registry();
        let md = "## Hola mundo\n\n```powershell\n# Hola mundo\nWrite-Host \"Hola mundo\"\n```\n\nUsa `hola mundo` y visita [hola mundo](https://example.com/hola/mundo) o ![Hola](docs/hola.png).\n\n| Hola | Mundo |\n| --- | --- |\n| música | vídeos |\n\n<div align=\"center\"><img src=\"docs/hola.png\" alt=\"hola mundo\"></div>\n\n    hola mundo indentado\n";
        let out = translate_with_registry(&reg, md, "en");
        assert!(out.translated);
        // Bloques protegidos intactos
        assert!(out.markdown.contains("```powershell\n# Hola mundo\nWrite-Host \"Hola mundo\"\n```"));
        assert!(out.markdown.contains("`hola mundo`"));
        assert!(out.markdown.contains("(https://example.com/hola/mundo)"));
        assert!(out.markdown.contains("![Hello](docs/hola.png)"));
        assert!(out.markdown.contains("<div align=\"center\"><img src=\"docs/hola.png\" alt=\"hola mundo\"></div>"));
        assert!(out.markdown.contains("    hola mundo indentado"));
        // Tabla traducida sin romper estructura
        assert!(out.markdown.contains("| Hello | World |"));
        assert!(out.markdown.contains("| music | videos |"));
        assert!(out.markdown.contains("| --- | --- |"));
        // Encabezado y enlace traducidos
        assert!(out.markdown.contains("## Hello world"));
        assert!(out.markdown.contains("[hello world](https://example.com/hola/mundo)"));
    }

    #[test]
    fn keeps_frontmatter_html_comments_and_raw_html_blocks() {
        let reg = registry();
        let md = "---\ntitle: Hola mundo\n---\n\n<!-- Hola mundo -->\n\n<pre>\nHola mundo\n</pre>\n\nHola mundo. Es una aplicación de escritorio para Windows con música y vídeos.\n";
        let out = translate_with_registry(&reg, md, "en");
        assert!(out.translated);
        assert!(out.markdown.starts_with("---\ntitle: Hola mundo\n---\n"));
        assert!(out.markdown.contains("<!-- Hola mundo -->"));
        assert!(out.markdown.contains("<pre>\nHola mundo\n</pre>"));
        assert!(out.markdown.trim_end().ends_with("Hello world. Is a desktop application for Windows with music and videos."), "{}", out.markdown);
    }

    #[test]
    fn keeps_unknown_words_urls_emails_and_entities() {
        let reg = registry();
        let md = "MoHov &amp; Hovilden: https://github.com/Hovilden/MoHov. Contacto usuario@correo.com. Tauri 2 y Rust.";
        let out = translate_with_registry(&reg, md, "en");
        assert!(out.markdown.contains("MoHov &amp; Hovilden"));
        assert!(out.markdown.contains("https://github.com/Hovilden/MoHov"));
        assert!(out.markdown.contains("usuario@correo.com"));
        assert!(out.markdown.contains("Tauri 2"));
        assert!(out.markdown.contains("Rust"));
    }

    #[test]
    fn translates_english_to_spanish_and_chinese() {
        let reg = registry();
        let md = "The video player of your music. A desktop application.";
        let es = translate_with_registry(&reg, md, "es");
        assert!(es.translated);
        assert!(es.markdown.contains("El reproductor de video de tu música"), "{}", es.markdown);
        assert!(es.markdown.contains("aplicación de escritorio"), "{}", es.markdown);
        let zh = translate_with_registry(&reg, md, "zh");
        assert!(zh.translated);
        assert!(zh.markdown.contains("视频播放器"));
        assert!(zh.markdown.contains("音乐"));
    }

    #[test]
    fn translates_chinese_source() {
        let reg = registry();
        let md = "# 本地视频播放器\n\n支持 Windows 和 Linux，没有账户。";
        let en = translate_with_registry(&reg, md, "en");
        assert!(en.translated, "{:?}", en);
        assert!(en.markdown.contains("local video player"), "{}", en.markdown);
        assert!(en.markdown.contains("supports Windows"), "{}", en.markdown);
        assert!(en.markdown.contains("without accounts"), "{}", en.markdown);
        assert!(en.markdown.contains("and Linux"), "{}", en.markdown);
    }

    #[test]
    fn handles_same_language_missing_pack_and_unknown_language() {
        let reg = registry();
        let es_md = "Hola mundo. Es una aplicación de escritorio para Windows con música y vídeos.";
        let same = translate_with_registry(&reg, es_md, "es");
        assert!(!same.translated);
        assert_eq!(same.reason.as_deref(), Some("same_language"));
        assert_eq!(same.markdown, es_md);
        let missing = translate_with_registry(&reg, es_md, "ja");
        assert!(!missing.translated);
        assert_eq!(missing.reason.as_deref(), Some("no_pack"));
        let unknown = translate_with_registry(&reg, "12345 !!!", "en");
        assert!(!unknown.translated);
        assert_eq!(unknown.reason.as_deref(), Some("unknown_language"));
    }

    #[test]
    fn preserves_crlf_and_markdown_versions() {
        let reg = registry();
        let md = "# Hola mundo\r\n\r\nVersión v1.2.3 y 12:30, 1,000 cosas. Hola mundo.\r\n";
        let out = translate_with_registry(&reg, md, "zh");
        assert!(out.translated);
        assert!(out.markdown.contains("\r\n"));
        assert!(out.markdown.contains("v1.2.3"));
        assert!(out.markdown.contains("12:30"));
        assert!(out.markdown.contains("1,000"));
    }

    #[test]
    fn user_packs_override_and_extend_and_invalid_files_are_ignored() {
        let dir = std::env::temp_dir().join(format!("suithov-tr-test-{}", std::process::id()));
        let packs_dir = dir.join("langpacks");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&packs_dir).unwrap();
        std::fs::write(packs_dir.join("en.json"), r#"{"code":"en","name":"English+","native_name":"English","version":2,"source_languages":{"es":{"words":{"hola":"hi there"}}}}"#).unwrap();
        std::fs::write(packs_dir.join("ja.json"), r#"{"code":"ja","name":"Japanese","native_name":"日本語","version":1,"source_languages":{"es":{"words":{"hola":"こんにちは","mundo":"世界","es":"です"}}}}"#).unwrap();
        std::fs::write(packs_dir.join("roto.json"), "{ not json").unwrap();
        std::fs::write(packs_dir.join("vacio.json"), r#"{"code":"xx","source_languages":{}}"#).unwrap();
        let reg = LangpackRegistry::load(&dir);
        assert!(reg.has("ja"));
        assert!(reg.has("en"));
        assert!(reg.has("es"), "los paquetes integrados siguen disponibles");
        assert_eq!(reg.errors.len(), 2);
        let en = reg.get("en").unwrap();
        assert!(!en.builtin);
        assert_eq!(en.name, "English+");
        let ja = reg.get("ja").unwrap().info();
        assert_eq!(ja.native_name, "日本語");
        assert_eq!(ja.entry_count, 3);
        // El paquete de usuario sobrescribe "hola" y conserva el resto de palabras integradas.
        let md = "Hola mundo. Es una aplicación de escritorio para Windows con música y vídeos.";
        let out = translate_with_registry(&reg, md, "en");
        assert!(out.markdown.contains("Hi there"), "{}", out.markdown);
        assert!(out.markdown.contains("desktop application"), "{}", out.markdown);
        // El nuevo idioma aparece en el listado.
        let infos = reg.list();
        assert_eq!(infos.iter().map(|i| i.code.as_str()).collect::<Vec<_>>(), vec!["es", "en", "zh", "ja"]);
        // La firma cambia cuando cambia el paquete (invalida cachés de traducción).
        let builtin = LangpackRegistry::load(&std::env::temp_dir().join(format!("suithov-empty-{}", std::process::id())));
        assert_ne!(reg.signature("en"), builtin.signature("en"));
        assert_eq!(reg.signature("ja"), reg.signature("ja"));
        assert_ne!(reg.signature("ja"), reg.signature("zh"));
        assert_eq!(reg.signature("inexistente"), "");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn builtin_packs_are_valid_and_cover_three_languages() {
        let dir = std::env::temp_dir().join(format!("suithov-builtin-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let reg = LangpackRegistry::load(&dir);
        let infos = reg.list();
        let codes: Vec<&str> = infos.iter().map(|i| i.code.as_str()).collect();
        assert_eq!(codes, vec!["es", "en", "zh"]);
        for info in &infos {
            assert!(info.entry_count >= 150, "{} tiene solo {} entradas", info.code, info.entry_count);
            assert!(info.builtin);
        }
        for (target, sources) in [("en", vec!["es", "zh"]), ("es", vec!["en", "zh"]), ("zh", vec!["es", "en"])] {
            let pack = reg.get(target).unwrap();
            for src in sources {
                let g = pack.sources.get(src).unwrap_or_else(|| panic!("{target} no tiene glosario desde {src}"));
                assert!(g.words.len() + g.phrases.len() >= 40, "{target}<-{src} muy pequeño");
            }
        }
        // Una muestra real de README en español debe traducirse a ambos idiomas.
        let es = "# MoHov\n\n**Tu biblioteca. Tu reproductor. Sin cuentas.**\n\nMoHov es una aplicación de escritorio para Windows que convierte tus carpetas de películas y series en una biblioteca cinematográfica lista para usar. Funciona por sí sola, sin Jellyfin, sin cuentas y sin servidores.";
        let en = translate_with_registry(&reg, es, "en");
        assert!(en.translated);
        assert!(en.markdown.to_lowercase().contains("your library"), "{}", en.markdown);
        assert!(en.markdown.to_lowercase().contains("desktop application"), "{}", en.markdown);
        let zh = translate_with_registry(&reg, es, "zh");
        assert!(zh.translated);
        assert!(zh.markdown.contains("桌面应用"), "{}", zh.markdown);
        assert!(zh.markdown.contains("无需账户"), "{}", zh.markdown);
    }
}
