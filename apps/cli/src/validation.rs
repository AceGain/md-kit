//! Enforce the same strict object schema on both command surfaces. Only CLI
//! flags are coerced. A JSON string is never a number or a boolean over MCP.
use crate::{
    Error,
    Language::{self, *},
    Result,
    commands::{Command, Kind, MAX_SAFE_INTEGER, Surface},
};
use serde_json::Value;

fn value_type(value: Option<&Value>) -> &'static str {
    match value {
        None => "undefined",
        Some(Value::Null) => "null",
        Some(Value::String(_)) => "string",
        Some(Value::Number(_)) => "number",
        Some(Value::Bool(_)) => "boolean",
        Some(Value::Array(_)) => "array",
        Some(Value::Object(_)) => "object",
    }
}

fn wrong_type(lang: Language, expected: &str, received: &str) -> String {
    let local = |t| if t == "number" { "数字" } else { t };
    match lang {
        English => format!("Invalid input: expected {expected}, received {received}"),
        Simplified => format!(
            "无效输入：期望 {}，实际接收 {}",
            local(expected),
            local(received)
        ),
        Traditional => format!("無效的輸入值：預期為 {expected}，但收到 {received}"),
    }
}

fn number(input: &str) -> f64 {
    let input = input.trim();
    if input.is_empty() {
        return 0.0;
    }
    for (prefix, base) in [("0x", 16), ("0b", 2), ("0o", 8)] {
        if input
            .get(..2)
            .is_some_and(|s| s.eq_ignore_ascii_case(prefix))
        {
            return u64::from_str_radix(&input[2..], base).map_or(f64::NAN, |v| v as f64);
        }
    }
    input.parse::<f64>().unwrap_or(f64::NAN)
}

fn integer(
    value: &mut Value,
    positive: bool,
    lang: Language,
    surface: Surface,
) -> std::result::Result<(), String> {
    let n = match value {
        Value::String(s) if surface == Surface::Cli => number(s),
        _ => value
            .as_f64()
            .ok_or_else(|| wrong_type(lang, "number", value_type(Some(value))))?,
    };
    if !n.is_finite() {
        return Err(wrong_type(
            lang,
            "number",
            if n.is_nan() { "NaN" } else { "number" },
        ));
    }
    if n.fract() != 0.0 {
        return Err(wrong_type(lang, "int", "number"));
    }
    if n < 0.0 || (positive && n == 0.0) {
        let bound = if positive { ">0" } else { ">=0" };
        return Err(match lang {
            English => format!("Too small: expected number to be {bound}"),
            Simplified => format!("数值过小：期望 number {bound}"),
            Traditional => format!("數值過小：預期 number 應為 {bound}"),
        });
    }
    if n > MAX_SAFE_INTEGER as f64 {
        return Err(match lang {
            English => format!("Too big: expected int to be <={MAX_SAFE_INTEGER}"),
            Simplified => format!("数值过大：期望 int <={MAX_SAFE_INTEGER}"),
            Traditional => format!("數值過大：預期 int 應為 <={MAX_SAFE_INTEGER}"),
        });
    }
    *value = (n as u64).into();
    Ok(())
}

fn validate_field(
    kind: Kind,
    input: Option<&mut Value>,
    lang: Language,
    surface: Surface,
) -> std::result::Result<(), String> {
    let received = value_type(input.as_deref());
    match kind {
        Kind::Choice(choices) => {
            if input
                .and_then(|v| v.as_str())
                .is_some_and(|s| choices.contains(&s))
            {
                return Ok(());
            }
            let options = choices
                .iter()
                .map(|s| format!("\"{s}\""))
                .collect::<Vec<_>>()
                .join("|");
            Err(match lang {
                English => format!("Invalid option: expected one of {options}"),
                Simplified => format!("无效选项：期望以下之一 {options}"),
                Traditional => format!("無效的選項：預期為以下其中之一 {options}"),
            })
        }
        Kind::Integer { positive } => {
            let value = input.ok_or_else(|| wrong_type(lang, "number", received))?;
            integer(value, positive, lang, surface)
        }
        Kind::Bool if received == "boolean" => Ok(()),
        Kind::Bool => Err(wrong_type(lang, "boolean", received)),
        _ => {
            let Some(Value::String(s)) = input else {
                return Err(wrong_type(lang, "string", received));
            };
            if kind == Kind::Query {
                *s = s
                    .trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}')
                    .to_owned();
            }
            if kind != Kind::Text && s.is_empty() {
                return Err(match lang {
                    English => "Too small: expected string to have >=1 characters",
                    Simplified => "数值过小：期望 string >=1 字符",
                    Traditional => "數值過小：預期 string 應為 >=1 字元",
                }
                .to_owned());
            }
            Ok(())
        }
    }
}

