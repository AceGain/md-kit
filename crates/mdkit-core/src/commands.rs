//! Operations over saved documents. The execution context is passed explicitly
//! by each adapter so the caller cannot override its root with a JSON argument.
use crate::{document_save, format, frontmatter, links, markdown, workspace_files};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    fs,
    io::{self, Write},
    path::{Component, Path, PathBuf},
    sync::LazyLock,
};

#[derive(Debug, Serialize)]
pub struct Error {
    pub code: String,
    pub message: String,
}
impl Error {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
        }
    }
    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new("INVALID_ARGUMENT", message)
    }
}
impl From<io::Error> for Error {
    fn from(error: io::Error) -> Self {
        use io::ErrorKind::*;
        Self::new(
            match error.kind() {
                AlreadyExists => "ALREADY_EXISTS",
                NotFound => "NOT_FOUND",
                PermissionDenied => "PERMISSION_DENIED",
                ResourceBusy => "DOCUMENT_CONFLICT",
                InvalidInput | NotADirectory | IsADirectory => "INVALID_ARGUMENT",
                _ => "IO_ERROR",
            },
            error.to_string(),
        )
    }
}

macro_rules! catalog {
    ($file:literal) => {{
        static MESSAGES: LazyLock<Value> = LazyLock::new(|| {
            serde_json::from_str(include_str!(concat!("../../../", $file)))
                .expect("invalid embedded catalog")
        });
        &*MESSAGES
    }};
}

pub fn catalog(lang: &str) -> &'static Value {
    match lang {
        "zh-CN" => catalog!("apps/cli/locales/zh-CN.json"),
        "zh-TW" => catalog!("apps/cli/locales/zh-TW.json"),
        _ => catalog!("apps/cli/locales/en.json"),
    }
}
pub fn message<'a>(lang: &str, key: &'a str) -> &'a str {
    catalog(lang)[key].as_str().unwrap_or(key)
}

pub(crate) fn yaml_message(lang: &str, key: &str) -> String {
    let data = match (lang, key) {
        ("zh-CN", "renamed") => catalog!("apps/desktop/src/i18n/locales/zh-CN/properties.json"),
        ("zh-TW", "renamed") => catalog!("apps/desktop/src/i18n/locales/zh-TW/properties.json"),
        (_, "renamed") => catalog!("apps/desktop/src/i18n/locales/en/properties.json"),
        ("zh-CN", _) => catalog!("apps/desktop/src/i18n/locales/zh-CN/errors.json"),
        ("zh-TW", _) => catalog!("apps/desktop/src/i18n/locales/zh-TW/errors.json"),
        _ => catalog!("apps/desktop/src/i18n/locales/en/errors.json"),
    };
    data[if key == "renamed" { "duplicate" } else { key }]
        .as_str()
        .unwrap_or(key)
        .to_owned()
}

