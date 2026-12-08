# Dashboards

Dashboards lets a signed-in admin open an empty dashboard list, create a dashboard from the New menu, and find that dashboard again from the list and the search API.

## Sub-features

- `dashboards-empty` shows an empty list before any dashboard exists.
- `dashboards-new` opens a blank dashboard from the New menu.
- `dashboards-save` saves a title and leaves `/dashboard/new`.
- `dashboards-reopen` shows the saved title on the dashboard list.

## How to get to it (user POV)

- Open `/dashboards`.
- Choose Dashboards in the navigation menu. The menu toggle test id is `data-testid Toggle menu` when the menu is collapsed.
- On the dashboard list, choose `New`, then `New dashboard`.

## Driving it with Playwright

Preconditions:

- The login recipe has reached the signed-in shell on this instance.
- No dashboard is titled `Verify release checklist`.
- Doctor reports the verification URL.

- **Open the list.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs goto /dashboards` and `node .cursor/skills/verify-grafana/scripts/browser.mjs wait --role button --name "New"`. The list has no link named `Verify release checklist`.
- **Open a blank dashboard.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs click --role button --name "New"` and `node .cursor/skills/verify-grafana/scripts/browser.mjs click --role menuitem --name "New dashboard"`. The URL contains `/dashboard/new` and the page shows `Start your new dashboard by adding a visualization`.
- **Save.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs click --testid "data-testid Save dashboard button"` and `node .cursor/skills/verify-grafana/scripts/browser.mjs wait --role textbox --name "Save dashboard title field"`. A drawer named `Save dashboard` is open.
- **Name it.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs fill --role textbox --name "Save dashboard title field" --value "Verify release checklist"` and `node .cursor/skills/verify-grafana/scripts/browser.mjs click --role button --name "Save dashboard button"`.
- **Confirm navigation.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs url --contains /d/`. The address is a saved dashboard URL, not `/dashboard/new`.
- **Confirm persistence.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs api GET "/api/search?type=dash-db&query=Verify%20release%20checklist" --contains "Verify release checklist"`. The JSON includes that title.
- **Reopen from the list.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs goto /dashboards` and `node .cursor/skills/verify-grafana/scripts/browser.mjs wait --role link --name "Verify release checklist"`.
- **Proof.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs screenshot --path .cursor/skills/verify-grafana/artifacts/dashboards/list.png` and `node .cursor/skills/verify-grafana/scripts/browser.mjs snapshot --path .cursor/skills/verify-grafana/artifacts/dashboards/list.aria.txt`. Both show `Verify release checklist`.

## Gotchas

- The toolbar Save control and the drawer submit control both mention save. The toolbar test id is `data-testid Save dashboard button`. The drawer submit button's accessible name is `Save dashboard button` and its visible label is `Save`.
- A new dashboard uses the save drawer titled `Save dashboard` with the title textbox `Save dashboard title field`. The description textbox is a different field.
- Saving the same title twice on one instance is a different journey. This recipe requires the title to be absent.
- The direct URL `/dashboard/new` is not the entry point this file proves. The proved entry is `New` then `New dashboard` on `/dashboards`.
- Cleanup drops the sqlite file. Leave the screenshot and the ARIA snapshot in `artifacts/dashboards/`.
