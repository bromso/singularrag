//! Inferred types from record files (inferred-types spec §1–§2). A JSON or JSON Lines
//! file whose content is records gets `type` and `field` tags, inferred by quickertype
//! and placed on the lines of the JSON they came from. This is the only module that
//! names `quicktype_core`. Sample values never leave this module.

use std::collections::{BTreeMap, HashMap, HashSet};

use quicktype_core::{
    get_target_language, json_input_for_target_language, quicktype_multi_file_sync, InputData,
    JsonSourceData, Options,
};
use serde_json::Value;
use tree_sitter::{Node, Parser};

use crate::lang::{Language, Tag, SIGNATURE_MAX};
use crate::{Error, Result};

/// Bumped whenever this module changes what it emits, or the quickertype version changes.
/// It is a JSON file's stamp (`index::record_stamp`) and part of a code file's, so an
/// index built under an older rule re-reads those files once.
pub const INFER_RULE: u32 = 1;
pub const MAX_TYPES: usize = 50;
pub const MAX_FIELDS: usize = 200;
const SECRET_KEYS: [&str; 4] = ["password", "token", "secret", "key"];

/// One field of an inferred type. `refers` names the nested type the field holds.
#[derive(Debug, Clone, PartialEq)]
pub struct Field {
    pub name: String,
    pub signature: String,
    pub refers: Option<String>,
}

/// One inferred type. `path` is the chain of keys from the file's root to its records,
/// arrays not counted: empty for a top-level array, `["users"]` for the `users` array of
/// a top-level object, `["customer"]` for a nested object of a top-level record.
#[derive(Debug, Clone, PartialEq)]
pub struct Type {
    pub name: String,
    pub path: Vec<String>,
    pub fields: Vec<Field>,
}

fn array_of_objects(v: &Value) -> bool {
    v.as_array()
        .is_some_and(|a| !a.is_empty() && a.iter().all(Value::is_object))
}

/// The record rule (spec §1): an array of objects, or an object with at least one value
/// that is such an array. A lone object is not records.
pub fn is_record_value(v: &Value) -> bool {
    array_of_objects(v)
        || v.as_object()
            .is_some_and(|o| o.values().any(array_of_objects))
}

/// The file as one JSON value. JSON Lines become the array of their lines, and only when
/// every non-empty line is an object.
pub fn document(source: &str, jsonl: bool) -> Option<Value> {
    if !jsonl {
        return serde_json::from_str(source).ok();
    }
    let mut items = Vec::new();
    for line in source.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let v: Value = serde_json::from_str(line).ok()?;
        if !v.is_object() {
            return None;
        }
        items.push(v);
    }
    (!items.is_empty()).then_some(Value::Array(items))
}

/// quickertype's JSON Schema for one JSON text. `None` on any error, and on a panic
/// inside the crate: inference must never take a refresh down.
fn schema_for(name: &str, json: &str) -> Option<Value> {
    let run = || -> Option<Value> {
        let lang = get_target_language("schema").ok()?;
        let mut input = json_input_for_target_language(lang, false, &Default::default());
        input
            .add_source_sync(JsonSourceData {
                name: name.to_owned(),
                samples: vec![json.into()],
                description: None,
            })
            .ok()?;
        let mut data = InputData::new();
        data.add_input(input);
        let files =
            quicktype_multi_file_sync(Options::new(lang, data).with_output_filename("o")).ok()?;
        let text = files.iter().next()?.1.lines.join("\n");
        serde_json::from_str(&text).ok()
    };
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(run))
        .ok()
        .flatten()
}

/// The types of one record file's JSON text; empty when quickertype fails or returns a
/// schema this module does not understand.
pub fn infer(stem: &str, json: &str) -> Vec<Type> {
    schema_for(stem, json)
        .map(|s| types_of(&s))
        .unwrap_or_default()
}

/// The types of a record file's value. An array is inferred under the file's name. An
/// object holding arrays is inferred one array at a time, each under its key: given the
/// whole object, quickertype merges two arrays whose records have the same shape into one
/// definition, and one of them would lose its type.
pub fn infer_value(stem: &str, doc: &Value) -> Vec<Type> {
    match doc {
        Value::Array(_) => infer(stem, &doc.to_string()),
        Value::Object(o) => {
            let mut keys: Vec<&String> = o.keys().collect();
            keys.sort();
            let mut out = Vec::new();
            for k in keys {
                if !array_of_objects(&o[k]) {
                    continue;
                }
                for mut t in infer(k, &o[k].to_string()) {
                    t.path.insert(0, k.clone());
                    out.push(t);
                }
            }
            out.truncate(MAX_TYPES);
            out
        }
        _ => Vec::new(),
    }
}

