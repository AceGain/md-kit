//! The parser accepts both "section get" and "section.get". Keep diagnostics
//! and machine-readable metadata independent of clap's human-facing renderer.
use crate::{
    Error, Language, Result, VERSION,
    commands::{COMMANDS, Command, Kind, Surface},
    mcp,
};
use clap::{
    Arg, ArgAction, ArgMatches,
    error::{ContextKind, ErrorKind},
    parser::ValueSource,
};
use serde_json::{Value, json};
use std::{
    collections::HashSet,
    ffi::OsString,
    io::{self, IsTerminal, Read, Write},
    path::PathBuf,
};

const PROGRAM: &str = "mdkit-cli";
const SERVE: &str = "mdkit-cli mcp serve [--root DIR] [--allow-write] [--allow-app]";

fn parser() -> clap::Command {
    let flag = |name: &'static str| Arg::new(name).long(name).action(ArgAction::SetTrue);
    let mut parser = clap::Command::new(PROGRAM)
        .no_binary_name(true)
        .disable_help_flag(true)
        .disable_version_flag(true)
        .arg(Arg::new("args").num_args(0..).action(ArgAction::Append))
        .arg(flag("version").short('v'))
        .arg(flag("help").short('h'))
        .arg(flag("json"))
        .arg(flag("stdin"))
        .arg(flag("allow-app"))
        .arg(flag("allow-write"))
        .arg(Arg::new("root").long("root"));
    let mut keys = HashSet::new();
    for field in COMMANDS.iter().flat_map(|c| c.fields) {
        if keys.insert(field.key) {
            let action = if field.kind == Kind::Bool {
                ArgAction::SetTrue
            } else {
                ArgAction::Set
            };
            parser = parser.arg(Arg::new(field.key).long(field.flag()).action(action));
        }
    }
    parser
}

fn usage_error(error: clap::Error, args: &[OsString], lang: Language) -> Error {
    let Some(arg) = error.get(ContextKind::InvalidArg) else {
        return Error::invalid(error.to_string().trim().to_owned());
    };
    let arg = arg.to_string();
    let flag = arg.split_whitespace().next().unwrap_or_default();
    Error::invalid(match error.kind() {
        ErrorKind::ArgumentConflict => lang.text("duplicate").replace("{{field}}", flag),
        ErrorKind::UnknownArgument => format!(
            "Unknown option '{flag}'. To specify a positional argument starting with a '-', place it at the end of the command after '--', as in '-- \"{flag}\""
        ),
        ErrorKind::TooManyValues => format!("Option '{flag}' does not take an argument"),
        ErrorKind::InvalidValue if args.last().is_some_and(|last| last == flag) => {
            format!("Option '{flag} <value>' argument missing")
        }
        ErrorKind::InvalidValue => format!(
            "Option '{flag}' argument is ambiguous.\nDid you forget to specify the option argument for '{flag}'?\nTo specify an option argument starting with a dash use '{flag}=-XYZ'."
        ),
        _ => error.to_string().trim().to_owned(),
    })
}

fn root_directory(input: &str, lang: Language) -> Result<PathBuf> {
    let source = if input.is_empty() { "." } else { input };
    let path = dunce::canonicalize(source).map_err(|e| {
        if e.kind() == io::ErrorKind::NotFound {
            let path = std::path::absolute(source).unwrap_or_else(|_| source.into());
            Error::new(
                "NOT_FOUND",
                format!(
                    "ENOENT: no such file or directory, lstat '{}'",
                    path.display()
                ),
            )
        } else {
            e.into()
        }
    })?;
    if !path.metadata()?.is_dir() {
        return Err(Error::invalid(
            lang.text("directory").replace("{{path}}", input),
        ));
    }
    Ok(path)
}

fn emit(value: Value, compact: bool) -> Result<()> {
    let mut stdout = io::stdout().lock();
    if compact {
        writeln!(stdout, "{value}")?;
    } else if let Some(text) = value.as_str() {
        stdout.write_all(text.as_bytes())?;
    } else {
        writeln!(stdout, "{value:#}")?;
    }
    Ok(())
}

fn overview(lang: Language) -> String {
    let mut lines = vec![format!(
        "MD Kit {VERSION}  |  {PROGRAM} <command> [--root DIR] [--json]"
    )];
    lines.extend(
        COMMANDS
            .iter()
            .map(|c| format!("  {}", c.usage(lang, PROGRAM))),
    );
    lines.extend([
        format!("  {PROGRAM} capabilities | schema [command] | --version"),
        format!("  {SERVE}"),
        lang.text("edits").into(),
        lang.text("help").into(),
        String::new(),
    ]);
    lines.join("\n")
}

