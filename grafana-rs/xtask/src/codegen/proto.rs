use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command;

use anyhow::{Context, bail};
use prost_build::Module;
use serde::Deserialize;

use super::GeneratedFile;

pub const OUT_DIR: &str = "crates/interop/grafana-proto/src/gen";

const PLUGIN_SDK_MODULE: &str = "github.com/grafana/grafana-plugin-sdk-go";

const REPO_PROTOS: &[(&str, &[&str])] = &[
    (
        "pkg/storage/unified/proto",
        &[
            "blob.proto",
            "resource.proto",
            "resourcewatch.proto",
            "search.proto",
        ],
    ),
    ("pkg/services/authz/proto/v1", &["extention.proto"]),
    (
        "pkg/services/ngalert/store/proto/v1",
        &["alert_rule_state.proto"],
    ),
];

struct ProtoRoot {
    dir: PathBuf,
    /// Repo-relative, or `module@version/...` for Go module sources.
    display: String,
    files: Vec<&'static str>,
}

pub fn generate(repo: &Path) -> anyhow::Result<Vec<GeneratedFile>> {
    let mut roots = vec![plugin_sdk_root(repo)?];
    roots.extend(REPO_PROTOS.iter().map(|(dir, files)| ProtoRoot {
        dir: repo.join(dir),
        display: (*dir).to_string(),
        files: files.to_vec(),
    }));

    let mut compiler = protox::Compiler::new(roots.iter().map(|r| &r.dir))?;
    compiler.include_source_info(true).include_imports(true);
    let mut inputs: BTreeMap<String, String> = BTreeMap::new();
    for root in &roots {
        for file in &root.files {
            compiler.open_file(root.dir.join(file))?;
            inputs.insert((*file).to_string(), format!("{}/{file}", root.display));
        }
    }

    let mut requests: Vec<_> = compiler
        .file_descriptor_set()
        .file
        .into_iter()
        .map(|fd| (Module::from_protobuf_package_name(fd.package()), fd))
        .collect();
    requests.sort_by(|a, b| a.1.name().cmp(b.1.name()));

    let mut module_inputs: BTreeMap<Module, Vec<String>> = BTreeMap::new();
    for (module, fd) in &requests {
        if let Some(input) = inputs.get(fd.name()) {
            module_inputs
                .entry(module.clone())
                .or_default()
                .push(input.clone());
        }
    }

    let mut config = prost_build::Config::new();
    config.service_generator(
        tonic_prost_build::configure()
            .build_client(true)
            .build_server(true)
            .service_generator(),
    );
    let mut modules = config.generate(requests)?;

    module_inputs
        .into_iter()
        .map(|(module, inputs)| {
            let body = modules
                .remove(&module)
                .with_context(|| format!("prost-build produced no code for {module:?}"))?;
            Ok(GeneratedFile::new(
                Path::new(OUT_DIR).join(module.to_file_name_or("_")),
                &inputs,
                &body,
            ))
        })
        .collect()
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct GoModule {
    dir: Option<PathBuf>,
    version: String,
    error: Option<String>,
}

/// The plugin SDK version comes from the repo's `go.mod`.
fn plugin_sdk_root(repo: &Path) -> anyhow::Result<ProtoRoot> {
    let output = Command::new("go")
        .args(["mod", "download", "-json", PLUGIN_SDK_MODULE])
        .current_dir(repo)
        .output()
        .context("running `go mod download`; is Go installed?")?;
    let module: GoModule = serde_json::from_slice(&output.stdout).with_context(|| {
        format!(
            "parsing `go mod download` output: {}",
            String::from_utf8_lossy(&output.stderr)
        )
    })?;
    let (Some(dir), None) = (module.dir, module.error.as_ref()) else {
        bail!("go mod download {PLUGIN_SDK_MODULE}: {:?}", module.error);
    };
    Ok(ProtoRoot {
        dir: dir.join("proto"),
        display: format!("{PLUGIN_SDK_MODULE}@{}/proto", module.version),
        files: vec!["backend.proto"],
    })
}