fn def_name(r: &str) -> Option<&str> {
    r.strip_prefix("#/definitions/")
}

/// The definition an `{"type":"array","items":{"$ref":…}}` schema holds.
fn item_ref(s: &Value) -> Option<&str> {
    if s.get("type")?.as_str()? != "array" {
        return None;
    }
    def_name(s.get("items")?.get("$ref")?.as_str()?)
}

fn is_secret_key(k: &str) -> bool {
    let k = k.to_ascii_lowercase();
    SECRET_KEYS.iter().any(|s| k.contains(s))
}

fn cut(mut s: String) -> String {
    if s.chars().count() > SIGNATURE_MAX {
        s = s.chars().take(SIGNATURE_MAX - 1).collect();
        s.push('…');
    }
    s
}

struct Builder<'a> {
    defs: &'a serde_json::Map<String, Value>,
    named: HashMap<&'a str, String>,
    out: Vec<Type>,
}

impl<'a> Builder<'a> {
    /// Names the object definition `def` and records its fields. A definition seen
    /// before keeps its first name, which is also what ends a self-nested record.
    fn visit(&mut self, def: &'a str, parent: Option<&str>, path: Vec<String>) -> Option<String> {
        if let Some(n) = self.named.get(def) {
            return Some(n.clone());
        }
        let d = self.defs.get(def)?;
        let props = d.get("properties").and_then(Value::as_object);
        if d.get("type").and_then(Value::as_str) != Some("object") && props.is_none() {
            return None;
        }
        if self.out.len() >= MAX_TYPES {
            return None;
        }
        let name = match parent {
            None => def.to_string(),
            Some(p) => {
                let top = p.split('.').next().unwrap_or(p);
                let short = def
                    .strip_prefix(top)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(def);
                format!("{p}.{short}")
            }
        };
        self.named.insert(def, name.clone());
        let at = self.out.len();
        self.out.push(Type {
            name: name.clone(),
            path: path.clone(),
            fields: Vec::new(),
        });
        let required: HashSet<&str> = d
            .get("required")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(Value::as_str).collect())
            .unwrap_or_default();
        let mut fields = Vec::new();
        if let Some(props) = props {
            let mut keys: Vec<&String> = props.keys().collect();
            keys.sort();
            for k in keys.into_iter().take(MAX_FIELDS) {
                let mut p = path.clone();
                p.push(k.clone());
                let (mut sig, refers) = self.sig(&props[k], &name, p, is_secret_key(k));
                if !required.contains(k.as_str()) {
                    sig.push('?');
                }
                fields.push(Field {
                    name: k.clone(),
                    signature: cut(sig),
                    refers,
                });
            }
        }
        self.out[at].fields = fields;
        Some(name)
    }

    /// A field's short signature and the nested type it holds, if any.
    fn sig(
        &mut self,
        s: &'a Value,
        owner: &str,
        path: Vec<String>,
        secret: bool,
    ) -> (String, Option<String>) {
        if let Some(def) = s.get("$ref").and_then(Value::as_str).and_then(def_name) {
            if let Some(n) = self.visit(def, Some(owner), path.clone()) {
                return (n.clone(), Some(n));
            }
            // Not an object definition (or past the type limit): quickertype names a
            // detected enum and a union as definitions of their own, so read the
            // definition itself. `secret` travels with it.
            return match self.defs.get(def) {
                Some(d) if d.get("$ref").is_none() && !is_object_def(d) => {
                    self.sig(d, owner, path, secret)
                }
                _ => ("object".into(), None),
            };
        }
        if let Some(alts) = s.get("anyOf").and_then(Value::as_array) {
            let mut parts: Vec<String> = Vec::new();
            let mut null = false;
            let mut refers = None;
            for a in alts {
                if a.get("type").and_then(Value::as_str) == Some("null") {
                    null = true;
                    continue;
                }
                let (p, r) = self.sig(a, owner, path.clone(), secret);
                if !parts.contains(&p) {
                    parts.push(p);
                }
                refers = refers.or(r);
            }
            parts.sort();
            if null {
                parts.push("null".into());
            }
            return (parts.join(" | "), refers);
        }
        if let Some(vals) = s.get("enum").and_then(Value::as_array) {
            if secret {
                return ("string".into(), None);
            }
            let mut vals: Vec<String> = vals.iter().map(Value::to_string).collect();
            vals.sort();
            return (vals.join(" | "), None);
        }
        match s.get("type").and_then(Value::as_str) {
            Some("array") => match s.get("items") {
                Some(items) => {
                    let (inner, r) = self.sig(items, owner, path, secret);
                    if inner.contains(" | ") {
                        (format!("({inner})[]"), r)
                    } else {
                        (format!("{inner}[]"), r)
                    }
                }
                None => ("any[]".into(), None),
            },
            Some("string") => (
                s.get("format")
                    .and_then(Value::as_str)
                    .unwrap_or("string")
                    .to_string(),
                None,
            ),
            Some(t) => (t.to_string(), None),
            None => ("any".into(), None),
        }
    }
}

