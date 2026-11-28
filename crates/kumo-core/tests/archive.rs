use kumo_core::ErrorCode;
use kumo_core::archive::{self, PageEntry};
use kumo_core::fingerprint;
use kumo_core::fixtures::{CbzBuilder, png, png_header_only};
use tempfile::TempDir;

fn names(path: &std::path::Path) -> Vec<String> {
    archive::open(path)
        .unwrap()
        .pages
        .into_iter()
        .map(|p| p.name)
        .collect()
}

fn err(path: &std::path::Path) -> kumo_core::CoreError {
    archive::open(path).unwrap_err()
}

#[test]
fn ca06_filters_non_pages() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    CbzBuilder::new()
        .entry("001.jpg", vec![1u8; 10])
        .entry("002.JPG", vec![2u8; 10])
        .entry("ComicInfo.xml", "<ComicInfo/>")
        .entry("notas.txt", "x")
        .entry("Thumbs.db", "x")
        .entry(".DS_Store", "x")
        .entry("__MACOSX/._001.jpg", "x")
        .entry("desktop.ini", "x")
        .entry("vazio.png", Vec::<u8>::new())
        .entry("sub/.hidden.jpg", "x")
        .dir("sub/")
        .write(&p);
    assert_eq!(names(&p), ["001.jpg", "002.JPG"]);
}

#[test]
fn pages_in_subfolders_sorted_naturally() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    CbzBuilder::new()
        .entry("ch10/1.png", "x")
        .entry("ch2/1.png", "x")
        .entry("ch2/10.webp", "x")
        .entry("ch2/9.gif", "x")
        .write(&p);
    assert_eq!(
        names(&p),
        ["ch2/1.png", "ch2/9.gif", "ch2/10.webp", "ch10/1.png"]
    );
}

#[test]
fn stored_and_deflate_entries_both_read() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    let (a, b) = (png(10, 20), png(30, 40));
    CbzBuilder::new()
        .stored("1.png", a.clone())
        .entry("2.png", b.clone())
        .write(&p);
    let idx = archive::open(&p).unwrap();
    assert_eq!(archive::read_page(&p, &idx.pages[0]).unwrap(), a);
    assert_eq!(archive::read_page(&p, &idx.pages[1]).unwrap(), b);
}

#[test]
fn title_is_file_stem() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("Saga v01.CBZ");
    CbzBuilder::new().entry("1.jpg", "x").write(&p);
    assert_eq!(archive::open(&p).unwrap().title, "Saga v01");
}

#[test]
fn opens_archive_at_unicode_path() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("Mangás").join("ワンピース v01.cbz");
    CbzBuilder::new().entry("ページ01.png", png(4, 4)).write(&p);
    let idx = archive::open(&p).unwrap();
    assert_eq!(idx.title, "ワンピース v01");
    assert_eq!(idx.pages[0].name, "ページ01.png");
    assert_eq!(archive::read_page(&p, &idx.pages[0]).unwrap(), png(4, 4));
}

#[test]
fn cp437_names_decoded() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    CbzBuilder::new()
        .raw_name("caf~.jpg", b"caf\x82.jpg", "x")
        .write(&p);
    assert_eq!(names(&p), ["café.jpg"]);
}

#[test]
fn missing_file_is_not_found() {
    let dir = TempDir::new().unwrap();
    assert_eq!(err(&dir.path().join("nope.cbz")).code, ErrorCode::NotFound);
}

#[test]
fn text_file_is_not_a_zip() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    std::fs::write(&p, "isto não é um zip").unwrap();
    let e = err(&p);
    assert_eq!(e.code, ErrorCode::NotAZip);
    assert!(!e.looks_like_rar);
}

#[test]
fn rar_is_not_a_zip_with_rar_flag() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("antigo.cbz");
    std::fs::write(&p, b"Rar!\x1a\x07\x01\x00rest").unwrap();
    let e = err(&p);
    assert_eq!(e.code, ErrorCode::NotAZip);
    assert!(e.looks_like_rar);
}

