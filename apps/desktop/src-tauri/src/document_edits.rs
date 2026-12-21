//! Send the header alone across IPC. The editor still owns selection and undo.
use mdkit_core::{format, frontmatter};
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(super) enum HeaderEdit {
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
pub(super) async fn encode_mixed_text(original: String, text: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || format::encode(&original, &text))
        .await
        .map_err(|error| error.to_string())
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
