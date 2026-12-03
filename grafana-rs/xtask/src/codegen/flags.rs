use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use anyhow::{Context, bail};
use heck::ToUpperCamelCase;
use quote::{format_ident, quote};
use serde::Deserialize;

use super::GeneratedFile;

const INPUT: &str = "pkg/services/featuremgmt/toggles_gen.json";
const OUTPUT: &str = "crates/platform/grafana-config/src/feature_flags.rs";

#[derive(Deserialize)]
struct Toggles {
    items: Vec<Toggle>,
}

#[derive(Deserialize)]
struct Toggle {
    metadata: Metadata,
    spec: Spec,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Metadata {
    name: String,
    deletion_timestamp: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Spec {
    description: String,
    stage: Stage,
    codeowner: String,
    expression: String,
    #[serde(default)]
    frontend: bool,
    #[serde(default)]
    requires_restart: bool,
    #[serde(default)]
    requires_dev_mode: bool,
    #[serde(default)]
    hide_from_docs: bool,
}

#[derive(Deserialize)]
enum Stage {
    #[serde(rename = "experimental")]
    Experimental,
    #[serde(rename = "privatePreview")]
    PrivatePreview,
    #[serde(rename = "preview")]
    Preview,
    #[serde(rename = "GA")]
    Ga,
    #[serde(rename = "deprecated")]
    Deprecated,
}

pub fn generate(repo: &Path) -> anyhow::Result<GeneratedFile> {
    let raw = fs::read_to_string(repo.join(INPUT)).with_context(|| format!("reading {INPUT}"))?;
    let toggles: Toggles =
        serde_json::from_str(&raw).with_context(|| format!("parsing {INPUT}"))?;

    let mut flags = BTreeMap::new();
    for toggle in toggles.items {
        if toggle.metadata.deletion_timestamp.is_none() {
            flags.insert(toggle.metadata.name.clone(), toggle);
        }
    }
    let mut variants = BTreeMap::new();
    for name in flags.keys() {
        if let Some(other) = variants.insert(name.to_upper_camel_case(), name) {
            bail!("feature flags {other} and {name} map to the same variant name");
        }
    }

    let variant = |name: &str| format_ident!("{}", name.to_upper_camel_case());
    let declarations = flags.values().map(|toggle| {
        let variant = variant(&toggle.metadata.name);
        let doc = format!(" {}", toggle.spec.description);
        quote!(#[doc = #doc] #variant,)
    });
    let all = flags.keys().map(|name| variant(name));
    let specs = flags.values().map(|toggle| {
        let variant = variant(&toggle.metadata.name);
        let name = &toggle.metadata.name;
        let Spec {
            description,
            codeowner,
            expression,
            frontend,
            requires_restart,
            requires_dev_mode,
            hide_from_docs,
            ..
        } = &toggle.spec;
        let stage = match toggle.spec.stage {
            Stage::Experimental => quote!(Experimental),
            Stage::PrivatePreview => quote!(PrivatePreview),
            Stage::Preview => quote!(Preview),
            Stage::Ga => quote!(Ga),
            Stage::Deprecated => quote!(Deprecated),
        };
        quote! {
            FeatureFlag::#variant => &FlagSpec {
                name: #name,
                description: #description,
                stage: FlagStage::#stage,
                codeowner: #codeowner,
                expression: #expression,
                frontend_only: #frontend,
                requires_restart: #requires_restart,
                requires_dev_mode: #requires_dev_mode,
                hide_from_docs: #hide_from_docs,
            },
        }
    });
    let parse = flags.keys().map(|name| {
        let variant = variant(name);
        quote!(#name => Ok(FeatureFlag::#variant),)
    });

    let code = super::format(quote! {
        use std::fmt;
        use std::str::FromStr;

        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
        pub enum FeatureFlag { #(#declarations)* }

        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
        pub enum FlagStage { Experimental, PrivatePreview, Preview, Ga, Deprecated }

        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        pub struct FlagSpec {
            pub name: &'static str,
            pub description: &'static str,
            pub stage: FlagStage,
            pub codeowner: &'static str,
            /// The default value expression, unevaluated.
            pub expression: &'static str,
            pub frontend_only: bool,
            pub requires_restart: bool,
            pub requires_dev_mode: bool,
            pub hide_from_docs: bool,
        }

        impl FeatureFlag {
            pub const ALL: &'static [FeatureFlag] = &[#(FeatureFlag::#all),*];

            pub fn name(self) -> &'static str {
                self.spec().name
            }

            pub fn spec(self) -> &'static FlagSpec {
                match self { #(#specs)* }
            }
        }

        #[derive(Debug, Clone, PartialEq, Eq)]
        pub struct UnknownFeatureFlag(pub String);

        impl fmt::Display for UnknownFeatureFlag {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                write!(f, "unknown feature flag {:?}", self.0)
            }
        }

        impl std::error::Error for UnknownFeatureFlag {}

        impl FromStr for FeatureFlag {
            type Err = UnknownFeatureFlag;

            fn from_str(s: &str) -> Result<Self, Self::Err> {
                match s {
                    #(#parse)*
                    _ => Err(UnknownFeatureFlag(s.to_string())),
                }
            }
        }
    })?;
    Ok(GeneratedFile::new(OUTPUT, &[INPUT.to_string()], &code))
}