/// The types in one of quickertype's JSON Schemas (spec §2): a root that is an array of
/// one definition gives that definition and what it nests. Anything else gives nothing.
pub fn types_of(schema: &Value) -> Vec<Type> {
    let Some(defs) = schema.get("definitions").and_then(Value::as_object) else {
        return Vec::new();
    };
    let mut b = Builder {
        defs,
        named: HashMap::new(),
        out: Vec::new(),
    };
    if let Some(d) = item_ref(schema) {
        b.visit(d, None, Vec::new());
    }
    b.out
}

const SEP: char = '\u{1f}';
const MAX_DEPTH: usize = 64;

/// Where things are in the file, by key path (arrays not counted): the span of the first
/// object at each path, and the line of the first pair with each key path.
#[derive(Default)]
struct Lines {
    objects: HashMap<String, (u32, u32)>,
    keys: HashMap<String, u32>,
}

fn join(path: &[String]) -> String {
    path.join(&SEP.to_string())
}

fn is_object_def(d: &Value) -> bool {
    d.get("type").and_then(Value::as_str) == Some("object") || d.get("properties").is_some()
}

/// A node's first line, 1-based. From the parser's own position: counting newlines up
/// to a byte offset for every node is quadratic in the file's size.
fn line_of_node(n: Node) -> u32 {
    n.start_position().row as u32 + 1
}

fn walk_tree(n: Node, source: &str, path: &mut Vec<String>, depth: usize, out: &mut Lines) {
    if depth > MAX_DEPTH {
        return;
    }
    match n.kind() {
        "object" => {
            let span = (line_of_node(n), n.end_position().row as u32 + 1);
            out.objects.entry(join(path)).or_insert(span);
            let mut c = n.walk();
            for pair in n.children(&mut c) {
                if pair.kind() != "pair" {
                    continue;
                }
                let (Some(k), Some(v)) = (
                    pair.child_by_field_name("key"),
                    pair.child_by_field_name("value"),
                ) else {
                    continue;
                };
                let key = source[k.byte_range()].trim().trim_matches('"').to_string();
                path.push(key);
                out.keys.entry(join(path)).or_insert(line_of_node(pair));
                walk_tree(v, source, path, depth + 1, out);
                path.pop();
            }
        }
        _ => {
            let mut c = n.walk();
            for child in n.children(&mut c) {
                walk_tree(child, source, path, depth + 1, out);
            }
        }
    }
}

fn walk_value(v: &Value, line: u32, path: &mut Vec<String>, depth: usize, out: &mut Lines) {
    if depth > MAX_DEPTH {
        return;
    }
    match v {
        Value::Object(o) => {
            out.objects.entry(join(path)).or_insert((line, line));
            for (k, v) in o {
                path.push(k.clone());
                out.keys.entry(join(path)).or_insert(line);
                walk_value(v, line, path, depth + 1, out);
                path.pop();
            }
        }
        Value::Array(a) => {
            for v in a {
                walk_value(v, line, path, depth + 1, out);
            }
        }
        _ => {}
    }
}

fn lines_of(source: &str, jsonl: bool) -> Lines {
    let mut out = Lines::default();
    let mut path = Vec::new();
    if jsonl {
        for (i, line) in source.lines().enumerate() {
            if let Ok(v) = serde_json::from_str::<Value>(line) {
                walk_value(&v, i as u32 + 1, &mut path, 0, &mut out);
            }
        }
        return out;
    }
    let mut p = Parser::new();
    if p.set_language(&tree_sitter_json::LANGUAGE.into()).is_err() {
        return out;
    }
    if let Some(tree) = p.parse(source, None) {
        walk_tree(tree.root_node(), source, &mut path, 0, &mut out);
    }
    out
}

