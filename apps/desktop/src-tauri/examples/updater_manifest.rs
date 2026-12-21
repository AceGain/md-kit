//! Assemble a GitHub Releases feed from the signed installers without publishing it.
use base64::{Engine, engine::general_purpose::STANDARD};
use minisign_verify::{PublicKey, Signature};
use serde_json::{Map, Value, json};
use std::{env, error::Error, fs, path::Path};

const VERSION: &str = env!("CARGO_PKG_VERSION");
const REPO: &str = env!("CARGO_PKG_REPOSITORY");

fn decode(encoded: &str) -> Result<String, Box<dyn Error>> {
    Ok(String::from_utf8(STANDARD.decode(encoded.trim())?)?)
}

fn main() -> Result<(), Box<dyn Error>> {
    let config: Value = serde_json::from_str(include_str!("../tauri.conf.json"))?;
    if config["version"] != VERSION {
        return Err("Tauri and Cargo versions do not match".into());
    }
    let key = config["plugins"]["updater"]["pubkey"]
        .as_str()
        .ok_or("Missing updater key")?;
    let key = PublicKey::decode(&decode(key)?)?;
    let mut platforms = Map::new();
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(3)
        .expect("workspace root")
        .join("target/release/bundle");
    let mut assets = std::collections::HashSet::new();
    for arg in env::args().skip(1) {
        let (target, path) = arg.split_once('=').ok_or("Expected platform=installer")?;
        if target.is_empty() || platforms.contains_key(target) {
            return Err(format!("Missing or duplicate platform: {target}").into());
        }
        let name = Path::new(path)
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or("Invalid installer path")?
            .replace(' ', "-");
        if !assets.insert(name.clone()) {
            return Err(format!("Duplicate release asset: {name}").into());
        }
        if !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-._".contains(&b))
        {
            return Err(format!("Use a URL-safe asset name: {name}").into());
        }
        let encoded = fs::read_to_string(format!("{path}.sig"))?;
        let signature = Signature::decode(&decode(&encoded)?)?;
        key.verify(&fs::read(path)?, &signature, false)?;
        let signed = signature
            .trusted_comment()
            .split('\t')
            .find_map(|field| field.strip_prefix("version:"));
        if signed != Some(VERSION) {
            return Err(format!("Expected a signature for version {VERSION}: {name}").into());
        }
        // Stage space-free filenames so the uploaded release assets match their URLs.
        fs::create_dir_all(&dir)?;
        let asset = dir.join(&name);
        if fs::canonicalize(path)? != fs::canonicalize(&asset).unwrap_or_default() {
            fs::copy(path, &asset)?;
            fs::write(dir.join(format!("{name}.sig")), &encoded)?;
        }
        platforms.insert(
            target.into(),
            json!({
                "signature": encoded.trim(),
                "url": format!("{REPO}/releases/download/v{VERSION}/{name}"),
            }),
        );
    }
    if platforms.is_empty() {
        return Err("Provide at least one platform=installer argument".into());
    }
    let manifest = json!({
        "version": VERSION,
        "notes": env::var("MD_KIT_UPDATE_NOTES").unwrap_or_default(),
        "platforms": platforms,
    });
    // Check compatibility with the same parser used by the desktop client.
    serde_json::from_value::<tauri_plugin_updater::RemoteRelease>(manifest.clone())?;
    fs::create_dir_all(&dir)?;
    let output = dir.join("latest.json");
    fs::write(&output, serde_json::to_string_pretty(&manifest)?)?;
    println!("Verified update manifest: {}", output.display());
    Ok(())
}
