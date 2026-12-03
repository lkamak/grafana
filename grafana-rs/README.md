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

## Codegen

`cargo xtask codegen` regenerates every checked-in generated file from its source of truth in the Grafana repo. `cargo xtask codegen --check` fails and lists the stale files when any checked-in output differs. Never edit generated files by hand.

| Output | Input |
| ------ | ----- |
| `crates/interop/grafana-proto/src/gen/` | `backend.proto` from the `grafana-plugin-sdk-go` version in `go.mod`; `pkg/storage/unified/proto/`; `pkg/services/authz/proto/v1/`; `pkg/services/ngalert/store/proto/v1/` |
| `crates/interop/grafana-openapi/src/gen.rs` | `public/openapi3.json` (`components.schemas`) |
| `crates/platform/grafana-config/src/feature_flags.rs` | `pkg/services/featuremgmt/toggles_gen.json` (live flags only) |

Codegen needs Go on `PATH` to resolve the plugin SDK module (`go mod download`). It does not need `protoc`.

## Checks

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo xtask check-layers
cargo test --workspace --locked
```