#[derive(Clone, Copy)]
pub(crate) struct Workspace<'a> {
    pub root: Option<&'a Path>,
    pub lang: &'a str,
}
impl Workspace<'_> {
    fn within(&self, path: PathBuf) -> Result<PathBuf, Error> {
        if self.root.is_some_and(|root| !path.starts_with(root)) {
            return Err(Error::new(
                "OUTSIDE_ROOT",
                message(self.lang, "outside").replace("{{path}}", &path.to_string_lossy()),
            ));
        }
        Ok(path)
    }
    // Match path.resolve semantics before touching disk, then resolve symlinks
    // and junctions and check containment a second time.
    fn resolve(&self, input: &Path) -> Result<PathBuf, Error> {
        let joined = self.root.unwrap_or(Path::new(".")).join(input);
        let absolute = std::path::absolute(joined)?;
        let mut path = PathBuf::new();
        for part in absolute.components() {
            match part {
                Component::CurDir => {}
                Component::ParentDir => {
                    path.pop();
                }
                _ => path.push(part),
            }
        }
        self.within(path)
    }
    pub(crate) fn existing(&self, input: &Path) -> Result<PathBuf, Error> {
        let path = self.resolve(input)?;
        self.within(dunce::canonicalize(path)?)
    }
    fn directory(&self, input: &str) -> Result<PathBuf, Error> {
        let dir = self.existing(Path::new(input))?;
        if !dir.is_dir() {
            return Err(Error::invalid(
                message(self.lang, "directory").replace("{{path}}", input),
            ));
        }
        Ok(dir)
    }
    pub(crate) fn file(&self, input: &str, create: bool) -> Result<PathBuf, Error> {
        let bytes = input.as_bytes();
        let non_drive = if cfg!(windows)
            && bytes.len() >= 2
            && bytes[0].is_ascii_alphabetic()
            && bytes[1] == b':'
        {
            &input[2..]
        } else {
            input
        };
        let invalid = || Error::invalid(message(self.lang, "invalid"));
        if input.contains('\0') || (cfg!(windows) && non_drive.contains(':')) {
            return Err(invalid());
        }
        let path = self.resolve(Path::new(input))?;
        let parent = self.within(dunce::canonicalize(path.parent().ok_or_else(invalid)?)?)?;
        let target = parent.join(path.file_name().ok_or_else(invalid)?);
        match fs::symlink_metadata(&target) {
            Ok(_) if create => return Err(Error::new("ALREADY_EXISTS", target.to_string_lossy())),
            Ok(info) if !info.is_file() => {
                return Err(Error::invalid(
                    message(self.lang, "regular").replace("{{path}}", input),
                ));
            }
            Ok(_) => {
                self.within(dunce::canonicalize(&target)?)?;
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                if !create {
                    return Err(Error::new("NOT_FOUND", target.to_string_lossy()));
                }
            }
            Err(e) => return Err(e.into()),
        }
        Ok(target)
    }
    pub(crate) fn document(&self, input: &str, create: bool) -> Result<PathBuf, Error> {
        if !workspace_files::is_markdown_file(Path::new(input)) {
            return Err(Error::invalid(message(self.lang, "extension")));
        }
        self.file(input, create)
    }
    pub(crate) fn read(&self, input: &str) -> Result<DocumentSnapshot, Error> {
        let path = self.document(input, false)?;
        let raw = String::from_utf8(fs::read(&path)?)
            .map_err(|_| Error::new("INVALID_ENCODING", message(self.lang, "utf8")))?;
        Ok(DocumentSnapshot::new(path, raw))
    }
}

pub fn document_path(root: Option<&Path>, input: &str) -> Result<PathBuf, Error> {
    document_path_localized(root, input, "en")
}
pub fn document_path_localized(
    root: Option<&Path>,
    input: &str,
    lang: &str,
) -> Result<PathBuf, Error> {
    Workspace { root, lang }.document(input, false)
}

/// Keep the original bytes, normalized editing text, and disk fingerprint
/// together. Never derive a disk fingerprint from normalized editing text.
pub struct DocumentSnapshot {
    pub path: PathBuf,
    pub content: String,
    pub hash: String,
    raw: String,
}
impl DocumentSnapshot {
    pub fn new(path: PathBuf, raw: String) -> Self {
        Self {
            path,
            content: format::normalize(&raw),
            hash: format::hash(&raw),
            raw,
        }
    }
    fn publish(self, next: &str, change: &Request<'_>, create: bool) -> Result<Value, Error> {
        let encoded = format::encode(&self.raw, next);
        let changed = create || encoded != self.raw;
        let written = changed && !change.dry_run;
        let next_hash = format::hash(&encoded);
        let mut result = json!({
            "path":self.path,"changed":changed,"dryRun":change.dry_run,"written":written,
            "hash":if change.dry_run { (!create).then_some(&self.hash) }else{Some(&next_hash)},
            "nextHash":next_hash,
        });
        if change.diff {
            let name = self.path.file_name().unwrap_or_default().to_string_lossy();
            result["diff"] = format::diff(&name, &self.raw, &encoded).into();
        }
        if written {
            if create {
                document_save::create_file(&self.path, encoded.as_bytes())?;
            } else {
                document_save::save_document(
                    &self.path,
                    Some(&self.raw),
                    encoded.as_bytes(),
                    Write::write_all,
                )
                .map_err(|e| {
                    if e.kind() == io::ErrorKind::NotFound {
                        Error::new("DOCUMENT_CONFLICT", e.to_string())
                    } else {
                        e.into()
                    }
                })?;
            }
        }
        Ok(result)
    }
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
struct Request<'a> {
    path: Option<&'a str>,
    title: Option<&'a str>,
    text: Option<&'a str>,
    dry_run: bool,
    diff: bool,
    if_match: Option<&'a str>,
    heading: Option<&'a str>,
    line: Option<usize>,
    key: Option<&'a str>,
    value: Option<&'a str>,
    r#type: Option<&'a str>,
    all: bool,
    query: Option<&'a str>,
    source: Option<&'a str>,
    dir: Option<&'a str>,
    filename: Option<&'a str>,
}
fn required(value: Option<&str>) -> Result<&str, Error> {
    value.ok_or_else(|| Error::invalid("Missing required argument"))
}
fn normalize_input(input: &str) -> String {
    input.replace("\r\n", "\n").replace('\r', "\n")
}

