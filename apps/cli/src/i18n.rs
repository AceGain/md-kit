//! Machine-readable descriptions and errors always use the English catalog.
use mdkit_core::commands::{catalog, message};
use std::env;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Language {
    English,
    Simplified,
    Traditional,
}

impl Language {
    pub fn detect() -> Self {
        let tag = ["LC_ALL", "LC_MESSAGES", "LANG"]
            .iter()
            .filter_map(|key| env::var(key).ok())
            .find(|tag| !tag.is_empty())
            .or_else(sys_locale::get_locale)
            .unwrap_or_default();
        Self::from_tag(&tag)
    }

    fn from_tag(tag: &str) -> Self {
        let lower = tag
            .split(['.', '@'])
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase();
        let mut parts = lower.split(['-', '_']);
        if parts.next() != Some("zh") {
            return Self::English;
        }
        match parts.next() {
            Some("hant" | "hk" | "tw" | "mo") => Self::Traditional,
            _ => Self::Simplified,
        }
    }

    pub fn tag(self) -> &'static str {
        match self {
            Self::English => "en",
            Self::Simplified => "zh-CN",
            Self::Traditional => "zh-TW",
        }
    }

    pub fn text(self, key: &'static str) -> &'static str {
        message(self.tag(), key)
    }

    pub fn description(self, name: &str) -> &'static str {
        catalog(self.tag())["commands"][name.replace('.', "_")]
            .as_str()
            .expect("CLI command missing")
    }
}

#[cfg(test)]
mod tests {
    use super::Language::*;
    use super::*;

    #[test]
    fn resolves_chinese_variants_and_region_fallbacks() {
        for (tag, expected) in [
            ("zh_CN.UTF-8", Simplified),
            ("zh-Hans-TW", Simplified),
            ("zh-HK", Traditional),
            ("zh-Hant", Traditional),
            ("C", English),
        ] {
            assert_eq!(Language::from_tag(tag), expected);
        }
    }
}
