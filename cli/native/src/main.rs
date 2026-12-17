//! Private, one-request stdio bridge for the CLI. No event loop or desktop runtime.
use serde::Deserialize;
use serde_json::{Value, json};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};

#[path = "../../../crates/mdkit-core/src/document_save.rs"]
mod document_save;
#[path = "../../../crates/mdkit-core/src/workspace_files.rs"]
mod workspace_files;
use workspace_files::{EntryKind, file_kind, is_markdown_file};

#[derive(Deserialize)]
#[serde(tag = "method", rename_all = "lowercase", deny_unknown_fields)]
enum Request {
    Save {
        path: PathBuf,
        expected: String,
        content: String,
    },
    Create {
        path: PathBuf,
        content: String,
    },
    Tree {
        root: PathBuf,
        #[serde(default)]
        all: bool,
    },
    Search {
        root: PathBuf,
        query: String,
    },
    Asset {
        path: PathBuf,
        source: PathBuf,
        dir: String,
        filename: String,
    },
}

fn document(path: &Path) -> io::Result<()> {
    if path.is_absolute() && is_markdown_file(path) {
        return Ok(());
    }
    Err(io::Error::new(
        ErrorKind::InvalidInput,
        "需要文档的绝对路径",
    ))
}

fn run(request: Request) -> io::Result<Value> {
    match request {
        Request::Save {
            path,
            expected,
            content,
        } => {
            document(&path)?;
            // A disappeared path is a stale snapshot, never an implicit create.
            document_save::save_document(
                &path,
                Some(&expected),
                content.as_bytes(),
                Write::write_all,
            )
            .map_err(|e| {
                if e.kind() == ErrorKind::NotFound {
                    io::Error::new(ErrorKind::ResourceBusy, e)
                } else {
                    e
                }
            })?;
            Ok(json!({}))
        }
        Request::Create { path, content } => {
            document(&path)?;
            document_save::create_file(&path, content.as_bytes())?;
            Ok(json!({}))
        }
        Request::Tree { root, all } => Ok(json!(workspace_files::scan_dir(&root, 0, all)?)),
        Request::Search { root, query } => Ok(json!(workspace_files::search(&root, &query, &[])?)),
        Request::Asset {
            path,
            source,
            dir,
            filename,
        } => {
            document(&path)?;
            if !path.is_file()
                || !source.is_absolute()
                || !source.is_file()
                || file_kind(&source) != EntryKind::Image
                || file_kind(Path::new(&filename)) != EntryKind::Image
            {
                return Err(io::Error::new(
                    ErrorKind::InvalidInput,
                    "请提供已有文档、图片和有效的图片文件名",
                ));
            }
            let link = workspace_files::store_image(
                path.parent().unwrap(),
                &dir,
                &filename,
                &std::fs::read(source)?,
                false,
            )?;
            Ok(json!({ "link": link }))
        }
    }
}

fn response(input: impl io::Read) -> Value {
    let request =
        serde_json::from_reader(input).map_err(|e| io::Error::new(ErrorKind::InvalidInput, e));
    match request.and_then(run) {
        Ok(mut data) => {
            data["ok"] = json!(true);
            data
        }
        Err(e) => {
            let code = match e.kind() {
                ErrorKind::AlreadyExists => "ALREADY_EXISTS",
                ErrorKind::NotFound => "NOT_FOUND",
                ErrorKind::PermissionDenied => "PERMISSION_DENIED",
                ErrorKind::ResourceBusy => "DOCUMENT_CONFLICT",
                ErrorKind::InvalidInput | ErrorKind::NotADirectory => "INVALID_ARGUMENT",
                _ => "IO_ERROR",
            };
            json!({ "ok": false, "error": { "code": code, "message": e.to_string() } })
        }
    }
}

fn main() {
    println!("{}", response(io::BufReader::new(io::stdin().lock())));
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn call(request: Value) -> Value {
        response(request.to_string().as_bytes())
    }

    #[test]
    fn save_requires_the_exact_original_including_bom_and_line_endings() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("笔记.md");
        let original = "\u{feff}title\r\nalpha\nbeta\r";
        let create = json!({"method":"create", "path":path, "content":original});
        assert_eq!(call(create.clone())["ok"], true);
        assert_eq!(call(create)["error"]["code"], "ALREADY_EXISTS");
        let save = |expected| {
            call(json!({"method":"save", "path":path, "expected":expected, "content":"new"}))
        };
        assert_eq!(
            save("title\nalpha\nbeta\n")["error"]["code"],
            "DOCUMENT_CONFLICT"
        );
        assert_eq!(fs::read_to_string(&path).unwrap(), original);
        assert_eq!(save(original)["ok"], true);
        assert_eq!(fs::read_to_string(&path).unwrap(), "new");
        assert_eq!(save(original)["error"]["code"], "DOCUMENT_CONFLICT");
        fs::remove_file(&path).unwrap();
        assert_eq!(save("new")["error"]["code"], "DOCUMENT_CONFLICT");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn assets_are_confined_to_subfolders_and_never_clobbered() {
        let root = tempfile::tempdir().unwrap();
        let doc = root.path().join("doc");
        fs::create_dir(&doc).unwrap();
        let path = doc.join("notes.md");
        fs::write(&path, "notes").unwrap();
        let source = root.path().join("source.png");
        fs::write(&source, [1, 2, 3]).unwrap();
        let copy = |dir| {
            call(
                json!({"method":"asset", "path":path, "source":source, "filename":"img.png", "dir":dir}),
            )
        };
        assert_eq!(copy("../escape")["error"]["code"], "INVALID_ARGUMENT");
        assert!(!root.path().join("escape").exists());
        assert_eq!(copy("my images")["link"], "./my%20images/img.png");
        fs::write(&source, [4]).unwrap();
        assert_eq!(copy("my images")["error"]["code"], "ALREADY_EXISTS");
        assert_eq!(fs::read(doc.join("my images/img.png")).unwrap(), [1, 2, 3]);
    }

    #[test]
    fn search_flags_incomplete_results_and_rejects_missing_roots() {
        let dir = tempfile::tempdir().unwrap();
        let search = |root: &Path| call(json!({"method":"search", "root":root, "query":"needle"}));
        assert_eq!(
            search(&dir.path().join("missing"))["error"]["code"],
            "NOT_FOUND"
        );
        assert_eq!(search(dir.path())["truncated"], false);
        let path = dir.path().join("notes.md");
        fs::write(&path, [0xff]).unwrap();
        assert_eq!(search(dir.path())["truncated"], true);
        fs::write(&path, "Needle\r\n".repeat(101)).unwrap();
        let result = search(dir.path());
        assert_eq!(result["truncated"], true);
        assert_eq!(result["hits"].as_array().unwrap().len(), 100);
        assert_eq!(result["hits"][99]["line"], 100);
    }
}