pub fn execute(name: &str, args: &Value, root: Option<&Path>, lang: &str) -> Result<Value, Error> {
    let context = Workspace { root, lang };
    let a = Request::deserialize(args).map_err(|e| Error::invalid(e.to_string()))?;
    if name == "search" || name == "workspace.tree" {
        let dir = context.directory(a.path.unwrap_or("."))?;
        return if name == "search" {
            Ok(json!(workspace_files::search(
                &dir,
                required(a.query)?,
                &[]
            )?))
        } else {
            Ok(json!(workspace_files::scan_dir(&dir, 0, a.all)?))
        };
    }
    let input = required(a.path)?;
    match name {
        "create" => {
            let path = context.document(input, true)?;
            let mut body = String::new();
            if let Some(title) = a.title {
                if title.contains(['\n', '\r']) {
                    return Err(Error::invalid(message(lang, "title")));
                }
                body = format!("# {title}\n\n");
            }
            body.push_str(&normalize_input(a.text.unwrap_or_default()));
            return DocumentSnapshot::new(path, String::new()).publish(&body, &a, true);
        }
        "assets.add" => return links::add(context, input, required(a.source)?, a.dir, a.filename),
        "links.check" => return links::check(context, input),
        _ => {}
    }
    let doc = context.read(input)?;
    if name == "write" {
        required(a.if_match)?;
    }
    if a.if_match.is_some_and(|expected| doc.hash != expected) {
        return Err(Error::new("DOCUMENT_CONFLICT", message(lang, "conflict")));
    }
    let mut result = json!({"path":doc.path,"hash":doc.hash});
    let content = &doc.content;
    match name {
        "read" => result["content"] = doc.content.into(),
        "write" => return doc.publish(&normalize_input(required(a.text)?), &a, false),
        "outline" | "stats" | "section.get" | "section.replace" => {
            let analysis = markdown::analyze(content, true, true);
            match name {
                "outline" => result["headings"] = json!(analysis.headings),
                "stats" => {
                    result["characters"] = content.chars().count().into();
                    result["lines"] = if content.is_empty() {
                        0
                    } else {
                        content.split('\n').count()
                    }
                    .into();
                    result["headings"] = analysis.headings.len().into();
                    result["blocks"] = analysis.blocks.len().into();
                }
                _ => {
                    let part = analysis.section(content, a.heading, a.line, lang)?;
                    if name == "section.replace" {
                        let next = part.replace(required(a.text)?, lang)?;
                        return doc.publish(&next, &a, false);
                    }
                    result["heading"] = json!(part.heading);
                    result["content"] = part.content.into();
                }
            }
        }
        "props.get" | "props.validate" | "props.set" | "props.remove" => {
            let data = frontmatter::properties(content, lang)?;
            let key = a.key;
            if matches!(name, "props.set" | "props.remove") {
                let key = required(key)?;
                let value = if name == "props.remove" {
                    if data.get(key).is_none() {
                        return Err(Error::new("PROPERTY_NOT_FOUND", key));
                    }
                    None
                } else {
                    Some(frontmatter::property_value(
                        a.r#type.unwrap_or("text"),
                        required(a.value)?,
                        lang,
                    )?)
                };
                let next =
                    frontmatter::edit_property(content, key, value.as_ref(), key, false, lang)
                        .map_err(|e| Error::invalid(e.message))?;
                return doc.publish(&next, &a, false);
            }
            if let Some(key) = key {
                result["key"] = key.into();
                result["value"] = data
                    .get(key)
                    .ok_or_else(|| Error::new("PROPERTY_NOT_FOUND", key))?
                    .clone();
            } else {
                if name == "props.validate" {
                    result["valid"] = true.into();
                }
                result["hasFrontmatter"] = frontmatter::split(content).raw.is_some().into();
                if name == "props.get" {
                    result["properties"] = data;
                }
            }
        }
        "assets.list" => result["images"] = links::images(context, &doc),
        _ => return Err(Error::invalid(message(lang, "unknown"))),
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn create_read_edit_and_reject_stale_hash() {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        let run = |name: &str, args: Value| execute(name, &args, Some(&root), "en");
        let preview = run(
            "create",
            json!({"path":"doc.md","title":"Intro","dryRun":true,"diff":true}),
        )
        .unwrap();
        assert_eq!(preview["hash"], Value::Null);
        assert!(!root.join("doc.md").exists());
        let created = run("create", json!({"path":"doc.md","title":"Intro"})).unwrap();
        assert_eq!(created["hash"], preview["nextHash"]);
        assert_eq!(
            run("create", json!({"path":"doc.md"})).unwrap_err().code,
            "ALREADY_EXISTS"
        );
        let read = run("read", json!({"path":"doc.md"})).unwrap();
        assert_eq!(read["content"], "# Intro\n\n");
        assert_eq!(read["hash"], created["hash"]);
        let edit = run(
            "section.replace",
            json!({"path":"doc.md","line":1,"text":"body","ifMatch":read["hash"]}),
        )
        .unwrap();
        assert_eq!(edit["written"], true);
        assert_eq!(
            run(
                "write",
                json!({"path":"doc.md","ifMatch":read["hash"],"text":"stale"})
            )
            .unwrap_err()
            .code,
            "DOCUMENT_CONFLICT"
        );
        assert_eq!(
            fs::read_to_string(root.join("doc.md")).unwrap(),
            "# Intro\nbody"
        );
        assert_eq!(
            run("read", json!({"path":"../doc.md"})).unwrap_err().code,
            "OUTSIDE_ROOT"
        );
    }
    #[test]
    fn edits_preserve_bom_comments_and_mixed_line_endings() {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        let run = |name: &str, args: Value| execute(name, &args, Some(&root), "en");
        let input = "\u{feff}---\r\nstatus: draft # note\r\nextra: [1,2]\r\n---\n# Intro\r\n";
        let path = root.join("a.md");
        fs::write(&path, input).unwrap();
        let hash = run("props.get", json!({"path":"a.md"})).unwrap()["hash"].clone();
        let preview=run("props.set",json!({"path":"a.md","key":"status","value":"done","dryRun":true,"diff":true,"ifMatch":hash})).unwrap();
        assert_eq!(preview["hash"], hash);
        assert_eq!(preview["written"], false);
        assert!(
            preview["diff"]
                .as_str()
                .unwrap()
                .contains("+status: done # note")
        );
        assert_eq!(fs::read_to_string(&path).unwrap(), input);
        let changed = run(
            "props.set",
            json!({"path":"a.md","key":"status","value":"done","ifMatch":hash}),
        )
        .unwrap();
        assert_eq!(changed["hash"], preview["nextHash"]);
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            input.replace("draft", "done")
        );
        run(
            "props.set",
            json!({"path":"a.md","key":"tags","value":r#"["一","two"]"#,"type":"list"}),
        )
        .unwrap();
        assert_eq!(
            run("props.get", json!({"path":"a.md","key":"tags"})).unwrap()["value"],
            json!(["一", "two"])
        );
        run("props.remove", json!({"path":"a.md","key":"tags"})).unwrap();
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            input.replace("draft", "done")
        );
    }
}
