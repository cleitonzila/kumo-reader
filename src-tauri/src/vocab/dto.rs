//! Vocabulary types. Page models come from the service in snake_case and go to
//! the UI in camelCase, like every other IPC type.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct VocabBox {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct VocabBalloon {
    pub id: String,
    pub r#box: VocabBox,
    pub vertical: bool,
    pub text: String,
    /// Every piece of `text` in order; empty for results from an older service.
    #[serde(default)]
    pub tokens: Vec<VocabToken>,
}

/// One piece of a balloon.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct VocabToken {
    pub surface: String,
    pub lemma: String,
    pub reading: Option<String>,
    pub kind: TokenKind,
    pub pos: String,
    pub jlpt: Option<String>,
    pub meanings: Vec<String>,
    pub source: Option<TokenSource>,
}

// The enums below mirror values vocab-service sends. `Unknown` catches a value a newer
// service adds, so one new string never fails a whole page or /health.

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum TokenKind {
    Word,
    Grammar,
    Sfx,
    Name,
    Punct,
    #[serde(other)]
    Unknown,
}

/// Where a name came from: detected from a translation, or marked by the reader.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum TokenSource {
    Auto,
    User,
    #[serde(other)]
    Unknown,
}

/// English text per balloon id.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct VocabTranslation {
    pub page_hash: String,
    pub translations: BTreeMap<String, String>,
    /// The translation revealed new character names: the page should be asked for again.
    #[serde(default)]
    pub names_added: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct VocabWord {
    pub lemma: String,
    pub surface: Vec<String>,
    pub reading: Option<String>,
    pub meanings: Vec<String>,
    pub pos: String,
    pub jlpt: Option<String>,
    pub common: bool,
    pub balloon_ids: Vec<String>,
    pub sentence: String,
    pub in_anki: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
#[ts(export, rename_all = "camelCase")]
pub struct VocabPage {
    pub page_hash: String,
    pub width: i32,
    pub height: i32,
    pub balloons: Vec<VocabBalloon>,
    pub words: Vec<VocabWord>,
}

/// Lifecycle state of the service.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct VocabStatus {
    pub state: ServiceState,
    pub reason: Option<VocabReason>,
    pub device: Option<String>,
    /// Translation has its own lifecycle.
    pub translation: Option<TranslationState>,
    pub translation_reason: Option<VocabReason>,
}

/// `starting` and `installing` come only from the app; the app also sets `unavailable`
/// when it cannot start the service. The rest are mirrored from /health.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ServiceState {
    #[default]
    Starting,
    Installing,
    DownloadingModels,
    Loading,
    Ready,
    Unavailable,
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum TranslationState {
    Loading,
    Ready,
    Unavailable,
    #[serde(other)]
    Unknown,
}

/// Why the service or its translation is unavailable. `PortBusy`, `UvMissing`, `InstallFailed`
/// and `Crashed` come only from the app; `OfflineFirstRun` from both the app and the service.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum VocabReason {
    PortBusy,
    UvMissing,
    InstallFailed,
    Crashed,
    OfflineFirstRun,
    ModelError,
    UnsupportedPlatform,
    #[serde(other)]
    Unknown,
}

/// Error returned by vocab commands; `code` is a service error code or `unreachable`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct VocabError {
    pub code: String,
    pub message: String,
}

impl VocabError {
    /// The service did not answer: the supervisor checks on it.
    pub const UNREACHABLE: &str = "unreachable";
    pub const MODELS_NOT_READY: &str = "models_not_ready";
    pub const NOT_FOUND: &str = "not_found";

    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
        }
    }
}

/// The part of `vocab-config.json` the UI reads.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct VocabUiConfig {
    pub hide_jlpt_levels: Vec<String>,
    /// Token kinds the panel hides: grammar, sfx, name.
    pub hide_kinds: Vec<TokenKind>,
    pub hide_in_anki: bool,
    pub panel_open: bool,
    pub panel_width: u32,
    /// Bounds `panel_width` is clamped to when saved.
    pub panel_min: u32,
    pub panel_max: u32,
    pub prefetch_pages: u32,
    pub service_port: u16,
    /// Where the user edits the settings the UI does not show (port, Anki, stoplist).
    pub config_path: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct VocabUiPatch {
    #[ts(optional)]
    pub hide_jlpt_levels: Option<Vec<String>>,
    #[ts(optional)]
    pub hide_kinds: Option<Vec<TokenKind>>,
    #[ts(optional)]
    pub hide_in_anki: Option<bool>,
    #[ts(optional)]
    pub panel_open: Option<bool>,
    #[ts(optional)]
    pub panel_width: Option<u32>,
}

