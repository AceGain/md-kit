//! The same field definitions drive CLI parsing, validation and both schema dialects.
use crate::{Error, Language, Result, desktop};
use mdkit_protocol::Method;
use serde_json::{Map, Value, json};
use std::path::Path;

pub const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    // Text accepts the empty string. Name and Document do not.
    Text,
    Name,
    Document,
    Query,
    Hash,
    Bool,
    Integer { positive: bool },
    Choice(&'static [&'static str]),
}

#[derive(Clone, Copy, Debug)]
pub struct Field {
    pub key: &'static str,
    pub kind: Kind,
    pub optional: bool,
}

impl Field {
    pub fn flag(self) -> &'static str {
        match self.key {
            "tabId" => "tab-id",
            "selectionId" => "selection-id",
            "ifMatch" => "if-match",
            "dryRun" => "dry-run",
            key => key,
        }
    }

    pub fn required(self, surface: Surface) -> bool {
        !self.optional || (surface == Surface::Mcp && self.kind == Kind::Hash)
    }

    fn schema(self, surface: Surface) -> Value {
        match self.kind {
            Kind::Text => json!({"type": "string"}),
            Kind::Name | Kind::Query => json!({"type": "string", "minLength": 1}),
            Kind::Document => {
                json!({"type": "string", "minLength": 1, "description": "Markdown document path"})
            }
            Kind::Bool => json!({"type": "boolean"}),
            Kind::Integer { positive: true } => {
                json!({"type":"integer", "exclusiveMinimum":0, "maximum":MAX_SAFE_INTEGER})
            }
            Kind::Integer { positive: false } => {
                json!({"type":"integer", "minimum":0, "maximum":MAX_SAFE_INTEGER})
            }
            Kind::Choice(choices) => json!({"type":"string", "enum":choices}),
            Kind::Hash => {
                let mut schema = json!({"type":"string", "minLength":1});
                if surface == Surface::Mcp {
                    schema["description"] = json!("Hash from a previous read of this file");
                } else if self.optional {
                    schema["description"] = json!("Raw SHA-256 hash from a previous read");
                }
                schema
            }
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Surface {
    Cli,
    Mcp,
}

pub struct Command {
    pub name: &'static str,
    pub fields: &'static [Field],
    pub positional: &'static [&'static str],
    pub stdin: Option<&'static str>,
    pub write: bool,
    pub method: Option<Method>,
}

impl Command {
    pub fn tool_name(&self) -> String {
        format!("mdkit_{}", self.name.replace(['.', '-'], "_"))
    }

    pub fn schema(&self, surface: Surface) -> Map<String, Value> {
        let mut properties = Map::new();
        let mut required = Vec::new();
        for &field in self.fields {
            properties.insert(field.key.to_owned(), field.schema(surface));
            if field.required(surface) {
                required.push(field.key);
            }
        }
        let mut schema = Map::new();
        let dialect = match surface {
            Surface::Cli => "https://json-schema.org/draft/2020-12/schema",
            Surface::Mcp => "http://json-schema.org/draft-07/schema#",
        };
        schema.insert("$schema".into(), dialect.into());
        schema.insert("type".into(), "object".into());
        schema.insert("properties".into(), properties.into());
        if !required.is_empty() {
            schema.insert("required".into(), required.into());
        }
        schema.insert("additionalProperties".into(), false.into());
        schema
    }

    pub fn describe(&self) -> Value {
        let mut meta = json!({
            "name":self.name, "description":Language::English.description(self.name),
            "readOnly":!self.write, "positionals":self.positional,
        });
        if let Some(key) = self.stdin {
            meta["stdin"] = key.into();
        }
        meta["inputSchema"] = self.schema(Surface::Cli).into();
        meta
    }

    pub fn usage(&self, lang: Language, program: &str) -> String {
        let fields = self
            .fields
            .iter()
            .map(|&field| {
                let label = if self.positional.contains(&field.key) {
                    format!("<{}>", field.key)
                } else if field.kind == Kind::Bool {
                    format!("--{}", field.flag())
                } else {
                    format!("--{} <value>", field.flag())
                };
                if field.optional {
                    format!("[{label}]")
                } else {
                    label
                }
            })
            .collect::<Vec<_>>()
            .join(" ");
        let stdin = self
            .stdin
            .map(|key| lang.text("stdin").replace("{{field}}", key))
            .unwrap_or_default();
        format!("{program} {} {fields}{stdin}", self.name.replace('.', " "))
    }

    pub fn run(&self, root: Option<&Path>, mut args: Value, lang: Language) -> Result<Value> {
        let result = if let Some(method) = self.method {
            if method == Method::Open {
                let path = mdkit_core::commands::document_path_localized(
                    root,
                    args["path"].as_str().unwrap(),
                    lang.tag(),
                )?;
                args["path"] = json!(path);
            }
            desktop::call(method, args, lang)?
        } else {
            mdkit_core::commands::execute(self.name, &args, root, lang.tag())?
        };
        let mut output = json!({"ok":true});
        let Value::Object(fields) = result else {
            return Err(Error::new("PROTOCOL_ERROR", lang.text("protocol")));
        };
        output.as_object_mut().unwrap().extend(fields);
        Ok(output)
    }
}

const fn required(key: &'static str, kind: Kind) -> Field {
    Field {
        key,
        kind,
        optional: false,
    }
}

const fn optional(key: &'static str, kind: Kind) -> Field {
    Field {
        key,
        kind,
        optional: true,
    }
}

use Kind::*;
const PATH: Field = required("path", Document);
const DIRECTORY: Field = optional("path", Name);
const KEY: Field = required("key", Name);
const HEADING: Field = optional("heading", Name);
const LINE: Field = optional("line", Integer { positive: true });
const DRY_RUN: Field = optional("dryRun", Bool);
const DIFF: Field = optional("diff", Bool);
const IF_MATCH: Field = optional("ifMatch", Hash);
const TEXT: Field = required("text", Text);
const TAB: Field = required("tabId", Name);
const REVISION: Field = required("revision", Integer { positive: false });
const PROPERTY: Field = optional(
    "type",
    Choice(&["text", "date", "boolean", "number", "list"]),
);
const MODE: Field = required("mode", Choice(&["source", "split", "preview"]));

impl Command {
    const fn read(
        name: &'static str,
        fields: &'static [Field],
        positional: &'static [&'static str],
    ) -> Self {
        Self {
            name,
            fields,
            positional,
            stdin: None,
            write: false,
            method: None,
        }
    }

    const fn app(mut self, method: Method) -> Self {
        self.method = Some(method);
        self
    }

    const fn write(mut self, stdin: Option<&'static str>) -> Self {
        self.write = true;
        self.stdin = stdin;
        self
    }
}

