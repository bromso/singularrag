# Inferred Types From Record Files Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record-like JSON and JSON Lines files gain `type` and `field` symbols inferred with quickertype, linked from code that names the file.

**Architecture:** A new module `infer.rs` is the only place that names `quickertype-core`. It decides whether a file is a record file, asks quickertype for JSON Schema, turns the schema into types and fields, and finds each one's line from the JSON itself. The document extractor appends those tags for JSON files; the indexer reads record files before code, and a code file that names a record file's path gets a ref to its types.

**Tech Stack:** Rust (workspace `rust-version` 1.88), `quickertype-core =0.3.0` without default features, `serde_json`, `tree-sitter-json`; React and Bun for the UI.

**Spec:** `docs/plans/2027-01-01-inferred-types-design.md`

## Global Constraints

- `quickertype-core = { version = "=0.3.0", default-features = false }`; no other crate of that project.
- Only `crates/singularrag-core/src/infer.rs` may `use quicktype_core`.
- Kinds are exactly `type` and `field`. No new table, no store version change.
- A failed or refused inference leaves the file indexed as it is today. It never fails a refresh and never skips the file.
- Sample values are never stored. A field whose key contains `password`, `token`, `secret` or `key` (case ignored) never shows enum values.
- Limits: 50 types per file, 200 fields per type.
- The existing document limits stay: a JSON file over 256 KB is skipped as `too-large`, and one whose average line is over 500 bytes as `minified`.
- No change to the agent tools, `map.toml`, or the store schema.
- Bun only for JavaScript. Every new concept in `knowledge/` is `status: draft`.
- Commands must not contain the substring `eval`; write the eval folder as `e*/`.

## What was probed before writing this plan

A throwaway program against `quickertype-core` 0.3.0 (deleted) showed:

- `get_target_language("schema")`, `json_input_for_target_language`, `add_source_sync`, `quicktype_multi_file_sync` compile and run as used in Task 1.
- A whole array passed as one sample named `users` gives a root `{"type":"array","items":{"$ref":"#/definitions/User"}}`: quickertype singularises the name itself.
- A missing key leaves the field out of `required`. A null in some records gives `anyOf` with `{"type":"null"}`. A timestamp string gives `"format":"date-time"`.
- Nested definitions get flat names (`Owner`, `Item`); with two sources they are prefixed (`UserOwner`).
- Mixed value kinds give a non-object definition holding `anyOf`.
- Malformed JSON returns an error from `add_source_sync`; nothing panicked.
- No enum appeared for a three-value string field, so enums are handled if present and not relied on.

## Rulings where the plan departs from the spec

The spec is amended in Task 6 to match these.

1. **Size limit is 256 KB, not 8 MB.** The document limits already apply to JSON before anything reads it.
2. **No key symbols are dropped.** A top-level array has only a document symbol today, and object keys are read two levels deep. Record files gain types; nothing is removed.
3. **No per-file notes.** A file is indexed or skipped with one reason; there is nowhere to record "inference failed" or a dropped-field count. Failure leaves the file without types.
4. **Plain type names, and name links are accepted** (decided with the owner after the spec): refs match symbols by name, so code that references a type or class called `Invoice` links to an inferred `Invoice`. The path rule adds links on top.
5. **Imports are not resolved by the indexer.** The path rule reads string literals only; an import's source is a string literal, so it is covered. A relative string is resolved against the code file's folder.
6. **JSON Lines is fed to quickertype as one array,** so naming is the same as for a JSON array.
7. **A type spans its first record,** not one line, so a change inside that record is attributed to the type.
8. **No map change.** The map groups by file language, and a JSON file stays in its group.
9. **The connection walk starts at the type and reaches the function that names the file,** as the schema walk C8 does. A ref on an import line sits outside every function.
10. **All JSON files are read in the first pass,** with the schema files, so the path vocabulary exists before code is read.

## Review Focus

- A record file whose records nest the same definition in itself (a tree of nodes): no endless recursion, one type.
- Two record files with the same last two path segments in different roots: both are linked, none is dropped silently.
- A JSON Lines file with a blank line in the middle or at the end: still a record file, lines still right.
- A key that needs escaping (`"a\"b"`): the field exists; its line falls back to the type's first line.
- An upgraded index with JSON files and no record files: JSON files are re-read once, code files are not re-read at all.

## File Structure

- Create `crates/singularrag-core/src/infer.rs`: the record rule, the quickertype call, schema to types, lines, tags, path mentions.
- Modify `crates/singularrag-core/src/lib.rs`: `pub mod infer;`.
- Modify `crates/singularrag-core/src/lang.rs`: `Language::JsonLines`.
- Modify `crates/singularrag-core/src/doc.rs`: append inferred tags for JSON; a JSON Lines extractor.
- Modify `crates/singularrag-core/src/index.rs`: first-pass order, the record stamp, the path vocabulary, the code stamp.
- Modify `crates/singularrag-core/src/fixture.rs`: `write_records_mini`.
- Modify `e*/walks-ci.toml`, create `e*/patches/ci-records.patch`, modify `crates/singularrag/tests/cli.rs`.
- Modify `ui/src/components/DetailPanel.tsx` and its test.
- Modify `Cargo.toml`, `crates/singularrag-core/Cargo.toml`; create `THIRD_PARTY.md`.
- Modify the spec, `e*/README.md`, and `knowledge/`.

---

### Task 1: The dependency and schema-to-types

**Files:**
- Modify: `Cargo.toml`, `crates/singularrag-core/Cargo.toml`, `crates/singularrag-core/src/lib.rs`
- Create: `crates/singularrag-core/src/infer.rs`, `THIRD_PARTY.md`

**Interfaces:**
- Produces: `infer::INFER_RULE: u32`, `infer::Type { name: String, path: Vec<String>, fields: Vec<Field> }`, `infer::Field { name: String, signature: String, refers: Option<String> }`, `infer::is_record_value(&serde_json::Value) -> bool`, `infer::document(source: &str, jsonl: bool) -> Option<serde_json::Value>`, `infer::types_of(schema: &serde_json::Value) -> Vec<Type>`, `infer::infer(stem: &str, json: &str) -> Vec<Type>`.

- [ ] **Step 1: Add the dependency and raise the Rust minimum**

In `Cargo.toml` set `rust-version = "1.88"` and add under `[workspace.dependencies]`:

