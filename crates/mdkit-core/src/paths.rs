//! Lexical desktop paths. Preserve the spelling the user opened, including
//! symlinks. Filesystem access and CLI containment checks use native paths.
use percent_encoding::percent_decode_str;
use std::fmt::Write;

fn drive(path: &str) -> bool {
    path.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
        && path.as_bytes().get(1) == Some(&b':')
}

pub fn key(path: &str) -> String {
    let normalized = path.trim_end_matches(['/', '\\']).replace('\\', "/");
    if drive(path) || path.starts_with("//") || path.starts_with("\\\\") {
        normalized.to_lowercase()
    } else {
        normalized
    }
}

pub fn contains(base: &str, path: &str) -> bool {
    let base = key(base);
    let path = key(path);
    path == base
        || path
            .strip_prefix(&base)
            .is_some_and(|tail| tail.starts_with('/'))
}

fn volume(path: &str) -> Option<&str> {
    if drive(path) {
        return Some(&path[..2]);
    }
    if let Some(network) = path.strip_prefix("//") {
        let mut parts = network.split('/');
        if let (Some(host), Some(share)) = (parts.next(), parts.next())
            && !host.is_empty()
            && !share.is_empty()
        {
            return Some(&path[..3 + host.len() + share.len()]);
        }
    }
    path.starts_with('/').then_some("/")
}

pub fn relative(directory: &str, file: &str) -> Option<String> {
    let from = directory.replace('\\', "/");
    let to = file.replace('\\', "/");
    let root = volume(&from)?;
    let dest = volume(&to)?;
    if root.to_lowercase() != dest.to_lowercase() {
        return None;
    }
    let parts: Vec<_> = from[root.len()..]
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let target: Vec<_> = to[dest.len()..]
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let shared = parts
        .iter()
        .zip(&target)
        .take(target.len().saturating_sub(1))
        .take_while(|(a, b)| {
            if root == "/" {
                a == b
            } else {
                a.to_lowercase() == b.to_lowercase()
            }
        })
        .count();
    Some(
        std::iter::repeat_n("..", parts.len() - shared)
            .chain(target[shared..].iter().copied())
            .collect::<Vec<_>>()
            .join("/"),
    )
}

/// Match encodeURIComponent per segment, also escaping Markdown parentheses.
pub fn attachment_url(document: &str, file: &str) -> Option<String> {
    let parent = &document[..=document.rfind(['/', '\\'])?];
    let mut url = String::new();
    for b in relative(parent, file)?.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.!~*'/".contains(&b) {
            url.push(b as char);
        } else {
            write!(url, "%{b:02X}").unwrap();
        }
    }
    Some(url)
}

pub fn decode_asset(src: &str) -> std::borrow::Cow<'_, str> {
    // A literal percent in an existing filename makes the whole input literal.
    for (i, _) in src.match_indices('%') {
        if !src
            .as_bytes()
            .get(i + 1..i + 3)
            .is_some_and(|pair| pair.iter().all(u8::is_ascii_hexdigit))
        {
            return src.into();
        }
    }
    percent_decode_str(src)
        .decode_utf8()
        .unwrap_or_else(|_| src.into())
}

pub fn image_name(name: &str, nonce: &str) -> String {
    let (stem, ext) = name
        .rsplit_once('.')
        .filter(|(_, ext)| !ext.is_empty())
        .unwrap_or((name, "png"));
    let ext = if ext.bytes().all(|b| b.is_ascii_alphanumeric()) {
        ext
    } else {
        "png"
    };
    // Preserve the editor's limit of 32 UTF-16 code units, even for emoji.
    let base: String = stem
        .encode_utf16()
        .take(32)
        .map(|c| match u8::try_from(c) {
            Ok(b) if b.is_ascii_alphanumeric() || b == b'-' || b == b'_' => b as char,
            _ => '_',
        })
        .collect();
    format!(
        "{}-{nonce}.{ext}",
        if base.is_empty() { "image" } else { &base }
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lexical_paths_and_link_encoding() {
        assert!(contains(r"\\NAS\Book", "//nas/book/x.md"));
        assert!(!contains("/Docs", "/docs/x.md"));
        assert!(!contains("C:/book", "c:/book2/a.md"));
        assert_eq!(
            relative("/Book", "/book/one.md").as_deref(),
            Some("../book/one.md")
        );
        assert_eq!(
            attachment_url("c:/book/docs/a.md", r"C:\Book\图 (v2)#%.png").as_deref(),
            Some("../%E5%9B%BE%20%28v2%29%23%25.png")
        );
        assert_eq!(
            attachment_url("//server/share/x.md", "//server/share/y.png").as_deref(),
            Some("y.png")
        );
        assert!(attachment_url("//server/share/x.md", "//server/other/y.png").is_none());
        assert!(attachment_url("C:/a.md", "D:/b.png").is_none());
        assert_eq!(decode_asset("a%20%25"), "a %");
        assert_eq!(decode_asset("a%20%"), "a%20%");
        assert_eq!(decode_asset("a%20%ff"), "a%20%ff");
        assert_eq!(image_name("图😀.JPG", "id"), "___-id.JPG");
        assert_eq!(image_name(".png", "id"), "image-id.png");
        assert_eq!(image_name("untitled", "id"), "untitled-id.png");
    }
}