fn input_for(
    command: &Command,
    tail: &[&str],
    matches: &ArgMatches,
    lang: Language,
) -> Result<Value> {
    let mut args = json!({});
    for (index, value) in tail.iter().enumerate() {
        let key = command
            .positional
            .get(index)
            .ok_or_else(|| Error::invalid(lang.text("argument")))?;
        args[*key] = (*value).into();
    }
    for id in matches.ids() {
        let key = id.as_str();
        if matches.value_source(key) != Some(ValueSource::CommandLine)
            || matches!(key, "args" | "root" | "json" | "stdin")
        {
            continue;
        }
        if args.get(key).is_some() {
            return Err(Error::invalid(
                lang.text("duplicate").replace("{{field}}", key),
            ));
        }
        args[key] = match matches.try_get_one::<String>(key) {
            Ok(Some(value)) => value.as_str().into(),
            _ => matches.get_flag(key).into(),
        };
    }
    if matches.get_flag("stdin") {
        let mut stdin = io::stdin().lock();
        let key = command
            .stdin
            .filter(|key| args.get(*key).is_none() && !stdin.is_terminal())
            .ok_or_else(|| Error::invalid(lang.text("pipe")))?;
        let mut bytes = Vec::new();
        stdin.read_to_end(&mut bytes)?;
        let mut input = String::from_utf8(bytes)
            .map_err(|_| Error::new("INVALID_ENCODING", lang.text("utf8")))?;
        if input.starts_with('\u{feff}') {
            input.remove(0);
        }
        args[key] = input.into();
    }
    Ok(args)
}

pub fn run(args: Vec<OsString>, lang: Language) -> Result<()> {
    let matches = parser()
        .try_get_matches_from(&args)
        .map_err(|e| usage_error(e, &args, lang))?;
    let json = matches.get_flag("json");
    if matches.get_flag("version") {
        return emit(
            if json {
                json!({"ok":true,"version":VERSION})
            } else {
                format!("{VERSION}\n").into()
            },
            json,
        );
    }
    let positional: Vec<&str> = matches
        .get_many::<String>("args")
        .into_iter()
        .flatten()
        .map(String::as_str)
        .collect();
    let meta = matches!(positional.first(), Some(&"schema" | &"capabilities"));
    if matches!(positional.first(), None | Some(&"help")) || (meta && positional.len() < 2) {
        if json || meta {
            let commands: Vec<_> = COMMANDS.iter().map(Command::describe).collect();
            return emit(
                json!({"ok":true,"version":VERSION,"commands":commands}),
                json,
            );
        }
        return emit(overview(lang).into(), false);
    }

    let help = matches.get_flag("help");
    let root = matches.get_one::<String>("root").map(String::as_str);
    let write = matches.get_flag("allow-write");
    let app = matches.get_flag("allow-app");
    if positional == ["mcp"] || positional.starts_with(&["mcp", "serve"]) {
        if positional.len() > 2
            || matches.ids().any(|id| {
                matches.value_source(id.as_str()) == Some(ValueSource::CommandLine)
                    && !matches!(
                        id.as_str(),
                        "args" | "root" | "help" | "allow-app" | "allow-write"
                    )
            })
        {
            return Err(Error::invalid(lang.text("flags")));
        }
        if help {
            return emit(format!("{SERVE}\n").into(), false);
        }
        return mcp::serve(root_directory(root.unwrap_or("."), lang)?, write, app);
    }
    if write || app {
        return Err(Error::invalid(lang.text("permissions")));
    }

    let parts = &positional[usize::from(meta)..];
    let head = parts[0];
    let (command, tail) = if let Some(c) = COMMANDS.iter().find(|c| c.name == head) {
        (c, &parts[1..])
    } else if let Some(c) = COMMANDS.iter().find(|c| {
        c.name
            .split_once('.')
            .is_some_and(|(group, sub)| group == head && parts.get(1) == Some(&sub))
    }) {
        (c, &parts[2..])
    } else {
        if help {
            let group: String = COMMANDS
                .iter()
                .filter(|c| c.name.starts_with(&format!("{head}.")))
                .map(|c| format!("{}\n", c.usage(lang, if json { "mdkit" } else { PROGRAM })))
                .collect();
            if !group.is_empty() {
                return emit(group.into(), json);
            }
        }
        let unknown = lang.text("unknown");
        return Err(Error::invalid(if json {
            unknown.replace("mdkit-cli ", "mdkit ")
        } else {
            unknown.to_owned()
        }));
    };

    if meta || help {
        if json || meta {
            let mut result = json!({"ok":true});
            result
                .as_object_mut()
                .unwrap()
                .extend(command.describe().as_object().unwrap().clone());
            result["usage"] = command.usage(Language::English, "mdkit").into();
            return emit(result, json);
        }
        return emit(
            format!(
                "{}\n{}\n",
                command.usage(lang, PROGRAM),
                lang.description(command.name)
            )
            .into(),
            false,
        );
    }
    let mut args = input_for(command, tail, &matches, lang)?;
    let root = root.map(|dir| root_directory(dir, lang)).transpose()?;
    command.validate(&mut args, lang, Surface::Cli)?;
    let result = command.run(root.as_deref(), args, lang)?;
    if !json {
        for key in ["content", "diff"] {
            if let Some(text) = result[key].as_str() {
                io::stdout().lock().write_all(text.as_bytes())?;
                return Ok(());
            }
        }
    }
    emit(result, json)
}