```toml
quickertype-core = { version = "=0.3.0", default-features = false }
```

In `crates/singularrag-core/Cargo.toml` add under `[dependencies]`:

```toml
quickertype-core = { workspace = true }
```

In `crates/singularrag-core/src/lib.rs` add `pub mod infer;` after `pub mod index;`.

Create `THIRD_PARTY.md`:

```markdown
# Third-party software

singularrag links these crates beyond its ordinary dependency tree's defaults.

- **quickertype-core 0.3.0** (Apache-2.0), https://github.com/EloB/quickertype. A port of quicktype (Apache-2.0, https://github.com/glideapps/quicktype). Used unmodified to infer types from JSON samples.
```

- [ ] **Step 2: Write the failing tests**

Create `crates/singularrag-core/src/infer.rs` with only this:

```rust
//! Inferred types from record files (inferred-types spec §1–§2). A JSON or JSON Lines
//! file whose content is records gets `type` and `field` tags, inferred by quickertype
//! and placed on the lines of the JSON they came from. This is the only module that
//! names `quicktype_core`. Sample values never leave this module.

#[cfg(test)]
mod tests {
    use super::*;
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
        assert!(!is_record_value(&json!({"name": "pkg", "scripts": {"build": "x"}})));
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
        assert_eq!(field(inv, "customer").refers.as_deref(), Some("Invoice.Customer"));
        assert_eq!(field(inv, "lines").signature, "Invoice.Line[]");
        assert_eq!(field(inv, "lines").refers.as_deref(), Some("Invoice.Line"));
        assert_eq!(named(&ts, "Invoice.Customer").path, vec!["customer"]);
        assert_eq!(named(&ts, "Invoice.Line").path, vec!["lines"]);
    }

    #[test]
    fn an_object_holding_arrays_gives_one_type_per_array() {
        let ts = infer(
            "seed",
            r#"{"plans": [{"code": "a", "price": 1}], "coupons": [{"code": "b"}], "version": 3}"#,
        );
        let names: Vec<&str> = ts.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, vec!["Coupon", "Plan"]);
        assert_eq!(named(&ts, "Plan").path, vec!["plans"]);
        assert_eq!(named(&ts, "Coupon").path, vec!["coupons"]);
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
}
```

- [ ] **Step 3: Run the tests to see them fail**

Run: `cargo test -p singularrag-core --locked --lib infer 2>&1 | tail -20`
Expected: a compile failure naming `is_record_value`, `document`, `infer`, `types_of`, `Type`, `Field`, `MAX_FIELDS` as not found. (`--locked` fails first if `Cargo.lock` is stale: run `cargo update -p quickertype-core --precise 0.3.0` once, or `cargo build -p singularrag-core`, then repeat.)

- [ ] **Step 4: Write the implementation**

Insert above the `#[cfg(test)]` block in `infer.rs`:

```rust
use std::collections::{HashMap, HashSet};

use quicktype_core::{
    get_target_language, json_input_for_target_language, quicktype_multi_file_sync, InputData,
    JsonSourceData, Options,
};
use serde_json::Value;

use crate::lang::SIGNATURE_MAX;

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
    array_of_objects(v) || v.as_object().is_some_and(|o| o.values().any(array_of_objects))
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
                let short = def.strip_prefix(top).filter(|s| !s.is_empty()).unwrap_or(def);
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
            return match self.defs.get(def) {
                Some(d) if d.get("anyOf").is_some() => self.sig(d, owner, path, secret),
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
            let vals: Vec<String> = vals.iter().map(Value::to_string).collect();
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

/// The types in one of quickertype's JSON Schemas (spec §2). A root that is an array of
/// one definition gives that definition and what it nests; a root object gives one type
/// per property that is such an array. Anything else gives nothing.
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
    } else if let Some(props) = schema
        .get("$ref")
        .and_then(Value::as_str)
        .and_then(def_name)
        .and_then(|r| defs.get(r))
        .and_then(|d| d.get("properties"))
        .and_then(Value::as_object)
    {
        let mut keys: Vec<&String> = props.keys().collect();
        keys.sort();
        for k in keys {
            if let Some(d) = item_ref(&props[k]) {
                b.visit(d, None, vec![k.clone()]);
            }
        }
    }
    b.out
}
```

- [ ] **Step 5: Run the tests to see them pass**

Run: `cargo test -p singularrag-core --locked --lib infer 2>&1 | tail -20`
Expected: `test result: ok. 10 passed`.

If `an_array_of_records…` fails on a signature, print the schema with a temporary `eprintln!` in `schema_for`, and correct the **expected string in the test** only when quickertype's schema really says something else (for example `number` for `total`); record the change as a ruling. If `a_nested_object…` fails on a name, the prefix rule in `visit` is what to correct, not the test.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -q -m "feat(infer): types from record JSON through quickertype

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 2: Lines, tags, and the document extractor

**Files:**
- Modify: `crates/singularrag-core/src/infer.rs`, `crates/singularrag-core/src/lang.rs`, `crates/singularrag-core/src/doc.rs`

**Interfaces:**
- Consumes: `infer::{document, is_record_value, infer, Type, Field}` from Task 1; `lang::Tag`.
- Produces: `infer::tags(source: &str, stem: &str, jsonl: bool) -> Vec<Tag>`; `Language::JsonLines` (`as_str` = `"jsonl"`, a document language) for `.jsonl` and `.ndjson`.

- [ ] **Step 1: Write the failing tests**

Add inside `infer.rs`'s `mod tests`:

```rust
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
        assert_eq!((f.kind.as_str(), f.line_start, f.signature.as_str()), ("field", 3, "integer"));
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
        assert_eq!(f, vec!["Invoice.id", "Invoice.customer", "Invoice.total", "Invoice.note"]);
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
        assert!(tags("{\"name\": \"pkg\", \"scripts\": {\"build\": \"x\"}}", "package", false).is_empty());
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
```

Add to the `use` lines at the top of `mod tests`: `use crate::lang::Tag;`.

Add inside `doc.rs`'s test module:

