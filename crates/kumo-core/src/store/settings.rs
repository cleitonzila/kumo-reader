//! Global settings and per-book overrides.

use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

use super::{BookId, Store, db_error};
use crate::error::CoreError;

#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Mode {
    Single,
    Double,
    Continuous,
}

#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Direction {
    Ltr,
    Rtl,
}

#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Fit {
    Window,
    Width,
    Height,
    Original,
}

#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Theme {
    System,
    Light,
    Dark,
}

#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub theme: Theme,
    pub default_mode: Mode,
    pub default_direction: Direction,
    pub default_fit: Fit,
    pub cover_alone: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: Theme::System,
            default_mode: Mode::Single,
            default_direction: Direction::Ltr,
            default_fit: Fit::Window,
            cover_alone: true,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    pub theme: Option<Theme>,
    pub default_mode: Option<Mode>,
    pub default_direction: Option<Direction>,
    pub default_fit: Option<Fit>,
    pub cover_alone: Option<bool>,
}

#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export, optional_fields))]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookSettingsPatch {
    pub mode: Option<Mode>,
    pub direction: Option<Direction>,
    pub fit: Option<Fit>,
    pub cover_alone: Option<bool>,
}

#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveSettings {
    pub mode: Mode,
    pub direction: Direction,
    pub fit: Fit,
    pub cover_alone: bool,
}

impl Store {
    fn setting_value<T: serde::de::DeserializeOwned>(
        &self,
        key: &str,
    ) -> Result<Option<T>, CoreError> {
        let raw: Option<String> = self
            .conn
            .query_row("SELECT value FROM setting WHERE key = ?1", [key], |r| {
                r.get(0)
            })
            .optional()
            .map_err(db_error)?;
        Ok(raw.and_then(|v| serde_json::from_str(&v).ok()))
    }

    fn put_setting<T: serde::Serialize>(&self, key: &str, value: &T) -> Result<(), CoreError> {
        let v = serde_json::to_string(value).expect("settings serialize");
        self.conn
            .execute(
                "INSERT INTO setting (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, v],
            )
            .map_err(db_error)?;
        Ok(())
    }

    pub fn settings(&self) -> Result<Settings, CoreError> {
        let d = Settings::default();
        Ok(Settings {
            theme: self.setting_value::<Theme>("theme")?.unwrap_or(d.theme),
            default_mode: self
                .setting_value::<Mode>("defaultMode")?
                .unwrap_or(d.default_mode),
            default_direction: self
                .setting_value::<Direction>("defaultDirection")?
                .unwrap_or(d.default_direction),
            default_fit: self
                .setting_value::<Fit>("defaultFit")?
                .unwrap_or(d.default_fit),
            cover_alone: self
                .setting_value::<bool>("coverAlone")?
                .unwrap_or(d.cover_alone),
        })
    }

    pub fn update_settings(&self, patch: SettingsPatch) -> Result<Settings, CoreError> {
        if let Some(v) = patch.theme {
            self.put_setting("theme", &v)?;
        }
        if let Some(v) = patch.default_mode {
            self.put_setting("defaultMode", &v)?;
        }
        if let Some(v) = patch.default_direction {
            self.put_setting("defaultDirection", &v)?;
        }
        if let Some(v) = patch.default_fit {
            self.put_setting("defaultFit", &v)?;
        }
        if let Some(v) = patch.cover_alone {
            self.put_setting("coverAlone", &v)?;
        }
        self.settings()
    }

    pub fn set_book_settings(
        &self,
        id: BookId,
        patch: BookSettingsPatch,
    ) -> Result<EffectiveSettings, CoreError> {
        self.book(id)?;
        self.conn
            .execute(
                "INSERT INTO book_settings (book_id, mode, direction, fit, cover_alone) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(book_id) DO UPDATE SET
                   mode = COALESCE(excluded.mode, book_settings.mode),
                   direction = COALESCE(excluded.direction, book_settings.direction),
                   fit = COALESCE(excluded.fit, book_settings.fit),
                   cover_alone = COALESCE(excluded.cover_alone, book_settings.cover_alone)",
                params![
                    id,
                    patch.mode.map(json),
                    patch.direction.map(json),
                    patch.fit.map(json),
                    patch.cover_alone
                ],
            )
            .map_err(db_error)?;
        self.effective_settings(id)
    }

    /// Per-book override where set, else the current global default (D-17).
    pub fn effective_settings(&self, id: BookId) -> Result<EffectiveSettings, CoreError> {
        self.book(id)?;
        let g = self.settings()?;
        let row = self
            .conn
            .query_row(
                "SELECT mode, direction, fit, cover_alone FROM book_settings WHERE book_id = ?1",
                [id],
                |r| {
                    Ok((
                        r.get::<_, Option<String>>(0)?,
                        r.get::<_, Option<String>>(1)?,
                        r.get::<_, Option<String>>(2)?,
                        r.get::<_, Option<bool>>(3)?,
                    ))
                },
            )
            .optional()
            .map_err(db_error)?
            .unwrap_or_default();
        Ok(EffectiveSettings {
            mode: row.0.and_then(parse).unwrap_or(g.default_mode),
            direction: row.1.and_then(parse).unwrap_or(g.default_direction),
            fit: row.2.and_then(parse).unwrap_or(g.default_fit),
            cover_alone: row.3.unwrap_or(g.cover_alone),
        })
    }
}

fn json<T: serde::Serialize>(v: T) -> String {
    serde_json::to_string(&v).expect("enum serializes")
}

fn parse<T: serde::de::DeserializeOwned>(s: String) -> Option<T> {
    serde_json::from_str(&s).ok()
}
