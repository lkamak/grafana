use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;

use anyhow::{Context, bail};
use heck::{ToSnakeCase, ToUpperCamelCase};
use proc_macro2::TokenStream;
use quote::{format_ident, quote};
use serde::Deserialize;

use super::GeneratedFile;

const INPUT: &str = "public/openapi3.json";
const OUTPUT: &str = "crates/interop/grafana-openapi/src/gen.rs";
const REF_PREFIX: &str = "#/components/schemas/";
const IMPORTED_NAMES: &[&str] = &["BTreeMap", "Deserialize", "Serialize"];

#[derive(Deserialize)]
struct Spec {
    components: Components,
}

#[derive(Deserialize)]
struct Components {
    schemas: BTreeMap<String, Schema>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Schema {
    #[serde(rename = "type")]
    kind: Option<String>,
    format: Option<String>,
    #[serde(rename = "$ref")]
    reference: Option<String>,
    properties: Option<BTreeMap<String, Schema>>,
    required: Vec<String>,
    items: Option<Box<Schema>>,
    #[serde(rename = "additionalProperties")]
    additional_properties: Option<AdditionalProperties>,
    #[serde(rename = "enum")]
    values: Option<Vec<serde_json::Value>>,
    #[serde(rename = "allOf")]
    all_of: Vec<Schema>,
    #[serde(rename = "oneOf")]
    one_of: Option<serde_json::Value>,
    #[serde(rename = "anyOf")]
    any_of: Option<serde_json::Value>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum AdditionalProperties {
    Allowed(bool),
    Schema(Box<Schema>),
}

enum Ty {
    String,
    Bool,
    Int(&'static str),
    F64,
    Value,
    /// A schema from `components.schemas` or a generated enum.
    Named(String),
    Vec(Box<Ty>),
    Map(Box<Ty>),
}

struct Field {
    json: String,
    ident: String,
    ty: Ty,
    required: bool,
    boxed: bool,
}

enum Item {
    Struct {
        fields: Vec<Field>,
        additional: Option<Ty>,
    },
    /// `(variant ident, JSON value)` pairs.
    Enum(Vec<(String, String)>),
    Alias(Ty),
}

pub fn generate(repo: &Path) -> anyhow::Result<GeneratedFile> {
    let raw = fs::read_to_string(repo.join(INPUT)).with_context(|| format!("reading {INPUT}"))?;
    let code = render_spec(&raw).with_context(|| format!("generating types from {INPUT}"))?;
    Ok(GeneratedFile::new(OUTPUT, &[INPUT.to_string()], &code))
}

fn render_spec(raw: &str) -> anyhow::Result<String> {
    let spec: Spec = serde_json::from_str(raw)?;
    let mut items = BTreeMap::new();
    for (name, schema) in &spec.components.schemas {
        if IMPORTED_NAMES.contains(&name.as_str()) || syn::parse_str::<syn::Ident>(name).is_err() {
            bail!("schema name {name} is not usable as a Rust type name in {OUTPUT}");
        }
        let mut enums = Vec::new();
        let item = item(name, schema, &mut enums)?;
        for (name, item) in enums.into_iter().chain([(name.clone(), item)]) {
            if items.insert(name.clone(), item).is_some() {
                bail!("two generated types are named {name}");
            }
        }
    }
    box_recursive_fields(&mut items);

    let rendered = items.iter().map(|(name, item)| render(name, item));
    super::format(quote! {
        use std::collections::BTreeMap;
        use serde::{Deserialize, Serialize};
        #(#rendered)*
    })
}

fn item(name: &str, schema: &Schema, enums: &mut Vec<(String, Item)>) -> anyhow::Result<Item> {
    if let Some(variants) = string_enum(schema) {
        return Ok(Item::Enum(variants));
    }
    let parts: Vec<&Schema> = if schema.all_of.is_empty() {
        vec![schema]
    } else {
        schema.all_of.iter().collect()
    };
    let is_object = parts
        .iter()
        .all(|p| p.reference.is_none() && p.properties.is_some());
    if !is_object || schema.one_of.is_some() || schema.any_of.is_some() {
        return Ok(Item::Alias(ty(schema, name, enums)?));
    }

    let mut fields = Vec::new();
    let mut additional = None;
    for part in parts {
        for (json, property) in part.properties.iter().flatten() {
            let hint = format!("{}{}", upper_first(name), json.to_upper_camel_case());
            fields.push(Field {
                json: json.clone(),
                ident: field_ident(json)?,
                ty: ty(property, &hint, enums)?,
                required: part.required.contains(json),
                boxed: false,
            });
        }
        additional = match &part.additional_properties {
            Some(AdditionalProperties::Schema(value)) => Some(ty(value, name, enums)?),
            Some(AdditionalProperties::Allowed(true)) => Some(Ty::Value),
            _ => additional,
        };
    }
    let mut idents = BTreeSet::new();
    if let Some(field) = fields.iter().find(|f| !idents.insert(&f.ident)) {
        bail!("{name} has two fields named {}", field.ident);
    }
    Ok(Item::Struct { fields, additional })
}

/// `hint` names the enum generated when `schema` is an inline string enum.
fn ty(schema: &Schema, hint: &str, enums: &mut Vec<(String, Item)>) -> anyhow::Result<Ty> {
    if let Some(reference) = &schema.reference {
        let name = reference
            .strip_prefix(REF_PREFIX)
            .with_context(|| format!("unsupported $ref {reference}"))?;
        return Ok(Ty::Named(name.to_string()));
    }
    if schema.one_of.is_some() || schema.any_of.is_some() || !schema.all_of.is_empty() {
        return Ok(Ty::Value);
    }
    Ok(match schema.kind.as_deref() {
        Some("string") => match string_enum(schema) {
            Some(variants) => {
                enums.push((hint.to_string(), Item::Enum(variants)));
                Ty::Named(hint.to_string())
            }
            None => Ty::String,
        },
        Some("integer") => Ty::Int(match schema.format.as_deref() {
            Some("int32") => "i32",
            Some("uint8") => "u8",
            Some("uint16") => "u16",
            Some("uint32") => "u32",
            Some("uint64") => "u64",
            _ => "i64",
        }),
        Some("number") => Ty::F64,
        Some("boolean") => Ty::Bool,
        Some("array") => Ty::Vec(Box::new(match &schema.items {
            Some(items) => ty(items, hint, enums)?,
            None => Ty::Value,
        })),
        Some("object") if schema.properties.is_none() => match &schema.additional_properties {
            Some(AdditionalProperties::Schema(value)) => Ty::Map(Box::new(ty(value, hint, enums)?)),
            Some(AdditionalProperties::Allowed(true)) => Ty::Map(Box::new(Ty::Value)),
            _ => Ty::Value,
        },
        _ => Ty::Value,
    })
}

/// `None` unless every value is a string that maps to a distinct variant identifier.
fn string_enum(schema: &Schema) -> Option<Vec<(String, String)>> {
    if schema.kind.as_deref() != Some("string") {
        return None;
    }
    let mut seen = BTreeSet::new();
    schema
        .values
        .as_ref()?
        .iter()
        .map(|value| {
            let value = value.as_str()?;
            let ident = value.to_upper_camel_case();
            let valid = ident.starts_with(|c: char| c.is_ascii_alphabetic())
                && syn::parse_str::<syn::Ident>(&ident).is_ok()
                && seen.insert(ident.clone());
            valid.then(|| (ident, value.to_string()))
        })
        .collect()
}

fn field_ident(json: &str) -> anyhow::Result<String> {
    let ident = json.to_snake_case();
    if syn::parse_str::<syn::Ident>(&ident).is_ok() {
        Ok(ident)
    } else if syn::parse_str::<syn::Ident>(&format!("r#{ident}")).is_ok() {
        Ok(format!("r#{ident}"))
    } else if syn::parse_str::<syn::Ident>(&format!("{ident}_")).is_ok() {
        Ok(format!("{ident}_"))
    } else {
        bail!("cannot map property {json} to a Rust field name")
    }
}

fn upper_first(name: &str) -> String {
    let mut chars = name.chars();
    chars
        .next()
        .map(|c| c.to_ascii_uppercase().to_string() + chars.as_str())
        .unwrap_or_default()
}

/// Boxes struct fields that reach their own struct through fields stored inline
/// (not behind a `Vec` or map), which would otherwise give the type infinite size.
fn box_recursive_fields(items: &mut BTreeMap<String, Item>) {
    let inline: BTreeMap<String, Vec<String>> = items
        .iter()
        .map(|(name, item)| {
            let targets = match item {
                Item::Struct { fields, .. } => fields
                    .iter()
                    .filter_map(|f| named(&f.ty))
                    .map(str::to_string)
                    .collect(),
                Item::Alias(ty) => named(ty).map(str::to_string).into_iter().collect(),
                Item::Enum(_) => Vec::new(),
            };
            (name.clone(), targets)
        })
        .collect();
    for (name, item) in items.iter_mut() {
        if let Item::Struct { fields, .. } = item {
            for field in fields {
                field.boxed = named(&field.ty).is_some_and(|t| reaches(&inline, t, name));
            }
        }
    }
}

fn named(ty: &Ty) -> Option<&str> {
    match ty {
        Ty::Named(name) => Some(name),
        _ => None,
    }
}

fn reaches(inline: &BTreeMap<String, Vec<String>>, from: &str, target: &str) -> bool {
    let mut stack = vec![from];
    let mut seen = BTreeSet::new();
    while let Some(name) = stack.pop() {
        if name == target {
            return true;
        }
        if seen.insert(name) {
            stack.extend(inline.get(name).into_iter().flatten().map(String::as_str));
        }
    }
    false
}

fn render(name: &str, item: &Item) -> TokenStream {
    let ident = format_ident!("{name}");
    match item {
        Item::Alias(ty) => {
            let ty = render_ty(ty);
            quote!(pub type #ident = #ty;)
        }
        Item::Enum(variants) => {
            let variants = variants.iter().map(|(variant, value)| {
                let rename = (variant != value).then(|| quote!(#[serde(rename = #value)]));
                let variant = format_ident!("{variant}");
                quote!(#rename #variant,)
            });
            quote! {
                #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
                pub enum #ident { #(#variants)* }
            }
        }
        Item::Struct { fields, additional } => {
            let default = fields.iter().all(|f| !f.required || has_default(&f.ty));
            let derive_default = default.then(|| quote!(Default,));
            let fields = fields.iter().map(render_field);
            let additional = additional.as_ref().map(|ty| {
                let ty = render_ty(ty);
                quote!(#[serde(flatten)] pub additional_properties: BTreeMap<String, #ty>,)
            });
            quote! {
                #[derive(Debug, Clone, PartialEq, #derive_default Serialize, Deserialize)]
                pub struct #ident { #(#fields)* #additional }
            }
        }
    }
}

fn render_field(field: &Field) -> TokenStream {
    let ident: syn::Ident = syn::parse_str(&field.ident).expect("field idents are validated");
    let mut serde = Vec::new();
    if field.ident.trim_start_matches("r#") != field.json {
        let json = &field.json;
        serde.push(quote!(rename = #json));
    }
    let mut ty = render_ty(&field.ty);
    if field.boxed {
        ty = quote!(Box<#ty>);
    }
    if !field.required {
        serde.push(quote!(default, skip_serializing_if = "Option::is_none"));
        ty = quote!(Option<#ty>);
    }
    let serde = (!serde.is_empty()).then(|| quote!(#[serde(#(#serde),*)]));
    quote!(#serde pub #ident: #ty,)
}

fn render_ty(ty: &Ty) -> TokenStream {
    match ty {
        Ty::String => quote!(String),
        Ty::Bool => quote!(bool),
        Ty::Int(int) => {
            let int = format_ident!("{int}");
            quote!(#int)
        }
        Ty::F64 => quote!(f64),
        Ty::Value => quote!(serde_json::Value),
        Ty::Named(name) => {
            let name = format_ident!("{name}");
            quote!(#name)
        }
        Ty::Vec(inner) => {
            let inner = render_ty(inner);
            quote!(Vec<#inner>)
        }
        Ty::Map(inner) => {
            let inner = render_ty(inner);
            quote!(BTreeMap<String, #inner>)
        }
    }
}

/// Conservative: named types might be enums, which have no default.
fn has_default(ty: &Ty) -> bool {
    !matches!(ty, Ty::Named(_))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn render(schemas: &str) -> String {
        let code = render_spec(&format!(r#"{{"components":{{"schemas":{schemas}}}}}"#)).unwrap();
        code.split_whitespace().collect::<Vec<_>>().join(" ")
    }

    #[test]
    fn boxes_fields_that_recurse_inline_but_not_through_vec() {
        let code = render(
            r##"{"Node": {"type": "object", "properties": {
                "next": {"$ref": "#/components/schemas/Node"},
                "children": {"type": "array", "items": {"$ref": "#/components/schemas/Node"}}
            }}}"##,
        );
        assert!(code.contains("pub next: Option<Box<Node>>,"), "{code}");
        assert!(code.contains("pub children: Option<Vec<Node>>,"), "{code}");
    }

    #[test]
    fn flattens_additional_properties_next_to_properties() {
        let code = render(
            r#"{"Labels": {"type": "object",
                "properties": {"name": {"type": "string"}},
                "required": ["name"],
                "additionalProperties": {"type": "string"}
            }}"#,
        );
        assert!(
            code.contains(
                "pub name: String, #[serde(flatten)] pub additional_properties: BTreeMap<String, String>,"
            ),
            "{code}"
        );
    }
}