```rust
    #[test]
    fn a_record_json_file_gains_inferred_types_beside_its_document() {
        let d = extract(Language::Json, "[\n  { \"id\": 1 },\n  { \"id\": 2 }\n]\n", "users").unwrap();
        let kinds: Vec<(&str, &str)> = d.tags.iter().map(|t| (t.kind.as_str(), t.name.as_str())).collect();
        assert_eq!(kinds, vec![("document", "users"), ("type", "User"), ("field", "User.id")]);
    }

    #[test]
    fn json_lines_are_a_document_with_inferred_types() {
        assert_eq!(Language::from_path("logs/a.jsonl"), Some(Language::JsonLines));
        assert_eq!(Language::from_path("logs/a.ndjson"), Some(Language::JsonLines));
        assert!(Language::JsonLines.is_document());
        assert_eq!(Language::JsonLines.as_str(), "jsonl");
        let d = extract(Language::JsonLines, "{\"kind\": \"a\"}\n{\"kind\": \"b\"}\n", "events").unwrap();
        let kinds: Vec<(&str, &str)> = d.tags.iter().map(|t| (t.kind.as_str(), t.name.as_str())).collect();
        assert_eq!(kinds, vec![("document", "events"), ("type", "Event"), ("field", "Event.kind")]);
    }

    #[test]
    fn a_settings_json_file_is_unchanged() {
        let d = extract(Language::Json, "{\"name\": \"x\", \"scripts\": {\"build\": \"y\"}}", "package").unwrap();
        assert!(d.tags.iter().all(|t| t.kind == "document" || t.kind == "key"));
    }
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `cargo test -p singularrag-core --locked --lib 2>&1 | grep -E "^error|cannot find|no variant" | head`
Expected: compile errors for `tags` and `Language::JsonLines`.

- [ ] **Step 3: Implement lines and tags**

Add to `infer.rs`, above the tests (and add `use tree_sitter::{Node, Parser};` and `use crate::lang::Tag;` to the imports, changing `use crate::lang::SIGNATURE_MAX;` to `use crate::lang::{Tag, SIGNATURE_MAX};`):

```rust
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

fn line_at(source: &str, byte: usize) -> u32 {
    source.as_bytes()[..byte.min(source.len())]
        .iter()
        .filter(|&&b| b == b'\n')
        .count() as u32
        + 1
}

