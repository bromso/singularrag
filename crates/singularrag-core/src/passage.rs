//! The text of one section or symbol, exactly as it is on disk (rendering phase 1,
//! `docs/plans/2027-01-01-rendering-phase-1-design.md`).
//!
//! Nothing here is stored: the file is read again, its hash is compared with the one
//! the indexer recorded, and only then is any of it returned. Every span is an exact
//! slice of the file.

use std::path::PathBuf;

use rusqlite::{params, OptionalExtension};

use crate::lang::Language;
use crate::store::Store;
use crate::tokens::approx_tokens;
use crate::workspace::Workspace;
use crate::Result;

/// A passage longer than this many lines is cut at a line end.
pub const MAX_LINES: u32 = 400;

/// A passage is also cut once this many bytes of text are shown: one minified line
/// can be a whole file.
pub const MAX_BYTES: usize = 64 * 1024;

/// One exact slice of the file: `text == file[byte_start..byte_start + text.len()]`.
#[derive(Debug, Clone, PartialEq)]
pub struct Span {
    pub line_start: u32,
    pub line_end: u32,
    pub byte_start: usize,
    pub text: String,
}

/// Where a subsection with a symbol of its own sits inside the passage.
#[derive(Debug, Clone, PartialEq)]
pub struct Gap {
    pub name: String,
    pub line: u32,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Part {
    Text(Span),
    Gap(Gap),
}

#[derive(Debug, Clone, PartialEq)]
pub struct Passage {
    pub path: String,
    pub name: String,
    pub kind: String,
    /// In file order.
    pub parts: Vec<Part>,
    /// `approx_tokens` over the text shown.
    pub tokens: usize,
    pub truncated: bool,
    /// Lines of text the whole passage has; more than is shown when `truncated`.
    pub total_lines: u32,
}

/// Why no text is returned. These are ordinary states of a corpus, not errors.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unavailable {
    /// The file's content differs from what was indexed, or it cannot be read: the
    /// secret check has not seen what is there now.
    Changed,
    /// No indexed, unskipped file at that path, or no such symbol in it.
    NotIndexed,
    /// A config value or sample data, which are never shown.
    Withheld,
}

/// What the index says about one symbol: everything `render` needs, so the file can be
/// read without holding the store.
#[derive(Debug, Clone, PartialEq)]
pub struct Located {
    pub path: String,
    pub content_hash: String,
    pub name: String,
    pub kind: String,
    pub line_start: u32,
    pub line_end: u32,
}

