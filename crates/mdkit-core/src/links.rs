//! Markdown link destinations come from parsed nodes, never from matching the
//! prose of a document. Definitions count once, even if referenced many times.
use crate::{
    commands::{DocumentSnapshot, Error, Workspace},
    frontmatter,
    workspace_files::{DirectoryListing, EntryKind, file_kind, scan_dir, store_image},
};
use percent_encoding::percent_decode_str;
use pulldown_cmark::{Event, LinkType, Parser, Tag};
use serde::Serialize;
use serde_json::{Value, json};
use std::{fs, path::Path};

fn status(context: Workspace, base: &Path, url: &str) -> &'static str {
    let target = url.split(['#', '?']).next().unwrap_or_default();
    if target.is_empty() {
        return "skipped";
    }
    for (index, _) in target.match_indices('%') {
        if !target
            .as_bytes()
            .get(index + 1..index + 3)
            .is_some_and(|hex| hex.iter().all(u8::is_ascii_hexdigit))
        {
            return "invalid";
        }
    }
    let Ok(decoded) = percent_decode_str(target).decode_utf8() else {
        return "invalid";
    };
    // Decode before testing for network destinations, including UNC names.
    if ["//", "\\\\", "\\/", "/\\"]
        .iter()
        .any(|prefix| decoded.starts_with(prefix))
        || decoded.split_once(':').is_some_and(|(scheme, _)| {
            scheme.starts_with(|c: char| c.is_ascii_alphabetic())
                && scheme
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || "+.-_".contains(c))
        })
    {
        return "skipped";
    }
    match context.existing(&base.join(decoded.as_ref())) {
        Ok(_) => "ok",
        Err(e) if e.code == "OUTSIDE_ROOT" => "outside",
        Err(_) => "missing",
    }
}

#[derive(Serialize)]
struct Link<'a> {
    path: &'a Path,
    line: usize,
    url: String,
    image: bool,
    status: &'static str,
}

// The CommonMark renderer decodes entities and backslash escapes. The CLI
// reports the source spelling, including both leading slashes of a UNC path.
fn destination(source: &str, marker: &str, parsed: &str) -> (usize, String) {
    let Some((_, tail)) = source.rsplit_once(marker) else {
        return (0, parsed.to_owned());
    };
    let target = tail.trim_start();
    let raw = if let Some(angle) = target.strip_prefix('<') {
        angle.split_once('>').map_or(parsed, |(url, _)| url)
    } else {
        let rest = if marker == "](" {
            target.strip_suffix(')').unwrap_or(target)
        } else {
            target
        };
        rest.split_ascii_whitespace().next().unwrap_or(parsed)
    };
    (source.len() - target.len(), raw.into())
}

fn inspect<'a>(context: Workspace, doc: &'a DocumentSnapshot) -> Vec<Link<'a>> {
    let body = frontmatter::split(&doc.content).body;
    let parser = Parser::new(body);
    let mut destinations: Vec<_> = parser
        .reference_definitions()
        .iter()
        .map(|(_, def)| {
            let (offset, url) = destination(&body[def.span.clone()], "]:", &def.dest);
            (def.span.start + offset, url, false)
        })
        .collect();
    for (event, range) in parser.into_offset_iter() {
        let (url, image) = match event {
            Event::Start(Tag::Link {
                link_type: LinkType::Inline | LinkType::Autolink,
                dest_url,
                ..
            }) => (dest_url, false),
            Event::Start(Tag::Image {
                link_type: LinkType::Inline,
                dest_url,
                ..
            }) => (dest_url, true),
            _ => continue,
        };
        let source = &body[range.clone()];
        if url.is_empty() && !source.contains("<>") {
            continue;
        }
        let (offset, url) = destination(source, "](", &url);
        destinations.push((range.start + offset, url, image));
    }
    destinations.sort_by_key(|(start, _, _)| *start);
    let mut cursor = 0;
    let mut line = 1;
    let base = doc.path.parent().unwrap_or(Path::new("."));
    destinations
        .into_iter()
        .map(|(start, url, image)| {
            let end = doc.content.len() - body.len() + start;
            line += doc.content[cursor..end].matches('\n').count();
            cursor = end;
            let status = status(context, base, &url);
            Link {
                path: &doc.path,
                line,
                url,
                image,
                status,
            }
        })
        .collect()
}

pub(crate) fn images(context: Workspace, doc: &DocumentSnapshot) -> Value {
    json!(
        inspect(context, doc)
            .into_iter()
            .filter(|entry| entry.image)
            .collect::<Vec<_>>()
    )
}

fn documents(listing: DirectoryListing, files: &mut Vec<String>) {
    for entry in listing.tree {
        if let Some(children) = entry.children {
            documents(children, files);
        } else if entry.kind == EntryKind::Document {
            files.push(entry.path);
        }
    }
}
pub(crate) fn check(context: Workspace, input: &str) -> Result<Value, Error> {
    let path = context.existing(Path::new(input))?;
    let directory = path.is_dir();
    let mut files = vec![];
    let mut truncated = false;
    if directory {
        let listing = scan_dir(&path, 0, false)?;
        truncated = listing.truncated;
        documents(listing, &mut files);
    } else {
        files.push(input.to_owned());
    }
    let mut checked = 0;
    let mut issues = vec![];
    let mut unreadable = vec![];
    for file in files {
        match context.read(&file) {
            Ok(doc) => {
                for link in inspect(context, &doc) {
                    if link.status != "skipped" {
                        checked += 1;
                        if link.status != "ok" {
                            issues.push(json!(link));
                        }
                    }
                }
            }
            Err(_) if directory => unreadable.push(file),
            Err(error) => return Err(error),
        }
    }
    Ok(
        json!({"checked":checked,"issues":issues,"unreadable":unreadable,"truncated":truncated||!unreadable.is_empty()}),
    )
}

pub(crate) fn add(
    context: Workspace,
    input: &str,
    source: &str,
    dir: Option<&str>,
    filename: Option<&str>,
) -> Result<Value, Error> {
    let path = context.document(input, false)?;
    let source = context.file(source, false)?;
    let name = filename.map(str::to_string).unwrap_or_else(|| {
        source
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .replace(|c: char| !c.is_alphanumeric() && !"._-".contains(c), "_")
    });
    if file_kind(&source) != EntryKind::Image || file_kind(Path::new(&name)) != EntryKind::Image {
        return Err(Error::invalid("请提供已有文档、图片和有效的图片文件名"));
    }
    let link = store_image(
        path.parent().unwrap(),
        dir.unwrap_or("images"),
        &name,
        &fs::read(source)?,
        false,
    )?;
    Ok(json!({"link":link}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn skip_external_links_and_report_invalid_escapes() {
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        let ctx = Workspace {
            root: Some(&root),
            lang: "en",
        };
        let doc=DocumentSnapshot::new(root.join("file.md"),
            "---\nlink: '![a](x)'\n---\n`[fake](missing)`\n![s](%5C%5Cserver/share.png) [web](https://example.com)\n[missing](a.md#here)\n[x](%ZZ) [x](%C3) [o](../outside.md)\n\n[ref]: ./\n".into());
        let links = inspect(ctx, &doc);
        assert_eq!(
            links.iter().map(|l| l.status).collect::<Vec<_>>(),
            [
                "skipped", "skipped", "missing", "invalid", "invalid", "outside", "ok"
            ]
        );
        assert_eq!(links[0].line, 5);
        assert_eq!(images(ctx, &doc).as_array().unwrap().len(), 1);
    }
}