#[cfg(test)]
mod tests {
    use super::*;

    const SERVICE_JSON: &str = r#"{
      "page_hash": "abc", "width": 1654, "height": 2339,
      "balloons": [{"id": "b0", "box": {"x": 120, "y": 340, "w": 180, "h": 420},
                    "vertical": true, "text": "お前はもう死んでいる"}],
      "words": [{"lemma": "死ぬ", "surface": ["死んで"], "reading": "しぬ",
                 "meanings": ["to die", "to pass away"], "pos": "動詞", "jlpt": "N5",
                 "common": true, "balloon_ids": ["b0"], "sentence": "お前はもう死んでいる",
                 "in_anki": false}]
    }"#;

    #[test]
    fn page_deserializes_from_service_json() {
        let page: VocabPage = serde_json::from_str(SERVICE_JSON).unwrap();
        assert_eq!(page.balloons[0].r#box.h, 420);
        assert_eq!(page.words[0].balloon_ids, vec!["b0"]);
        assert_eq!(page.words[0].jlpt.as_deref(), Some("N5"));
    }

    #[test]
    fn page_serializes_camel_case_for_the_ui() {
        let page: VocabPage = serde_json::from_str(SERVICE_JSON).unwrap();
        let v = serde_json::to_value(&page).unwrap();
        assert!(v.get("pageHash").is_some());
        assert!(v["words"][0].get("balloonIds").is_some());
        assert!(v["words"][0].get("inAnki").is_some());
        assert!(v["balloons"][0].get("box").is_some());
    }

    const TOKENS_JSON: &str = r#"{
      "page_hash": "abc", "width": 1, "height": 1,
      "balloons": [{"id": "b0", "box": {"x": 0, "y": 0, "w": 1, "h": 1}, "vertical": true,
                    "text": "家が", "tokens": [
          {"surface": "家", "lemma": "家", "reading": "いえ", "kind": "word", "pos": "名詞",
           "jlpt": "N5", "meanings": ["house"]},
          {"surface": "が", "lemma": "が", "reading": null, "kind": "grammar", "pos": "助詞",
           "jlpt": null, "meanings": ["indicates the subject"]}]}],
      "words": []
    }"#;

    #[test]
    fn page_with_tokens_serializes_camel_case() {
        let page: VocabPage = serde_json::from_str(TOKENS_JSON).unwrap();
        assert_eq!(page.balloons[0].tokens[1].kind, TokenKind::Grammar);
        let v = serde_json::to_value(&page).unwrap();
        assert_eq!(v["balloons"][0]["tokens"][0]["surface"], "家");
        assert_eq!(v["balloons"][0]["tokens"][0]["jlpt"], "N5");
    }

    #[test]
    fn translation_reads_names_added() {
        let t: VocabTranslation =
            serde_json::from_str(r#"{"page_hash": "a", "translations": {}, "names_added": true}"#)
                .unwrap();
        assert_eq!(serde_json::to_value(&t).unwrap()["namesAdded"], true);
        let old: VocabTranslation =
            serde_json::from_str(r#"{"page_hash": "a", "translations": {}}"#).unwrap();
        assert!(!old.names_added);
    }

    #[test]
    fn values_a_newer_service_adds_still_parse() {
        let t: VocabToken = serde_json::from_str(
            r#"{"surface":"x","lemma":"x","reading":null,"kind":"emoji","pos":"","jlpt":null,"meanings":[],"source":"llm"}"#,
        )
        .unwrap();
        assert_eq!(
            (t.kind, t.source),
            (TokenKind::Unknown, Some(TokenSource::Unknown))
        );
        let h: crate::vocab::client::Health = serde_json::from_str(
            r#"{"service":"kumo-vocab","state":"warming_up","reason":"gpu_lost","device":null,
                "translation":{"state":"paused","reason":"gpu_lost"}}"#,
        )
        .unwrap();
        let t = h.translation.unwrap();
        assert_eq!(
            (h.state, h.reason, t.state, t.reason),
            (
                ServiceState::Unknown,
                Some(VocabReason::Unknown),
                TranslationState::Unknown,
                Some(VocabReason::Unknown)
            )
        );
    }
}
