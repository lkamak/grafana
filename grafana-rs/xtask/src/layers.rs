use std::collections::BTreeMap;
use std::path::Path;

use anyhow::{Context, bail};
use cargo_metadata::{DependencyKind, MetadataCommand, Package};

/// Crates may depend on workspace crates of the same or a lower rank.
/// The group is the directory under `crates/`, or the top-level directory otherwise.
const RANKS: &[(&str, u8)] = &[
    ("interop", 0),
    ("platform", 1),
    ("identity", 2),
    ("http", 3),
    ("content", 4),
    ("apis", 4),
    ("query", 4),
    ("alerting", 4),
    ("services", 4),
    ("bins", 5),
    ("xtask", 5),
];

#[derive(Clone, Copy)]
struct Member<'a> {
    name: &'a str,
    group: &'a str,
    rank: u8,
}

fn violation(krate: Member, dep: Member) -> Option<String> {
    (dep.rank > krate.rank).then(|| {
        format!(
            "{} ({}, rank {}) depends on {} ({}, rank {}); crates may only depend on the same or a lower rank",
            krate.name, krate.group, krate.rank, dep.name, dep.group, dep.rank
        )
    })
}

pub fn check(root: &Path) -> anyhow::Result<()> {
    let metadata = MetadataCommand::new()
        .current_dir(root)
        .no_deps()
        .exec()
        .context("cargo metadata")?;
    let packages = metadata.workspace_packages();
    let members = packages
        .iter()
        .map(|p| Ok((p.name.as_str(), member(root, p)?)))
        .collect::<anyhow::Result<BTreeMap<_, _>>>()?;

    let violations: Vec<String> = packages
        .iter()
        .flat_map(|p| {
            let krate = members[p.name.as_str()];
            p.dependencies
                .iter()
                .filter(|d| d.kind != DependencyKind::Development)
                .filter_map(|d| members.get(d.name.as_str()))
                .filter_map(move |dep| violation(krate, *dep))
        })
        .collect();

    if !violations.is_empty() {
        bail!("layering violations:\n  {}", violations.join("\n  "));
    }
    println!("layering ok: {} workspace crates", members.len());
    Ok(())
}

fn member<'a>(root: &Path, package: &'a Package) -> anyhow::Result<Member<'a>> {
    let manifest = package.manifest_path.as_std_path();
    let relative = manifest
        .strip_prefix(root)
        .with_context(|| format!("{} is outside {}", manifest.display(), root.display()))?;
    let mut components = relative.iter().filter_map(|c| c.to_str());
    let group = match components.next() {
        Some("crates") => components.next(),
        top => top,
    };
    let Some((group, rank)) = RANKS.iter().find(|(g, _)| Some(*g) == group).copied() else {
        bail!(
            "{} at {} is not in a ranked group; add its directory to RANKS in xtask/src/layers.rs",
            package.name,
            relative.display()
        );
    };
    Ok(Member {
        name: package.name.as_str(),
        group,
        rank,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn member(rank: u8) -> Member<'static> {
        Member {
            name: "c",
            group: "g",
            rank,
        }
    }

    #[test]
    fn allows_same_or_lower_rank_only() {
        let cases = [
            (0, 0, true),
            (1, 0, true),
            (4, 4, true),
            (5, 0, true),
            (5, 4, true),
            (0, 1, false),
            (1, 2, false),
            (3, 4, false),
            (4, 5, false),
        ];
        for (krate, dep, allowed) in cases {
            assert_eq!(
                violation(member(krate), member(dep)).is_none(),
                allowed,
                "crate rank {krate} -> dep rank {dep}"
            );
        }
    }

    #[test]
    fn names_both_crates_and_groups() {
        let config = Member {
            name: "grafana-config",
            group: "platform",
            rank: 1,
        };
        let identity = Member {
            name: "grafana-identity",
            group: "identity",
            rank: 2,
        };
        assert_eq!(
            violation(config, identity).as_deref(),
            Some(
                "grafana-config (platform, rank 1) depends on grafana-identity (identity, rank 2); crates may only depend on the same or a lower rank"
            )
        );
    }
}
