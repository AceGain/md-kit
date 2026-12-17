//! Source ranges intentionally follow MD Kit's editor, not the HTML renderer.
//! Raw line numbers include the YAML prefix. All section edits take UTF-8 byte
//! slices only at line boundaries, never at a JavaScript character offset.
use crate::{
    commands::{Error, message},
    frontmatter::split,
};
use regex::Regex;
use serde::Serialize;
use std::sync::LazyLock;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Analysis {
    pub has_frontmatter: bool,
    pub body_start_line: usize,
    pub blocks: Vec<Block>,
    pub headings: Vec<Heading>,
}

#[derive(Debug, Serialize)]
pub struct Heading {
    pub label: String,
    pub level: u8,
    pub line: usize,
    pub id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Block {
    pub kind: &'static str,
    pub start_line: usize,
    pub end_line: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub heading_index: Option<usize>,
}

macro_rules! pattern {
    ($name:ident, $regex:literal) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($regex).unwrap());
    };
}
pattern!(ATX, r"^ {0,3}(#{1,6})[ \t]+(.*)$");
pattern!(CLOSING, r"(?:^|[ \t]+)#+[ \t]*$");
pattern!(SETEXT, r"^ {0,3}(=+|-+)[ \t]*$");
pattern!(FENCE, r"^ {0,3}(`{3,}|~{3,})");
pattern!(HR, r"^\s*(?:[-*_]\s*){3,}$");
pattern!(ITEM, r"^\s*(?:[-*+]|[0-9]+[.)])\s+");
pattern!(INDENT, r"^\s{2,}\S");
pattern!(
    TABLE,
    r"^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$"
);
pattern!(REF, r"^\s*\[[^\]]+\]:\s+\S+");
pattern!(LINK, r"!?\[([^\]]*)\]\([^)]+\)");
pattern!(MARK, r"`+|\*+|__|~~");

