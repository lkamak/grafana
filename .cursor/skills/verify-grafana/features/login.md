# Log in

Log in lets an admin sign in with the default password, skip the forced password change, and land in the signed-in Grafana shell.

## Sub-features

- `login-form` shows the username and password fields on `/login`.
- `login-submit` accepts `admin` / `admin` and opens the change-password step.
- `login-skip` leaves the password unchanged and opens the signed-in shell.
- `login-session` keeps a session that `GET /api/user` reports as `admin`.

## How to get to it (user POV)

- Open `/login`.
- Visit `/`. Grafana redirects an anonymous user to `/login`.

## Driving it with Playwright

Preconditions:

- Doctor reports the verification URL and `"database":"ok"`.
- The data directory was created by this launch, so the admin password is still `admin`.

- **Open the form.** Go to the login page. Run `node .cursor/skills/verify-grafana/scripts/browser.mjs goto /login` and `node .cursor/skills/verify-grafana/scripts/browser.mjs wait --testid "data-testid Username input field"`. The username field is visible.
- **Capture the form.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs screenshot --path .cursor/skills/verify-grafana/artifacts/login/01-form.png`.
- **Enter credentials.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs fill --testid "data-testid Username input field" --value admin` and `node .cursor/skills/verify-grafana/scripts/browser.mjs fill --testid "data-testid Password input field" --value admin`.
- **Submit.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs click --testid "data-testid Login button"` and `node .cursor/skills/verify-grafana/scripts/browser.mjs wait --testid "data-testid Skip change password button"`. The change-password step is visible. Capture it with `node .cursor/skills/verify-grafana/scripts/browser.mjs screenshot --path .cursor/skills/verify-grafana/artifacts/login/02-change-password.png`.
- **Skip.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs click --testid "data-testid Skip change password button"` and `node .cursor/skills/verify-grafana/scripts/browser.mjs wait --testid "data-testid Command palette trigger"`. The shell shows a button named Search.
- **Confirm the session.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs api GET /api/user --contains "\"login\":\"admin\""`. The response body includes `"login":"admin"`.
- **Proof.** Run `node .cursor/skills/verify-grafana/scripts/browser.mjs screenshot --path .cursor/skills/verify-grafana/artifacts/login/03-home.png` and `node .cursor/skills/verify-grafana/scripts/browser.mjs snapshot --path .cursor/skills/verify-grafana/artifacts/login/03-home.aria.txt`. Both show the signed-in shell, including the search trigger.

## Gotchas

- Skipping the password change does not change the password. The next login on this instance shows the same step. A run that does not see Skip was not started from a fresh data directory.
- The password field's test id is `data-testid Password input field`. Its accessible name is `Password`.
- The username field's accessible name is `Email or username`. The test id is `data-testid Username input field`.
- The command palette trigger is a search button labeled `Search...` inside `data-testid Command palette trigger`. Waiting on the test id is the ready check.
- `/` before login redirects to `/login`. That redirect is a separate entry point; do not mark it verified if the recipe opened `/login` directly.