#[test]
fn encrypted_entry_is_encrypted() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    CbzBuilder::new().encrypted("1.jpg", "secret").write(&p);
    assert_eq!(err(&p).code, ErrorCode::Encrypted);
}

#[test]
fn zip_without_images_has_no_pages() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    CbzBuilder::new().entry("notes.txt", "x").write(&p);
    assert_eq!(err(&p).code, ErrorCode::NoPages);
}

#[test]
fn truncated_zip_is_corrupt() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    let bytes = CbzBuilder::new()
        .entry("1.jpg", vec![3u8; 4000])
        .entry("2.jpg", vec![4u8; 4000])
        .bytes();
    std::fs::write(&p, &bytes[..bytes.len() / 2]).unwrap();
    assert_eq!(err(&p).code, ErrorCode::CorruptArchive);
}

#[test]
fn rejects_page_over_200_megapixels() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    CbzBuilder::new()
        .stored("1.png", png_header_only(20000, 12000))
        .write(&p);
    let idx = archive::open(&p).unwrap();
    assert_eq!(
        archive::read_page(&p, &idx.pages[0]).unwrap_err().code,
        ErrorCode::PageUnreadable
    );
}

#[test]
fn accepts_tall_strip_under_limit() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    let img = png(800, 30000);
    CbzBuilder::new().stored("1.png", img.clone()).write(&p);
    let idx = archive::open(&p).unwrap();
    assert_eq!(archive::read_page(&p, &idx.pages[0]).unwrap(), img);
}

#[test]
fn rejects_entry_over_256_mib() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    CbzBuilder::new().stored("1.jpg", "x").write(&p);
    let mut page = archive::open(&p).unwrap().pages.remove(0);
    page.uncompressed_size = 256 * 1024 * 1024 + 1;
    assert_eq!(
        archive::read_page(&p, &page).unwrap_err().code,
        ErrorCode::PageUnreadable
    );
}

#[test]
fn undecodable_image_header_is_unreadable() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    CbzBuilder::new().stored("1.png", vec![0u8; 64]).write(&p);
    let idx = archive::open(&p).unwrap();
    assert_eq!(
        archive::read_page(&p, &idx.pages[0]).unwrap_err().code,
        ErrorCode::PageUnreadable
    );
}

#[test]
fn read_page_after_file_removed_is_not_found() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    CbzBuilder::new().stored("1.png", png(4, 4)).write(&p);
    let idx = archive::open(&p).unwrap();
    std::fs::remove_file(&p).unwrap();
    assert_eq!(
        archive::read_page(&p, &idx.pages[0]).unwrap_err().code,
        ErrorCode::NotFound
    );
}

#[test]
fn bogus_page_index_is_unreadable() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    CbzBuilder::new().stored("1.png", png(4, 4)).write(&p);
    let page = PageEntry {
        zip_index: 99,
        name: "x.png".into(),
        uncompressed_size: 1,
    };
    assert_eq!(
        archive::read_page(&p, &page).unwrap_err().code,
        ErrorCode::PageUnreadable
    );
}

#[test]
fn fingerprint_stable_for_same_file() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    CbzBuilder::new().stored("1.png", png(4, 4)).write(&p);
    let a = fingerprint::compute(&p).unwrap();
    assert_eq!(a, fingerprint::compute(&p).unwrap());
    assert_eq!(archive::open(&p).unwrap().fingerprint, a);
}

#[test]
fn fingerprint_changes_when_content_changes() {
    let dir = TempDir::new().unwrap();
    let p = dir.path().join("a.cbz");
    CbzBuilder::new().stored("1.png", png(4, 4)).write(&p);
    let a = fingerprint::compute(&p).unwrap();
    CbzBuilder::new().stored("1.png", png(5, 4)).write(&p);
    assert_ne!(a, fingerprint::compute(&p).unwrap());
}
