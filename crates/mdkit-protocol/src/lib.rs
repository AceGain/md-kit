//! Wire types shared by the desktop listener and the command-line client.
//! Requests are UTF-8 JSON with exactly one newline-terminated frame per connection.
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const FRAME_LIMIT: usize = 8 * 1024 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Method {
    Tabs,
    Active,
    Selection,
    ReplaceSelection,
    Save,
    Open,
    View,
}

// Neither type derives Debug: the bearer token must never be logged.
#[derive(Serialize, Deserialize)]
pub struct SessionDescriptor {
    pub endpoint: String,
    pub token: String,
}

#[derive(Serialize, Deserialize)]
pub struct Request {
    pub token: String,
    pub id: String,
    pub method: Method,
    pub params: Value,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_method_names_are_compatible() {
        for name in [
            "tabs",
            "active",
            "selection",
            "replace-selection",
            "save",
            "open",
            "view",
        ] {
            let method = serde_json::from_value::<Method>(Value::from(name)).unwrap();
            assert_eq!(serde_json::to_value(method).unwrap(), name);
        }
        assert!(serde_json::from_str::<Method>(r#""delete""#).is_err());
    }
}
