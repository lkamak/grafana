# Data sources

Data sources lets a signed-in admin see the provisioned TestData source and confirm it responds to Save & test.

## Sub-features

- `datasource-list` shows `verify-testdata` on the data source list.
- `datasource-open` opens its settings page.
- `datasource-test` reports that the data source is working.

## How to get to it (user POV)

- Open `/datasources`.
- Choose the row named `verify-testdata`.

## Driving it with Playwright

Preconditions:

- The login recipe has reached the signed-in shell on this instance.
- Launch provisioned `verify-testdata` as the default TestData source. If `GET /api/datasources` does not list that name, stop and report the missing seed. Do not create a different source to replace it.

- **Open the list.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs goto /datasources` and `node .cursor/skills/verify-grafana/scripts/browser.mjs wait --testid "Data source list item verify-testdata"`.
- **Open settings.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs click --testid "Data source list item verify-testdata"` and `node .cursor/skills/verify-grafana/scripts/browser.mjs wait --testid "data-testid Data source settings page Save and Test button"`. The URL contains `/datasources/edit/verify-testdata`.
- **Test.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs click --testid "data-testid Data source settings page Save and Test button"` and `node .cursor/skills/verify-grafana/scripts/browser.mjs wait --testid "data-testid Data source settings page Alert"`. The alert text contains `Data source is working`.
- **Confirm the stored source.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs api GET /api/datasources/uid/verify-testdata --contains "\"type\":\"grafana-testdata-datasource\""`. The API type is the plugin id. Provisioning accepts the alias `testdata` and stores `grafana-testdata-datasource`.
- **Proof.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs screenshot --path .cursor/skills/verify-grafana/artifacts/datasources/test.png` and `node .cursor/skills/verify-grafana/scripts/browser.mjs snapshot --path .cursor/skills/verify-grafana/artifacts/datasources/test.aria.txt`. Both show `verify-testdata` and `Data source is working`.

## Gotchas

- `verify-testdata` is created by provisioning at launch, not by this journey. The journey proves the user can see it and test it.
- The list test id has no `data-testid ` prefix: `Data source list item verify-testdata`. The Save & test test id does: `data-testid Data source settings page Save and Test button`.
- Save & test also saves the settings form. On this unmodified seed that write is a no-op aside from the health result. The proof is the working alert plus the API record, not the click alone.
- Adding a second datasource is a different journey. Do not add one when this seed is missing.
