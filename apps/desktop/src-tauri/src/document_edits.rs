//! Send the header alone across IPC. The editor still owns selection and undo.
use crate::file_error::FileError;
use format::DiskFormat;
use mdkit_core::document_sync::{self, Observation, Revision};
use mdkit_core::{format, frontmatter};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Serialize)]
#[serde(untagged)]
pub(super) enum ReadResult {
    Plain(String),
    Snapshot {
        content: String,
        format: Revision,
        key: String,
    },
}

pub(super) fn read_result(path: &str, raw: String, snapshot: bool) -> ReadResult {
    if !snapshot {
        return ReadResult::Plain(raw);
    }
    let (content, format) = document_sync::snapshot(raw);
    ReadResult::Snapshot {
        content,
        format,
        key: mdkit_core::paths::key(path),
    }
}

#[tauri::command]
pub(super) async fn check_document(
    path: String,
    previous: Revision,
) -> Result<Observation, FileError> {
    tauri::async_runtime::spawn_blocking(move || {
        document_sync::observe(std::fs::read_to_string(path), &previous)
    })
    .await
    .map_err(|e| FileError::io("IO", e))
}

fn restore(source: &DiskFormat, text: &str) -> Result<String, FileError> {
    source
        .restore(text)
        .ok_or_else(|| FileError::new("CONFLICT"))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct WriteResult {
    format: Revision,
    #[serde(skip_serializing_if = "Option::is_none")]
    saved_disk: Option<String>,
}

#[derive(Deserialize)]
pub(super) struct Encoding {
    source: DiskFormat,
    encoded: bool,
    verbatim: bool,
}

pub(super) fn prepare_write(
    content: String,
    expected: Option<String>,
    encoding: Option<Encoding>,
) -> Result<(String, Option<String>, Option<WriteResult>), FileError> {
    let Some(Encoding {
        source,
        encoded,
        verbatim,
    }) = encoding
    else {
        return Ok((content, expected, None));
    };
    let expected = expected.map(|text| restore(&source, &text)).transpose()?;
    // Mixed edits were aligned off the main thread before the final UI revision check.
    let (raw, format) = if encoded {
        let revision = Revision::new(
            DiskFormat::detect(&content, source.eol),
            &format::normalize(&content),
        );
        (content, revision)
    } else {
        let raw = restore(&source, &content)?;
        let revision = Revision::new(DiskFormat::detect(&raw, source.eol), &content);
        (raw, revision)
    };
    // A literal CR or leading BOM typed into the editor isn't normalized text.
    // Retain its exact bytes for the next comparison in that exceptional case.
    let saved_disk = verbatim.then(|| raw.clone());
    Ok((raw, expected, Some(WriteResult { format, saved_disk })))
}

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(super) enum HeaderEdit {
    Form {
        header: String,
        key: String,
        original: Option<String>,
        field_type: String,
        input: Option<String>,
    },
    Field {
        header: String,
        key: String,
        value: Option<Value>,
        original: String,
        replace_number: bool,
    },
    Yaml {
        source: String,
        fence_at_eof: bool,
    },
}

#[tauri::command]
pub(super) fn edit_document_header(edit: HeaderEdit, lang: String) -> Result<String, String> {
    match edit {
        HeaderEdit::Form {
            header,
            key,
            original,
            field_type,
            input,
        } => frontmatter::edit_form(
            &header,
            &key,
            original.as_deref(),
            &field_type,
            input.as_deref(),
            &lang,
        ),
        HeaderEdit::Field {
            header,
            key,
            value,
            original,
            replace_number,
        } => frontmatter::edit_property(
            &header,
            &key,
            value.as_ref(),
            &original,
            replace_number,
            &lang,
        ),
        HeaderEdit::Yaml {
            source,
            fence_at_eof,
        } => frontmatter::yaml_header(&source, fence_at_eof, &lang),
    }
    .map_err(|error| error.message)
}

#[tauri::command]
pub(super) async fn encode_mixed_text(
    original: String,
    text: String,
    source: Option<DiskFormat>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let raw = match source {
            Some(format) => format.restore(&original).ok_or("Invalid disk snapshot")?,
            None => original,
        };
        Ok(format::encode(&raw, &text))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn wire_header_update_keeps_comments_and_trailing_newline() {
        let edit = serde_json::from_value(json!({
            "kind": "field", "header": "---\ntitle: old # keep\n---\n",
            "original": "title", "key": "title", "value": "new", "replaceNumber": false
        }))
        .unwrap();
        assert_eq!(
            edit_document_header(edit, "en".into()).unwrap(),
            "---\ntitle: new # keep\n---\n"
        );
        let edit = serde_json::from_value(json!({
            "kind": "yaml", "source": "key: value", "fenceAtEof": true
        }))
        .unwrap();
        assert_eq!(
            edit_document_header(edit, "en".into()).unwrap(),
            "---\nkey: value\n---"
        );
    }
}
