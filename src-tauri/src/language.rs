use std::{
    collections::HashMap,
    sync::{LazyLock, RwLock},
};

type Messages = HashMap<&'static str, &'static str>;

fn catalog(language: &str) -> &'static Messages {
    static EN: LazyLock<Messages> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../src/i18n/locales/en/startup.json")).unwrap()
    });
    static CN: LazyLock<Messages> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../src/i18n/locales/zh-CN/startup.json")).unwrap()
    });
    static TW: LazyLock<Messages> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../src/i18n/locales/zh-TW/startup.json")).unwrap()
    });
    match language {
        "zh-CN" => &CN,
        "zh-TW" => &TW,
        _ => &EN,
    }
}

fn system_language(tag: &str) -> &'static str {
    let tag = tag.to_ascii_lowercase().replace('_', "-");
    let mut parts = tag.split('-');
    if parts.next() != Some("zh") {
        return "en";
    }
    match parts.next() {
        Some("hant" | "tw" | "hk" | "mo") => "zh-TW",
        _ => "zh-CN",
    }
}

static SYSTEM: LazyLock<&str> =
    LazyLock::new(|| system_language(&sys_locale::get_locale().unwrap_or_default()));
static CURRENT: LazyLock<RwLock<&Messages>> = LazyLock::new(|| RwLock::new(catalog(*SYSTEM)));

pub fn plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("mdkit-language")
        .js_init_script(format!("window.__MDKIT_SYSTEM_LOCALE__ = '{}';", *SYSTEM))
        .build()
}

#[tauri::command]
pub fn set_ui_language(language: String) {
    *CURRENT.write().unwrap() = catalog(&language);
}

pub fn messages() -> &'static Messages {
    *CURRENT.read().unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn startup_locales() {
        for (tag, expected) in [
            ("zh-Hant", "zh-TW"),
            ("zh-HK", "zh-TW"),
            ("zh_Hans_TW", "zh-CN"),
            ("zh-SG", "zh-CN"),
            ("fr", "en"),
        ] {
            assert_eq!(system_language(tag), expected);
            let messages = catalog(expected);
            for key in catalog("en").keys() {
                assert!(!messages[key].is_empty());
            }
        }
    }
}
