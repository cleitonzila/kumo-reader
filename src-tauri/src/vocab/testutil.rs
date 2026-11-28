//! Test helper: a fake vocab-service on an ephemeral port.

use std::sync::Arc;

pub struct Seen {
    pub method: String,
    pub url: String,
    pub body: Vec<u8>,
}

pub type Handler = dyn Fn(&Seen) -> (u16, String) + Send + Sync;

/// Serves every request with `handler` on its own thread; returns the port.
pub fn fake_service(handler: Arc<Handler>) -> u16 {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let port = server.server_addr().to_ip().unwrap().port();
    std::thread::spawn(move || {
        for mut req in server.incoming_requests() {
            let mut body = Vec::new();
            let _ = req.as_reader().read_to_end(&mut body);
            let seen = Seen {
                method: req.method().to_string(),
                url: req.url().to_string(),
                body,
            };
            let handler = handler.clone();
            std::thread::spawn(move || {
                let (status, text) = handler(&seen);
                let header =
                    tiny_http::Header::from_bytes("Content-Type", "application/json").unwrap();
                let _ = req.respond(
                    tiny_http::Response::from_string(text)
                        .with_status_code(status)
                        .with_header(header),
                );
            });
        }
    });
    port
}

pub const PAGE_JSON: &str = r#"{"page_hash": "abc", "width": 10, "height": 20,
  "balloons": [{"id": "b0", "box": {"x": 1, "y": 2, "w": 3, "h": 4}, "vertical": true, "text": "死ぬ"}],
  "words": [{"lemma": "死ぬ", "surface": ["死ぬ"], "reading": "しぬ", "meanings": ["to die"],
             "pos": "動詞", "jlpt": "N5", "common": true, "balloon_ids": ["b0"],
             "sentence": "死ぬ", "in_anki": false}]}"#;

pub fn health_json(state: &str, translation: Option<&str>) -> String {
    let translation = translation.map_or(String::new(), |t| {
        format!(r#","translation":{{"state":"{t}","reason":null}}"#)
    });
    format!(
        r#"{{"status":"ok","service":"kumo-vocab","state":"{state}","device":"mps","models_loaded":{}{translation}}}"#,
        state == "ready"
    )
}
