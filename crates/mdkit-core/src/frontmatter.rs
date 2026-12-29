//! Frontmatter is retained as source. Only the selected key/value spans are
//! edited, and a second parse checks the complete result before publication.
use crate::commands::{Error, message, yaml_message};
use oneyaml::{Document, NodeKind, NodeRef};
use serde_json::{Value, json};

pub struct Front<'a> {
    pub raw: Option<&'a str>,
    pub body: &'a str,
    pub fence_at_eof: bool,
}

pub fn split(text: &str) -> Front<'_> {
    let absent = Front {
        raw: None,
        body: text,
        fence_at_eof: false,
    };
    let Some(rest) = text
        .strip_prefix("---\n")
        .or_else(|| text.strip_prefix("---\r\n"))
    else {
        return absent;
    };
    let mut offset = 0;
    for line in rest.split_inclusive('\n') {
        if matches!(line, "---\n" | "---\r\n" | "---") {
            let raw = &rest[..offset];
            return Front {
                raw: Some(
                    raw.strip_suffix("\r\n")
                        .or_else(|| raw.strip_suffix('\n'))
                        .unwrap_or(raw),
                ),
                body: &rest[offset + line.len()..],
                fence_at_eof: line == "---",
            };
        }
        offset += line.len();
    }
    absent
}

fn invalid(lang: &str, key: &str) -> Error {
    Error::new("INVALID_FRONTMATTER", yaml_message(lang, key))
}
fn problem(lang: &str, key: &str, line: usize) -> Error {
    Error::new(
        "INVALID_FRONTMATTER",
        yaml_message(lang, "line")
            .replace("{{line}}", &line.to_string())
            .replace("{{message}}", &yaml_message(lang, key)),
    )
}
fn yaml_error(error: oneyaml::Error, raw: &str, lang: &str) -> Error {
    use oneyaml::code::*;
    let key = match error.code() {
        DUPLICATE_KEY => "duplicate",
        TAB_INDENTATION => "spaces",
        INVALID_INDENTATION | UNTERMINATED_FLOW_COLLECTION | BLOCK_SCALAR_INDENTATION => "indent",
        UNTERMINATED_QUOTED_SCALAR | MISSING_MAPPING_COLON => "quotes",
        MULTILINE_IMPLICIT_KEY => "multiline",
        BLOCK_COLLECTION_NOT_ALLOWED => "nameIndent",
        UNDEFINED_ALIAS | ALIAS_BUDGET_EXCEEDED | ALIAS_BYTE_BUDGET_EXCEEDED => {
            return invalid(lang, "alias");
        }
        _ => "punctuation",
    };
    let line = error
        .location()
        .map_or(1, |p| p.line())
        .min(raw.split('\n').count());
    problem(lang, key, line)
}

fn parse(raw: &str, lang: &str) -> Result<Document, Error> {
    // The newline before the closing fence belongs to the final block scalar.
    let doc = Document::parse(format!("{raw}\n")).map_err(|e| yaml_error(e, raw, lang))?;
    if doc
        .root()
        .is_some_and(|root| root.kind() != NodeKind::Mapping)
    {
        return Err(invalid(lang, "mapping"));
    }
    Ok(doc)
}

pub fn yaml_header(raw: &str, fence_at_eof: bool, lang: &str) -> Result<String, Error> {
    if raw.trim().is_empty() {
        return Ok(String::new());
    }
    if let Some(i) = raw.lines().position(|line| line.trim_end() == "---") {
        return Err(Error::new(
            "INVALID_FRONTMATTER",
            yaml_message(lang, "fence").replace("{{line}}", &(i + 1).to_string()),
        ));
    }
    let doc = parse(raw, lang)?;
    // Source mode supports aliases but requires them to resolve safely.
    doc.to_value().map_err(|e| yaml_error(e, raw, lang))?;
    Ok(format!(
        "---\n{raw}\n---{}",
        if fence_at_eof { "" } else { "\n" }
    ))
}