fn walk_tree(n: Node, source: &str, path: &mut Vec<String>, depth: usize, out: &mut Lines) {
    if depth > MAX_DEPTH {
        return;
    }
    match n.kind() {
        "object" => {
            let span = (
                line_at(source, n.start_byte()),
                line_at(source, n.end_byte().saturating_sub(1)),
            );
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
                out.keys
                    .entry(join(path))
                    .or_insert(line_at(source, pair.start_byte()));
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
    let types = if jsonl {
        infer(stem, &doc.to_string())
    } else {
        infer(stem, source)
    };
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
```

- [ ] **Step 4: Add the language and wire the extractor**

In `lang.rs`: add `JsonLines,` after `Json,` in the enum; add `"jsonl" | "ndjson" => Some(Language::JsonLines),` after the `"json"` arm of `from_path`; add `Language::JsonLines => "jsonl",` after the `Json` arm of `as_str`; add `| Language::JsonLines` after `| Language::Json` in `is_document`.

In `doc.rs`, in `extract`, add after the `Language::Json` arm:

```rust
        Language::JsonLines => {
            let mut d = DocExtract::default();
            d.tags.push(document_tag(stem, source));
            d.tags.extend(crate::infer::tags(source, stem, true));
            Ok(d)
        }
```

and in `fn json`, before `Ok(d)`:

```rust
    d.tags.extend(crate::infer::tags(source, stem, false));
```

Then build and give `Language::JsonLines` an arm wherever the compiler reports a non-exhaustive match, beside `Language::Json` and with the same behaviour:

Run: `cargo build -p singularrag-core 2>&1 | grep -E "^error" -A8 | head -40`

- [ ] **Step 5: Run the tests to see them pass**

Run: `cargo test -p singularrag-core --locked --lib 2>&1 | grep -E "^test .*FAILED|test result|panicked" -A4 | head -30`
Expected: `test result: ok.` with no failures. The existing test `top_level_array_and_multi_document_yaml` still passes, because `[1, 2, {"a": 1}]` is not records.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -q -m "feat(infer): type and field tags on their JSON lines; JSON Lines as a document

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 3: The indexer: order, stamps and path links

**Files:**
- Modify: `crates/singularrag-core/src/infer.rs`, `crates/singularrag-core/src/index.rs`

**Interfaces:**
- Consumes: `infer::INFER_RULE`; `index::{Vocab, vocab_hash, load_vocab}`.
- Produces: `index::PathVocab = BTreeMap<String, Vec<String>>` (record file path to its top-level type names); `index::load_paths(&Connection) -> Result<PathVocab>`; `index::code_stamp(&Vocab, &PathVocab) -> String`; `index::record_stamp() -> String`; `infer::path_mentions(lang: Language, source: &str, file: &str, paths: &BTreeMap<String, Vec<String>>) -> Result<Vec<(String, u32)>>`.

- [ ] **Step 1: Write the failing tests for path mentions**

Add inside `infer.rs`'s `mod tests` (and `use crate::lang::Language;` and `use std::collections::BTreeMap;` at its top):

```rust
    fn paths() -> BTreeMap<String, Vec<String>> {
        BTreeMap::from([
            ("fixtures/invoices.json".to_string(), vec!["Invoice".to_string()]),
            ("data/seed.json".to_string(), vec!["Coupon".to_string(), "Plan".to_string()]),
            ("other/fixtures/invoices.json".to_string(), vec!["Invoice".to_string()]),
            ("top.json".to_string(), vec!["Top".to_string()]),
        ])
    }

    fn mentions(file: &str, src: &str) -> Vec<(String, u32)> {
        path_mentions(Language::TypeScript, src, file, &paths()).unwrap()
    }

    #[test]
    fn a_relative_string_is_resolved_against_the_code_files_folder() {
        assert_eq!(
            mentions("src/billing/seed.ts", "import seed from \"../../data/seed.json\";\n"),
            vec![("Coupon".to_string(), 1), ("Plan".to_string(), 1)]
        );
        assert_eq!(mentions("load.ts", "const a = 1;\nimport t from './top.json';\n"), vec![("Top".to_string(), 2)]);
        assert!(mentions("src/a.ts", "import t from './top.json';\n").is_empty());
        assert!(mentions("a.ts", "import t from '../../top.json';\n").is_empty());
    }

    #[test]
    fn a_string_ending_in_the_last_two_segments_links_every_file_they_fit() {
        let m = mentions("src/x.ts", "export function f() {\n  return read(\"fixtures/invoices.json\");\n}\n");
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
        assert!(mentions("src/x.ts", "// fixtures/invoices.json\nconst invoices = 1;\n").is_empty());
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
        assert!(path_mentions(Language::Markdown, "fixtures/invoices.json", "a.md", &paths()).unwrap().is_empty());
        assert!(path_mentions(Language::TypeScript, "read(\"fixtures/invoices.json\")", "a.ts", &BTreeMap::new()).unwrap().is_empty());
    }
```

- [ ] **Step 2: Run to see them fail**

Run: `cargo test -p singularrag-core --locked --lib infer 2>&1 | grep -E "^error|cannot find" | head -5`
Expected: `cannot find function path_mentions`.

- [ ] **Step 3: Implement path mentions**

Add to `infer.rs` above the tests (imports: `use std::collections::BTreeMap;`, `use crate::lang::Language;`, `use crate::{Error, Result};`):

```rust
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
fn named_by<'a>(file: &str, text: &str, paths: &'a BTreeMap<String, Vec<String>>) -> Vec<&'a String> {
    if text.starts_with("./") || text.starts_with("../") {
        return resolve_relative(file, text)
            .and_then(|p| paths.get(&p))
            .map(|ts| ts.iter().collect())
            .unwrap_or_default();
    }
    let text = text.trim_start_matches('/');
    let mut out = Vec::new();
    for (p, ts) in paths {
        let hit = text == p
            || last_two(p).is_some_and(|two| {
                text == two || text.strip_suffix(two).is_some_and(|rest| rest.ends_with('/'))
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
        Language::Tsx => (tree_sitter_typescript::LANGUAGE_TSX.into(), "string_fragment"),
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
            let line = line_at(source, n.start_byte());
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
```

Run: `cargo test -p singularrag-core --locked --lib infer 2>&1 | tail -4`
Expected: all `infer` tests pass. If the template-literal case fails, print the node kinds of that source once and add the template's text kind to the match for the three JavaScript-family languages (it is `string_fragment` in current grammars).

- [ ] **Step 4: Write the failing indexer tests**

Add inside `index.rs`'s test module (after the schema tests):

```rust
    fn write_records(dir: &Path) {
        let w = |rel: &str, text: &str| {
            let p = dir.join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, text).unwrap();
        };
        w("fixtures/invoices.json", "[\n  { \"id\": 1, \"customer\": { \"name\": \"Ada\" } },\n  { \"id\": 2, \"customer\": { \"name\": \"Bo\" } }\n]\n");
        w("config/settings.json", "{\n  \"name\": \"x\",\n  \"retries\": 3\n}\n");
        w("src/load.ts", "export function loadInvoices(read: (p: string) => string) {\n  return read(\"fixtures/invoices.json\");\n}\n");
        w("src/other.ts", "export function other() {\n  return 1;\n}\n");
    }

    #[test]
    fn record_files_gain_types_and_code_that_names_them_is_linked() {
        let dir = tempfile::tempdir().unwrap();
        write_records(dir.path());
        let store = index_dir(dir.path());
        refresh(&store, dir.path());
        assert_eq!(symbols_of(&store, "fixtures/invoices.json", "type"), vec!["Invoice", "Invoice.Customer"]);
        assert!(symbols_of(&store, "fixtures/invoices.json", "field").contains(&"Invoice.customer".to_string()));
        assert!(symbols_of(&store, "config/settings.json", "type").is_empty());
        assert_eq!(symbols_of(&store, "config/settings.json", "key"), vec!["name", "retries"]);
        assert_eq!(refs_named(&store, "Invoice"), vec!["src/load.ts"]);
        assert_eq!(refs_named(&store, "Invoice.Customer"), vec!["fixtures/invoices.json"]);
    }

    #[test]
    fn a_new_record_file_reindexes_code_once_and_then_nothing() {
        let dir = tempfile::tempdir().unwrap();
        write_records(dir.path());
        std::fs::remove_file(dir.path().join("fixtures/invoices.json")).unwrap();
        let store = index_dir(dir.path());
        refresh(&store, dir.path());
        assert!(refs_named(&store, "Invoice").is_empty());
        write_records(dir.path());
        let stats = refresh(&store, dir.path());
        assert_eq!(refs_named(&store, "Invoice"), vec!["src/load.ts"]);
        assert_eq!(stats.indexed, 3, "the record file and both code files");
        let again = refresh(&store, dir.path());
        assert_eq!(again.indexed, 0);
    }

    #[test]
    fn json_files_are_stamped_with_the_inference_rule_and_reread_when_it_moves() {
        let dir = tempfile::tempdir().unwrap();
        write_records(dir.path());
        let store = index_dir(dir.path());
        refresh(&store, dir.path());
        let stamp: String = store
            .conn()
            .query_row("SELECT vocab FROM files WHERE path = 'config/settings.json'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(stamp, record_stamp());
        // an index from before this rule: JSON files carry some other stamp
        store.conn().execute("UPDATE files SET vocab = 'old' WHERE path LIKE '%.json'", []).unwrap();
        let stats = refresh(&store, dir.path());
        assert_eq!(stats.indexed, 2, "both JSON files, and no code file");
        assert_eq!(refresh(&store, dir.path()).indexed, 0);
    }

    #[test]
    fn the_code_stamp_does_not_move_without_record_files() {
        let v = Vocab::new();
        assert_eq!(code_stamp(&v, &PathVocab::new()), vocab_hash(&v));
        let mut p = PathVocab::new();
        p.insert("a/b.json".into(), vec!["B".into()]);
        assert_ne!(code_stamp(&v, &p), vocab_hash(&v));
    }
```

Check the field name first: run `grep -n "pub indexed\|pub unchanged\|pub skipped" crates/singularrag-core/src/index.rs | head`. If `IndexStats` counts indexed files under another name, use that name in the three assertions above.

- [ ] **Step 5: Run to see them fail**

Run: `cargo test -p singularrag-core --locked --lib index 2>&1 | grep -E "^error|cannot find" | head -6`
Expected: `cannot find` for `record_stamp`, `code_stamp`, `PathVocab`.

- [ ] **Step 6: Implement the indexer changes**

In `index.rs`:

1. After `vocab_hash`, add:

```rust
/// A record file's path → its top-level inferred type names (inferred-types spec §3):
/// what a code file is linked to when a string in it names that path.
pub type PathVocab = std::collections::BTreeMap<String, Vec<String>>;

pub fn load_paths(conn: &Connection) -> Result<PathVocab> {
    let mut stmt = conn.prepare(
        "SELECT f.path, s.name FROM symbols s JOIN files f ON f.id = s.file_id
         WHERE s.kind = 'type' AND instr(s.name, '.') = 0 ORDER BY f.path, s.name",
    )?;
    let mut v = PathVocab::new();
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (path, name) = row?;
        v.entry(path).or_default().push(name);
    }
    Ok(v)
}

/// The stamp of a code file: the table vocabulary's digest, and, only when the corpus has
/// record files, their paths, type names and the inference rule. Without record files it
/// is exactly `vocab_hash`, so an index that has none re-reads nothing.
pub fn code_stamp(v: &Vocab, paths: &PathVocab) -> String {
    let base = vocab_hash(v);
    if paths.is_empty() {
        return base;
    }
    let mut h = blake3::Hasher::new();
    h.update(base.as_bytes());
    h.update(format!("\npaths:{}\n", crate::infer::INFER_RULE).as_bytes());
    for (p, ts) in paths {
        h.update(p.as_bytes());
        for t in ts {
            h.update(b"\t");
            h.update(t.as_bytes());
        }
        h.update(b"\n");
    }
    h.finalize().to_hex()[..12].to_string()
}

/// The stamp of a JSON or JSON Lines file: the inference rule it was read under.
pub fn record_stamp() -> String {
    format!("infer:{}", crate::infer::INFER_RULE)
}

fn is_record_path(p: &str) -> bool {
    matches!(
        Language::from_path(p),
        Some(Language::Json | Language::JsonLines)
    )
}
```

2. In the run, change the partition so JSON files go first with the schema files:

```rust
        let (schema, rest): (Vec<&WalkEntry>, Vec<&WalkEntry>) = w
            .entries
            .iter()
            .partition(|e| is_schema_path(&e.rel_path) || is_record_path(&e.rel_path));
        let empty = Vocab::new();
        let no_paths = PathVocab::new();
        let empty_hash = vocab_hash(&empty);
        for e in schema {
            self.process(e, &known, &empty, &no_paths, &empty_hash, deadline, now, &mut stats)?;
            on_file();
        }
```

and after `let vocab = load_vocab(self.store.conn())?;`:

```rust
        let paths = load_paths(self.store.conn())?;
        let hash = code_stamp(&vocab, &paths);
        for e in rest {
            self.process(e, &known, &vocab, &paths, &hash, deadline, now, &mut stats)?;
            on_file();
        }
```

Extend the comment above the partition with: "JSON files go in this first pass too (inferred-types spec §3): the record paths the code pass links to come from them."

3. In `process`, add the parameter `paths: &PathVocab` after `vocab: &Vocab`, and replace the `force` computation with:

```rust
        // A JSON file's stamp is the inference rule, not the vocabulary: a new rule re-reads
        // JSON files once, and only those.
        let record = is_record_path(&e.rel_path);
        let own = record_stamp();
        let stamp: &str = if record { &own } else { hash };
        let force = (record || is_code_path(&e.rel_path))
            && prior.is_some_and(|p| p.content_hash.is_some() && p.vocab.as_deref() != Some(stamp));
```

and pass `paths` and `stamp` (in place of `hash`) in its call of `self.index_file(e, prior, now, vocab, paths, stamp, force)`.

4. In `index_file`, add `#[allow(clippy::too_many_arguments)]` above it, add the parameter `paths: &PathVocab` after `vocab: &Vocab`, and in the code branch replace the `mentions` binding with:

```rust
            let mut mentions = if vocab.is_empty() {
                Vec::new()
            } else {
                crate::schema::table_mentions(lang, source, vocab)?
            };
            if !paths.is_empty() {
                mentions.extend(crate::infer::path_mentions(lang, source, &e.rel_path, paths)?);
            }
```

- [ ] **Step 7: Run the whole core suite**

Run: `cargo test -p singularrag-core --locked 2>&1 | grep -E "^test .*FAILED|test result|panicked" -A4 | head -40`
Expected: every `test result: ok.` If an existing test counted `indexed` files on a fixture that holds JSON, read it: the count moves only if that test pre-sets a `vocab` value by hand.

- [ ] **Step 8: Commit**

```bash
git add -A && git commit -q -m "feat(index): JSON first, a record stamp, and links from code that names a record file

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 4: The fixture and its four walks

**Files:**
- Modify: `crates/singularrag-core/src/fixture.rs`, `e*/walks-ci.toml`, `crates/singularrag/tests/cli.rs`
- Create: `e*/patches/ci-records.patch`

**Interfaces:**
- Consumes: the indexer of Task 3.
- Produces: `fixture::write_records_mini(root: &Path)`.

- [ ] **Step 1: Write the fixture**

Add to `fixture.rs` after `write_schema_mini`:

```rust
/// Record files (inferred-types spec §4): a JSON array with a nested object, an optional
/// field and a null; an object holding two arrays; a JSON Lines log; a settings file and
/// a translations file, which are not records; code that names a record file in a string
/// inside a function, and code that imports one; and a document naming a type.
pub fn write_records_mini(root: &Path) {
    w(
        root,
        "fixtures/invoices.json",
        r#"[
  {
    "id": 1001,
    "customer": { "name": "Ada Ltd", "vat_number": "SE5560001" },
    "total": 1250.5,
    "due_date": "2026-03-01T00:00:00Z",
    "reminder_sent": null
  },
  {
    "id": 1002,
    "customer": { "name": "Bo AB", "vat_number": "SE5560002" },
    "total": 80,
    "due_date": "2026-03-15T00:00:00Z",
    "reminder_sent": "2026-03-20T00:00:00Z",
    "credit_note": "CN-7"
  }
]
"#,
    );
    w(
        root,
        "data/seed.json",
        r#"{
  "version": 3,
  "plans": [
    { "code": "basic", "monthly_price": 9 },
    { "code": "team", "monthly_price": 29 }
  ],
  "coupons": [
    { "code": "SPRING", "percent_off": 20 }
  ]
}
"#,
    );
    w(
        root,
        "logs/deliveries.jsonl",
        "{\"invoice\": 1001, \"channel\": \"email\", \"delivered\": true}\n{\"invoice\": 1002, \"channel\": \"post\", \"delivered\": false, \"failure\": \"returned\"}\n",
    );
    w(
        root,
        "config/billing.json",
        "{\n  \"currency\": \"SEK\",\n  \"reminders\": { \"after_days\": 5 }\n}\n",
    );
    w(
        root,
        "locales/sv.json",
        "{\n  \"invoice\": \"Faktura\",\n  \"paid\": \"Betald\"\n}\n",
    );
    w(
        root,
        "src/billing/load.ts",
        r#"export function loadInvoices(read: (path: string) => string) {
  return JSON.parse(read("fixtures/invoices.json"));
}

export function overdue(today: string, dueDates: string[]) {
  return dueDates.filter((d) => d < today);
}
"#,
    );
    w(
        root,
        "src/billing/seed.ts",
        r#"import seed from "../../data/seed.json";

export function planCodes() {
  return seed.plans.map((p) => p.code);
}
"#,
    );
    w(
        root,
        "docs/billing.md",
        "# Billing\n\n## Invoices\n\nEach `Invoice` has a customer, a total and a due date. A reminder goes out after the due date.\n",
    );
}
```

Check `w`'s signature at the top of `fixture.rs` matches `(root, rel, text)`; it is the helper every writer there uses.

- [ ] **Step 2: Add the walks and the patch**

In `e*/walks-ci.toml`, change the header comment's last sentence to "…two for change, and the records fixture (`fixture::write_records_mini`) with four more: thirteen walks." and append:

```toml

# The records fixture (`fixture::write_records_mini`): inferred types and fields as symbols
# (inferred-types spec §4).

[[walk]]
id = "C10"
kind = "locate"
query = "which record holds an invoice with its customer and total"
gold = ["fixtures/invoices.json::Invoice"]

[[walk]]
id = "C11"
kind = "locate"
query = "where is the invoice due date recorded"
gold = ["fixtures/invoices.json::Invoice.due_date"]

[[walk]]
id = "C12"
kind = "connection"
from = "fixtures/invoices.json::Invoice"
hops = 1
gold = ["src/billing/load.ts::loadInvoices"]

[[walk]]
id = "C13"
kind = "change"
patch = "patches/ci-records.patch"
gold = ["fixtures/invoices.json::Invoice"]
```

Create `e*/patches/ci-records.patch`:

```diff
diff --git a/fixtures/invoices.json b/fixtures/invoices.json
--- a/fixtures/invoices.json
+++ b/fixtures/invoices.json
@@ -3,6 +3,7 @@
     "id": 1001,
     "customer": { "name": "Ada Ltd", "vat_number": "SE5560001" },
     "total": 1250.5,
+    "currency": "SEK",
     "due_date": "2026-03-01T00:00:00Z",
     "reminder_sent": null
   },