/// The `type` and `field` tags of one JSON or JSON Lines file (spec §2), with a reference
/// tag on the line of each field that holds a nested type. Empty when the file is not a
/// record file, or inference fails.
pub fn tags(source: &str, stem: &str, jsonl: bool) -> Vec<Tag> {
    let Some(doc) = document(source, jsonl) else {
        return Vec::new();
    };
    if !is_record_value(&doc) {
        return Vec::new();
    }
    let types = infer_value(stem, &doc);
    if types.is_empty() {
        return Vec::new();
    }
    let lines = lines_of(source, jsonl);
    let mut out = Vec::new();
    for t in &types {
        let (start, end) = lines.objects.get(&join(&t.path)).copied().unwrap_or((1, 1));
        out.push(Tag {
            name: t.name.clone(),
            kind: "type".into(),
            is_definition: true,
            line_start: start,
            line_end: end.max(start),
            signature: "inferred".into(),
        });
        let mut fields: Vec<(u32, &Field)> = t
            .fields
            .iter()
            .map(|f| {
                let mut p = t.path.clone();
                p.push(f.name.clone());
                (lines.keys.get(&join(&p)).copied().unwrap_or(start), f)
            })
            .collect();
        fields.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.name.cmp(&b.1.name)));
        for (line, f) in fields {
            out.push(Tag {
                name: format!("{}.{}", t.name, f.name),
                kind: "field".into(),
                is_definition: true,
                line_start: line,
                line_end: line,
                signature: f.signature.clone(),
            });
            if let Some(r) = &f.refers {
                out.push(Tag {
                    name: r.clone(),
                    kind: "reference".into(),
                    is_definition: false,
                    line_start: line,
                    line_end: line,
                    signature: String::new(),
                });
            }
        }
    }
    out
}

// ---- Code that names a record file (spec §3) ----

/// `dir/../x` style joins without touching the file system; `None` when the path climbs
/// above the corpus root.
fn resolve_relative(file: &str, rel: &str) -> Option<String> {
    let mut parts: Vec<&str> = file.split('/').collect();
    parts.pop();
    for seg in rel.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            s => parts.push(s),
        }
    }
    Some(parts.join("/"))
}

fn last_two(path: &str) -> Option<&str> {
    let mut slashes = path.rmatch_indices('/');
    slashes.next()?;
    Some(match slashes.next() {
        Some((i, _)) => &path[i + 1..],
        None => path,
    })
}

/// The type names a string literal in `file` points at: a relative string resolved
/// against the file's folder, or a string that is a record file's path from the root, or
/// ends with `/` and its last two segments, or is those two segments.
fn named_by<'a>(
    file: &str,
    text: &str,
    paths: &'a BTreeMap<String, Vec<String>>,
) -> Vec<&'a String> {
    if text.starts_with("./") || text.starts_with("../") {
        return resolve_relative(file, text)
            .and_then(|p| paths.get(&p))
            .map(|ts| ts.iter().collect())
            .unwrap_or_default();
    }
    let text = text.trim_start_matches('/');
    let mut out = Vec::new();
    for (p, ts) in paths {
        // A root-level record file has only its bare name, which is never enough.
        let hit = (text == p && p.contains('/'))
            || last_two(p).is_some_and(|two| {
                text == two
                    || text
                        .strip_suffix(two)
                        .is_some_and(|rest| rest.ends_with('/'))
            });
        if hit {
            out.extend(ts.iter());
        }
    }
    out
}

