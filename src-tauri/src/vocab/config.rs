//! `vocab-config.json`, shared with vocab-service.
//!
//! The file is kept as a JSON object so that saving the UI part never drops the
//! keys only the service reads (`stoplist`, `anki`, `jlpt_path`, ...).

use std::io;
use std::path::{Path, PathBuf};

use serde_json::{Map, Value};

use crate::vocab::dto::{TokenKind, VocabUiConfig, VocabUiPatch};

const DEFAULT_PORT: u16 = 8766;
const PANEL_MIN: u32 = 280;
const PANEL_MAX: u32 = 560;
const PANEL_DEFAULT: u32 = 412;

#[derive(Debug, Clone)]
pub struct VocabConfig {
    path: PathBuf,
    raw: Map<String, Value>,
}

impl VocabConfig {
    /// The config file inside `<app data dir>/vocab`.
    pub fn path(vocab_dir: &Path) -> PathBuf {
        vocab_dir.join("vocab-config.json")
    }

    /// Missing or invalid file → defaults; invalid values fall back one by one.
    pub fn load(path: &Path) -> Self {
        let raw = std::fs::read_to_string(path)
            .ok()
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .and_then(|v| match v {
                Value::Object(m) => Some(m),
                _ => None,
            })
            .unwrap_or_default();
        Self {
            path: path.to_path_buf(),
            raw,
        }
    }

    fn u64_or(&self, key: &str, default: u64) -> u64 {
        self.raw.get(key).and_then(Value::as_u64).unwrap_or(default)
    }

    fn bool_or(&self, key: &str, default: bool) -> bool {
        self.raw
            .get(key)
            .and_then(Value::as_bool)
            .unwrap_or(default)
    }

    pub fn service_port(&self) -> u16 {
        u16::try_from(self.u64_or("service_port", DEFAULT_PORT.into()))
            .ok()
            .filter(|p| *p != 0)
            .unwrap_or(DEFAULT_PORT)
    }

    fn strings(&self, key: &str) -> Vec<String> {
        self.raw
            .get(key)
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(|v| v.as_str().map(String::from))
                    .collect()
            })
            .unwrap_or_default()
    }

    /// Kinds this build does not know are skipped, like any other invalid value.
    fn kinds(&self, key: &str) -> Vec<TokenKind> {
        self.strings(key)
            .into_iter()
            .filter_map(|s| serde_json::from_value(Value::String(s)).ok())
            .filter(|k| *k != TokenKind::Unknown)
            .collect()
    }

    pub fn ui(&self) -> VocabUiConfig {
        VocabUiConfig {
            hide_jlpt_levels: self.strings("hide_jlpt_levels"),
            hide_kinds: self.kinds("hide_kinds"),
            hide_in_anki: self.bool_or("hide_in_anki", true),
            panel_open: self.bool_or("panel_open", false),
            panel_width: clamp_width(self.u64_or("panel_width", PANEL_DEFAULT.into())),
            panel_min: PANEL_MIN,
            panel_max: PANEL_MAX,
            prefetch_pages: self.u64_or("prefetch_pages", 5).min(50) as u32,
            service_port: self.service_port(),
            config_path: self.path.display().to_string(),
        }
    }

    /// Applies `patch` to the file on disk, keeping every other key, and returns the new UI part.
    /// A file that exists but does not parse is never overwritten: it holds the user's hand edits.
    pub fn update_ui(path: &Path, patch: VocabUiPatch) -> io::Result<VocabUiConfig> {
        if let Ok(text) = std::fs::read_to_string(path)
            && !matches!(serde_json::from_str::<Value>(&text), Ok(Value::Object(_)))
        {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                format!("{} is not valid JSON; fix it by hand", path.display()),
            ));
        }
        let mut c = Self::load(path);
        if let Some(v) = patch.hide_jlpt_levels {
            c.raw.insert("hide_jlpt_levels".into(), Value::from(v));
        }
        if let Some(v) = patch.hide_kinds {
            c.raw.insert("hide_kinds".into(), serde_json::to_value(v)?);
        }
        if let Some(v) = patch.hide_in_anki {
            c.raw.insert("hide_in_anki".into(), Value::from(v));
        }
        if let Some(v) = patch.panel_open {
            c.raw.insert("panel_open".into(), Value::from(v));
        }
        if let Some(v) = patch.panel_width {
            c.raw
                .insert("panel_width".into(), Value::from(clamp_width(v.into())));
        }
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let tmp = path.with_extension("json.tmp");
        std::fs::write(
            &tmp,
            serde_json::to_vec_pretty(&Value::Object(c.raw.clone()))?,
        )?;
        std::fs::rename(&tmp, path)?;
        Ok(c.ui())
    }
}

