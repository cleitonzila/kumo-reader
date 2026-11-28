//! Writes synthetic CBZ fixtures for manual and end-to-end testing.
//! Usage: cargo run -p kumo-core --example make_fixtures --features fixtures -- <out-dir>

use std::path::PathBuf;

use kumo_core::fixtures::{CbzBuilder, png};

fn book(pages: u32, w: u32, h: u32) -> CbzBuilder {
    (1..=pages).fold(CbzBuilder::new(), |b, i| {
        b.stored(&format!("{i:03}.png"), png(w, h))
    })
}

fn main() {
    let out = PathBuf::from(
        std::env::args()
            .nth(1)
            .expect("usage: make_fixtures <out-dir>"),
    );
    std::fs::create_dir_all(&out).unwrap();
    book(10, 800, 1200).write(&out.join("Saga v01.cbz"));
    book(10, 800, 1200).write(&out.join("Saga v02.cbz"));
    (1..=10)
        .fold(CbzBuilder::new(), |b, i| {
            let data = if i == 4 {
                vec![0u8; 64]
            } else {
                png(800, 1200)
            };
            b.stored(&format!("{i:03}.png"), data)
        })
        .write(&out.join("Corrompido.cbz"));
    std::fs::write(out.join("antigo.cbz"), b"Rar!\x1a\x07\x00rar body").unwrap();
    book(3, 1600, 2400).write(&out.join("Grande.cbz"));
    println!("{}", out.display());
}
