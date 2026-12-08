# Grafana verification map

This directory is the maintained source for verifying user-facing Grafana behavior. Read this index, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch with `.cursor/skills/verify-grafana/scripts/grafana-verify launch`.
- The instance listens on `http://127.0.0.1:<port>` from `run/instance.env`. The port is never 3000 or 3001.
- The data directory is the empty sqlite directory created for that launch. Migrations run during launch.
- Provisioning has installed a default datasource named `verify-testdata` (`uid` `verify-testdata`, type TestData). No dashboards and no alert rules are seeded.
- Credentials are `admin` / `admin`. The password is still the default, so every login stops on the change-password screen until Skip is chosen.
- Run `.cursor/skills/verify-grafana/scripts/grafana-verify doctor` and require the recorded pid, port, URL, and `"database":"ok"`.
- Never drive an instance this verification run did not start.

## Driving conventions

- Start every recipe from the baseline state unless its preconditions say otherwise.
- Run browser actions through `node .cursor/skills/verify-grafana/scripts/browser.mjs`.
- Prefer `data-testid` values and exact accessible names from the feature file.
- Treat every command as literal. Keep quoted names and flags unchanged.
- Restore nothing by hand. Cleanup deletes the instance data directory. Do not delete proof artifacts.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- UI proof includes an ARIA snapshot and a screenshot that shows Grafana (the login wordmark, the search trigger, or the page heading).
- Mutation proof includes a read-only API response for the saved object.
- Record the feature id and the entry point with the artifacts.
- Report an unreachable path with the command that failed and the unmet precondition.
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 and one paragraph, then exactly four H2 sections: `Sub-features`, `How to get to it (user POV)`, `Driving it with Playwright`, and `Gotchas`.

## Features

- [Log in](./login.md) covers the default admin login, the change-password skip, and the signed-in shell.
- [Dashboards](./dashboards.md) covers an empty dashboard list, creating a dashboard, and reading it back.
- [Data sources](./datasources.md) covers the provisioned TestData source and Save & test.
- [Explore](./explore.md) covers opening Explore and running the default Random Walk query.
- [Alert rules](./alert-rules.md) covers the empty alert-rule list and the new-rule entry.