fn clamp_width(w: u64) -> u32 {
    w.clamp(PANEL_MIN.into(), PANEL_MAX.into()) as u32
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vocab::dto::VocabUiPatch;
    use tempfile::TempDir;

    fn file(dir: &TempDir) -> PathBuf {
        VocabConfig::path(dir.path())
    }

    #[test]
    fn missing_file_gives_defaults() {
        let dir = TempDir::new().unwrap();
        let c = VocabConfig::load(&file(&dir));
        assert_eq!(c.service_port(), 8766);
        let ui = c.ui();
        assert!(
            ui.hide_jlpt_levels.is_empty(),
            "every level shown by default"
        );
        assert!(ui.hide_in_anki);
        assert!(!ui.panel_open);
        assert_eq!(ui.panel_width, 412);
        assert_eq!(ui.prefetch_pages, 5);
    }

    #[test]
    fn invalid_json_gives_defaults() {
        let dir = TempDir::new().unwrap();
        std::fs::write(file(&dir), "{not json").unwrap();
        assert_eq!(VocabConfig::load(&file(&dir)).ui().panel_width, 412);
        std::fs::write(file(&dir), r#"{"service_port": "abc", "panel_width": -3}"#).unwrap();
        let c = VocabConfig::load(&file(&dir));
        assert_eq!(c.service_port(), 8766);
        assert_eq!(c.ui().panel_width, 412);
    }

    #[test]
    fn reads_values_written_by_the_user() {
        let dir = TempDir::new().unwrap();
        std::fs::write(
            file(&dir),
            r#"{"service_port": 9999, "hide_jlpt_levels": ["N5"], "prefetch_pages": 2}"#,
        )
        .unwrap();
        let c = VocabConfig::load(&file(&dir));
        assert_eq!(c.service_port(), 9999);
        assert_eq!(c.ui().hide_jlpt_levels, vec!["N5"]);
        assert_eq!(c.ui().prefetch_pages, 2);
    }

    #[test]
    fn update_keeps_unknown_keys() {
        let dir = TempDir::new().unwrap();
        std::fs::write(
            file(&dir),
            r#"{"stoplist": ["する"], "anki": {"deck": "mining"}, "x": 1}"#,
        )
        .unwrap();
        let ui = VocabConfig::update_ui(
            &file(&dir),
            VocabUiPatch {
                panel_open: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(ui.panel_open);
        let raw: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(file(&dir)).unwrap()).unwrap();
        assert_eq!(raw["stoplist"][0], "する");
        assert_eq!(raw["anki"]["deck"], "mining");
        assert_eq!(raw["x"], 1);
        assert_eq!(raw["panel_open"], true);
        assert!(VocabConfig::load(&file(&dir)).ui().panel_open);
    }

    #[test]
    fn update_never_overwrites_a_file_it_cannot_parse() {
        let dir = TempDir::new().unwrap();
        let broken = r#"{"service_port": 9000, "anki": {"deck": "mining"},}"#;
        std::fs::write(file(&dir), broken).unwrap();
        let r = VocabConfig::update_ui(
            &file(&dir),
            VocabUiPatch {
                panel_open: Some(true),
                ..Default::default()
            },
        );
        assert!(r.is_err());
        assert_eq!(std::fs::read_to_string(file(&dir)).unwrap(), broken);
    }

    #[test]
    fn panel_width_is_clamped() {
        let dir = TempDir::new().unwrap();
        let ui = VocabConfig::update_ui(
            &file(&dir),
            VocabUiPatch {
                panel_width: Some(9000),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(ui.panel_width, 560);
        let ui = VocabConfig::update_ui(
            &file(&dir),
            VocabUiPatch {
                panel_width: Some(10),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(ui.panel_width, 280);
    }

    #[test]
    fn update_creates_missing_parent_dir() {
        let dir = TempDir::new().unwrap();
        let path = VocabConfig::path(&dir.path().join("vocab"));
        VocabConfig::update_ui(
            &path,
            VocabUiPatch {
                hide_in_anki: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(!VocabConfig::load(&path).ui().hide_in_anki);
    }

    #[test]
    fn hide_kinds_defaults_empty_and_round_trips() {
        let dir = TempDir::new().unwrap();
        assert!(VocabConfig::load(&file(&dir)).ui().hide_kinds.is_empty());
        std::fs::write(
            file(&dir),
            r#"{"hide_kinds": ["grammar", 3, "emoji", "sfx"]}"#,
        )
        .unwrap();
        assert_eq!(
            VocabConfig::load(&file(&dir)).ui().hide_kinds,
            vec![TokenKind::Grammar, TokenKind::Sfx]
        );
    }

    #[test]
    fn ui_patch_hide_kinds_is_written() {
        let dir = TempDir::new().unwrap();
        let ui = VocabConfig::update_ui(
            &file(&dir),
            VocabUiPatch {
                hide_kinds: Some(vec![TokenKind::Name]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(ui.hide_kinds, vec![TokenKind::Name]);
        let raw = std::fs::read_to_string(file(&dir)).unwrap();
        assert!(raw.contains(r#""name""#), "{raw}");
        assert_eq!(
            VocabConfig::load(&file(&dir)).ui().hide_kinds,
            vec![TokenKind::Name]
        );
    }
}
