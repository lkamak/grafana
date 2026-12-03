use std::collections::BTreeMap;
use std::path::Path;

use grafana_config::feature_flags::{FeatureFlag, FlagStage};
use serde_json::Value;

/// Live toggles from Grafana's registry, keyed by name, as `spec` objects.
fn live_toggles() -> BTreeMap<String, Value> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../../pkg/services/featuremgmt/toggles_gen.json");
    let json: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    json["items"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|item| item["metadata"]["deletionTimestamp"].is_null())
        .map(|item| {
            let name = item["metadata"]["name"].as_str().unwrap().to_string();
            (name, item["spec"].clone())
        })
        .collect()
}

fn stage(json: &Value) -> FlagStage {
    match json.as_str().unwrap() {
        "experimental" => FlagStage::Experimental,
        "privatePreview" => FlagStage::PrivatePreview,
        "preview" => FlagStage::Preview,
        "GA" => FlagStage::Ga,
        "deprecated" => FlagStage::Deprecated,
        other => panic!("unknown stage {other}"),
    }
}

#[test]
fn all_has_one_flag_per_live_toggle() {
    assert_eq!(FeatureFlag::ALL.len(), live_toggles().len());
}

#[test]
fn every_live_toggle_name_round_trips() {
    for name in live_toggles().keys() {
        let flag: FeatureFlag = name.parse().unwrap();
        assert_eq!(flag.name(), name);
    }
    assert!("noSuchFlag".parse::<FeatureFlag>().is_err());
}

#[test]
fn known_flags_have_the_stage_and_expression_from_json() {
    let toggles = live_toggles();
    for (flag, name) in [
        (FeatureFlag::DashboardNewLayouts, "dashboardNewLayouts"),
        (FeatureFlag::FoldersAppPlatformApi, "foldersAppPlatformAPI"),
    ] {
        let json = &toggles[name];
        assert_eq!(flag.name(), name);
        assert_eq!(flag.spec().stage, stage(&json["stage"]));
        assert_eq!(flag.spec().expression, json["expression"]);
    }
}

#[test]
fn every_spec_matches_json() {
    for (name, json) in live_toggles() {
        let spec = name.parse::<FeatureFlag>().unwrap().spec();
        let flag = |key: &str| json[key].as_bool().unwrap_or(false);
        assert_eq!(spec.description, json["description"], "{name}");
        assert_eq!(spec.stage, stage(&json["stage"]), "{name}");
        assert_eq!(spec.codeowner, json["codeowner"], "{name}");
        assert_eq!(spec.expression, json["expression"], "{name}");
        assert_eq!(spec.frontend_only, flag("frontend"), "{name}");
        assert_eq!(spec.requires_restart, flag("requiresRestart"), "{name}");
        assert_eq!(spec.requires_dev_mode, flag("requiresDevMode"), "{name}");
        assert_eq!(spec.hide_from_docs, flag("hideFromDocs"), "{name}");
    }
}
