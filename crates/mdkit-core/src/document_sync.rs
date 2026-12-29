//! Disk observations are independent of editor transactions. The digest only
//! filters notifications. Publishing still checks every original byte.
use crate::format::{self, DiskFormat, Eol};
use serde::{Deserialize, Serialize};
use std::io;

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Revision {
    #[serde(flatten)]
    pub format: DiskFormat,
    pub text_hash: String,
}

impl Revision {
    pub fn new(format: DiskFormat, normalized: &str) -> Self {
        Self {
            format,
            text_hash: format::hash(normalized),
        }
    }
}

pub fn snapshot(raw: String) -> (String, Revision) {
    let format = DiskFormat::detect(&raw, Eol::Lf);
    let content = if format.bom || format.eol != Eol::Lf || format.separators.is_some() {
        format::normalize(&raw)
    } else {
        raw
    };
    let revision = Revision::new(format, &content);
    (content, revision)
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Observation {
    Unchanged,
    Missing,
    Unreadable,
    FormatOnly { format: Revision },
    Modified { content: String, format: Revision },
}

pub fn observe(read: io::Result<String>, previous: &Revision) -> Observation {
    let raw = match read {
        Ok(raw) => raw,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Observation::Missing,
        Err(_) => return Observation::Unreadable,
    };
    let (content, mut current) = snapshot(raw);
    if previous.text_hash != current.text_hash {
        return Observation::Modified {
            content,
            format: current,
        };
    }
    // A one-line file has no on-disk separator. Keep the editor's last
    // preferred separator unless the file's actual bytes changed.
    if !content.contains('\n') && previous.format.bom == current.format.bom {
        current.format.eol = previous.format.eol;
    }
    if previous.format == current.format {
        Observation::Unchanged
    } else {
        Observation::FormatOnly { format: current }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn distinguishes_text_and_separator_edits_without_echoing_unchanged_text() {
        let (_, version) = snapshot("x\r\ny\n".into());
        let change = |s: &str| observe(Ok(s.into()), &version);
        assert!(matches!(change("x\r\ny\n"), Observation::Unchanged));
        for raw in ["\u{feff}x\r\ny\n", "x\ny\r\n", "x\ry\r"] {
            let change = change(raw);
            assert!(matches!(change, Observation::FormatOnly { .. }));
            assert!(
                serde_json::to_value(change)
                    .unwrap()
                    .get("content")
                    .is_none()
            );
        }
        assert!(matches!(change("z\r\ny\n"), Observation::Modified { .. }));
        assert!(matches!(
            observe(Err(io::ErrorKind::NotFound.into()), &version),
            Observation::Missing
        ));
        assert!(matches!(
            observe(Err(io::ErrorKind::PermissionDenied.into()), &version),
            Observation::Unreadable
        ));
        let empty = Revision::new(DiskFormat::detect("", Eol::Cr), "");
        assert!(matches!(
            observe(Ok(String::new()), &empty),
            Observation::Unchanged
        ));
    }
}
