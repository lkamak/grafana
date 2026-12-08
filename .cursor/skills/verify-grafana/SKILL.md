---
name: verify-grafana
description: Drive the Grafana web UI on an isolated local instance and capture proof. Use when verifying a user-facing Grafana change, reproducing a UI bug, or proving login, dashboards, datasources, Explore, or alert rules.
---

# Verify Grafana

Grafana's primary surface is the web UI. The same server exposes the HTTP API. `bin/grafana` also has a CLI; verification drives the UI and uses the API only as a second view of state the UI wrote.

Do not drive the developer's server. Port 3000 is `make run` / `yarn start`. Port 3001 is the Playwright e2e default and is often already taken. This skill starts a separate process on a free port from 3010 upward, with an empty sqlite database.

Read [features/README.md](features/README.md) before driving. Use the matching feature file as the recipe. A proof that uses one entry point does not cover the others listed in that file.

## Launch

From the repo root:

```sh
.cursor/skills/verify-grafana/scripts/grafana-verify launch
```

Launch fails closed unless both of these already exist:

- `bin/grafana` — build with `make GO_BUILD_DEV=1 build-go` when it is missing or older than Go code you need to verify
- `public/build/assets-manifest-react19.json` — `yarn start` (react19) writes this after `Compiled successfully`. `yarn build` also produces it. Launch does not start webpack. It serves the build already on disk.
- Playwright Chromium for this repo's Playwright version — `yarn playwright install chromium`. The browser helper ignores `PLAYWRIGHT_BROWSERS_PATH` when it points at a Cursor sandbox cache and uses the default Playwright cache instead.

What launch does:

1. Picks a free TCP port in 3010–3090. It never binds 3000 or 3001.
2. Creates `run/instance/` under this skill with a copy of `conf/defaults.ini`, a generated `custom.ini`, and a symlink to the repo `public/` directory.
3. Applies [seed/datasources.yaml](seed/datasources.yaml) through Grafana provisioning. That file is verification scaffolding. It adds one default TestData datasource named `verify-testdata`. Plugin preinstall is disabled so startup does not download the catalog plugins a normal dev server may install.
4. Starts `bin/grafana server` in its own session with `--homepath` pointed at that directory, waits for Grafana's pid file, and records that pid in `run/instance.env`. The process is not a child of the shell that launched it.
5. Waits until all of the following are true: the process is still alive, `GET /api/health` reports `"database":"ok"`, `GET /login` returns 200, and the React 19 asset manifest returns 200. A database check alone is not ready.
6. Logs in as `admin` / `admin` and requires `GET /api/datasources` to include `verify-testdata`. Migrations and provisioning have finished only when that datasource is listed.

Ready looks like `ready <run-id> http://127.0.0.1:<port> pid=<pid>`.

A second launch against the same state directory refuses while that pid is alive. Two instances can run side by side only with a different `VERIFY_STATE_DIR` (and therefore a different data directory and port). Do not point two launches at one data directory.

## Doctor

```sh
.cursor/skills/verify-grafana/scripts/grafana-verify doctor
```

Run this first whenever a drive looks wrong. It is read-only. It exits non-zero unless the recorded pid is alive, that pid owns the recorded port, the port is not 3000 or 3001, `/api/health` reports `"database":"ok"`, `/login` returns 200, and the React 19 asset manifest returns 200. It prints the URL, data directory, and log path.

## Drive

The harness is Playwright, through [scripts/browser.mjs](scripts/browser.mjs). One background browser keeps the page and cookies between commands. Invoke it from the repo root:

```sh
node .cursor/skills/verify-grafana/scripts/browser.mjs <command>
```

Commands:

```sh
node .cursor/skills/verify-grafana/scripts/browser.mjs goto /login
node .cursor/skills/verify-grafana/scripts/browser.mjs fill --testid "data-testid Username input field" --value admin
node .cursor/skills/verify-grafana/scripts/browser.mjs fill --role textbox --name "Email or username" --value admin
node .cursor/skills/verify-grafana/scripts/browser.mjs click --testid "data-testid Login button"
node .cursor/skills/verify-grafana/scripts/browser.mjs click --role button --name "Log in"
node .cursor/skills/verify-grafana/scripts/browser.mjs wait --testid "data-testid Command palette trigger"
node .cursor/skills/verify-grafana/scripts/browser.mjs press --key "Escape"
node .cursor/skills/verify-grafana/scripts/browser.mjs screenshot --path .cursor/skills/verify-grafana/artifacts/<feature>/<file>.png
node .cursor/skills/verify-grafana/scripts/browser.mjs snapshot --path .cursor/skills/verify-grafana/artifacts/<feature>/<file>.aria.txt
node .cursor/skills/verify-grafana/scripts/browser.mjs url --contains /d/
node .cursor/skills/verify-grafana/scripts/browser.mjs text --testid "<id>" --contains "<text>"
node .cursor/skills/verify-grafana/scripts/browser.mjs api GET /api/user --contains '"login":"admin"'
```

`--role` matches the accessible name exactly. `--testid` is the `data-testid` attribute value resolved for this checkout (Grafana 13, latest selector). Many current selectors include the literal prefix `data-testid ` because that is the string in `@grafana/e2e-selectors`. Pass that full string.

Prefer the test ids and accessible names in the feature file over coordinates and tab order. `goto` loads `domcontentloaded`; the next `wait` or `fill` is what confirms the screen is ready. Do not replace a feature's UI steps with a direct API write.

## Evidence

Write proof under `.cursor/skills/verify-grafana/artifacts/<feature>/`. Cleanup never deletes that directory.

For each run, capture:

- the screen before the user action and the screen after it
- an ARIA snapshot of the resulting page
- a second view of the side effect: `api GET` against the normal Grafana API (`/api/user`, `/api/search`, `/api/datasources/uid/verify-testdata`), not a test-only endpoint

A final screenshot with no action in front of it is not proof. A toast or a status message is not proof until a later read shows the saved value.

TestData is an in-process generator. Explore queries against `verify-testdata` do not call an external system. Do not mock it. Do not point this instance at a real customer datasource to make a journey pass.

The dev server's data directory and port 3000 are out of scope. If `bin/grafana` or `public/build` is older than the code under test, rebuild that half and launch again before claiming the change was verified.

## Cleanup

```sh
.cursor/skills/verify-grafana/scripts/grafana-verify cleanup
```

This stops the browser pid recorded for this run, then the Grafana pid recorded in `run/instance.env`, then removes `run/instance`, the browser profile, and `instance.env`. It does not kill processes by name. It does not remove `artifacts/`.

Run cleanup after a failed launch attempt too, if a pid was left behind. Launch itself removes a half-started instance when startup fails.

## Helpers

| Script | Invocation |
| --- | --- |
| `scripts/grafana-verify` | `.cursor/skills/verify-grafana/scripts/grafana-verify launch` |
| `scripts/grafana-verify` | `.cursor/skills/verify-grafana/scripts/grafana-verify doctor` |
| `scripts/grafana-verify` | `.cursor/skills/verify-grafana/scripts/grafana-verify cleanup` |
| `scripts/browser.mjs` | `node .cursor/skills/verify-grafana/scripts/browser.mjs <command>` |

`VERIFY_STATE_DIR` overrides the `run/` directory for a second instance. The feature map still assumes the baseline seed in that instance.