/// Where code names a record file in a string literal (an import's source is one).
/// Returns `(type name, 1-based line)`, deduplicated, in order. Comments and identifiers
/// never count, nor does a bare file name.
pub fn path_mentions(
    lang: Language,
    source: &str,
    file: &str,
    paths: &BTreeMap<String, Vec<String>>,
) -> Result<Vec<(String, u32)>> {
    if paths.is_empty() || !source.contains(".json") && !source.contains(".ndjson") {
        return Ok(Vec::new());
    }
    let (language, kind): (tree_sitter::Language, &str) = match lang {
        Language::TypeScript => (
            tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into(),
            "string_fragment",
        ),
        Language::Tsx => (
            tree_sitter_typescript::LANGUAGE_TSX.into(),
            "string_fragment",
        ),
        Language::JavaScript => (tree_sitter_javascript::LANGUAGE.into(), "string_fragment"),
        Language::Rust => (tree_sitter_rust::LANGUAGE.into(), "string_content"),
        _ => return Ok(Vec::new()),
    };
    let mut parser = Parser::new();
    parser
        .set_language(&language)
        .map_err(|e| Error::Tags(format!("{e:?}")))?;
    let tree = parser
        .parse(source, None)
        .ok_or_else(|| Error::Tags("parse returned nothing".into()))?;
    let mut out: Vec<(String, u32)> = Vec::new();
    let mut cursor = tree.walk();
    loop {
        let n = cursor.node();
        if n.kind() == kind {
            let line = line_of_node(n);
            for t in named_by(file, &source[n.byte_range()], paths) {
                if !out.iter().any(|(name, l)| name == t && *l == line) {
                    out.push((t.clone(), line));
                }
            }
        }
        if cursor.goto_first_child() {
            continue;
        }
        while !cursor.goto_next_sibling() {
            if !cursor.goto_parent() {
                return Ok(out);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lang::Tag;
    use serde_json::json;

    fn field<'a>(t: &'a Type, name: &str) -> &'a Field {
        t.fields
            .iter()
            .find(|f| f.name == name)
            .unwrap_or_else(|| panic!("no field {name} in {}", t.name))
    }

    fn named<'a>(ts: &'a [Type], name: &str) -> &'a Type {
        ts.iter()
            .find(|t| t.name == name)
            .unwrap_or_else(|| panic!("no type {name}"))
    }

    #[test]
    fn the_record_rule_accepts_three_shapes_and_nothing_else() {
        assert!(is_record_value(&json!([{"a": 1}, {"a": 2}])));
        assert!(is_record_value(&json!({"users": [{"a": 1}], "total": 1})));
        assert!(!is_record_value(
            &json!({"name": "pkg", "scripts": {"build": "x"}})
        ));
        assert!(!is_record_value(&json!([])));
        assert!(!is_record_value(&json!([1, 2, {"a": 1}])));
        assert!(!is_record_value(&json!({"tags": ["a", "b"]})));
        assert!(!is_record_value(&json!("text")));
    }

    #[test]
    fn json_lines_are_read_as_an_array_of_their_objects() {
        let d = document("{\"a\": 1}\n\n{\"a\": 2}\n", true).unwrap();
        assert_eq!(d, json!([{"a": 1}, {"a": 2}]));
        assert!(document("{\"a\": 1}\n[1]\n", true).is_none());
        assert!(document("{\"a\": 1}\nnot json\n", true).is_none());
        assert!(document("\n\n", true).is_none());
        assert_eq!(document("[1]", false).unwrap(), json!([1]));
        assert!(document("{\"a\": ", false).is_none());
    }

    #[test]
    fn an_array_of_records_gives_one_type_named_after_the_file() {
        let ts = infer(
            "invoices",
            r#"[{"id": 1, "total": 9.5, "paid": true, "due_date": "2026-01-02T03:04:05Z", "note": null, "tags": ["a"]},
                {"id": 2, "total": 3, "paid": false, "due_date": "2026-02-02T03:04:05Z", "note": "late", "tags": [], "ref": "x"}]"#,
        );
        assert_eq!(ts.len(), 1);
        let t = &ts[0];
        assert_eq!(t.name, "Invoice");
        assert!(t.path.is_empty());
        assert_eq!(field(t, "id").signature, "integer");
        assert_eq!(field(t, "total").signature, "number");
        assert_eq!(field(t, "paid").signature, "boolean");
        assert_eq!(field(t, "due_date").signature, "date-time");
        assert_eq!(field(t, "note").signature, "string | null");
        assert_eq!(field(t, "tags").signature, "string[]");
        assert_eq!(field(t, "ref").signature, "string?");
    }

    #[test]
    fn a_nested_object_becomes_a_type_qualified_by_its_parent() {
        let ts = infer(
            "invoices",
            r#"[{"id": 1, "customer": {"name": "a"}, "lines": [{"sku": "x", "qty": 1}]}]"#,
        );
        let names: Vec<&str> = ts.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, vec!["Invoice", "Invoice.Customer", "Invoice.Line"]);
        let inv = named(&ts, "Invoice");
        assert_eq!(field(inv, "customer").signature, "Invoice.Customer");
        assert_eq!(
            field(inv, "customer").refers.as_deref(),
            Some("Invoice.Customer")
        );
        assert_eq!(field(inv, "lines").signature, "Invoice.Line[]");
        assert_eq!(field(inv, "lines").refers.as_deref(), Some("Invoice.Line"));
        assert_eq!(named(&ts, "Invoice.Customer").path, vec!["customer"]);
        assert_eq!(named(&ts, "Invoice.Line").path, vec!["lines"]);
    }

    #[test]
    fn an_object_holding_arrays_gives_one_type_per_array() {
        let ts = infer_value(
            "seed",
            &json!({"plans": [{"code": "a", "price": 1}], "coupons": [{"code": "b"}], "version": 3}),
        );
        let names: Vec<&str> = ts.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, vec!["Coupon", "Plan"]);
        assert_eq!(named(&ts, "Plan").path, vec!["plans"]);
        assert_eq!(named(&ts, "Coupon").path, vec!["coupons"]);
    }

    #[test]
    fn two_arrays_with_the_same_shape_keep_one_type_each() {
        let ts = infer_value(
            "seed",
            &json!({"plans": [{"code": "a", "owner": {"id": 1}}], "coupons": [{"code": "b", "owner": {"id": 2}}]}),
        );
        let names: Vec<&str> = ts.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, vec!["Coupon", "Coupon.Owner", "Plan", "Plan.Owner"]);
        assert_eq!(named(&ts, "Plan.Owner").path, vec!["plans", "owner"]);
    }

    #[test]
    fn mixed_value_kinds_give_a_union_signature() {
        let ts = infer("things", r#"[{"v": 1}, {"v": "one"}]"#);
        assert_eq!(field(&ts[0], "v").signature, "integer | string");
    }

    #[test]
    fn a_record_nested_in_itself_ends() {
        let ts = infer(
            "nodes",
            r#"[{"name": "a", "child": {"name": "b", "child": {"name": "c", "child": null}}}]"#,
        );
        assert!(!ts.is_empty());
        assert!(ts.len() <= 3, "{ts:?}");
    }

    #[test]
    fn malformed_json_and_an_unknown_schema_shape_give_no_types() {
        assert!(infer("bad", r#"[{"id": 1,"#).is_empty());
        assert!(types_of(&json!({"type": "string"})).is_empty());
        assert!(types_of(&json!({"definitions": {}, "$ref": "#/definitions/Missing"})).is_empty());
    }

    #[test]
    fn a_secret_looking_key_never_shows_enum_values() {
        let schema = json!({
            "type": "array", "items": {"$ref": "#/definitions/Row"},
            "definitions": {"Row": {"type": "object", "properties": {
                "role": {"type": "string", "enum": ["admin", "member"]},
                "api_key": {"type": "string", "enum": ["k1", "k2"]},
                "Password": {"type": "string", "enum": ["p"]}
            }, "required": ["role", "api_key", "Password"], "title": "Row"}}
        });
        let ts = types_of(&schema);
        assert_eq!(field(&ts[0], "role").signature, "\"admin\" | \"member\"");
        assert_eq!(field(&ts[0], "api_key").signature, "string");
        assert_eq!(field(&ts[0], "Password").signature, "string");
    }

    #[test]
    fn types_and_fields_are_capped() {
        let mut props = serde_json::Map::new();
        for i in 0..(MAX_FIELDS + 20) {
            props.insert(format!("f{i:04}"), json!({"type": "string"}));
        }
        let schema = json!({
            "type": "array", "items": {"$ref": "#/definitions/Row"},
            "definitions": {"Row": {"type": "object", "properties": props, "title": "Row"}}
        });
        assert_eq!(types_of(&schema)[0].fields.len(), MAX_FIELDS);
    }

    const INVOICES: &str = r#"[
  {
    "id": 1,
    "customer": { "name": "Ada" },
    "total": 9.5
  },
  {
    "id": 2,
    "customer": { "name": "Bo" },
    "total": 3,
    "note": "late"
  }
]
"#;

    fn tag<'a>(ts: &'a [Tag], name: &str) -> &'a Tag {
        ts.iter()
            .find(|t| t.is_definition && t.name == name)
            .unwrap_or_else(|| panic!("no tag {name}"))
    }

    #[test]
    fn tags_sit_on_the_lines_of_the_json() {
        let ts = tags(INVOICES, "invoices", false);
        let t = tag(&ts, "Invoice");
        assert_eq!((t.kind.as_str(), t.line_start, t.line_end), ("type", 2, 6));
        assert_eq!(t.signature, "inferred");
        let f = tag(&ts, "Invoice.id");
        assert_eq!(
            (f.kind.as_str(), f.line_start, f.signature.as_str()),
            ("field", 3, "integer")
        );
        assert_eq!(tag(&ts, "Invoice.customer").line_start, 4);
        assert_eq!(tag(&ts, "Invoice.note").line_start, 11);
        assert_eq!(tag(&ts, "Invoice.note").signature, "string?");
        let nested = tag(&ts, "Invoice.Customer");
        assert_eq!((nested.kind.as_str(), nested.line_start), ("type", 4));
        assert_eq!(tag(&ts, "Invoice.Customer.name").line_start, 4);
    }

    #[test]
    fn a_field_holding_a_type_carries_a_reference_on_its_line() {
        let ts = tags(INVOICES, "invoices", false);
        let r: Vec<(&str, u32)> = ts
            .iter()
            .filter(|t| !t.is_definition)
            .map(|t| (t.name.as_str(), t.line_start))
            .collect();
        assert_eq!(r, vec![("Invoice.Customer", 4)]);
    }

    #[test]
    fn fields_come_in_line_order() {
        let ts = tags(INVOICES, "invoices", false);
        let f: Vec<&str> = ts
            .iter()
            .filter(|t| t.kind == "field" && t.name.matches('.').count() == 1)
            .map(|t| t.name.as_str())
            .collect();
        assert_eq!(
            f,
            vec![
                "Invoice.id",
                "Invoice.customer",
                "Invoice.total",
                "Invoice.note"
            ]
        );
    }

    #[test]
    fn json_lines_put_each_field_on_the_first_line_that_has_it() {
        let src = "{\"kind\": \"sent\", \"at\": \"2026-01-02T03:04:05Z\"}\n\n{\"kind\": \"failed\", \"at\": \"2026-01-03T03:04:05Z\", \"error\": \"x\"}\n";
        let ts = tags(src, "deliveries", true);
        let t = tag(&ts, "Delivery");
        assert_eq!((t.line_start, t.line_end), (1, 1));
        assert_eq!(tag(&ts, "Delivery.kind").line_start, 1);
        assert_eq!(tag(&ts, "Delivery.error").line_start, 3);
    }

    #[test]
    fn an_object_holding_arrays_places_each_type_in_its_array() {
        let src = "{\n  \"version\": 3,\n  \"plans\": [\n    { \"code\": \"a\" }\n  ],\n  \"coupons\": [\n    { \"code\": \"b\" }\n  ]\n}\n";
        let ts = tags(src, "seed", false);
        assert_eq!(tag(&ts, "Plan").line_start, 4);
        assert_eq!(tag(&ts, "Coupon").line_start, 7);
        assert_eq!(tag(&ts, "Coupon.code").line_start, 7);
    }

    #[test]
    fn files_that_are_not_records_give_no_tags() {
        assert!(tags(
            "{\"name\": \"pkg\", \"scripts\": {\"build\": \"x\"}}",
            "package",
            false
        )
        .is_empty());
        assert!(tags("{\"hello\": \"Hej\", \"bye\": \"Hej då\"}", "sv", false).is_empty());
        assert!(tags("[1, 2, {\"a\": 1}]", "list", false).is_empty());
        assert!(tags("[{\"a\": 1},", "bad", false).is_empty());
        assert!(tags("{\"a\": 1}\n[2]\n", "mixed", true).is_empty());
    }

    #[test]
    fn a_key_that_needs_escaping_falls_back_to_the_type_line() {
        let ts = tags("[\n  { \"a\\\"b\": 1 }\n]\n", "rows", false);
        assert_eq!(tag(&ts, "Row").line_start, 2);
        let f = ts.iter().find(|t| t.kind == "field").unwrap();
        assert_eq!(f.line_start, 2);
    }

    fn paths() -> BTreeMap<String, Vec<String>> {
        BTreeMap::from([
            (
                "fixtures/invoices.json".to_string(),
                vec!["Invoice".to_string()],
            ),
            (
                "data/seed.json".to_string(),
                vec!["Coupon".to_string(), "Plan".to_string()],
            ),
            (
                "other/fixtures/invoices.json".to_string(),
                vec!["Invoice".to_string()],
            ),
            ("top.json".to_string(), vec!["Top".to_string()]),
        ])
    }

    fn mentions(file: &str, src: &str) -> Vec<(String, u32)> {
        path_mentions(Language::TypeScript, src, file, &paths()).unwrap()
    }

    #[test]
    fn a_relative_string_is_resolved_against_the_code_files_folder() {
        assert_eq!(
            mentions(
                "src/billing/seed.ts",
                "import seed from \"../../data/seed.json\";\n"
            ),
            vec![("Coupon".to_string(), 1), ("Plan".to_string(), 1)]
        );
        assert_eq!(
            mentions("load.ts", "const a = 1;\nimport t from './top.json';\n"),
            vec![("Top".to_string(), 2)]
        );
        assert!(mentions("src/a.ts", "import t from './top.json';\n").is_empty());
        assert!(mentions("a.ts", "import t from '../../top.json';\n").is_empty());
    }

    #[test]
    fn a_string_ending_in_the_last_two_segments_links_every_file_they_fit() {
        let m = mentions(
            "src/x.ts",
            "export function f() {\n  return read(\"fixtures/invoices.json\");\n}\n",
        );
        assert_eq!(m, vec![("Invoice".to_string(), 2)]);
        let m = mentions("src/x.ts", "const p = `${root}/data/seed.json`;\n");
        assert_eq!(m, vec![("Coupon".to_string(), 1), ("Plan".to_string(), 1)]);
    }

    #[test]
    fn a_bare_file_name_and_a_longer_name_do_not_link() {
        assert!(mentions("src/x.ts", "read(\"invoices.json\");\n").is_empty());
        assert!(mentions("src/x.ts", "read(\"top.json\");\n").is_empty());
        assert!(mentions("src/x.ts", "read(\"myfixtures/invoices.json\");\n").is_empty());
        assert!(mentions("src/x.ts", "read(\"fixtures/invoices.json.bak\");\n").is_empty());
        assert!(mentions(
            "src/x.ts",
            "// fixtures/invoices.json\nconst invoices = 1;\n"
        )
        .is_empty());
    }

    #[test]
    fn rust_strings_link_too_and_other_languages_do_not() {
        let m = path_mentions(
            Language::Rust,
            "fn f() -> &'static str {\n    include_str!(\"../fixtures/invoices.json\")\n}\n",
            "src/lib.rs",
            &paths(),
        )
        .unwrap();
        assert_eq!(m, vec![("Invoice".to_string(), 2)]);
        assert!(path_mentions(
            Language::Markdown,
            "fixtures/invoices.json",
            "a.md",
            &paths()
        )
        .unwrap()
        .is_empty());
        assert!(path_mentions(
            Language::TypeScript,
            "read(\"fixtures/invoices.json\")",
            "a.ts",
            &BTreeMap::new()
        )
        .unwrap()
        .is_empty());
    }

    fn people(n: usize) -> String {
        let rows: Vec<String> = (0..n)
            .map(|i| {
                format!(
                    "{{\"id\": {i}, \"status\": \"{}\", \"api_key\": \"{}\", \"tags\": [\"{}\"]}}",
                    if i % 2 == 0 { "active" } else { "paused" },
                    if i % 2 == 0 { "k1" } else { "k2" },
                    if i % 3 == 0 { "red" } else { "blue" },
                )
            })
            .collect();
        format!("[{}]", rows.join(","))
    }

    #[test]
    fn an_enum_quickertype_detects_is_never_shown_as_object() {
        // Enough repeats for quickertype to call the strings enums, which it emits as a
        // `$ref` to a named string definition.
        let ts = infer("people", &people(24));
        let status = &field(&ts[0], "status").signature;
        assert!(
            status == "\"active\" | \"paused\"" || status == "string",
            "status: {status}"
        );
        let tags = &field(&ts[0], "tags").signature;
        assert!(
            tags == "(\"blue\" | \"red\")[]" || tags == "string[]",
            "tags: {tags}"
        );
        assert_eq!(ts.len(), 1, "an enum is not a type: {ts:?}");
    }

    #[test]
    fn a_detected_enum_under_a_secret_looking_key_shows_no_values() {
        let ts = infer("people", &people(24));
        assert_eq!(field(&ts[0], "api_key").signature, "string");
        for t in &ts {
            for f in &t.fields {
                assert!(!f.signature.contains("k1"), "a key's value reached {f:?}");
            }
        }
    }

    #[test]
    fn placing_lines_in_a_file_at_the_size_limit_is_quick() {
        let mut src = String::from("[\n");
        let mut i = 0;
        while src.len() < 250_000 {
            src.push_str(&format!(
                "  {{\n    \"id\": {i},\n    \"name\": \"n{i}\"\n  }},\n"
            ));
            i += 1;
        }
        src.push_str("  {\n    \"id\": 0,\n    \"name\": \"z\"\n  }\n]\n");
        let t = std::time::Instant::now();
        let tags = tags(&src, "rows", false);
        let took = t.elapsed();
        assert_eq!(tags.iter().filter(|t| t.kind == "type").count(), 1);
        let name = tags.iter().find(|t| t.name == "Row.name").unwrap();
        assert_eq!(name.line_start, 4);
        // Quadratic line counting took seconds here even in a release build.
        assert!(took.as_millis() < 1500, "took {took:?}");
    }
}
