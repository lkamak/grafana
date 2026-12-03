# grafana-rs

The Rust port of the Grafana server. Run every command below from this directory.

## Layout

- `crates/<group>/<crate>`: libraries, grouped by layer.
- `bins/grafana-gateway`, `bins/grafana-server`: the two binaries.
- `xtask`: dev tooling (`cargo xtask ...`).

## Layering

Crates depend only downward. Each group has a rank, and a crate may depend (normal or build dependencies) only on workspace crates of the same or a lower rank. Dev-dependencies are exempt.

| Rank | Groups |
| ---- | ------ |
| 0 | `interop` |
| 1 | `platform` |
| 2 | `identity` |
| 3 | `http` |
| 4 | `content`, `apis`, `query`, `alerting`, `services` |
| 5 | `bins`, `xtask` |

`cargo xtask check-layers` enforces this. The table lives in `xtask/src/layers.rs`.

## Checks

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo xtask check-layers
cargo test --workspace --locked
```
