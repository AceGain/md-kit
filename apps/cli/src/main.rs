mod cli;
mod commands;
mod desktop;
mod i18n;
mod mcp;
mod validation;

use i18n::Language;
use mdkit_core::commands::Error;
use serde_json::{Value, json};
use std::{
    env,
    io::{self, Write},
    process::ExitCode,
};

type Result<T> = std::result::Result<T, Error>;
const VERSION: &str = env!("CARGO_PKG_VERSION");

fn runtime() -> Result<tokio::runtime::Runtime> {
    Ok(tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?)
}

fn failure(error: &Error) -> Value {
    json!({"ok":false,"error":error})
}

fn main() -> ExitCode {
    let args: Vec<_> = env::args_os().skip(1).collect();
    let json = args.iter().any(|s| s == "--json");
    let lang = if json
        || matches!(
            args.first().and_then(|s| s.to_str()),
            Some("schema" | "capabilities" | "mcp")
        ) {
        Language::English
    } else {
        Language::detect()
    };
    match cli::run(args, lang) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            if json {
                let _ = writeln!(io::stdout().lock(), "{}", failure(&error));
            } else {
                let _ = writeln!(io::stderr().lock(), "{}: {}", error.code, error.message);
            }
            ExitCode::from(match error.code.as_str() {
                "INVALID_ARGUMENT" => 2,
                "DOCUMENT_CONFLICT" => 3,
                _ => 1,
            })
        }
    }
}
