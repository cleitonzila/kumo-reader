//! HTTP client for vocab-service on 127.0.0.1.

use std::time::Duration;

use reqwest::multipart::{Form, Part};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use sha2::{Digest, Sha256};

use crate::vocab::dto::{
    ServiceState, TranslationState, VocabError, VocabPage, VocabReason, VocabTranslation,
};

const SHORT: Duration = Duration::from_secs(2);
const LONG: Duration = Duration::from_secs(60);

/// Japanese balloons read right to left whatever way the book turns its pages.
const TEXT_DIRECTION: &str = "rtl";

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Health {
    pub service: String,
    pub state: ServiceState,
    pub reason: Option<VocabReason>,
    pub device: Option<String>,
    /// Absent on a v1 service.
    pub translation: Option<HealthTranslation>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct HealthTranslation {
    pub state: TranslationState,
    pub reason: Option<VocabReason>,
}

#[derive(Debug, Clone)]
pub struct VocabClient {
    base: String,
    http: reqwest::Client,
}

pub fn page_hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn unreachable(e: impl std::fmt::Display) -> VocabError {
    VocabError::new(VocabError::UNREACHABLE, e.to_string())
}

fn page_form(image: Vec<u8>) -> Form {
    Form::new()
        .part("image", Part::bytes(image).file_name("page"))
        .text("direction", TEXT_DIRECTION)
}

#[derive(Deserialize)]
struct ErrorBody {
    error: String,
    message: String,
}

impl VocabClient {
    pub fn new(port: u16) -> Self {
        let http = reqwest::Client::builder()
            .no_proxy()
            // Local and cheap: never reuse a socket that may belong to a service that restarted.
            .pool_max_idle_per_host(0)
            .build()
            .expect("reqwest client builds without TLS");
        Self {
            base: format!("http://127.0.0.1:{port}"),
            http,
        }
    }

    async fn send<T: DeserializeOwned>(
        &self,
        req: reqwest::RequestBuilder,
        timeout: Duration,
    ) -> Result<Option<T>, VocabError> {
        let resp = req.timeout(timeout).send().await.map_err(unreachable)?;
        let status = resp.status();
        let bytes = resp.bytes().await.map_err(unreachable)?;
        if status.is_success() {
            return serde_json::from_slice(&bytes)
                .map(Some)
                .map_err(unreachable);
        }
        match serde_json::from_slice::<ErrorBody>(&bytes) {
            Ok(b)
                if b.error == VocabError::NOT_FOUND && status == reqwest::StatusCode::NOT_FOUND =>
            {
                Ok(None)
            }
            Ok(b) => Err(VocabError::new(&b.error, b.message)),
            Err(_) => Err(unreachable(format!("HTTP {status}"))),
        }
    }

    async fn expect<T: DeserializeOwned>(
        &self,
        req: reqwest::RequestBuilder,
        timeout: Duration,
    ) -> Result<T, VocabError> {
        self.send(req, timeout)
            .await?
            .ok_or_else(|| VocabError::new(VocabError::NOT_FOUND, "not found"))
    }

    async fn post<T: DeserializeOwned>(
        &self,
        route: &str,
        form: Form,
        timeout: Duration,
    ) -> Result<T, VocabError> {
        let req = self
            .http
            .post(format!("{}{route}", self.base))
            .multipart(form);
        self.expect(req, timeout).await
    }

    pub async fn health(&self) -> Result<Health, VocabError> {
        self.expect(self.http.get(format!("{}/health", self.base)), SHORT)
            .await
    }

    pub async fn analyze(&self, image: Vec<u8>) -> Result<VocabPage, VocabError> {
        self.post("/pages/analyze", page_form(image), LONG).await
    }

    pub async fn translate(&self, image: Vec<u8>) -> Result<VocabTranslation, VocabError> {
        self.post("/pages/translate", page_form(image), LONG).await
    }

    pub async fn add_name(&self, surface: &str) -> Result<(), VocabError> {
        self.name_form("/names", surface).await
    }

    pub async fn remove_name(&self, surface: &str) -> Result<(), VocabError> {
        self.name_form("/names/remove", surface).await
    }

    async fn name_form(&self, route: &str, surface: &str) -> Result<(), VocabError> {
        let form = Form::new().text("surface", surface.to_owned());
        self.post::<serde_json::Value>(route, form, SHORT)
            .await
            .map(|_| ())
    }

    pub async fn prefetch(&self, images: Vec<Vec<u8>>) -> Result<u32, VocabError> {
        #[derive(Deserialize)]
        struct Queued {
            queued: u32,
        }
        let mut form = Form::new().text("direction", TEXT_DIRECTION);
        for (i, img) in images.into_iter().enumerate() {
            form = form.part("images", Part::bytes(img).file_name(format!("page{i}")));
        }
        Ok(self
            .post::<Queued>("/pages/prefetch", form, LONG)
            .await?
            .queued)
    }

    pub async fn clear_prefetch(&self) -> Result<u32, VocabError> {
        #[derive(Deserialize)]
        struct Cleared {
            cleared: u32,
        }
        let req = self.http.delete(format!("{}/pages/prefetch", self.base));
        Ok(self.expect::<Cleared>(req, SHORT).await?.cleared)
    }

    pub async fn cached_page(&self, hash: &str) -> Result<Option<VocabPage>, VocabError> {
        let url = format!("{}/pages/{hash}?direction={TEXT_DIRECTION}", self.base);
        self.send(self.http.get(url), SHORT).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vocab::testutil::{PAGE_JSON, fake_service, health_json};
    use std::sync::Arc;
    use tauri::async_runtime::block_on;

    #[test]
    fn health_parses() {
        let port = fake_service(Arc::new(|_| (200, health_json("loading", None))));
        let h = block_on(VocabClient::new(port).health()).unwrap();
        assert_eq!(h.service, "kumo-vocab");
        assert_eq!(h.state, ServiceState::Loading);
        assert_eq!(h.device.as_deref(), Some("mps"));
    }

    #[test]
    fn analyze_sends_multipart_image_and_direction() {
        let port = fake_service(Arc::new(|seen| {
            assert_eq!(seen.method, "POST");
            assert_eq!(seen.url, "/pages/analyze");
            let body = String::from_utf8_lossy(&seen.body);
            assert!(body.contains("name=\"image\""), "{body}");
            assert!(body.contains("rtl"), "{body}");
            assert!(body.contains("PNGDATA"), "{body}");
            (200, PAGE_JSON.into())
        }));
        let page = block_on(VocabClient::new(port).analyze(b"PNGDATA".to_vec())).unwrap();
        assert_eq!(page.words[0].lemma, "死ぬ");
    }

    #[test]
    fn prefetch_and_clear_return_counts() {
        let port = fake_service(Arc::new(|seen| match seen.method.as_str() {
            "POST" => {
                let body = String::from_utf8_lossy(&seen.body);
                assert_eq!(body.matches("name=\"images\"").count(), 2, "{body}");
                (202, r#"{"queued": 2}"#.into())
            }
            _ => (200, r#"{"cleared": 3}"#.into()),
        }));
        let c = VocabClient::new(port);
        assert_eq!(
            block_on(c.prefetch(vec![b"a".to_vec(), b"b".to_vec()])).unwrap(),
            2
        );
        assert_eq!(block_on(c.clear_prefetch()).unwrap(), 3);
    }

    #[test]
    fn cached_page_404_is_none() {
        let port = fake_service(Arc::new(|seen| {
            if seen.url.starts_with("/pages/known") {
                assert!(seen.url.ends_with("direction=rtl"), "{}", seen.url);
                (200, PAGE_JSON.into())
            } else {
                (404, r#"{"error":"not_found","message":"x"}"#.into())
            }
        }));
        let c = VocabClient::new(port);
        assert!(block_on(c.cached_page("unknown")).unwrap().is_none());
        assert!(block_on(c.cached_page("known")).unwrap().is_some());
    }

    #[test]
    fn service_error_json_maps_code() {
        let port = fake_service(Arc::new(|_| {
            (
                503,
                r#"{"error":"models_not_ready","message":"loading"}"#.into(),
            )
        }));
        let e = block_on(VocabClient::new(port).analyze(vec![1])).unwrap_err();
        assert_eq!(e.code, "models_not_ready");
        assert_eq!(e.message, "loading");
    }

    #[test]
    fn connection_refused_is_unreachable() {
        let port = std::net::TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let e = block_on(VocabClient::new(port).health()).unwrap_err();
        assert_eq!(e.code, "unreachable");
    }

    #[test]
    fn slow_health_times_out_as_unreachable() {
        let port = fake_service(Arc::new(|_| {
            std::thread::sleep(std::time::Duration::from_secs(3));
            (200, health_json("ready", None))
        }));
        let t = std::time::Instant::now();
        let e = block_on(VocabClient::new(port).health()).unwrap_err();
        assert_eq!(e.code, "unreachable");
        assert!(t.elapsed() < std::time::Duration::from_millis(2800));
    }

    #[test]
    fn page_hash_matches_python() {
        assert_eq!(
            page_hash(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn translate_returns_translations_from_the_service() {
        let port = fake_service(Arc::new(|seen| {
            assert_eq!(seen.method, "POST");
            assert_eq!(seen.url, "/pages/translate");
            let body = String::from_utf8_lossy(&seen.body);
            assert!(
                body.contains("name=\"image\"") && body.contains("rtl"),
                "{body}"
            );
            (
                200,
                r#"{"page_hash": "abc", "translations": {"b0": "EN: 死ぬ"}}"#.into(),
            )
        }));
        let t = block_on(VocabClient::new(port).translate(b"IMG".to_vec())).unwrap();
        assert_eq!(t.translations["b0"], "EN: 死ぬ");
    }

    #[test]
    fn add_name_posts_the_surface() {
        let port = fake_service(Arc::new(|seen| {
            assert_eq!(
                (seen.method.as_str(), seen.url.as_str()),
                ("POST", "/names")
            );
            let body = String::from_utf8_lossy(&seen.body);
            assert!(
                body.contains("name=\"surface\"") && body.contains("ふにふら"),
                "{body}"
            );
            (
                200,
                r#"{"surface":"ふにふら","gloss":"Funifura","source":"user"}"#.into(),
            )
        }));
        block_on(VocabClient::new(port).add_name("ふにふら")).unwrap();
    }

    #[test]
    fn remove_name_posts_to_remove() {
        let port = fake_service(Arc::new(|seen| {
            assert_eq!(seen.url, "/names/remove");
            assert!(String::from_utf8_lossy(&seen.body).contains("ふにふら"));
            (200, r#"{"removed": true}"#.into())
        }));
        block_on(VocabClient::new(port).remove_name("ふにふら")).unwrap();
    }

    #[test]
    fn health_parses_translation_state() {
        let port = fake_service(Arc::new(|_| {
            (
                200,
                r#"{"status":"ok","service":"kumo-vocab","state":"ready","device":"mps",
                    "models_loaded":true,
                    "translation":{"state":"unavailable","reason":"unsupported_platform"}}"#
                    .into(),
            )
        }));
        let h = block_on(VocabClient::new(port).health()).unwrap();
        let t = h.translation.unwrap();
        assert_eq!(
            (t.state, t.reason),
            (
                TranslationState::Unavailable,
                Some(VocabReason::UnsupportedPlatform)
            )
        );
    }
}
