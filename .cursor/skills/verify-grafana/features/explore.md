# Explore

Explore lets a signed-in admin run the default Random Walk query against the provisioned TestData source and see a graph.

## Sub-features

- `explore-open` opens Explore with `verify-testdata` selected.
- `explore-run` runs the default Random Walk query.
- `explore-graph` shows the query result in the graph.

## How to get to it (user POV)

- Open `/explore`.
- Choose Explore in the navigation menu.

## Driving it with Playwright

Preconditions:

- The login recipe has reached the signed-in shell on this instance.
- `verify-testdata` is the default datasource. If Explore opens on another source or an empty picker, stop. The seed is missing. Do not select a different source.

- **Open Explore.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs goto /explore` and `node .cursor/skills/verify-grafana/scripts/browser.mjs wait --testid "data-testid Explore"`. The query editor is on Random Walk.
- **Run the query.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs click --role button --name "Run query"` and `node .cursor/skills/verify-grafana/scripts/browser.mjs wait --testid "Explore Graph"`. The graph region is visible.
- **Proof.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs screenshot --path .cursor/skills/verify-grafana/artifacts/explore/graph.png` and `node .cursor/skills/verify-grafana/scripts/browser.mjs snapshot --path .cursor/skills/verify-grafana/artifacts/explore/graph.aria.txt`. Both show Explore and the graph. The query does not write a dashboard or an alert rule.

## Gotchas

- The Explore container test id is `data-testid Explore`. The graph test id is `Explore Graph` with no prefix.
- Random Walk is the TestData default scenario. The result series is generated in process and changes between runs. Proof is that the graph rendered, not a fixed sample value.
- `Run query` is the accessible name of the run button. A split Explore pane adds a second button. This recipe uses one pane. If two buttons match, the page is not the baseline pane and the command should fail.
- The navigation-menu entry is a separate entry point from typing `/explore`. Do not mark the menu path verified when the recipe used the URL.
