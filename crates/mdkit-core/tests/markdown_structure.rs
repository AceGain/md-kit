use mdkit_core::markdown::analyze;
use serde::Deserialize;

#[derive(Deserialize)]
struct Case {
    name: String,
    text: String,
    tables: bool,
    math: bool,
    expected: serde_json::Value,
}

#[test]
fn matches_editor_heading_ids_and_block_ranges() {
    let cases: Vec<Case> = serde_json::from_str(include_str!(
        "../../../tests/fixtures/markdown-structure.json"
    ))
    .unwrap();
    for case in cases {
        let actual = analyze(&case.text, case.tables, case.math);
        assert_eq!(
            serde_json::to_value(actual).unwrap(),
            case.expected,
            "{}",
            case.name
        );
    }
}
