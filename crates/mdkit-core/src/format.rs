//! The disk hash covers BOM and line terminators. Edits use normalized LF text.
use sha2::{Digest, Sha256};
use std::{collections::HashMap, fmt::Write};

const MAX_EDITS: usize = 2048;
const CONTEXT: usize = 4;

// ECMAScript trim includes the byte order mark and excludes next-line.
pub(crate) fn editor_trim(s: &str) -> &str {
    s.trim_matches(|c: char| c == '\u{feff}' || c.is_whitespace() && c != '\u{85}')
}

pub fn hash(raw: &str) -> String {
    format!("sha256:{:x}", Sha256::digest(raw.as_bytes()))
}
pub fn normalize(raw: &str) -> String {
    raw.strip_prefix('\u{feff}')
        .unwrap_or(raw)
        .replace("\r\n", "\n")
        .replace('\r', "\n")
}

/// Compact, reversible description of a UTF-8 document. Only mixed files need
/// a separator map. Keeping it alongside LF text avoids a second copy over IPC.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskFormat {
    pub bom: bool,
    pub eol: Eol,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub separators: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum Eol {
    #[serde(rename = "\n")]
    Lf,
    #[serde(rename = "\r\n")]
    Crlf,
    #[serde(rename = "\r")]
    Cr,
}

impl Eol {
    fn text(self) -> &'static str {
        match self {
            Self::Lf => "\n",
            Self::Crlf => "\r\n",
            Self::Cr => "\r",
        }
    }

    fn code(self) -> char {
        match self {
            Self::Lf => 'n',
            Self::Crlf => 'b',
            Self::Cr => 'r',
        }
    }
}

fn endings(raw: &str) -> impl Iterator<Item = Eol> + '_ {
    let mut bytes = raw.bytes().peekable();
    std::iter::from_fn(move || {
        while let Some(b) = bytes.next() {
            match b {
                b'\r' if bytes.next_if_eq(&b'\n').is_some() => return Some(Eol::Crlf),
                b'\r' => return Some(Eol::Cr),
                b'\n' => return Some(Eol::Lf),
                _ => {}
            }
        }
        None
    })
}

impl DiskFormat {
    pub fn detect(raw: &str, fallback: Eol) -> Self {
        let mut lines = endings(raw);
        let eol = lines.next().unwrap_or(fallback);
        let separators = lines
            .any(|next| next != eol)
            .then(|| endings(raw).map(Eol::code).collect());
        Self {
            bom: raw.starts_with('\u{feff}'),
            eol,
            separators,
        }
    }

    /// Rebuild the exact original for the atomic writer's byte comparison.
    /// Uniform files can also encode an arbitrary new buffer directly.
    pub fn restore(&self, text: &str) -> Option<String> {
        let mut output = String::with_capacity(text.len());
        if self.bom {
            output.push('\u{feff}');
        }
        let mut codes = self.separators.as_deref().map(str::bytes);
        for (i, line) in text.split('\n').enumerate() {
            if i > 0 {
                output.push_str(match &mut codes {
                    None => self.eol.text(),
                    Some(codes) => match codes.next()? {
                        b'n' => "\n",
                        b'b' => "\r\n",
                        b'r' => "\r",
                        _ => return None,
                    },
                });
            }
            output.push_str(line);
        }
        if codes.is_some_and(|mut codes| codes.next().is_some()) {
            return None;
        }
        Some(output)
    }
}

#[cfg(test)]
#[test]
fn reversible_disk_format() {
    for raw in [
        "",
        "\u{feff}",
        "a\r\nb",
        "a\rb\r",
        "a\nb",
        "\u{feff}一\r\n二\n三\r",
        "\n\r\r\n",
    ] {
        let format = DiskFormat::detect(raw, Eol::Cr);
        assert_eq!(format.restore(&normalize(raw)).unwrap(), raw);
        assert_eq!(
            serde_json::from_value::<DiskFormat>(serde_json::to_value(&format).unwrap()).unwrap(),
            format
        );
    }
    let empty = DiskFormat::detect("\u{feff}", Eol::Crlf);
    assert_eq!(empty.restore("a\nb").unwrap(), "\u{feff}a\r\nb");
    let mixed = DiskFormat::detect("a\nb\rc", Eol::Lf);
    assert!(mixed.restore("a\nb").is_none());
    assert!(mixed.restore("a\nb\nc\n").is_none());
}

