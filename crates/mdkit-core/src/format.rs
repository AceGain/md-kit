//! The disk hash covers BOM and line terminators. Edits use normalized LF text.
use sha2::{Digest, Sha256};
use std::fmt::Write;

pub fn hash(raw: &str) -> String {
    format!("sha256:{:x}", Sha256::digest(raw.as_bytes()))
}
pub fn normalize(raw: &str) -> String {
    raw.strip_prefix('\u{feff}')
        .unwrap_or(raw)
        .replace("\r\n", "\n")
        .replace('\r', "\n")
}

// Myers shortest edit path. As in the editor, prefer deletion on ties,
// preserve repeated lines by position when possible and bound the trace.
fn edits(a: &[&str], b: &[&str]) -> Option<Vec<char>> {
    let (n, m) = (a.len() as i64, b.len() as i64);
    let mut rows: Vec<Vec<i64>> = vec![];
    for d in 0..=(n + m).min(2048) {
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
    let mut separators = Vec::new();
    let mut iter = original.bytes().peekable();
    while let Some(b) = iter.next() {
        match b {
            b'\r' if iter.next_if_eq(&b'\n').is_some() => separators.push("\r\n"),
            b'\r' => separators.push("\r"),
            b'\n' => separators.push("\n"),
            _ => {}
        }
    }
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
    // For unusually large rewrites a full replacement is still a valid patch.
    let ops = edits(&a, &b).unwrap_or_else(|| {
        let mut v = vec!['-'; a.len()];
        v.resize(a.len() + b.len(), '+');
        v
    });
    let mut ranges: Vec<std::ops::Range<usize>> = vec![];
    for (i, op) in ops.iter().enumerate() {
        if *op == ' ' {
            continue;
        }
        let span = i.saturating_sub(4)..(i + 5).min(ops.len());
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
}