const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.;
fn number(value: f64) -> Option<Value> {
    if value.abs() > MAX_SAFE_INTEGER || !value.is_finite() {
        return None;
    }
    Some(if value.fract() == 0. {
        json!(value as i64)
    } else {
        json!(value)
    })
}

fn read_node(node: NodeRef, raw: &str, lang: &str) -> Result<Value, Error> {
    let complex = || invalid(lang, "complex");
    if node.kind() == NodeKind::Alias || node.tag().map_err(|_| complex())?.is_some() {
        return Err(complex());
    }
    if let Some(map) = node.as_mapping() {
        let mut result = serde_json::Map::new();
        for (key, value) in map.iter() {
            // MD Kit uses string keys even for unquoted names like 'true'.
            let name = key.as_scalar().ok_or_else(complex)?.value().into_owned();
            if result.contains_key(&name) {
                return Err(problem(
                    lang,
                    "duplicate",
                    1 + raw[..key.span().start].matches('\n').count(),
                ));
            }
            result.insert(name, read_node(value, raw, lang)?);
        }
        Ok(Value::Object(result))
    } else if let Some(seq) = node.as_sequence() {
        seq.iter()
            .map(|child| read_node(child, raw, lang))
            .collect::<Result<_, _>>()
            .map(Value::Array)
    } else if node.is_null() {
        Ok(Value::Null)
    } else if let Some(value) = node.as_bool() {
        Ok(value.into())
    } else if let Some(value) = node.as_f64() {
        number(value).ok_or_else(complex)
    } else if let Some(value) = node.as_str() {
        Ok(value.into_owned().into())
    } else {
        Err(complex())
    }
}
fn read(raw: &str, lang: &str) -> Result<(Document, Value), Error> {
    let doc = parse(raw, lang)?;
    let values = match doc.root() {
        Some(root) => read_node(root, raw, lang)?,
        None => json!({}),
    };
    Ok((doc, values))
}

pub fn properties(text: &str, lang: &str) -> Result<Value, Error> {
    let Some(raw) = split(text).raw else {
        let mut lines = text.split('\n');
        if lines
            .next()
            .is_some_and(|line| line.trim_end_matches([' ', '\t']) == "---")
            && lines
                .next()
                .is_some_and(|line| line.chars().skip(1).any(|c| c == ':'))
        {
            return Err(Error::new("INVALID_FRONTMATTER", message(lang, "yaml")));
        }
        return Ok(json!({}));
    };
    Ok(read(raw, lang)?.1)
}

fn date(input: &str) -> bool {
    if input.len() != 10 || !input.is_ascii() || &input[4..5] != "-" || &input[7..8] != "-" {
        return false;
    }
    let num = |digits: &str| {
        if digits.bytes().all(|b| b.is_ascii_digit()) {
            digits.parse::<u32>().ok()
        } else {
            None
        }
    };
    let (Some(year), Some(month), Some(day)) =
        (num(&input[..4]), num(&input[5..7]), num(&input[8..]))
    else {
        return false;
    };
    let max = match month {
        2 if year % 400 == 0 || year % 4 == 0 && year % 100 != 0 => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => 0,
    };
    day > 0 && day <= max
}
// Compare decimal spellings before accepting a JS-compatible number. Distinct
// high-precision decimal inputs can otherwise collapse into the same f64.
fn decimal_key(input: &str) -> Option<(bool, String, i64)> {
    let digits = input.trim_start_matches(['+', '-']);
    let (mantissa, power) = if let Some((m, e)) = digits.split_once(['e', 'E']) {
        (m, e.parse::<i64>().ok()?)
    } else {
        (digits, 0)
    };
    let (whole, fraction) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let all = format!("{whole}{fraction}");
    if all.is_empty() || !all.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let significant = all.trim_start_matches('0');
    if significant.is_empty() {
        return Some((false, String::new(), 0));
    }
    let normalized = significant.trim_end_matches('0');
    let power = power
        .checked_sub(fraction.len() as i64)?
        .checked_add((significant.len() - normalized.len()) as i64)?;
    Some((input.starts_with('-'), normalized.into(), power))
}

