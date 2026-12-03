use grafana_openapi::{DataSource, OrgDetailsDTO, UserOrgDTO, UserOrgDTORole};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

fn round_trip<T: DeserializeOwned + Serialize>(payload: Value) -> T {
    let typed: T = serde_json::from_value(payload.clone()).unwrap();
    assert_eq!(serde_json::to_value(&typed).unwrap(), payload);
    typed
}

#[test]
fn org_details_round_trip() {
    let org: OrgDetailsDTO = round_trip(json!({
        "id": 1,
        "name": "Main Org.",
        "address": {
            "address1": "1 Main St",
            "address2": "",
            "city": "Stockholm",
            "zipCode": "111 22",
            "state": "",
            "country": "Sweden"
        }
    }));
    assert_eq!(org.address.unwrap().zip_code.as_deref(), Some("111 22"));
}

#[test]
fn data_source_round_trip() {
    let ds: DataSource = round_trip(json!({
        "id": 3,
        "uid": "P8E80F9AEF21F6940",
        "orgId": 1,
        "name": "Loki",
        "type": "loki",
        "typeLogoUrl": "public/app/plugins/datasource/loki/img/loki_icon.svg",
        "access": "proxy",
        "url": "http://localhost:3100",
        "user": "",
        "database": "",
        "basicAuth": true,
        "basicAuthUser": "admin",
        "withCredentials": false,
        "isDefault": false,
        "jsonData": {
            "maxLines": 1000,
            "derivedFields": [{ "name": "traceID", "matcherRegex": "traceID=(\\w+)" }]
        },
        "secureJsonFields": { "basicAuthPassword": true },
        "version": 2,
        "readOnly": false,
        "accessControl": { "datasources:read": true, "datasources:write": false }
    }));
    assert_eq!(ds.r#type.as_deref(), Some("loki"));
    assert_eq!(ds.org_id, Some(1));
}

#[test]
fn user_orgs_round_trip_with_enum_role() {
    let orgs: Vec<UserOrgDTO> = round_trip(json!([
        { "orgId": 1, "name": "Main Org.", "role": "Admin" },
        { "orgId": 2, "name": "Team", "role": "Viewer" }
    ]));
    assert_eq!(orgs[0].role, Some(UserOrgDTORole::Admin));
    assert!(serde_json::from_value::<UserOrgDTO>(json!({ "orgId": 1, "role": "Owner" })).is_err());
}
