# Alert rules

Alert rules lets a signed-in admin open the alert rule list on a fresh instance and see the entry that creates a rule. A fresh instance has no rules.

## Sub-features

- `alerts-open` opens the alert rule list.
- `alerts-empty` shows the empty state.
- `alerts-new-entry` shows `New alert rule` as the way into the editor.

## How to get to it (user POV)

- Open `/alerting/list`.
- Choose Alerting in the navigation menu, then Alert rules.

## Driving it with Playwright

Preconditions:

- The login recipe has reached the signed-in shell on this instance.
- No alert rules have been created in this data directory.

- **Open the list.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs goto /alerting/list` and `node .cursor/skills/verify-grafana/scripts/browser.mjs wait --role button --name "New alert rule"`. The URL contains `/alerting/list`.
- **Proof.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs screenshot --path .cursor/skills/verify-grafana/artifacts/alert-rules/list.png` and `node .cursor/skills/verify-grafana/scripts/browser.mjs snapshot --path .cursor/skills/verify-grafana/artifacts/alert-rules/list.aria.txt`. Both show `New alert rule`. This recipe does not create a rule, so there is no saved object to read back.

## Gotchas

- The baseline list is empty. An empty state with `New alert rule` is the expected proof. Creating a rule needs a query and a folder and is not part of this recipe.
- The menu path Alerting then Alert rules is a second entry point. Opening `/alerting/list` does not verify the menu.
- Unified alerting is on by default. If the page says alerting is disabled, the instance is not the baseline this map describes. Report that instead of switching a feature toggle mid-run.