// Myers shortest edit path. As in the editor, prefer deletion on ties,
// preserve repeated lines by position when possible and bound the trace.
fn edits(a: &[&str], b: &[&str]) -> Option<Vec<char>> {
    if a.len().abs_diff(b.len()) > MAX_EDITS {
        return None;
    }
    let (n, m) = (a.len() as i64, b.len() as i64);
    let mut rows: Vec<Vec<i64>> = vec![];
    for d in 0..=(n + m).min(MAX_EDITS as i64) {
        let mut row = Vec::with_capacity(d as usize + 1);
        for j in 0..=d as usize {
            let k = 2 * j as i64 - d;
            let mut x = if d == 0 {
                0
            } else {
                let prev = &rows[d as usize - 1];
                let del = if j > 0 { prev[j - 1] } else { -1 };
                let ins = prev.get(j).copied().unwrap_or(-1);
                if ins > del { ins } else { del + 1 }
            };
            while x < n && x - k < m && a[x as usize] == b[(x - k) as usize] {
                x += 1
            }
            row.push(x);
            if x == n && x - k == m {
                let mut steps = Vec::new();
                let mut i = j;
                for prev in rows.iter().rev() {
                    let insert = i == 0 || i < prev.len() && prev[i] > prev[i - 1];
                    if !insert {
                        i -= 1
                    }
                    let end = prev[i] + i64::from(!insert);
                    steps.extend(std::iter::repeat_n(' ', (x - end) as usize));
                    steps.push(if insert { '+' } else { '-' });
                    x = prev[i];
                }
                steps.extend(std::iter::repeat_n(' ', x as usize));
                steps.reverse();
                return Some(steps);
            }
        }
        rows.push(row);
    }
    None
}

pub fn encode(original: &str, normalized: &str) -> String {
    let mut result = String::new();
    if original.starts_with('\u{feff}') {
        result.push('\u{feff}');
    }
    let separators: Vec<_> = endings(original).map(Eol::text).collect();
    let default = separators.first().copied().unwrap_or("\n");
    if separators.iter().all(|s| *s == default) {
        result.push_str(&normalized.replace('\n', default));
        return result;
    }
    let new: Vec<_> = normalized.split('\n').collect();
    let mut endings = vec![default; new.len()];
    if separators.len() == new.len() - 1 {
        endings[..separators.len()].copy_from_slice(&separators);
    } else {
        let original = normalize(original);
        let old: Vec<_> = original.split('\n').collect();
        let sep = |i| separators.get(i).copied().unwrap_or(default);
        if let Some(ops) = edits(&old, &new) {
            let (mut i, mut j, mut removed) = (0, 0, 0);
            for op in ops {
                match op {
                    '-' => {
                        i += 1;
                        removed += 1;
                    }
                    '+' => {
                        if removed > 0 {
                            endings[j] = sep(i - removed);
                            removed -= 1;
                        }
                        j += 1;
                    }
                    _ => {
                        removed = 0;
                        endings[j] = sep(i);
                        i += 1;
                        j += 1;
                    }
                }
            }
        } else {
            let (mut i, mut j) = (old.len(), new.len());
            while i > 0 && j > 0 && old[i - 1] == new[j - 1] {
                i -= 1;
                j -= 1;
                endings[j] = sep(i);
            }
            for (idx, s) in endings.iter_mut().take(i.min(j)).enumerate() {
                *s = sep(idx);
            }
        }
    }
    for (i, line) in new.iter().enumerate() {
        if i > 0 {
            result.push_str(endings[i - 1]);
        }
        result.push_str(line);
    }
    result
}

// Beyond the trace budget, preserve common ends and use matching context
// windows to keep unrelated sections out of large patches. Only patch output
// uses this fallback. Mixed line endings follow the editor's positional rule.
fn large_patch_edits(a: &[&str], b: &[&str]) -> Vec<char> {
    let prefix = a.iter().zip(b).take_while(|(x, y)| x == y).count();
    let (a, b) = (&a[prefix..], &b[prefix..]);
    let suffix = a
        .iter()
        .rev()
        .zip(b.iter().rev())
        .take_while(|(x, y)| x == y)
        .count();
    let (a, b) = (&a[..a.len() - suffix], &b[..b.len() - suffix]);
    let mut ops = vec![' '; prefix];
    let (mut i, mut j) = (0, 0);
    if a.len().min(b.len()) >= CONTEXT {
        let mut windows = HashMap::new();
        for (pos, chunk) in b.windows(CONTEXT).enumerate() {
            windows.entry(chunk).or_insert(pos);
        }
        for (start, chunk) in a.windows(CONTEXT).enumerate() {
            if start < i {
                continue;
            }
            let Some(&next) = windows.get(chunk) else {
                continue;
            };
            if next < j {
                continue;
            }
            ops.extend(std::iter::repeat_n('-', start - i));
            ops.extend(std::iter::repeat_n('+', next - j));
            (i, j) = (start, next);
            while i < a.len() && j < b.len() && a[i] == b[j] {
                ops.push(' ');
                i += 1;
                j += 1;
            }
        }
    }
    ops.extend(std::iter::repeat_n('-', a.len() - i));
    ops.extend(std::iter::repeat_n('+', b.len() - j));
    ops.extend(std::iter::repeat_n(' ', suffix));
    ops
}