fn heading_label(input: &str) -> String {
    let text = LINK.replace_all(input, "$1");
    let mut label = String::with_capacity(text.len());
    let mut tail = text.as_ref();
    while let Some(marker) = MARK.find(tail) {
        let rest = &tail[marker.end()..];
        let delim = marker.as_str();
        label.push_str(&tail[..marker.start()]);
        // An opening run may be longer than the closing run. The JS parser
        // backtracks to the longest delimiter with nonempty text in between.
        let find_closer = |n: usize| {
            let body = &tail[marker.start() + n..];
            let start = body.chars().next()?.len_utf8();
            let end = start + body[start..].find(&delim[..n])?;
            Some((&body[..end], &body[end + n..]))
        };
        let matched = find_closer(delim.len()).or_else(|| {
            if delim.len() == 1 || delim.starts_with(['_', '~']) {
                return None;
            }
            // A run can supply its own closer if it leaves one character
            // between delimiters. Scan once for longer candidates, avoiding
            // a full retry for every character in a very long opening run.
            let mut width = (delim.len() - 1) / 2;
            let mut run = 0;
            for byte in rest.bytes() {
                run = if byte == delim.as_bytes()[0] {
                    run + 1
                } else {
                    0
                };
                width = width.max(run);
            }
            (width > 0).then(|| find_closer(width)).flatten()
        });
        if let Some((inside, after)) = matched {
            label.push_str(inside);
            tail = after;
        } else {
            label.push_str(delim);
            tail = rest;
        }
    }
    label.push_str(tail);
    label.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn analyze(text: &str, tables: bool, math: bool) -> Analysis {
    let front = split(text);
    let offset = text[..text.len() - front.body.len()]
        .bytes()
        .filter(|&b| b == b'\n')
        .count();
    let lines: Vec<_> = front
        .body
        .split('\n')
        .map(|s| s.strip_suffix('\r').unwrap_or(s))
        .collect();
    let mut parsed = Analysis {
        has_frontmatter: front.raw.is_some(),
        body_start_line: offset + 1,
        blocks: vec![],
        headings: vec![],
    };
    let is_table = |i: usize| {
        tables
            && lines[i].contains('|')
            && lines
                .get(i + 1)
                .is_some_and(|s| s.contains('-') && TABLE.is_match(s))
    };
    let is_math = |s: &str| math && s.trim_start().starts_with("$$");
    let quote = |s: &str| s.trim_start().starts_with('>');
    let boundary = |s: &str| ATX.is_match(s) || FENCE.is_match(s) || HR.is_match(s);
    let mut i = 0;
    while i < lines.len() {
        let start = i;
        let line = lines[i];
        let trimmed = line.trim();
        i += 1;
        let mut heading = None;
        let kind = if trimmed.is_empty() || REF.is_match(line) {
            continue;
        } else if trimmed.starts_with("<!--") {
            while !lines[i - 1].contains("-->") && i < lines.len() {
                i += 1;
            }
            continue;
        } else if let Some(open) = FENCE.captures(line) {
            while i < lines.len() {
                i += 1;
                if let Some(close) = FENCE.captures(lines[i - 1])
                    && close[1].starts_with(&open[1])
                    && lines[i - 1][close[0].len()..].trim().is_empty()
                {
                    break;
                }
            }
            "code"
        } else if is_math(line) {
            if trimmed.len() == 2 || !trimmed.ends_with("$$") {
                while i < lines.len() {
                    i += 1;
                    if lines[i - 1].trim() == "$$" {
                        break;
                    }
                }
            }
            "math"
        } else if let Some(atx) = ATX.captures(line) {
            heading = Some((
                heading_label(&CLOSING.replace(&atx[2], "")),
                atx[1].len() as u8,
            ));
            "heading"
        } else if HR.is_match(line) {
            "hr"
        } else if is_table(start) {
            i += 1;
            while i < lines.len() && lines[i].contains('|') {
                i += 1;
            }
            "table"
        } else if quote(line) {
            while let Some(s) = lines.get(i) {
                if s.trim().is_empty() || (!quote(s) && (boundary(s) || ITEM.is_match(s))) {
                    break;
                }
                i += 1;
            }
            "blockquote"
        } else if ITEM.is_match(line) {
            while let Some(s) = lines.get(i) {
                let mut next = i;
                while next < lines.len() && lines[next].trim().is_empty() {
                    next += 1;
                }
                if next < lines.len()
                    && (ITEM.is_match(lines[next]) || INDENT.is_match(lines[next]))
                {
                    i = next + 1;
                } else if next != i || boundary(s) || quote(s) || is_table(i) {
                    break;
                } else {
                    i += 1;
                }
            }
            "list"
        } else {
            while let Some(s) = lines.get(i) {
                if s.trim().is_empty() {
                    break;
                }
                if SETEXT.is_match(s) && !line.starts_with("    ") && !line.starts_with('\t') {
                    heading = Some((
                        heading_label(&lines[start..i].join(" ")),
                        if s.contains('=') { 1 } else { 2 },
                    ));
                    i += 1;
                    break;
                }
                if boundary(s) || is_math(s) || quote(s) || ITEM.is_match(s) || is_table(i) {
                    break;
                }
                i += 1;
            }
            if heading.is_some() {
                "heading"
            } else {
                "paragraph"
            }
        };
        let line = start + offset + 1;
        let heading_index = if let Some((label, level)) = heading {
            if label.is_empty() {
                continue;
            }
            parsed.headings.push(Heading {
                label,
                level,
                line,
                id: format!("md-heading-{line}"),
            });
            Some(parsed.headings.len() - 1)
        } else {
            None
        };
        parsed.blocks.push(Block {
            kind,
            start_line: line,
            end_line: i + offset,
            heading_index,
        });
    }
    parsed
}

pub struct Section<'a> {
    pub heading: &'a Heading,
    pub content: &'a str,
    prefix: &'a str,
    suffix: &'a str,
    sibling: Option<&'a Heading>,
    end_line: usize,
    had_break: bool,
}