// Each caller trims once, according to its own input rules.
fn decimal_value(text: &str, lang: &str) -> Result<Value, Error> {
    let err = |key| Error::invalid(yaml_message(lang, key));
    let value = text
        .parse::<f64>()
        .ok()
        .and_then(number)
        .ok_or_else(|| err("number"))?;
    if decimal_key(text) != decimal_key(&value.to_string()) {
        return Err(err("lossless"));
    }
    Ok(value)
}

pub fn property_value(kind: &str, input: &str, lang: &str) -> Result<Value, Error> {
    let err = |key| Error::invalid(yaml_message(lang, key));
    match kind {
        "list" => {
            let bad = || Error::invalid(message(lang, "list"));
            let items: Vec<String> = serde_json::from_str(input).map_err(|_| bad())?;
            if items.iter().any(|s| s.contains(['\r', '\n'])) {
                return Err(bad());
            }
            Ok(items.into())
        }
        "boolean" => input
            .parse::<bool>()
            .map(Value::Bool)
            .map_err(|_| Error::invalid(message(lang, "boolean"))),
        "date" if !date(input) => Err(err("date")),
        "number" => decimal_value(input.trim(), lang),
        "text" | "date" => Ok(input.into()),
        _ => Err(Error::invalid(message(lang, "property"))),
    }
}

/// Desktop lists are one item per line, while the CLI accepts a JSON array.
/// A rename reuses the parsed number and skips new-input validation.
pub fn edit_form(
    header: &str,
    key: &str,
    original: Option<&str>,
    kind: &str,
    input: Option<&str>,
    lang: &str,
) -> Result<String, Error> {
    let old = original.unwrap_or(key);
    let Some(input) = input else {
        return edit_property(header, old, None, old, false, lang);
    };
    let raw = split(header).raw.unwrap_or_default();
    let (doc, current) = read(raw, lang)?;
    if original != Some(key) && current.get(key).is_some() {
        return Err(invalid(lang, "renamed"));
    }
    let keep_number = kind == "number"
        && current.get(old).is_some_and(Value::is_number)
        && doc
            .root()
            .and_then(|root| root.as_mapping())
            .is_some_and(|map| {
                map.iter().any(|(name, node)| {
                    name.as_scalar().is_some_and(|s| s.value() == old) && node.text() == input
                })
            });
    let mut value = match kind {
        "list" if input.is_empty() => json!([]),
        "list" => Value::Array(input.split('\n').map(Value::from).collect()),
        "number" if keep_number => current[old].clone(),
        "number" => {
            let input = crate::format::editor_trim(input);
            // Number() accepts non-decimal literals but the form's lossless
            // decimal comparison rejects them with a source-edit hint.
            if let Some(radix) =
                input
                    .as_bytes()
                    .get(1)
                    .and_then(|b| match b.to_ascii_lowercase() {
                        b'x' => Some(16),
                        b'b' => Some(2),
                        b'o' => Some(8),
                        _ => None,
                    })
                && input.starts_with('0')
                && !input[2..].starts_with('+')
                && u64::from_str_radix(&input[2..], radix)
                    .is_ok_and(|n| n <= MAX_SAFE_INTEGER as u64)
            {
                return Err(invalid(lang, "lossless"));
            }
            // The editor recognizes literal zero before converting its exponent
            // to an integer. Still reject malformed exponents and nonzero underflow.
            if let Some((mantissa, _)) = input.split_once(['e', 'E'])
                && decimal_key(mantissa) == decimal_key("0")
                && input.parse::<f64>() == Ok(0.0)
            {
                json!(0)
            } else {
                decimal_value(input, lang)?
            }
        }
        _ => property_value(kind, input, lang)?,
    };
    // The WebView used to send the shortest JSON spelling of each number,
    // including renames. The IPC decoder can round it differently from the
    // direct f64 parser, affecting both the YAML text and the lossless check.
    if value.is_f64() {
        value = serde_json::from_str(&value.to_string()).map_err(|_| invalid(lang, "number"))?;
    }
    edit_property(
        header,
        key,
        Some(&value),
        old,
        kind == "number" && !keep_number,
        lang,
    )
}