impl Command {
    pub fn validate(&self, args: &mut Value, lang: Language, surface: Surface) -> Result<()> {
        let input = args
            .as_object_mut()
            .ok_or_else(|| Error::invalid(lang.text("argument")))?;
        let mut errors = Vec::new();
        for field in self.fields {
            let value = input.get_mut(field.key);
            if value.is_none() && !field.required(surface) {
                continue;
            }
            if let Err(message) = validate_field(field.kind, value, lang, surface) {
                errors.push(match surface {
                    Surface::Cli => format!("{} {message}", field.key),
                    Surface::Mcp => format!("{message} at {}", field.key),
                });
            }
        }
        let extra: Vec<_> = input
            .keys()
            .filter(|key| !self.fields.iter().any(|f| f.key == **key))
            .map(|key| format!("{key:?}"))
            .collect();
        if !extra.is_empty() {
            let multiple = extra.len() > 1;
            let label = match lang {
                English if multiple => "Unrecognized keys: ",
                English => "Unrecognized key: ",
                Simplified => "出现未知的键(key): ",
                Traditional if multiple => "無法識別的鍵值們：",
                Traditional => "無法識別的鍵值：",
            };
            let keys = extra.join(if lang == Traditional { "、" } else { ", " });
            let prefix = if surface == Surface::Cli { " " } else { "" };
            errors.push(format!("{prefix}{label}{keys}"));
        }
        if errors.is_empty() {
            Ok(())
        } else {
            Err(Error::invalid(errors.join(if surface == Surface::Cli {
                ", "
            } else {
                "\n"
            })))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::COMMANDS;
    use serde_json::json;

    fn check(name: &str, mut args: Value, surface: Surface) -> Result<Value> {
        COMMANDS
            .iter()
            .find(|c| c.name == name)
            .unwrap()
            .validate(&mut args, English, surface)?;
        Ok(args)
    }

    #[test]
    fn mcp_is_strict_even_when_cli_accepts_shorthand() {
        let args = json!({"path":"x.md","line":"1"});
        assert_eq!(
            check("section.get", args.clone(), Surface::Cli).unwrap()["line"],
            1
        );
        assert!(check("section.get", args, Surface::Mcp).is_err());
        let args = json!({"path":"x.md","line":1,"text":""});
        assert!(check("section.replace", args.clone(), Surface::Cli).is_ok());
        assert!(check("section.replace", args, Surface::Mcp).is_err());
        assert!(check("read", json!({"path":"x.md","root":".."}), Surface::Mcp).is_err());
        assert!(check("read", json!({"path":null}), Surface::Mcp).is_err());
    }

    #[test]
    fn integer_bounds_and_whitespace() {
        for line in [
            json!(0),
            json!(1.25),
            json!(-1),
            json!(MAX_SAFE_INTEGER + 1),
        ] {
            assert!(
                check(
                    "section.get",
                    json!({"path":"x.md","line":line}),
                    Surface::Mcp
                )
                .is_err()
            );
        }
        assert!(check("app.save", json!({"tabId":"a","revision":0}), Surface::Mcp).is_ok());
        assert_eq!(
            check("search", json!({"query":"  needle  "}), Surface::Cli).unwrap()["query"],
            "needle"
        );
        assert!(check("search", json!({"query":" "}), Surface::Mcp).is_err());
    }
}