impl Analysis {
    pub fn section<'a>(
        &'a self,
        text: &'a str,
        heading: Option<&str>,
        line: Option<usize>,
        lang: &str,
    ) -> Result<Section<'a>, Error> {
        let err = |code, key| Error::new(code, message(lang, key));
        if heading.is_none() && line.is_none() {
            return Err(err("INVALID_ARGUMENT", "selector"));
        }
        let mut matches = self.headings.iter().enumerate().filter(|(_, h)| {
            heading.is_none_or(|title| h.label == title) && line.is_none_or(|l| l == h.line)
        });
        let (index, h) = matches
            .next()
            .ok_or_else(|| err("SECTION_NOT_FOUND", "heading"))?;
        if matches.next().is_some() {
            return Err(err("AMBIGUOUS_HEADING", "ambiguous"));
        }
        let end_line = self
            .blocks
            .iter()
            .find(|b| b.heading_index == Some(index))
            .ok_or_else(|| err("SECTION_NOT_FOUND", "heading"))?
            .end_line;
        let sibling = self.headings[index + 1..]
            .iter()
            .find(|other| other.level <= h.level);
        let line_start = |completed| {
            text.split_inclusive('\n')
                .take(completed)
                .map(str::len)
                .sum::<usize>()
        };
        let start = line_start(end_line);
        let end = sibling.map_or(text.len(), |s| line_start(s.line - 1));
        let before = &text[..start];
        Ok(Section {
            heading: h,
            content: &text[start..end],
            prefix: before.trim_end_matches('\n'),
            suffix: &text[end..],
            sibling,
            end_line,
            had_break: before.ends_with('\n'),
        })
    }
}

impl Section<'_> {
    pub fn replace(&self, replacement: &str, lang: &str) -> Result<String, Error> {
        let mut body = replacement.replace("\r\n", "\n").replace('\r', "\n");
        if self.sibling.is_some() && !body.is_empty() && !body.ends_with('\n') {
            body.push('\n');
        }
        let separator = if self.had_break || !body.is_empty() || self.sibling.is_some() {
            "\n"
        } else {
            ""
        };
        let output = format!("{}{separator}{body}{}", self.prefix, self.suffix);
        if let Some(sibling) = self.sibling {
            let expected = self.end_line + body.split('\n').count();
            if !analyze(&output, true, true)
                .headings
                .iter()
                .any(|h| h.line == expected && h.label == sibling.label)
            {
                return Err(Error::invalid(message(lang, "replacement")));
            }
        }
        Ok(output)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ranges_and_heading_markup() {
        let text = "---\nx: yes\n---\n\n# **Hello** [World](a.md) ##\n\n<!--\n# comment\n-->\n\ntext\npart 2\n---\n\n$$\n# math\n$$\n\n~~~\n# code\n~~~\n";
        let parsed = analyze(text, true, true);
        assert_eq!(parsed.headings.len(), 2);
        assert_eq!(parsed.headings[0].label, "Hello World");
        assert_eq!(parsed.headings[0].line, 5);
        assert_eq!(parsed.headings[1].label, "text part 2");
        assert_eq!(parsed.headings[1].id, "md-heading-11");
        assert_eq!(parsed.blocks.len(), 4);
        assert_eq!(
            parsed
                .section(text, None, Some(11), "en")
                .unwrap()
                .replace("updated", "en")
                .unwrap(),
            format!("{}updated", &text[..text.find("\n\n$$").unwrap() + 1])
        );
    }
    #[test]
    fn headings_fences_and_repeated_titles() {
        let input = "A\n===\n# repeat\nold\n## child\nbody\n# repeat\nend";
        let parsed = analyze(input, true, true);
        assert!(parsed.section(input, Some("repeat"), None, "en").is_err());
        let selected = parsed.section(input, None, Some(3), "en").unwrap();
        assert_eq!(selected.content, "old\n## child\nbody\n");
        assert!(selected.replace("~~~", "en").is_err());
        assert_eq!(
            selected.replace("ok", "en").unwrap(),
            input.replace("old\n## child\nbody", "ok")
        );
    }
}