fn string_literal(value: &str, style: &str, flow: bool) -> String {
    if style.starts_with('\'') && !value.contains(['\n', '\r']) {
        return format!("'{}'", value.replace('\'', "''"));
    }
    if !flow
        && !value.is_empty()
        && (style.starts_with(['|', '>']) || value.contains('\n'))
        && !value.contains('\r')
    {
        let marker = if value.ends_with("\n\n") || value == "\n" {
            "+"
        } else if value.ends_with('\n') {
            ""
        } else {
            "-"
        };
        let lines = value
            .strip_suffix('\n')
            .unwrap_or(value)
            .split('\n')
            .map(|s| {
                if s.is_empty() {
                    String::new()
                } else {
                    format!("  {s}")
                }
            })
            .collect::<Vec<_>>()
            .join("\n");
        return format!("|{marker}\n{lines}");
    }
    let reserved = matches!(
        value,
        "null" | "NULL" | "Null" | "~" | "false" | "False" | "FALSE" | "true" | "True" | "TRUE"
    ) || value.parse::<f64>().is_ok()
        || matches!(
            value.to_ascii_lowercase().as_str(),
            ".inf" | "-.inf" | "+.inf" | ".nan"
        )
        || value.starts_with("0x")
        || value.starts_with("0o");
    let needs_quotes = style.starts_with('"')
        || reserved
        || value.is_empty()
        || value.trim() != value
        || value.chars().any(char::is_control)
        || value.starts_with([
            '#', '!', '*', '&', '|', '>', '@', '`', '%', '"', '\'', ',', '[', ']', '{', '}',
        ])
        || value == "-"
        || value == "?"
        || value.starts_with("- ")
        || value.starts_with("? ")
        || value.starts_with(": ")
        || value.contains(": ")
        || value.contains(" #")
        || value.ends_with(':')
        || flow && value.contains([',', '[', ']', '{', '}']);
    if needs_quotes {
        json!(value).to_string()
    } else {
        value.into()
    }
}

fn render(value: &Value, old: Option<NodeRef>, flow: bool) -> String {
    let previous = old.map(|v| v.text()).unwrap_or_default();
    match value {
        Value::String(text) => string_literal(text, &previous, flow),
        Value::Number(n) if n.is_f64() && n.as_f64().is_some_and(|x| x.abs() >= 0.000001) => {
            n.as_f64().unwrap().to_string()
        }
        Value::Array(values) if !values.is_empty() => {
            let items: Vec<_> = old
                .and_then(|v| v.as_sequence())
                .into_iter()
                .flat_map(|seq| seq.iter())
                .collect();
            let flow = flow || previous.starts_with(['[', '{']);
            let rendered = values
                .iter()
                .enumerate()
                .map(|(i, item)| {
                    let old_item = items.get(i).copied();
                    let text = render(item, old_item, flow);
                    if flow {
                        return text;
                    }
                    let suffix = old_item
                        .and_then(|item| {
                            let offset = item.span().end.checked_sub(old?.span().start)?;
                            let rest = previous.get(offset..)?.lines().next()?;
                            rest.trim_start().starts_with('#').then_some(rest)
                        })
                        .unwrap_or_default();
                    format!("- {text}{suffix}")
                })
                .collect::<Vec<_>>();
            if flow {
                format!("[ {} ]", rendered.join(", "))
            } else {
                rendered.join("\n  ")
            }
        }
        _ => value.to_string(),
    }
}

