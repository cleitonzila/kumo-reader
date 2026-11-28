use kumo_core::archive::{self, ArchiveIndex};
use kumo_core::fixtures::{CbzBuilder, png};
use kumo_core::store::*;
use tempfile::TempDir;

/// A store with one book of `pages` pages.
fn with_book(pages: u32) -> (TempDir, Store, BookId) {
    let dir = TempDir::new().unwrap();
    let store = Store::open_in_memory().unwrap();
    let id = add_book(&dir, &store, "Saga v01.cbz", pages);
    (dir, store, id)
}

fn add_book(dir: &TempDir, store: &Store, name: &str, pages: u32) -> BookId {
    let p = dir.path().join(name);
    let mut b = CbzBuilder::new();
    for i in 1..=pages {
        b = b.stored(&format!("{i:03}.png"), png(2, 2));
    }
    b.write(&p);
    let idx: ArchiveIndex = archive::open(&p).unwrap();
    store.upsert_book(&p, &idx).unwrap()
}

fn status(s: &Store, id: BookId) -> ReadStatus {
    s.progress(id).unwrap().status
}

fn resume(s: &Store, id: BookId) -> u32 {
    resume_page(&s.progress(id).unwrap(), s.book(id).unwrap().page_count)
}

#[test]
fn new_book_is_unread_and_resumes_at_1() {
    let (_d, s, id) = with_book(10);
    assert_eq!(status(&s, id), ReadStatus::Unread);
    assert_eq!(resume(&s, id), 1);
    let b = s.book(id).unwrap();
    assert_eq!((b.title.as_str(), b.page_count), ("Saga v01", 10));
}

#[test]
fn record_page_1_keeps_unread() {
    let (_d, s, id) = with_book(10);
    s.record_page(id, 1).unwrap();
    assert_eq!(status(&s, id), ReadStatus::Unread);
}

#[test]
fn record_page_2_sets_in_progress() {
    let (_d, s, id) = with_book(10);
    s.record_page(id, 2).unwrap();
    assert_eq!(status(&s, id), ReadStatus::InProgress);
    assert_eq!(resume(&s, id), 2);
}

#[test]
fn finish_sets_read_and_resume_is_1() {
    let (_d, s, id) = with_book(10);
    s.record_page(id, 10).unwrap();
    s.finish(id).unwrap();
    assert_eq!(status(&s, id), ReadStatus::Read);
    assert_eq!(resume(&s, id), 1);
}

#[test]
fn rereading_read_book_goes_in_progress() {
    let (_d, s, id) = with_book(10);
    s.finish(id).unwrap();
    s.record_page(id, 3).unwrap();
    assert_eq!(status(&s, id), ReadStatus::InProgress);
    assert_eq!(resume(&s, id), 3);
}

#[test]
fn ca20_peek_end_does_not_finish() {
    let (_d, s, id) = with_book(180);
    s.record_page(id, 50).unwrap();
    s.record_page(id, 180).unwrap();
    s.record_page(id, 50).unwrap();
    s.close_at(id, 50).unwrap();
    assert_eq!(status(&s, id), ReadStatus::InProgress);
    assert_eq!(resume(&s, id), 50);
}

#[test]
fn close_at_last_page_finishes() {
    let (_d, s, id) = with_book(180);
    s.record_page(id, 179).unwrap();
    s.close_at(id, 180).unwrap();
    assert_eq!(status(&s, id), ReadStatus::Read);
}

#[test]
fn resume_clamps_to_last_page() {
    let p = Progress {
        page: Some(300),
        status: ReadStatus::InProgress,
    };
    assert_eq!(resume_page(&p, 200), 200);
}

#[test]
fn same_path_upsert_returns_same_id() {
    let (d, s, id) = with_book(10);
    s.record_page(id, 4).unwrap();
    let again = add_book(&d, &s, "Saga v01.cbz", 12);
    assert_eq!(again, id);
    assert_eq!(s.book(id).unwrap().page_count, 12);
    assert_eq!(resume(&s, id), 4);
}

#[test]
fn settings_defaults() {
    let s = Store::open_in_memory().unwrap();
    assert_eq!(s.settings().unwrap(), Settings::default());
}

#[test]
fn book_settings_override_and_inherit() {
    let (_d, s, id) = with_book(10);
    s.update_settings(SettingsPatch {
        default_fit: Some(Fit::Width),
        ..Default::default()
    })
    .unwrap();
    assert_eq!(s.effective_settings(id).unwrap().fit, Fit::Width);
    let eff = s
        .set_book_settings(
            id,
            BookSettingsPatch {
                fit: Some(Fit::Height),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(eff.fit, Fit::Height);
    assert_eq!(eff.direction, Direction::Ltr);
    s.update_settings(SettingsPatch {
        default_direction: Some(Direction::Rtl),
        ..Default::default()
    })
    .unwrap();
    let eff = s.effective_settings(id).unwrap();
    assert_eq!((eff.fit, eff.direction), (Fit::Height, Direction::Rtl));
}

#[test]
fn persists_across_reopen() {
    let dir = TempDir::new().unwrap();
    let db = dir.path().join("kumo.db");
    let id = {
        let s = Store::open(&db).unwrap();
        let id = add_book(&dir, &s, "a.cbz", 10);
        s.record_page(id, 6).unwrap();
        s.update_settings(SettingsPatch {
            theme: Some(Theme::Dark),
            ..Default::default()
        })
        .unwrap();
        id
    };
    let s = Store::open(&db).unwrap();
    assert!(!s.recovered_from_corruption());
    assert_eq!(resume(&s, id), 6);
    assert_eq!(s.settings().unwrap().theme, Theme::Dark);
}

#[test]
fn corrupt_db_is_backed_up_and_reset() {
    let dir = TempDir::new().unwrap();
    let db = dir.path().join("kumo.db");
    std::fs::write(&db, vec![0x42u8; 4096]).unwrap();
    let s = Store::open(&db).unwrap();
    assert!(s.recovered_from_corruption());
    let backups: Vec<_> = std::fs::read_dir(dir.path())
        .unwrap()
        .filter_map(|e| e.ok())
        .filter(|e| {
            e.file_name()
                .to_string_lossy()
                .starts_with("kumo.db.corrupt-")
        })
        .collect();
    assert_eq!(backups.len(), 1);
    assert_eq!(s.settings().unwrap(), Settings::default());
}

#[test]
fn unknown_book_is_not_found() {
    let s = Store::open_in_memory().unwrap();
    assert_eq!(s.book(42).unwrap_err().code, kumo_core::ErrorCode::NotFound);
}