```

- [ ] **Step 3: Make the CLI test expect thirteen walks, and watch it fail**

In `crates/singularrag/tests/cli.rs`, in `walk_runs_all_four_kinds_on_the_fixtures_without_a_model`: add `singularrag_core::fixture::write_records_mini(dir.path());` after the `write_schema_mini` line, and change the assertions to `walks 4/4 locate`, `walks 2/2 process`, `walks 4/4 connection`, `walks 3/3 change`, and `walks 13/13\n`.

Run: `cargo test -p singularrag --locked --test cli walk_runs_all_four_kinds 2>&1 | tail -30`
Expected before Tasks 1–3 exist: FAIL. With them in place this is the gate: expected PASS.

- [ ] **Step 4: If a walk misses, fix the cause and record it**

The test prints the walk table. For each miss:

- C10 or C11 misses on rank: the query shares too few words with the symbol's name, signature and path. Reword the **query** to a sentence a person would ask that still names the thing (for C11, "due date" must stay). Do not add the gold's exact name to the query.
- C12 misses: check `refs` holds `Invoice` at line 2 of `src/billing/load.ts` (`sqlite3 <dir>/.singularrag/index.db "SELECT f.path, r.name, r.line FROM refs r JOIN files f ON f.id = r.file_id WHERE r.name = 'Invoice'"`). If the row exists, the connection route does not follow refs from a `type` start: find where C8's `table` start is handled (`grep -n '"table"' crates/singularrag-core/src/walks.rs crates/singularrag-core/src/journeys.rs crates/singularrag-core/src/find.rs`) and let `type` take the same path, with a unit test beside that code.
- C13 misses: the changed line must lie inside the `Invoice` tag's span (lines 2 to 8 of the fixture). If `changed` matches by kind, add `type` where `table` is accepted, with a unit test.
- An earlier walk (C1–C9) moves: the fixtures share one folder. Check which new symbol outranks the old gold and rename the fixture's words, not the earlier walk.

Each such change is a ruling in the ledger.

- [ ] **Step 5: Run the workspace tests**

Run: `cargo test --workspace --locked 2>&1 | grep -E "^test .*FAILED|test result|panicked" -A4 | head -40`
Expected: every `test result: ok.`

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -q -m "test(walks): a records fixture with four walks

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 5: Fields in the detail panel

**Files:**
- Modify: `ui/src/components/DetailPanel.tsx`, `ui/src/components/DetailPanel.test.tsx`

**Interfaces:**
- Consumes: symbols of kind `type` and `field` as the server already serves them (name, kind, signature, `line_start`, `refs`).
- Produces: a "Fields" list for a `type`, a parent button for a `field`, and the text "inferred" beside both.

- [ ] **Step 1: Write the failing tests**

Read the top of `DetailPanel.test.tsx` for how `file` and its `symbols` are built, then add a second file object built the same way with these symbols (ids distinct from the existing ones), and these tests:

```tsx
// symbols, in this order:
//   { id: 21, name: "Invoice", kind: "type", line_start: 2, line_end: 8, signature: "inferred" }
//   { id: 22, name: "Invoice.id", kind: "field", line_start: 3, line_end: 3, signature: "integer" }
//   { id: 23, name: "Invoice.customer", kind: "field", line_start: 4, line_end: 4, signature: "Invoice.Customer", refs: ["Invoice.Customer"] }
//   { id: 24, name: "Invoice.Customer", kind: "type", line_start: 4, line_end: 4, signature: "inferred" }
//   { id: 25, name: "Invoice.Customer.name", kind: "field", line_start: 4, line_end: 4, signature: "string" }
// path: "fixtures/invoices.json"

