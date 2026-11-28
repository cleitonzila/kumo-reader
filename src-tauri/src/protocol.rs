//! The `kumo` URI scheme that serves page bytes to the webview (regra 10.6.1).

use kumo_core::{ErrorCode, archive};
use tauri::http::Response;

use crate::state::AppState;

/// Serves `/page/<id>/<fingerprint>/<n>`; the path may be percent-encoded
/// (`convertFileSrc` encodes slashes).
pub fn serve(state: &AppState, uri_path: &str) -> Response<Vec<u8>> {
    let path = percent_decode(uri_path);
    let parts: Vec<&str> = path.trim_start_matches('/').split('/').collect();
    let ["page", id, fingerprint, n] = parts.as_slice() else {
        return error(ErrorCode::NotFound);
    };
    let (Ok(id), Ok(n)) = (id.parse::<i64>(), n.parse::<u32>()) else {
        return error(ErrorCode::NotFound);
    };
    let open_fingerprint = state
        .open
        .lock()
        .unwrap()
        .get(&id)
        .map(|e| e.index.fingerprint.clone());
    if open_fingerprint.as_deref() != Some(*fingerprint) {
        return error(ErrorCode::NotFound);
    }
    let Some((file, page)) = state.page(id, n) else {
        return error(ErrorCode::NotFound);
    };
    match archive::read_page(&file, &page) {
        Ok(bytes) => Response::builder()
            .status(200)
            .header("Content-Type", page.content_type())
            .header("Cache-Control", "max-age=31536000, immutable")
            .header("Access-Control-Allow-Origin", "*")
            .header("Access-Control-Expose-Headers", "X-Kumo-Error")
            .body(bytes)
            .unwrap(),
        Err(e) => {
            log::warn!("{e}");
            error(e.code)
        }
    }
}

fn error(code: ErrorCode) -> Response<Vec<u8>> {
    let name = serde_json::to_value(code)
        .ok()
        .and_then(|v| v.as_str().map(String::from))
        .unwrap_or_default();
    Response::builder()
        .status(404)
        .header("X-Kumo-Error", name)
        .header("Access-Control-Allow-Origin", "*")
        .header("Access-Control-Expose-Headers", "X-Kumo-Error")
        .body(Vec::new())
        .unwrap()
}

fn percent_decode(s: &str) -> String {
    fn hex(b: u8) -> Option<u8> {
        (b as char).to_digit(16).map(|d| d as u8)
    }
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let decoded = (b[i] == b'%' && i + 2 < b.len())
            .then(|| Some(hex(b[i + 1])? << 4 | hex(b[i + 2])?))
            .flatten();
        match decoded {
            Some(v) => {
                out.push(v);
                i += 3;
            }
            None => {
                out.push(b[i]);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::open_paths_inner;
    use kumo_core::fixtures::{CbzBuilder, png};
    use kumo_core::store::Store;
    use tempfile::TempDir;

    fn opened(builder: CbzBuilder) -> (TempDir, AppState, crate::dto::OpenedBook) {
        let d = TempDir::new().unwrap();
        let p = d.path().join("a.cbz");
        builder.write(&p);
        let s = AppState::new(Store::open_in_memory().unwrap(), None);
        let b = open_paths_inner(&s, vec![p]).unwrap().opened.unwrap();
        (d, s, b)
    }

    #[test]
    fn percent_decode_handles_multibyte_and_bad_escapes() {
        assert_eq!(percent_decode("/page%2F1"), "/page/1");
        assert_eq!(percent_decode("%é%"), "%é%");
        assert_eq!(percent_decode("%aé"), "%aé");
        assert_eq!(percent_decode("%zz%4"), "%zz%4");
    }

    #[test]
    fn protocol_serves_page_bytes() {
        let img = png(3, 4);
        let (_d, s, b) = opened(
            CbzBuilder::new()
                .stored("1.png", img.clone())
                .stored("2.png", png(1, 1)),
        );
        let r = serve(&s, &format!("/page/{}/{}/1", b.id, b.fingerprint));
        assert_eq!(r.status(), 200);
        assert_eq!(r.headers()["content-type"], "image/png");
        assert!(
            r.headers()["cache-control"]
                .to_str()
                .unwrap()
                .contains("immutable")
        );
        assert_eq!(r.body(), &img);
    }

    #[test]
    fn protocol_accepts_percent_encoded_path() {
        let (_d, s, b) = opened(CbzBuilder::new().stored("1.png", png(3, 4)));
        let r = serve(&s, &format!("/page%2F{}%2F{}%2F1", b.id, b.fingerprint));
        assert_eq!(r.status(), 200);
    }

    #[test]
    fn protocol_unreadable_page_sets_error_header() {
        let (_d, s, b) = opened(
            CbzBuilder::new()
                .stored("1.png", png(3, 4))
                .stored("2.png", vec![0u8; 40]),
        );
        let r = serve(&s, &format!("/page/{}/{}/2", b.id, b.fingerprint));
        assert_eq!(r.status(), 404);
        assert_eq!(r.headers()["x-kumo-error"], "PAGE_UNREADABLE");
    }

    #[test]
    fn protocol_responses_allow_the_webview_to_read_them() {
        let (_d, s, b) = opened(CbzBuilder::new().stored("1.png", png(3, 4)));
        for path in [
            format!("/page/{}/{}/1", b.id, b.fingerprint),
            "/nonsense".to_string(),
        ] {
            let r = serve(&s, &path);
            assert_eq!(r.headers()["access-control-allow-origin"], "*", "{path}");
            assert_eq!(
                r.headers()["access-control-expose-headers"],
                "X-Kumo-Error",
                "{path}"
            );
        }
    }

    #[test]
    fn protocol_fingerprint_mismatch_is_not_found() {
        let (_d, s, b) = opened(CbzBuilder::new().stored("1.png", png(3, 4)));
        let r = serve(&s, &format!("/page/{}/deadbeef/1", b.id));
        assert_eq!(
            (
                r.status().as_u16(),
                r.headers()["x-kumo-error"].to_str().unwrap()
            ),
            (404, "NOT_FOUND")
        );
    }

    #[test]
    fn protocol_bad_page_number_is_not_found() {
        let (_d, s, b) = opened(CbzBuilder::new().stored("1.png", png(3, 4)));
        for n in ["0", "2", "x"] {
            let r = serve(&s, &format!("/page/{}/{}/{n}", b.id, b.fingerprint));
            assert_eq!(r.status(), 404, "page {n}");
        }
        assert_eq!(serve(&s, "/nonsense").status(), 404);
    }
}
