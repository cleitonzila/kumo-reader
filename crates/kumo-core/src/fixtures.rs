//! Synthetic CBZ fixtures for tests. Never ships real comics.

use std::io::{Cursor, Write};
use std::path::Path;

use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

enum Item {
    Entry {
        name: String,
        data: Vec<u8>,
        method: CompressionMethod,
    },
    Dir(String),
}

#[derive(Default)]
pub struct CbzBuilder {
    items: Vec<Item>,
    raw_names: Vec<(String, Vec<u8>)>,
    encrypted: Vec<String>,
}

impl CbzBuilder {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn entry(mut self, name: &str, data: impl Into<Vec<u8>>) -> Self {
        self.items.push(Item::Entry {
            name: name.into(),
            data: data.into(),
            method: CompressionMethod::Deflated,
        });
        self
    }

    pub fn stored(mut self, name: &str, data: impl Into<Vec<u8>>) -> Self {
        self.items.push(Item::Entry {
            name: name.into(),
            data: data.into(),
            method: CompressionMethod::Stored,
        });
        self
    }

    pub fn dir(mut self, name: &str) -> Self {
        self.items.push(Item::Dir(name.into()));
        self
    }

    /// Adds an entry whose name is the given raw bytes, without the UTF-8 flag.
    /// `placeholder` must be a unique ASCII name of the same length as `raw`.
    pub fn raw_name(mut self, placeholder: &str, raw: &[u8], data: impl Into<Vec<u8>>) -> Self {
        assert_eq!(placeholder.len(), raw.len());
        self = self.entry(placeholder, data);
        self.raw_names.push((placeholder.into(), raw.to_vec()));
        self
    }

    pub fn encrypted(mut self, name: &str, data: impl Into<Vec<u8>>) -> Self {
        self = self.stored(name, data);
        self.encrypted.push(name.into());
        self
    }

    pub fn bytes(&self) -> Vec<u8> {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for item in &self.items {
            match item {
                Item::Entry { name, data, method } => {
                    let opts = SimpleFileOptions::default()
                        .compression_method(*method)
                        .large_file(false);
                    zip.start_file(name.as_str(), opts).unwrap();
                    zip.write_all(data).unwrap();
                }
                Item::Dir(name) => zip
                    .add_directory(name.as_str(), SimpleFileOptions::default())
                    .unwrap(),
            }
        }
        let mut out = zip.finish().unwrap().into_inner();
        for (placeholder, raw) in &self.raw_names {
            replace_all(&mut out, placeholder.as_bytes(), raw);
        }
        for name in &self.encrypted {
            set_encrypted_flag(&mut out, name.as_bytes());
        }
        out
    }

    pub fn write(&self, path: &Path) {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(path, self.bytes()).unwrap();
    }
}

fn replace_all(buf: &mut [u8], from: &[u8], to: &[u8]) {
    let mut i = 0;
    while i + from.len() <= buf.len() {
        if &buf[i..i + from.len()] == from {
            buf[i..i + from.len()].copy_from_slice(to);
            i += from.len();
        } else {
            i += 1;
        }
    }
}

/// Sets bit 0 (encrypted) of the general-purpose flag in the local and central
/// headers whose file name is `name`.
fn set_encrypted_flag(buf: &mut [u8], name: &[u8]) {
    const LOCAL: [u8; 4] = [0x50, 0x4b, 0x03, 0x04];
    const CENTRAL: [u8; 4] = [0x50, 0x4b, 0x01, 0x02];
    let mut i = 0;
    while i + 4 <= buf.len() {
        let sig = &buf[i..i + 4];
        let (flag_off, name_len_off, name_off) = if sig == LOCAL {
            (6, 26, 30)
        } else if sig == CENTRAL {
            (8, 28, 46)
        } else {
            i += 1;
            continue;
        };
        let n = u16::from_le_bytes([buf[i + name_len_off], buf[i + name_len_off + 1]]) as usize;
        if buf.get(i + name_off..i + name_off + n) == Some(name) {
            buf[i + flag_off] |= 1;
        }
        i += 4;
    }
}

/// A real, decodable grayscale PNG.
pub fn png(w: u32, h: u32) -> Vec<u8> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Grayscale);
        enc.set_depth(png::BitDepth::Eight);
        let mut writer = enc.write_header().unwrap();
        writer
            .write_image_data(&vec![128u8; (w * h) as usize])
            .unwrap();
    }
    out
}

/// PNG signature and IHDR only: enough for header-based size checks.
pub fn png_header_only(w: u32, h: u32) -> Vec<u8> {
    let mut out = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
    let mut chunk = b"IHDR".to_vec();
    chunk.extend_from_slice(&w.to_be_bytes());
    chunk.extend_from_slice(&h.to_be_bytes());
    chunk.extend_from_slice(&[8, 0, 0, 0, 0]);
    out.extend_from_slice(&13u32.to_be_bytes());
    out.extend_from_slice(&chunk);
    out.extend_from_slice(&crc32fast::hash(&chunk).to_be_bytes());
    out
}