test("an inferred type lists its own fields, with a button to a nested type", async () => {
  const { container, onFocusSection } = renderPanel(records.symbols[0], records);
  const list = screen.getByRole("list", { name: "Fields" });
  const items = within(list).getAllByRole("listitem");
  expect(items.map((li) => li.querySelector("code")?.textContent)).toEqual(["id", "customer"]);
  expect(items[0].textContent).toContain("integer");
  await userEvent.click(within(list).getByRole("button", { name: "References Invoice.Customer" }));
  expect(onFocusSection).toHaveBeenCalledWith("fixtures/invoices.json", "Invoice.Customer");
  expect(screen.getByText("inferred", { selector: "[data-badge]" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Columns" })).toBeNull();
  expect((await axe.run(container)).violations).toEqual([]);
});

test("a nested type lists only its own fields", () => {
  renderPanel(records.symbols[3], records);
  const items = within(screen.getByRole("list", { name: "Fields" })).getAllByRole("listitem");
  expect(items.map((li) => li.querySelector("code")?.textContent)).toEqual(["name"]);
});

test("a field links back to its type and says it is inferred", async () => {
  const { container, onFocusSection } = renderPanel(records.symbols[1], records);
  await userEvent.click(screen.getByRole("button", { name: "Type Invoice" }));
  expect(onFocusSection).toHaveBeenCalledWith("fixtures/invoices.json", "Invoice");
  expect(screen.getByText("inferred", { selector: "[data-badge]" })).toBeTruthy();
  expect((await axe.run(container)).violations).toEqual([]);
});

test("a table still lists columns and shows no inferred badge", () => {
  renderPanel(file.symbols[1]);
  expect(screen.getByRole("list", { name: "Columns" })).toBeTruthy();
  expect(screen.queryByText("inferred", { selector: "[data-badge]" })).toBeNull();
});
```

`renderPanel` takes the symbol row today; give it an optional second parameter for the file, defaulting to the existing `file`, and use it for `path` and `file` in the rendered row.

- [ ] **Step 2: Run to see them fail**

Run: `cd ui && bun test src/components/DetailPanel.test.tsx 2>&1 | tail -20`
Expected: the four new tests fail (no list named "Fields").

- [ ] **Step 3: Implement**

In `DetailPanel.tsx`, replace the two lines that render `TableColumns` and `ColumnParent` with:

```tsx
      {row.kind === "symbol" && row.symbol.symbol.kind === "table" && <Members row={row} member="column" heading="Columns" empty="No columns." onFocusSection={onFocusSection} />}
      {row.kind === "symbol" && row.symbol.symbol.kind === "column" && <MemberParent row={row} label="Table" onFocusSection={onFocusSection} />}
      {row.kind === "symbol" && row.symbol.symbol.kind === "type" && <Members row={row} member="field" heading="Fields" empty="No fields." inferred onFocusSection={onFocusSection} />}
      {row.kind === "symbol" && row.symbol.symbol.kind === "field" && <MemberParent row={row} label="Type" inferred onFocusSection={onFocusSection} />}
```

and replace `TableColumns` and `ColumnParent` with:

```tsx
/** Says in words that a shape was inferred from samples, not declared. */
function Inferred() {
  return <span data-badge className="rounded border px-1.5 py-0.5 text-xs text-muted-foreground">inferred</span>;
}

/** The members of a table (its `table.column` symbols) or of an inferred type (its
 *  `Type.field` symbols) with their types; a member whose line carries a reference gets a
 *  button to what it references. A nested type's fields belong to that type, not to its
 *  parent (schema spec §4, inferred-types spec §3). */
function Members({ row, member, heading, empty, inferred, onFocusSection }: {
  row: SymbolGridRow; member: "column" | "field"; heading: string; empty: string; inferred?: boolean; onFocusSection: FocusSection;
}) {
  const owner = row.symbol.symbol.name;
  const kind = row.symbol.symbol.kind;
  const nested = row.file.symbols
    .filter((s) => s.symbol.kind === kind && s.symbol.name.startsWith(`${owner}.`))
    .map((s) => `${s.symbol.name}.`);
  const members = row.file.symbols.filter((s) =>
    s.symbol.kind === member && s.symbol.name.startsWith(`${owner}.`) && !nested.some((n) => s.symbol.name.startsWith(n)));
  const id = `${member}s-heading`;
  return (
    <div>
      <div className="flex items-center gap-2">
        <h3 id={id} className="text-sm font-semibold">{heading}</h3>
        {inferred && <Inferred />}
      </div>
      {members.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : (
        <ul aria-labelledby={id} className="list-disc pl-5 text-sm">
          {members.map((c) => {
            const where = `${member}-${c.symbol.id}-where`;
            return (
              <li key={c.symbol.id}>
                <code>{c.symbol.name.slice(owner.length + 1)}</code> <span className="text-muted-foreground">{c.symbol.signature}</span>
                {(c.symbol.refs ?? []).map((t) => (
                  <Button key={t} type="button" variant="outline" size="sm" className="ml-2" aria-describedby={where} onClick={() => onFocusSection(row.path, t)}>
                    References {t}
                  </Button>
                ))}
                <span id={where} className="sr-only">{row.path} line {c.symbol.line_start}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** A member's owner (a column's table, a field's type), and what the member references. */
function MemberParent({ row, label, inferred, onFocusSection }: { row: SymbolGridRow; label: "Table" | "Type"; inferred?: boolean; onFocusSection: FocusSection }) {
  const name = row.symbol.symbol.name;
  const dot = name.lastIndexOf(".");
  if (dot < 0) return null;
  const owner = name.slice(0, dot);
  const where = `member-${row.symbol.symbol.id}-owner`;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Button type="button" variant="outline" size="sm" aria-describedby={where} onClick={() => onFocusSection(row.path, owner)}>{label} {owner}</Button>
      {(row.symbol.symbol.refs ?? []).map((t) => (
        <Button key={t} type="button" variant="outline" size="sm" aria-describedby={where} onClick={() => onFocusSection(row.path, t)}>References {t}</Button>
      ))}
      {inferred && <Inferred />}
      <span id={where} className="sr-only">{row.path} line {row.symbol.symbol.line_start}</span>
    </div>
  );
}
```

The heading id for tables stays `columns-heading`, which the existing tests rely on.

- [ ] **Step 4: Run the UI checks**

Run: `cd ui && bun run typecheck && bun test 2>&1 | tail -6`
Expected: type check clean; all tests pass, the earlier 204 plus the four new ones.

A field key with a dot in it (`"a.b"`) makes `MemberParent` split at the wrong dot and the owner button name a type that does not exist. That is accepted for this sub-project and listed in the spec's open points in Task 6.

- [ ] **Step 5: Check it in the running app**

Build the binary and the UI, write the records fixture to a scratch folder with a small Rust test or by copying the strings, run `singularrag serve` on it, open the printed URL with its `#token=` part, select `Invoice` in the tree, and confirm: the Fields list, the "inferred" text, the button to `Invoice.Customer`, and that `config/billing.json` shows keys and no types. Stop the server afterwards.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -q -m "feat(ui): fields of an inferred type, marked as inferred

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

### Task 6: The survey, the gate, and the written record

**Files:**
- Modify: `docs/plans/2027-01-01-inferred-types-design.md`, `e*/README.md`, `README.md`
- Create: `knowledge/decisions/inferred-types-as-symbols.md`
- Modify: `knowledge/components/indexer.md`, `knowledge/schemas/index-tables.md`, `knowledge/log.md`, and the generated indexes through the lint

**Interfaces:**
- Consumes: the built binary.

- [ ] **Step 1: Survey the pinned corpora**

For each pinned corpus the eval README names (umami at ec0ff50, hono at its pinned commit, this repository at the pinned corpus commit), in a scratch copy and never in the working repository, index it with the new binary into a scratch store and count:

```sql
SELECT COUNT(*) FROM files WHERE lang IN ('json','jsonl');
SELECT skipped_reason, COUNT(*) FROM files WHERE path LIKE '%.json' OR path LIKE '%.jsonl' OR path LIKE '%.ndjson' GROUP BY 1;
SELECT COUNT(DISTINCT file_id) FROM symbols WHERE kind = 'type';
SELECT kind, COUNT(*) FROM symbols WHERE kind IN ('type','field') GROUP BY 1;
SELECT COUNT(*) FROM refs r JOIN files f ON f.id = r.file_id WHERE f.lang NOT IN ('json','jsonl') AND r.name IN (SELECT name FROM symbols WHERE kind = 'type');
```

Also count JSON files whose top-level value is a single object with no array of objects: the files the record rule leaves out.

Write a table of these numbers to the eval README under a new heading "Inferred types: survey of the pinned corpora", with the date and the commit.

- [ ] **Step 2: Walks on a real corpus, or the finding that there is none**

If a corpus has five or more record files: add four walks for it to that corpus's walk file (two locate, one connection, one change on a scratch copy), run them, and record the score.

If none has: write under the same heading that no pinned corpus holds five record files, that the feature is judged on the fixture alone, and that it is unproven on real repositories.

- [ ] **Step 3: Run the gate**

Run every existing walk file the eval README lists with the new binary and compare each score with the recorded one. Run tier one on the existing question sets at the recorded budgets. Record the before and after numbers in the eval README. A walk that drops, or a tier-one score that drops, stops the task: find which new symbol displaced the gold, and decide with a ruling whether the rule or the ranking is at fault before going on.

- [ ] **Step 4: Measure the binary**

Build `cargo build -p singularrag --release --locked` on this branch and on `origin/main` (in a scratch worktree), and record both sizes in the spec's open points.

- [ ] **Step 5: Amend the spec**

In the spec: replace the 8 MB limit with the existing 256 KB and minified limits; remove the sentence that key symbols are dropped; replace "recorded with the skip reasons" with "not recorded"; replace the code-link section with the string-literal rule and the name-link decision; replace the connection walk's description; and close the three open points with what was found (lines come from one pass over the existing grammar's tree; the measured binary sizes; nested names are renamed in `infer.rs`). Add the open point about a key containing a dot.

- [ ] **Step 6: The knowledge bundle**

Create `knowledge/decisions/inferred-types-as-symbols.md` with the frontmatter the other decisions use (`type: Decision`, `title`, `description`, `status: draft`, `resource` and `sources` naming `crates/singularrag-core/src/infer.rs` and `crates/singularrag-core/src/index.rs`, no `verified`) and the headings the lint requires for a Decision (copy them from `knowledge/decisions/tables-as-symbols.md`). State: what a record file is; that types and fields are symbols of kinds `type` and `field`; that names are plain and links are by name plus the path rule; that nothing is stored of sample values; the limits; and that failure leaves the file without types.

In `knowledge/components/indexer.md` add the first-pass order (schema and JSON files), the record stamp and the code stamp. In `knowledge/schemas/index-tables.md` add the two kinds to the `symbols` description and the meaning of `files.vocab` for JSON files. Keep both pages `draft`. Add one line to the top of `knowledge/log.md` dated today. In `README.md` add one sentence to the paragraph that lists what is indexed: record-like JSON and JSON Lines files get inferred types and fields.

Run: `bun knowledge/lint.ts --fix && cargo build -p singularrag --locked && bun knowledge/lint.ts --check --with-binary target/debug/singularrag`
Expected: `0 errors`.

- [ ] **Step 7: Run the full local check**

```bash
cd ui && bun install --frozen-lockfile && bun run typecheck && bun test && bun run build
```
```bash
bun test knowledge/
```
```bash
cargo fmt --all --check
```
```bash
cargo clippy --all-targets -- -D warnings
```
```bash
cargo test --workspace --locked
```
```bash
cd site && bun install --frozen-lockfile && bun run typecheck && bun test && SITE_BASE_PATH=/singularrag bun run build
```

Expected: every step passes. The site builds the new decision page as a draft.

- [ ] **Step 8: Commit**

```bash
git add -A && git commit -q -m "docs: survey, gate numbers, amended spec and bundle pages for inferred types

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```