pub fn edit_property(
    text: &str,
    key: &str,
    value: Option<&Value>,
    original: &str,
    replace_number: bool,
    lang: &str,
) -> Result<String, Error> {
    let parsed = split(text);
    let raw = parsed.raw.unwrap_or_default();
    let (doc, mut expected) = read(raw, lang)?;
    let lossless = || invalid(lang, "lossless");
    if key.trim().is_empty() {
        return Err(invalid(lang, "name"));
    }
    if original != key && expected.get(key).is_some() {
        return Err(invalid(lang, "renamed"));
    }
    let root = doc.root();
    let flow = root.is_some_and(|r| r.text().starts_with('{'));
    let pair = root.and_then(|r| r.as_mapping()).and_then(|map| {
        map.iter()
            .find(|(name, _)| name.as_scalar().is_some_and(|s| s.value() == original))
    });
    let mut source = format!("{raw}\n");
    let previous = expected.as_object_mut().unwrap().shift_remove(original);
    if let Some(value) = value {
        expected[key] = value.clone();
        if let Some((name, node)) = pair {
            let a = name.span();
            let b = node.span();
            if replace_number || previous.as_ref() != Some(value) {
                let mut replacement = render(value, Some(node), flow);
                if source[b.start..b.end].ends_with('\n') {
                    replacement.push('\n');
                }
                source.replace_range(b.start..b.end, &replacement);
            }
            if key != original {
                source.replace_range(a.start..a.end, &string_literal(key, &name.text(), flow));
            }
        } else {
            let name = string_literal(key, "", flow);
            let rendered = render(value, None, flow);
            if flow {
                let end = root.unwrap().span().end - 1;
                let separator = if source[..end].trim_end().ends_with([',', '{']) {
                    ""
                } else {
                    ", "
                };
                source.insert_str(end, &format!("{separator}{name}: {rendered}"));
            } else {
                if raw.is_empty() {
                    source.clear();
                }
                let space = if value.as_array().is_some_and(|a| !a.is_empty()) {
                    "\n  "
                } else {
                    " "
                };
                source.push_str(&format!("{name}:{space}{rendered}\n"));
            }
        }
    } else {
        let (name, node) = pair.ok_or_else(lossless)?;
        let mut start = name.span().start;
        let mut end = node.span().end;
        if flow {
            if let Some(rest) = source[end..].trim_start().strip_prefix(',') {
                end = source.len() - rest.trim_start_matches([' ', '\t']).len();
            } else if let Some(prefix) = source[..start].trim_end().strip_suffix(',') {
                start = prefix.len();
            }
        } else {
            let line = source[..start].rfind('\n').map_or(0, |i| i + 1);
            if !source[line..start].trim().is_empty() {
                return Err(lossless());
            }
            start = line;
            if !source[..end].ends_with('\n') {
                end += source[end..]
                    .find('\n')
                    .map_or(source.len() - end, |i| i + 1);
            }
        }
        source.replace_range(start..end, "");
    }
    let yaml = source.strip_suffix('\n').unwrap_or(&source);
    if expected.as_object().unwrap().is_empty()
        && (yaml.trim().is_empty()
            || yaml
                .trim()
                .strip_prefix('{')
                .and_then(|s| s.strip_suffix('}'))
                .is_some_and(|s| s.trim().is_empty()))
    {
        return Ok(parsed.body.into());
    }
    let header = yaml_header(yaml, parsed.fence_at_eof, lang)?;
    if read(yaml, lang)?.1 != expected {
        return Err(lossless());
    }
    Ok(header + parsed.body)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn edit(input: &str, key: &str, value: &Value) -> String {
        edit_property(input, key, Some(value), key, false, "en").unwrap()
    }

    #[test]
    fn desktop_form_preserves_literals_and_line_based_list_semantics() {
        let header = "---\nweight: 1.00000000000000000001 # precise\ntitle: a\n---";
        let result = edit_form(
            header,
            "rate",
            Some("weight"),
            "number",
            Some("1.00000000000000000001"),
            "en",
        )
        .unwrap();
        assert_eq!(result, header.replace("weight", "rate"));
        assert!(edit_form(header, "title", None, "text", Some("new"), "en").is_err());
        assert!(edit_form(header, "title", Some("weight"), "number", Some("1"), "en").is_err());
        assert!(edit_form(header, "day", None, "date", Some("2025-02-29"), "en").is_err());
        assert!(
            edit_form(
                header,
                "n",
                None,
                "number",
                Some("1.00000000000000000001"),
                "en"
            )
            .is_err()
        );
        for (input, expected) in [("", json!([])), ("a,b\ntrue\n", json!(["a,b", "true", ""]))] {
            let updated = edit_form(header, "tags", None, "list", Some(input), "en").unwrap();
            assert_eq!(properties(&updated, "en").unwrap()["tags"], expected);
        }
        for lang in ["en", "zh-CN", "zh-TW"] {
            for input in ["0x+1", "0b+1", "0o+1", "1\u{85}"] {
                assert_eq!(
                    edit_form("", "n", None, "number", Some(input), lang)
                        .unwrap_err()
                        .message,
                    yaml_message(lang, "number")
                );
            }
            assert_eq!(
                edit_form("", "n", None, "number", Some("0x10"), lang)
                    .unwrap_err()
                    .message,
                yaml_message(lang, "lossless")
            );
        }
    }

    #[test]
    fn desktop_numbers_match_the_original_typed_payload() {
        let header = "---\nn: 5 # keep\n---\n";
        let update = |input| edit_form(header, "n", Some("n"), "number", Some(input), "en");
        assert_eq!(
            update("1.23e-123").unwrap(),
            header.replace('5', "1.2300000000000001e-123")
        );
        let old = header.replace('5', "23456789012345.2345");
        assert_eq!(
            edit_form(
                &old,
                "x",
                Some("n"),
                "number",
                Some("23456789012345.2345"),
                "en"
            )
            .unwrap(),
            "---\nx: 23456789012345.23 # keep\n---\n"
        );
        for input in [
            "0e99999999999999999999999",
            "-0.000e-99999999999999999999999",
        ] {
            assert_eq!(update(input).unwrap(), header.replace('5', "0"));
        }
        for input in ["1e-400", "1000000000000000.1"] {
            assert_eq!(
                update(input).unwrap_err().message,
                yaml_message("en", "lossless")
            );
        }
        // The CLI has no WebView JSON conversion.
        assert_eq!(
            property_value("number", "1.23e-123", "en").unwrap(),
            json!(1.23e-123)
        );
        assert!(property_value("number", "0e99999999999999999999999", "en").is_err());
    }

    #[test]
    fn parse_preserves_body_and_eof() {
        for body in ["# Title\n\nbody", "\n\n# Title\n", ""] {
            let added = edit(body, "title", &json!("文档"));
            assert_eq!(split(&added).body, body);
            assert_eq!(
                edit_property(&added, "title", None, "title", false, "en").unwrap(),
                body
            );
        }
        assert_eq!(
            edit("---\n---", "title", &json!("doc")),
            "---\ntitle: doc\n---"
        );
        assert_eq!(split("---\r\na: 1\r\n---\r\n\nok").raw, Some("a: 1"));
        assert!(properties("---\nstatus: draft\n# no fence", "en").is_err());
    }

    #[test]
    fn typed_values_and_lossless_number_validation() {
        for invalid in [
            "1.000000000000000000001",
            "0.1234567890123456789012345",
            "1e-500",
            "9007199254740992",
            "NaN",
            "Infinity",
        ] {
            assert!(property_value("number", invalid, "en").is_err());
        }
        assert_eq!(
            property_value("number", "0.0012300e+02", "en").unwrap(),
            json!(0.123)
        );
        assert!(property_value("date", "2024-02-29", "en").is_ok());
        assert!(property_value("date", "2025-02-29", "en").is_err());
        assert!(property_value("date", "2024-13-01", "en").is_err());
        assert!(property_value("list", r#"["a\nb"]"#, "en").is_err());
        assert!(property_value("boolean", "123", "en").is_err());
        let input = "---\nrate: 1.000000000000000000001\n---\nbody";
        assert_eq!(
            edit_property(input, "rate", Some(&json!(1)), "rate", true, "en").unwrap(),
            "---\nrate: 1\n---\nbody"
        );
    }
    #[test]
    fn raw_yaml_allows_resolved_aliases_only_outside_form_mode() {
        for raw in [
            "title: [invalid",
            "title: x\n---\n# headline",
            "a: 1\na: 2",
            "- only a sequence",
            "a: *missing",
        ] {
            assert!(yaml_header(raw, false, "en").is_err(), "accepted {raw}");
        }
        let header = yaml_header("defaults: &base {x: 1}\nmeta: *base", false, "en").unwrap();
        assert!(properties(&header, "en").is_err());
        let duplicate = properties("---\na: 1\na: 2\n---", "en").unwrap_err();
        assert_eq!(duplicate.message, "Line 2: Duplicate property name");
    }
    #[test]
    fn names_lists_comments_and_literals() {
        let raw = "# doc\ntitle: 'old' # title\ntags:\n  - first # tag\n  - second\nextra:\n  deep: [a, b]\ntext: |+\n  end\n";
        let input = yaml_header(raw, false, "en").unwrap() + "# Body";
        let renamed =
            edit_property(&input, "name", Some(&json!("new")), "title", false, "en").unwrap();
        assert_eq!(renamed, input.replace("title: 'old'", "name: 'new'"));
        assert_eq!(
            edit(&renamed, "tags", &json!(["one", "two"])),
            renamed.replace("first", "one").replace("second", "two")
        );
        assert!(edit_property(&input, "tags", Some(&json!("x")), "title", false, "en").is_err());
        assert_eq!(properties(&input, "en").unwrap()["text"], "end\n\n");
    }
    #[test]
    fn changes_do_not_round_existing_numbers_or_reprint_other_fields() {
        for rate in [
            "1.000000000000000000001",
            "0.1234567890123456789012345",
            "1e-300",
        ] {
            let input = format!(
                "---\ntitle: 'old' # note\nrate: {rate}\ntags: [A,B]\nmeta: {{x: 1.100000000000000001}}\n---\n\n  ## Hello  \n"
            );
            let before = properties(&input, "en").unwrap();
            assert_eq!(
                edit(&input, "title", &json!("new")),
                input.replace("old", "new")
            );
            assert_eq!(
                edit_property(&input, "amount", Some(&before["rate"]), "rate", false, "en")
                    .unwrap(),
                input.replace("rate:", "amount:")
            );
            assert_eq!(
                edit_property(&input, "title", None, "title", false, "en").unwrap(),
                input.replace("title: 'old' # note\n", "")
            );
            assert_eq!(
                edit(&input, "ok", &json!(true)),
                input.replace("\n---\n\n", "\nok: true\n---\n\n")
            );
        }
    }
    #[test]
    fn flow_map_insertion_rename_and_deletion() {
        let input = "---\n{title: old, tags: [A,B], n: 1.000000000000000001}\n---\nbody";
        assert_eq!(
            edit_property(input, "name", Some(&json!("new")), "title", false, "en").unwrap(),
            input.replace("title: old", "name: new")
        );
        assert_eq!(
            edit_property(input, "title", None, "title", false, "en").unwrap(),
            input.replace("title: old, ", "")
        );
        assert_eq!(
            edit_property(input, "tags", None, "tags", false, "en").unwrap(),
            input.replace("tags: [A,B], ", "")
        );
        assert_eq!(
            edit(input, "ok", &json!(true)),
            input.replace("}", ", ok: true}")
        );
    }
}