/// The symbol `name` that starts at `line` in the indexed file at `path`.
pub fn locate(
    store: &Store,
    path: &str,
    name: &str,
    line: u32,
) -> Result<std::result::Result<Located, Unavailable>> {
    let conn = store.conn();
    let file: Option<(i64, Option<String>)> = conn
        .query_row(
            "SELECT id, content_hash FROM files WHERE path = ?1 AND skipped_reason IS NULL",
            [path],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((file_id, Some(content_hash))) = file else {
        return Ok(Err(Unavailable::NotIndexed));
    };
    let sym: Option<(String, u32, u32)> = conn
        .query_row(
            "SELECT kind, line_start, line_end FROM symbols
             WHERE file_id = ?1 AND name = ?2 AND line_start = ?3 ORDER BY id LIMIT 1",
            params![file_id, name, line],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let Some((kind, line_start, line_end)) = sym else {
        return Ok(Err(Unavailable::NotIndexed));
    };
    Ok(Ok(Located {
        path: path.to_string(),
        content_hash,
        name: name.to_string(),
        kind,
        line_start,
        line_end,
    }))
}

/// True for symbols whose source lines are config values or sample data.
fn withheld(kind: &str, lang: Option<Language>) -> bool {
    matches!(kind, "key" | "type" | "field")
        || (kind == "document"
            && matches!(
                lang,
                Some(Language::Json | Language::JsonLines | Language::Yaml | Language::Toml)
            ))
}

/// The file behind an indexed path, or `None` when it no longer resolves inside its
/// root (a symlink swapped in after indexing, a path that climbs out).
fn resolve(ws: &Workspace, path: &str) -> std::result::Result<PathBuf, Unavailable> {
    let (root, rest) = ws.root_of(path).ok_or(Unavailable::NotIndexed)?;
    // A file that is gone has changed; one that now resolves elsewhere is not ours.
    let abs = root
        .path
        .join(rest)
        .canonicalize()
        .map_err(|_| Unavailable::Changed)?;
    if abs.starts_with(&root.path) {
        Ok(abs)
    } else {
        Err(Unavailable::NotIndexed)
    }
}

/// Byte offset of the start of every line.
fn line_starts(source: &str) -> Vec<usize> {
    let mut v = vec![0];
    v.extend(
        source
            .bytes()
            .enumerate()
            .filter(|&(_, b)| b == b'\n')
            .map(|(i, _)| i + 1),
    );
    v
}

fn line_at(starts: &[usize], byte: usize) -> u32 {
    starts.partition_point(|&s| s <= byte) as u32
}

/// `range` without leading blank lines and trailing whitespace; `None` when nothing
/// is left. The result is still a slice of `source`.
fn trimmed(source: &str, (mut s, mut e): (usize, usize)) -> Option<(usize, usize)> {
    if source[s..e].starts_with('\u{feff}') {
        s += '\u{feff}'.len_utf8();
    }
    let text = &source[s..e];
    e = s + text.trim_end().len();
    // drop whole leading blank lines, keeping the first text line's indentation
    while let Some(nl) = source[s..e].find('\n') {
        if source[s..s + nl].trim().is_empty() {
            s += nl + 1;
        } else {
            break;
        }
    }
    (e > s).then_some((s, e))
}

/// The text of `loc`, read from disk. Touches no store.
pub fn render(ws: &Workspace, loc: &Located) -> Result<std::result::Result<Passage, Unavailable>> {
    let lang = Language::from_path(&loc.path);
    if withheld(&loc.kind, lang) {
        return Ok(Err(Unavailable::Withheld));
    }
    let abs = match resolve(ws, &loc.path) {
        Ok(abs) => abs,
        Err(u) => return Ok(Err(u)),
    };
    let Ok(bytes) = std::fs::read(&abs) else {
        return Ok(Err(Unavailable::Changed));
    };
    if blake3::hash(&bytes).to_hex().as_str() != loc.content_hash {
        return Ok(Err(Unavailable::Changed));
    }
    let Ok(source) = std::str::from_utf8(&bytes) else {
        return Ok(Err(Unavailable::NotIndexed));
    };
    let starts = line_starts(source);

    // Own ranges and subsection starts from the extractor, for the document kinds it
    // reports them for; otherwise the symbol's lines.
    let mut ranges: Vec<(usize, usize)> = Vec::new();
    let mut gaps: Vec<(usize, Gap)> = Vec::new();
    let mut owned = false;
    if let Some(l) = lang.filter(|l| {
        matches!(l, Language::Markdown | Language::Html | Language::Text)
            && matches!(loc.kind.as_str(), "section" | "document" | "element")
    }) {
        let base = loc.path.rsplit('/').next().unwrap_or(&loc.path);
        let stem = base.rsplit_once('.').map_or(base, |(s, _)| s);
        if let Ok(d) = crate::doc::extract(l, source, stem) {
            let idx = d.tags.iter().position(|t| {
                t.name == loc.name && t.kind == loc.kind && t.line_start == loc.line_start
            });
            if let Some(own) = idx.and_then(|i| d.owns.iter().find(|o| o.tag == i)) {
                owned = true;
                ranges = own.ranges.clone();
                for &b in &own.children {
                    let line = line_at(&starts, b);
                    if let Some(t) = d
                        .tags
                        .iter()
                        .find(|t| t.kind == "section" && t.line_start == line)
                    {
                        gaps.push((
                            b,
                            Gap {
                                name: t.name.clone(),
                                line,
                            },
                        ));
                    }
                }
            }
        }
    }
    if !owned {
        let first = (loc.line_start.max(1) - 1) as usize;
        let last = loc.line_end.max(loc.line_start) as usize;
        let Some(&s) = starts.get(first) else {
            return Ok(Err(Unavailable::Changed));
        };
        let e = starts.get(last).copied().unwrap_or(source.len());
        ranges.push((s, e));
    }

    let mut items: Vec<(usize, Part)> = Vec::new();
    for r in ranges {
        if let Some((s, e)) = trimmed(source, r) {
            items.push((
                s,
                Part::Text(Span {
                    line_start: line_at(&starts, s),
                    line_end: line_at(&starts, e - 1),
                    byte_start: s,
                    text: source[s..e].to_string(),
                }),
            ));
        }
    }
    items.extend(gaps.into_iter().map(|(b, g)| (b, Part::Gap(g))));
    items.sort_by_key(|(b, _)| *b);

    // Cut at a line end once MAX_LINES lines or MAX_BYTES bytes of text are shown; a
    // single line longer than the byte budget is cut inside, on a character boundary.
    let mut parts = Vec::new();
    let (mut shown, mut bytes, mut total, mut truncated) = (0u32, 0usize, 0u32, false);
    for (_, part) in items {
        match part {
            Part::Gap(g) => {
                if !truncated {
                    parts.push(Part::Gap(g));
                }
            }
            Part::Text(mut span) => {
                let lines = span.line_end - span.line_start + 1;
                total += lines;
                if truncated {
                    continue;
                }
                let mut keep = span.text.len();
                if shown + lines > MAX_LINES {
                    let end = starts[(span.line_start - 1 + (MAX_LINES - shown)) as usize];
                    keep = end.saturating_sub(span.byte_start);
                }
                if bytes + keep > MAX_BYTES {
                    keep = MAX_BYTES - bytes;
                    while !span.text.is_char_boundary(keep) {
                        keep -= 1;
                    }
                    // Prefer a line end when the budget holds at least one whole line.
                    if let Some(nl) = span.text[..keep].rfind('\n') {
                        keep = nl;
                    }
                }
                if keep < span.text.len() {
                    truncated = true;
                    let kept = if keep == MAX_BYTES - bytes && !span.text[..keep].contains('\n') {
                        &span.text[..keep]
                    } else {
                        span.text[..keep].trim_end()
                    };
                    if kept.is_empty() {
                        continue;
                    }
                    span.line_end = span.line_start + kept.matches('\n').count() as u32;
                    span.text = kept.to_string();
                }
                shown += span.line_end - span.line_start + 1;
                bytes += span.text.len();
                parts.push(Part::Text(span));
            }
        }
    }
    let tokens = parts
        .iter()
        .map(|p| match p {
            Part::Text(s) => approx_tokens(&s.text),
            Part::Gap(_) => 0,
        })
        .sum();
    Ok(Ok(Passage {
        path: loc.path.clone(),
        name: loc.name.clone(),
        kind: loc.kind.clone(),
        parts,
        tokens,
        truncated,
        total_lines: total,
    }))
}

/// `locate` then `render`.
pub fn read(
    store: &Store,
    ws: &Workspace,
    path: &str,
    name: &str,
    line: u32,
) -> Result<std::result::Result<Passage, Unavailable>> {
    match locate(store, path, name, line)? {
        Ok(loc) => render(ws, &loc),
        Err(u) => Ok(Err(u)),
    }
}

/// What `check_all` found.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct CheckReport {
    /// Symbols whose text was read.
    pub read: usize,
    pub withheld: usize,
    pub changed: usize,
    pub not_indexed: usize,
    pub truncated: usize,
    /// Markdown files whose sections were checked to cover the file once.
    pub tiled: usize,
    /// One line per symbol whose passage is not an exact, ordered slice of its file,
    /// and per Markdown file whose sections overlap or leave text to no one.
    pub failures: Vec<String>,
}

/// `None` when every byte of a Markdown file that is not whitespace and not front
/// matter belongs to exactly one section (or to the document); else what is wrong.
fn tiling_fault(source: &str, stem: &str) -> Option<String> {
    let d = crate::doc::extract(Language::Markdown, source, stem).ok()?;
    let mut owners = vec![0u8; source.len()];
    for own in &d.owns {
        for &(s, e) in &own.ranges {
            for o in &mut owners[s..e] {
                *o = o.saturating_add(1);
            }
        }
    }
    let front = crate::doc::front_matter_range(source).map_or(0, |r| r.1);
    let starts = line_starts(source);
    for (i, b) in source.bytes().enumerate() {
        if b.is_ascii_whitespace() {
            continue;
        }
        let want = u8::from(i >= front);
        if owners[i] != want {
            return Some(format!(
                "line {} is owned {} times, expected {want}",
                line_at(&starts, i),
                owners[i]
            ));
        }
    }
    None
}

/// Reads every indexed symbol and checks that each span is a byte-exact slice of its
/// file, that spans are in order without overlap, and that they stay inside the
/// symbol's lines (the phase-1 gate).
pub fn check_all(store: &Store, ws: &Workspace) -> Result<CheckReport> {
    let mut rep = CheckReport::default();
    let rows: Vec<(String, String, u32, u32)> = {
        let mut stmt = store.conn().prepare(
            "SELECT f.path, s.name, s.line_start, s.line_end FROM symbols s
             JOIN files f ON f.id = s.file_id WHERE f.skipped_reason IS NULL
             ORDER BY f.path, s.line_start, s.id",
        )?;
        let v = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<std::result::Result<_, _>>()?;
        v
    };
    let files: Vec<String> = {
        let mut stmt = store
            .conn()
            .prepare("SELECT path FROM files WHERE skipped_reason IS NULL ORDER BY path")?;
        let v = stmt
            .query_map([], |r| r.get(0))?
            .collect::<std::result::Result<_, _>>()?;
        v
    };
    for path in files {
        if Language::from_path(&path) != Some(Language::Markdown) {
            continue;
        }
        let Some(source) = resolve(ws, &path)
            .ok()
            .and_then(|a| std::fs::read_to_string(a).ok())
        else {
            continue;
        };
        let base = path.rsplit('/').next().unwrap_or(&path);
        let stem = base.rsplit_once('.').map_or(base, |(s, _)| s);
        rep.tiled += 1;
        if let Some(fault) = tiling_fault(&source, stem) {
            rep.failures.push(format!("{path}: {fault}"));
        }
    }
    let mut cache: Option<(String, Vec<u8>)> = None;
    for (path, name, line_start, line_end) in rows {
        let p = match read(store, ws, &path, &name, line_start)? {
            Ok(p) => p,
            Err(Unavailable::Withheld) => {
                rep.withheld += 1;
                continue;
            }
            Err(Unavailable::Changed) => {
                rep.changed += 1;
                continue;
            }
            Err(Unavailable::NotIndexed) => {
                rep.not_indexed += 1;
                continue;
            }
        };
        rep.read += 1;
        if p.truncated {
            rep.truncated += 1;
        }
        if cache.as_ref().is_none_or(|(cp, _)| *cp != path) {
            let bytes = resolve(ws, &path)
                .ok()
                .and_then(|a| std::fs::read(a).ok())
                .unwrap_or_default();
            cache = Some((path.clone(), bytes));
        }
        let bytes = &cache.as_ref().unwrap().1;
        let mut at = 0usize;
        let mut last_line = 0u32;
        for part in &p.parts {
            let Part::Text(s) = part else { continue };
            let end = s.byte_start + s.text.len();
            let exact = bytes.get(s.byte_start..end) == Some(s.text.as_bytes());
            let lines_before = bytes[..s.byte_start.min(bytes.len())]
                .iter()
                .filter(|&&b| b == b'\n')
                .count() as u32
                + 1;
            let inside = s.line_start >= line_start && s.line_end <= line_end.max(line_start);
            if !exact
                || s.byte_start < at
                || s.line_start != lines_before
                || s.line_start <= last_line
                || s.line_end < s.line_start
                || !inside
                || s.text.is_empty()
            {
                rep.failures.push(format!(
                    "{path}::{name}:{line_start} span {}-{} exact={exact} inside={inside}",
                    s.line_start, s.line_end
                ));
                break;
            }
            at = end;
            last_line = s.line_end;
        }
    }
    Ok(rep)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::MapConfig;
    use crate::index::Indexer;

    fn setup(files: &[(&str, &str)]) -> (tempfile::TempDir, Store, Workspace) {
        let dir = tempfile::tempdir().unwrap();
        for (rel, text) in files {
            let p = dir.path().join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, text).unwrap();
        }
        let (store, ws) = index(dir.path());
        (dir, store, ws)
    }

    fn index(dir: &std::path::Path) -> (Store, Workspace) {
        let store = Store::open(&dir.join(".singularrag/index.db")).unwrap();
        let ws = Workspace::open(dir).unwrap();
        let cfg = MapConfig::default();
        Indexer::new(&store, &ws, &cfg)
            .unwrap()
            .refresh(None)
            .unwrap();
        (store, ws)
    }

    fn line_of(store: &Store, path: &str, name: &str) -> u32 {
        store
            .conn()
            .query_row(
                "SELECT s.line_start FROM symbols s JOIN files f ON f.id = s.file_id
                 WHERE f.path = ?1 AND s.name = ?2 ORDER BY s.line_start LIMIT 1",
                [path, name],
                |r| r.get(0),
            )
            .unwrap_or_else(|e| panic!("no symbol {path}::{name}: {e}"))
    }

    fn get(store: &Store, ws: &Workspace, path: &str, name: &str) -> Passage {
        let line = line_of(store, path, name);
        read(store, ws, path, name, line)
            .unwrap()
            .unwrap_or_else(|u| panic!("{path}::{name} unavailable: {u:?}"))
    }

    fn why(store: &Store, ws: &Workspace, path: &str, name: &str) -> Unavailable {
        let line = line_of(store, path, name);
        read(store, ws, path, name, line).unwrap().unwrap_err()
    }

    fn texts(p: &Passage) -> Vec<&str> {
        p.parts
            .iter()
            .filter_map(|x| match x {
                Part::Text(s) => Some(s.text.as_str()),
                Part::Gap(_) => None,
            })
            .collect()
    }

    fn gaps(p: &Passage) -> Vec<(&str, u32)> {
        p.parts
            .iter()
            .filter_map(|x| match x {
                Part::Gap(g) => Some((g.name.as_str(), g.line)),
                Part::Text(_) => None,
            })
            .collect()
    }

    const GUIDE: &str = "---\ntitle: hidden\n---\nPreamble line.\n\n# Onboarding\n\nIntro, å ä ö.\n\n```sh\necho fenced\n```\n\n## Accounts\n\nCreate the account.\n\n## Laptop\n\nOrder the laptop.\n\n# Empty parent\n\n## Only child\n\nChild text.\n\nSetext title\n============\n\nUnder setext.\n";

    #[test]
    fn a_section_shows_its_own_text_and_marks_each_subsection() {
        let (_d, store, ws) = setup(&[("docs/guide.md", GUIDE)]);
        let p = get(&store, &ws, "docs/guide.md", "Onboarding");
        assert_eq!(
            texts(&p),
            ["# Onboarding\n\nIntro, å ä ö.\n\n```sh\necho fenced\n```"]
        );
        assert_eq!(gaps(&p), [("Accounts", 14), ("Laptop", 18)]);
        let Part::Text(s) = &p.parts[0] else { panic!() };
        assert_eq!((s.line_start, s.line_end), (6, 12));
        assert_eq!(&GUIDE[s.byte_start..s.byte_start + s.text.len()], s.text);
        assert_eq!(
            (p.kind.as_str(), p.truncated, p.total_lines),
            ("section", false, 7)
        );
        assert!(p.tokens > 0);
    }

    #[test]
    fn a_heading_with_nothing_of_its_own_shows_the_heading_and_the_gap() {
        let (_d, store, ws) = setup(&[("docs/guide.md", GUIDE)]);
        let p = get(&store, &ws, "docs/guide.md", "Empty parent");
        assert_eq!(texts(&p), ["# Empty parent"]);
        assert_eq!(gaps(&p), [("Only child", 24)]);
    }

    #[test]
    fn a_subsection_of_a_subsection_is_not_marked_in_the_grandparent() {
        // tree-sitter-md keeps every setext heading that follows other content as a
        // sibling, so the h2 below sits beside its own h1 in the tree.
        let src =
            "# Top\n\nIntro.\n\nChapter\n=======\n\nChapter text.\n\nPart\n----\n\nPart text.\n";
        let (_d, store, ws) = setup(&[("s.md", src)]);
        assert_eq!(gaps(&get(&store, &ws, "s.md", "Top")), [("Chapter", 5)]);
        assert_eq!(gaps(&get(&store, &ws, "s.md", "Chapter")), [("Part", 10)]);
        assert_eq!(
            texts(&get(&store, &ws, "s.md", "Part")),
            ["Part\n----\n\nPart text."]
        );
    }

    #[test]
    fn sibling_setext_headings_are_each_marked_in_the_document() {
        let src =
            "A\n===\n\ntext a\n\nB\n===\n\ntext b\n\nPart\n----\n\npart\n\nC\n===\n\ntext c\n";
        let (_d, store, ws) = setup(&[("s.md", src)]);
        assert_eq!(
            gaps(&get(&store, &ws, "s.md", "s")),
            [("A", 1), ("B", 6), ("C", 16)]
        );
        assert_eq!(gaps(&get(&store, &ws, "s.md", "A")), []);
        assert_eq!(gaps(&get(&store, &ws, "s.md", "B")), [("Part", 11)]);
        assert!(check_all(&store, &ws).unwrap().failures.is_empty());
    }

    #[test]
    fn front_matter_is_not_shown_when_closed_with_dots_or_opened_after_a_byte_order_mark() {
        let dots = "---\ntitle: hidden-dots\n...\nPreamble.\n\n# H\n\nText.\n";
        let bom = "\u{feff}---\ntitle: hidden-bom\n---\nPreamble.\n\n# H\n\nText.\n";
        let (_d, store, ws) = setup(&[("dots.md", dots), ("bom.md", bom)]);
        assert_eq!(texts(&get(&store, &ws, "dots.md", "dots")), ["Preamble."]);
        assert_eq!(texts(&get(&store, &ws, "bom.md", "bom")), ["Preamble."]);
        let rep = check_all(&store, &ws).unwrap();
        assert!(rep.failures.is_empty(), "{:#?}", rep.failures);
    }

    #[test]
    fn one_very_long_line_is_cut_by_size() {
        let src = format!(
            "export function big() {{ return \"{}\"; }}\n",
            "å".repeat(150_000)
        );
        let (_d, store, ws) = setup(&[("src/min.ts", &src)]);
        let p = get(&store, &ws, "src/min.ts", "big");
        assert!(p.truncated);
        let Part::Text(s) = &p.parts[0] else { panic!() };
        assert!(
            s.text.len() <= MAX_BYTES && s.text.len() > MAX_BYTES - 4,
            "{}",
            s.text.len()
        );
        assert_eq!(&src[..s.text.len()], s.text);
        assert_eq!((s.line_start, s.line_end, p.total_lines), (1, 1, 1));
    }

    #[test]
    fn a_setext_section_and_a_leaf_section_read_whole() {
        let (_d, store, ws) = setup(&[("docs/guide.md", GUIDE)]);
        assert_eq!(
            texts(&get(&store, &ws, "docs/guide.md", "Setext title")),
            ["Setext title\n============\n\nUnder setext."]
        );
        assert_eq!(
            texts(&get(&store, &ws, "docs/guide.md", "Laptop")),
            ["## Laptop\n\nOrder the laptop."]
        );
    }

    #[test]
    fn the_document_shows_its_preamble_and_never_front_matter() {
        let (_d, store, ws) = setup(&[("docs/guide.md", GUIDE)]);
        let p = get(&store, &ws, "docs/guide.md", "guide");
        assert_eq!(texts(&p), ["Preamble line."]);
        assert_eq!(
            gaps(&p).iter().map(|g| g.0).collect::<Vec<_>>(),
            ["Onboarding", "Empty parent"]
        );
        // tree-sitter-md nests a setext heading that follows other content inside the
        // section before it, so its place is marked there.
        assert_eq!(
            gaps(&get(&store, &ws, "docs/guide.md", "Only child")),
            [("Setext title", 28)]
        );
    }

    #[test]
    fn crlf_files_give_exact_slices_on_the_right_lines() {
        let src = GUIDE.replace('\n', "\r\n");
        let (_d, store, ws) = setup(&[("docs/guide.md", &src)]);
        let p = get(&store, &ws, "docs/guide.md", "Accounts");
        let Part::Text(s) = &p.parts[0] else { panic!() };
        assert_eq!(s.text, "## Accounts\r\n\r\nCreate the account.");
        assert_eq!((s.line_start, s.line_end), (14, 16));
        assert_eq!(&src[s.byte_start..s.byte_start + s.text.len()], s.text);
    }

    #[test]
    fn two_headings_with_one_name_are_told_apart_by_line() {
        let src = "# A\n\n## Notes\n\nFirst notes.\n\n# B\n\n## Notes\n\nSecond notes.\n";
        let (_d, store, ws) = setup(&[("n.md", src)]);
        let first = read(&store, &ws, "n.md", "Notes", 3).unwrap().unwrap();
        let second = read(&store, &ws, "n.md", "Notes", 9).unwrap().unwrap();
        assert_eq!(texts(&first), ["## Notes\n\nFirst notes."]);
        assert_eq!(texts(&second), ["## Notes\n\nSecond notes."]);
        assert_eq!(
            read(&store, &ws, "n.md", "Notes", 4).unwrap(),
            Err(Unavailable::NotIndexed)
        );
    }

    #[test]
    fn html_sections_that_share_a_line_do_not_overlap() {
        let src = "<html><body><h1>Top</h1><p>a</p><h2>Sub</h2><p>b</p></body></html>\n";
        let (_d, store, ws) = setup(&[("page.html", src)]);
        assert_eq!(
            texts(&get(&store, &ws, "page.html", "Top")),
            ["<h1>Top</h1>"]
        );
        assert_eq!(
            texts(&get(&store, &ws, "page.html", "Sub")),
            ["<h2>Sub</h2>"]
        );
    }

    #[test]
    fn a_code_symbol_shows_its_lines() {
        let src = "const x = 1;\n\nexport function add(a: number, b: number) {\n  return a + b;\n}\n\nexport function other() {}\n";
        let (_d, store, ws) = setup(&[("src/math.ts", src)]);
        let p = get(&store, &ws, "src/math.ts", "add");
        assert_eq!(
            texts(&p),
            ["export function add(a: number, b: number) {\n  return a + b;\n}"]
        );
        let Part::Text(s) = &p.parts[0] else { panic!() };
        assert_eq!((s.line_start, s.line_end), (3, 5));
    }

    #[test]
    fn config_values_and_sample_data_are_withheld() {
        let (_d, store, ws) = setup(&[
            ("config/app.json", "{\n  \"name\": \"x\",\n  \"retries\": 3\n}\n"),
            ("config/app.toml", "name = \"x\"\n"),
            (
                "fixtures/users.json",
                "[\n  { \"id\": 1, \"email\": \"ada@example.com\" },\n  { \"id\": 2, \"email\": \"bo@example.com\" }\n]\n",
            ),
        ]);
        for (path, name) in [
            ("config/app.json", "name"),
            ("config/app.json", "app"),
            ("config/app.toml", "name"),
            ("config/app.toml", "app"),
            ("fixtures/users.json", "User"),
            ("fixtures/users.json", "User.email"),
            ("fixtures/users.json", "users"),
        ] {
            assert_eq!(
                why(&store, &ws, path, name),
                Unavailable::Withheld,
                "{path}::{name}"
            );
        }
    }

    #[test]
    fn a_file_changed_or_removed_after_indexing_gives_no_text() {
        let (d, store, ws) = setup(&[
            ("docs/guide.md", GUIDE),
            ("docs/gone.md", "# Gone\n\nText.\n"),
        ]);
        std::fs::write(
            d.path().join("docs/guide.md"),
            GUIDE.replace("Order the laptop.", "api_key = sk-live-not-scanned"),
        )
        .unwrap();
        std::fs::remove_file(d.path().join("docs/gone.md")).unwrap();
        assert_eq!(
            why(&store, &ws, "docs/guide.md", "Laptop"),
            Unavailable::Changed
        );
        assert_eq!(
            why(&store, &ws, "docs/gone.md", "Gone"),
            Unavailable::Changed
        );
    }

    #[test]
    fn skipped_unknown_and_outside_paths_are_not_indexed() {
        let (d, store, ws) = setup(&[
            ("docs/guide.md", GUIDE),
            ("src/secrets.ts", "export const k = \"AKIAIOSFODNN7EXAMPLE\";\nexport const s = \"wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY\";\n"),
        ]);
        for (path, name) in [
            ("src/secrets.ts", "k"),
            ("docs/missing.md", "Onboarding"),
            ("../outside.md", "Onboarding"),
            ("/etc/hosts", "localhost"),
        ] {
            assert_eq!(
                read(&store, &ws, path, name, 1).unwrap(),
                Err(Unavailable::NotIndexed),
                "{path}"
            );
        }
        assert_eq!(
            read(&store, &ws, "docs/guide.md", "No such heading", 6).unwrap(),
            Err(Unavailable::NotIndexed)
        );
        drop(d);
    }

    #[cfg(unix)]
    #[test]
    fn a_symlink_swapped_in_after_indexing_never_reads_outside_the_workspace() {
        let outside = tempfile::tempdir().unwrap();
        let text = "# Note\n\nSame bytes.\n";
        std::fs::write(outside.path().join("note.md"), text).unwrap();
        let (d, store, ws) = setup(&[("note.md", text)]);
        std::fs::remove_file(d.path().join("note.md")).unwrap();
        std::os::unix::fs::symlink(outside.path().join("note.md"), d.path().join("note.md"))
            .unwrap();
        // The bytes and so the hash are the same; only the place differs.
        assert_eq!(why(&store, &ws, "note.md", "Note"), Unavailable::NotIndexed);
    }

    #[test]
    fn a_named_root_reads_through_its_own_folder() {
        let app = tempfile::tempdir().unwrap();
        let vault = tempfile::tempdir().unwrap();
        std::fs::write(app.path().join("readme.md"), "# App\n\nApp text.\n").unwrap();
        std::fs::write(vault.path().join("readme.md"), "# Vault\n\nVault text.\n").unwrap();
        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(d.path().join(".singularrag")).unwrap();
        std::fs::write(
            d.path().join(crate::workspace::WORKSPACE_FILE),
            format!(
                "[[root]]\nname = \"app\"\npath = \"{}\"\n[[root]]\nname = \"vault\"\npath = \"{}\"\n",
                app.path().display(),
                vault.path().display()
            ),
        )
        .unwrap();
        let (store, ws) = index(d.path());
        assert_eq!(
            texts(&get(&store, &ws, "vault/readme.md", "Vault")),
            ["# Vault\n\nVault text."]
        );
        assert_eq!(
            texts(&get(&store, &ws, "app/readme.md", "App")),
            ["# App\n\nApp text."]
        );
    }

    #[test]
    fn a_long_passage_is_cut_at_a_line_end() {
        let body: String = (1..=600).map(|i| format!("line {i}\n")).collect();
        let src = format!("# Long\n{body}");
        let (_d, store, ws) = setup(&[("long.md", &src)]);
        let p = get(&store, &ws, "long.md", "Long");
        assert!(p.truncated);
        assert_eq!(p.total_lines, 601);
        let Part::Text(s) = &p.parts[0] else { panic!() };
        assert_eq!((s.line_start, s.line_end), (1, MAX_LINES));
        assert!(
            s.text.ends_with("line 399"),
            "{:?}",
            &s.text[s.text.len() - 20..]
        );
        assert_eq!(&src[..s.text.len()], s.text);
    }

    #[test]
    fn every_symbol_of_the_fixtures_reads_as_exact_ordered_slices() {
        let d = tempfile::tempdir().unwrap();
        crate::fixture::write_ts_mini(d.path());
        crate::fixture::write_docs_mini(d.path());
        crate::fixture::write_rust_mini(d.path());
        crate::fixture::write_prose(d.path());
        crate::fixture::write_schema_mini(d.path());
        crate::fixture::write_records_mini(d.path());
        let (store, ws) = index(d.path());
        let rep = check_all(&store, &ws).unwrap();
        assert!(rep.failures.is_empty(), "{:#?}", rep.failures);
        assert!(
            rep.read > 40 && rep.withheld > 5 && rep.tiled >= 2,
            "{rep:?}"
        );
        assert_eq!((rep.changed, rep.not_indexed), (0, 0), "{rep:?}");
    }

    /// The phase-1 gate on a real corpus: `SINGULARRAG_PASSAGE_CORPUS=<indexed folder>
    /// cargo test -p singularrag-core passage_check_on_a_corpus -- --ignored --nocapture`.
    /// Reads the index as it stands; run it on a scratch copy.
    #[test]
    #[ignore]
    fn passage_check_on_a_corpus() {
        let dir = std::env::var("SINGULARRAG_PASSAGE_CORPUS").expect("set the corpus folder");
        let dir = std::path::Path::new(&dir);
        let store = Store::open(&dir.join(".singularrag/index.db")).unwrap();
        let ws = Workspace::open(dir).unwrap();
        let rep = check_all(&store, &ws).unwrap();
        println!(
            "PASSAGE_CHECK read={} withheld={} changed={} not_indexed={} truncated={} tiled={} failures={}",
            rep.read,
            rep.withheld,
            rep.changed,
            rep.not_indexed,
            rep.truncated,
            rep.tiled,
            rep.failures.len()
        );
        for f in rep.failures.iter().take(20) {
            println!("  {f}");
        }
        assert!(rep.failures.is_empty());
    }

    /// The bodies this build extracts against the bodies an index already holds:
    /// `SINGULARRAG_PASSAGE_CORPUS=<folder indexed by another binary> cargo test -p
    /// singularrag-core bodies_match_a_corpus_index -- --ignored --nocapture`. The caches
    /// are keyed by body hash, so a difference costs model calls.
    #[test]
    #[ignore]
    fn bodies_match_a_corpus_index() {
        let dir = std::env::var("SINGULARRAG_PASSAGE_CORPUS").expect("set the corpus folder");
        let dir = std::path::Path::new(&dir);
        let store = Store::open_read_only(&dir.join(".singularrag/index.db")).unwrap();
        let ws = Workspace::open(dir).unwrap();
        let files: Vec<(i64, String)> = store
            .conn()
            .prepare("SELECT id, path FROM files WHERE skipped_reason IS NULL ORDER BY path")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<std::result::Result<_, _>>()
            .unwrap();
        let (mut compared, mut differ, mut docs) = (0, 0, 0);
        for (file_id, path) in files {
            let Some(lang) = Language::from_path(&path).filter(|l| l.is_document()) else {
                continue;
            };
            let source = std::fs::read_to_string(resolve(&ws, &path).unwrap()).unwrap();
            let base = path.rsplit('/').next().unwrap_or(&path);
            let stem = base.rsplit_once('.').map_or(base, |(s, _)| s);
            let d = crate::doc::extract(lang, &source, stem).unwrap();
            docs += 1;
            for (i, body) in &d.bodies {
                let t = &d.tags[*i];
                if body.trim().is_empty() {
                    continue;
                }
                let stored: Option<String> = store
                    .conn()
                    .query_row(
                        "SELECT f.content FROM symbols s JOIN sections_fts f ON f.rowid = s.id
                         WHERE s.file_id = ?1 AND s.name = ?2 AND s.line_start = ?3 AND s.kind = ?4",
                        params![file_id, t.name, t.line_start, t.kind],
                        |r| r.get(0),
                    )
                    .optional()
                    .unwrap();
                compared += 1;
                if stored.as_deref() != Some(body.as_str()) {
                    differ += 1;
                    if differ <= 5 {
                        println!("  differs: {path}::{}:{}", t.name, t.line_start);
                    }
                }
            }
        }
        println!("BODIES_CHECK documents={docs} bodies={compared} differ={differ}");
        assert_eq!(differ, 0);
    }
}