pub const COMMANDS: &[Command] = &[
    Command::read("read", &[PATH], &["path"]),
    Command::read("outline", &[PATH], &["path"]),
    Command::read("stats", &[PATH], &["path"]),
    Command::read(
        "create",
        &[
            PATH,
            optional("title", Name),
            optional("text", Text),
            DRY_RUN,
            DIFF,
        ],
        &["path"],
    )
    .write(Some("text")),
    Command::read(
        "write",
        &[PATH, TEXT, DRY_RUN, DIFF, required("ifMatch", Hash)],
        &["path"],
    )
    .write(Some("text")),
    Command::read("section.get", &[PATH, HEADING, LINE], &["path"]),
    Command::read(
        "section.replace",
        &[PATH, HEADING, LINE, TEXT, DRY_RUN, DIFF, IF_MATCH],
        &["path"],
    )
    .write(Some("text")),
    Command::read(
        "props.get",
        &[PATH, optional("key", Name)],
        &["path", "key"],
    ),
    Command::read("props.validate", &[PATH], &["path"]),
    Command::read(
        "props.set",
        &[
            PATH,
            KEY,
            required("value", Text),
            PROPERTY,
            DRY_RUN,
            DIFF,
            IF_MATCH,
        ],
        &["path", "key", "value"],
    )
    .write(Some("value")),
    Command::read(
        "props.remove",
        &[PATH, KEY, DRY_RUN, DIFF, IF_MATCH],
        &["path", "key"],
    )
    .write(None),
    Command::read(
        "workspace.tree",
        &[DIRECTORY, optional("all", Bool)],
        &["path"],
    ),
    Command::read("search", &[required("query", Query), DIRECTORY], &["query"]),
    Command::read("assets.list", &[PATH], &["path"]),
    Command::read(
        "assets.add",
        &[
            PATH,
            required("source", Name),
            optional("dir", Name),
            optional("filename", Name),
        ],
        &["path", "source"],
    )
    .write(None),
    Command::read("links.check", &[required("path", Name)], &["path"]),
    Command::read("app.tabs", &[], &[]).app(Method::Tabs),
    Command::read("app.active", &[], &[]).app(Method::Active),
    Command::read("app.selection", &[], &[]).app(Method::Selection),
    Command::read(
        "app.replace-selection",
        &[TAB, REVISION, required("selectionId", Name), TEXT, DRY_RUN],
        &[],
    )
    .app(Method::ReplaceSelection)
    .write(Some("text")),
    Command::read("app.save", &[TAB, REVISION], &[])
        .app(Method::Save)
        .write(None),
    Command::read("app.open", &[PATH, LINE], &["path"])
        .app(Method::Open)
        .write(None),
    Command::read("app.view", &[MODE], &["mode"])
        .app(Method::View)
        .write(None),
];

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn all_commands_have_unique_tools_flags_and_translations() {
        let mut tools = HashSet::new();
        for command in COMMANDS {
            assert!(tools.insert(command.tool_name()));
            let mut keys = HashSet::new();
            for field in command.fields {
                assert!(keys.insert(field.key));
            }
            assert!(command.positional.iter().all(|key| keys.contains(key)));
            assert!(command.stdin.is_none_or(|key| keys.contains(key)));
            for lang in [
                Language::English,
                Language::Simplified,
                Language::Traditional,
            ] {
                assert!(!lang.description(command.name).is_empty());
            }
        }
        assert_eq!(tools.len(), 23);
    }
}
