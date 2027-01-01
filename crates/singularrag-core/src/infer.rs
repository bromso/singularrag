//! Inferred types from record files (inferred-types spec §1–§2). A JSON or JSON Lines
//! file whose content is records gets `type` and `field` tags, inferred by quickertype
//! and placed on the lines of the JSON they came from. This is the only module that
//! names `quicktype_core`. Sample values never leave this module.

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