pub fn diff(name: &str, old: &str, new: &str) -> String {
    let mut out = format!(
        "Index: {name}\n{}\n--- {name}\n+++ {name}\n",
        "=".repeat(67)
    );
    if old == new {
        return out;
    }
    let a: Vec<_> = old.split_inclusive('\n').collect();
    let b: Vec<_> = new.split_inclusive('\n').collect();
    let ops = edits(&a, &b).unwrap_or_else(|| large_patch_edits(&a, &b));
    let mut ranges: Vec<std::ops::Range<usize>> = vec![];
    for (i, op) in ops.iter().enumerate() {
        if *op == ' ' {
            continue;
        }
        let span = i.saturating_sub(CONTEXT)..(i + CONTEXT + 1).min(ops.len());
        match ranges.last_mut() {
            Some(last) if last.end >= span.start => last.end = span.end,
            _ => ranges.push(span),
        }
    }
    let (mut i, mut j, mut offset) = (0, 0, 0);
    for range in ranges {
        i += range.start - offset;
        j += range.start - offset;
        offset = range.end;
        let hunk = &ops[range];
        let na = hunk.iter().filter(|op| **op != '+').count();
        let nb = hunk.iter().filter(|op| **op != '-').count();
        writeln!(
            out,
            "@@ -{},{na} +{},{nb} @@",
            i + usize::from(na > 0),
            j + usize::from(nb > 0)
        )
        .unwrap();
        for &op in hunk {
            let line = if op == '+' { b[j] } else { a[i] };
            out.push(op);
            out.push_str(line);
            if !line.ends_with('\n') {
                out.push_str("\n\\ No newline at end of file\n");
            }
            if op != '+' {
                i += 1;
            }
            if op != '-' {
                j += 1;
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unchanged_round_trip() {
        for bom in ["", "\u{feff}"] {
            for a in ["\r", "\n", "\r\n"] {
                for b in ["\r", "\n", "\r\n"] {
                    let raw = format!("{bom}x{a}😀{b}x{a}");
                    assert_eq!(encode(&raw, &normalize(&raw)), raw);
                }
            }
        }
    }
    #[test]
    fn mixed_format_and_unified_patch() {
        assert_eq!(
            encode("\u{feff}a\r\nb\nc\r", "a\nq\nb\nc\n"),
            "\u{feff}a\r\nq\r\nb\nc\r"
        );
        assert!(diff("x","a\nb","a\nc").ends_with("@@ -1,2 +1,2 @@\n a\n-b\n\\ No newline at end of file\n+c\n\\ No newline at end of file\n"));
        assert!(diff("x", "", "c\n").ends_with("@@ -0,0 +1,1 @@\n+c\n"));
    }

    #[test]
    fn long_insertions_keep_only_four_unchanged_context_lines() {
        let old = "a\nb\nc\nd\ne\nf\n";
        let new = "X\n".repeat(2049) + old;
        let patch = diff("x", old, &new);
        assert!(patch.ends_with(&format!(
            "@@ -1,4 +1,2053 @@\n{} a\n b\n c\n d\n",
            "+X\n".repeat(2049)
        )));
        assert!(diff("x", &new, old).ends_with(&format!(
            "@@ -1,2053 +1,4 @@\n{} a\n b\n c\n d\n",
            "-X\n".repeat(2049)
        )));
    }

    #[test]
    fn large_edits_do_not_replace_unchanged_sections_between_them() {
        let middle = "a\nb\nc\nd\nuntouched\ne\nf\ng\nh\n";
        let old = format!("start\n{middle}end\n");
        let new = format!(
            "start\n{}{middle}{}end\n",
            "X\n".repeat(1100),
            "Y\n".repeat(1100)
        );
        let patch = diff("x", &old, &new);
        assert!(patch.contains("@@ -1,5 +1,1105 @@\n start\n"));
        assert!(patch.contains("@@ -7,5 +1107,1105 @@\n e\n"));
        assert!(!patch.contains("untouched"));
        assert!(patch.ends_with(" end\n"));
    }
}
