//! Safety guarantees shared by the disk commands and desktop writer.
use mdkit_core::{
    commands::execute,
    document_save::{create_file, save_document},
};
use serde_json::json;
use std::{
    fs,
    io::{ErrorKind, Write},
};

#[test]
fn save_requires_the_exact_original_including_bom_and_line_endings() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("笔记.md");
    let original = "\u{feff}title\r\nalpha\nbeta\r";
    create_file(&path, original.as_bytes()).unwrap();
    assert_eq!(
        create_file(&path, b"overwrite").unwrap_err().kind(),
        ErrorKind::AlreadyExists
    );
    let save = |expected| save_document(&path, Some(expected), b"new", Write::write_all);
    assert_eq!(
        save("title\nalpha\nbeta\n").unwrap_err().kind(),
        ErrorKind::ResourceBusy
    );
    assert_eq!(fs::read_to_string(&path).unwrap(), original);
    save(original).unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), "new");
    assert_eq!(save(original).unwrap_err().kind(), ErrorKind::ResourceBusy);
    fs::remove_file(&path).unwrap();
    assert_eq!(save("new").unwrap_err().kind(), ErrorKind::NotFound);
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
}

#[test]
fn assets_are_confined_to_subfolders_and_never_clobbered() {
    let dir = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(dir.path()).unwrap();
    let doc = root.join("doc");
    fs::create_dir(&doc).unwrap();
    fs::write(doc.join("notes.md"), "notes").unwrap();
    let source = root.join("source.png");
    fs::write(&source, [1, 2, 3]).unwrap();
    let copy = |folder| {
        execute(
            "assets.add",
            &json!({
                "path":"doc/notes.md", "source":"source.png", "filename":"img.png", "dir":folder,
            }),
            Some(&root),
            "en",
        )
    };
    assert_eq!(copy("../escape").unwrap_err().code, "INVALID_ARGUMENT");
    assert!(!root.join("escape").exists());
    assert_eq!(copy("my images").unwrap()["link"], "./my%20images/img.png");
    fs::write(&source, [4]).unwrap();
    assert_eq!(copy("my images").unwrap_err().code, "ALREADY_EXISTS");
    assert_eq!(fs::read(doc.join("my images/img.png")).unwrap(), [1, 2, 3]);
}

#[test]
fn search_flags_incomplete_results_and_rejects_missing_roots() {
    let dir = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(dir.path()).unwrap();
    let search = |folder| {
        execute(
            "search",
            &json!({"path":folder,"query":"needle"}),
            Some(&root),
            "en",
        )
    };
    assert_eq!(search("missing").unwrap_err().code, "NOT_FOUND");
    assert_eq!(search(".").unwrap()["truncated"], false);
    let path = root.join("notes.md");
    fs::write(&path, [0xff]).unwrap();
    assert_eq!(search(".").unwrap()["truncated"], true);
    fs::write(&path, "Needle\r\n".repeat(101)).unwrap();
    let result = search(".").unwrap();
    assert_eq!(result["truncated"], true);
    assert_eq!(result["hits"].as_array().unwrap().len(), 100);
    assert_eq!(result["hits"][99]["line"], 100);
}
