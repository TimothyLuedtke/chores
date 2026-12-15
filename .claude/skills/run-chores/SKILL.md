---
name: run-chores
description: Run, start, build, test, drive, or screenshot the Chores app (NestJS API + React web). Use to launch it locally, sign in and click through screens in headless Chromium, check a change works in the real app, or run its test suites.
---

# Run Chores

A household-chores web app: NestJS API (`apps/api`) + React/Vite web app
(`apps/web`) + PostgreSQL. The agent path is: start an **isolated copy** of the
built app on :3100 (its own throwaway database and a known login), then drive it
with **`driver.mjs`** — a Playwright script that signs in through the real form,
runs steps, and saves screenshots.

All paths below are relative to the repo root. Verified on macOS (Apple
silicon) with Node 22.22.2, pnpm 10.28.0, Docker 29.

## Setup (once per shell)

```bash
export ASDF_NODEJS_VERSION=22.22.2     # only matters if asdf manages node; harmless otherwise
export TEST_DATABASE_URL=$(grep '^TEST_DATABASE_URL=' .env | cut -d= -f2-)
```

`TEST_DATABASE_URL` **must be exported** — the API tests and the e2e server
never read it from `.env` (see Gotchas).

## Build (once per machine, then after every code change)

Needs Node 22, pnpm (the README uses `corepack enable`; this was verified with asdf's pnpm), and Docker.

```bash
pnpm install
cp -n .env.example .env                # then see Gotchas if port 5432 is taken
docker compose up -d --wait            # postgres:17 with databases chores + chores_test
pnpm db:migrate                        # dev database only; the isolated server migrates its own
pnpm build                             # shared + api + web; the isolated server serves these builds
pnpm --filter @chores/e2e exec playwright install chromium   # once, ~80 MB
```

## Run (agent path)

Start the isolated server. It **drops and rebuilds `chores_test`**, creates the
owner `owner@example.com` / `correct horse battery staple`, and serves the built
API + web app on http://localhost:3100. It doesn't touch the dev database or
:3000/:5173.

```bash
node --experimental-strip-types e2e/support/start-server.ts > "${TMPDIR:-/tmp}/chores-3100.log" 2>&1 &
for i in $(seq 1 40); do curl -sf http://localhost:3100/api/v1/health && break; sleep 1; done
```

Drive it:

```bash
OUT=/tmp/chores-shots node .claude/skills/run-chores/driver.mjs starter "checkoff:Do the dishes" /chores /calendar /reports
```

Output (one line per screenshot, then browser errors):

```
signed in as owner@example.com at http://localhost:3100
shot  /tmp/chores-shots/01-signed-in.png  url=/  h1="Wednesday, October 7"
added the starter chores
...
shot  /tmp/chores-shots/05-calendar.png  url=/calendar  h1="Calendar"
browser errors: none
```

**Open the PNGs and look at them.** Steps run in order after sign-in:

| Step              | Does                                                                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `/path`           | `goto`, wait for network idle + an `h1`, screenshot (`/`, `/chores`, `/calendar`, `/reports`, `/household`, `/settings`, `/chores/new`, ...) |
| `starter`         | On a fresh household's Today screen, presses "Add N chores" (27 starter chores, all due today, for anyone)                                   |
| `checkoff:<name>` | Presses "Check off &lt;name&gt;" and waits for the "Done: &lt;name&gt;" toast                                                                |
| `click:<name>`    | Presses the first button whose accessible name starts with `<name>`, then screenshots                                                        |
| `shot:<label>`    | Screenshot as-is                                                                                                                             |

Flags: `--phone` (Pixel 7 viewport, which has bottom tab nav) and `--dark`.
Env: `CHORES_URL`, `CHORES_EMAIL`, `CHORES_PASSWORD`, `OUT`. On a failure it saves
`NN-FAILED.png`, prints `FAILED: ...`, and exits 1.

Each start of the server gives a fresh empty household, so run `starter` first
whenever a screen needs chores on it. For flows the driver can't do yet, add a
step to `driver.mjs`. The e2e tests (`e2e/tests/*.spec.ts`) have working
selectors for nearly every screen.

Stop it:

```bash
pkill -f 'e2e/support/start-server.ts'
```

### Against the dev server instead

Drives the developer's own data, so use read-only steps unless told otherwise.
It needs their password. `owner:create` allows only one owner, so you can't make
your own account there.

```bash
CHORES_URL=http://localhost:5173 CHORES_EMAIL=<their email> CHORES_PASSWORD=<their password> \
  node .claude/skills/run-chores/driver.mjs /household
```

## Run (human path)

```bash
pnpm dev        # API :3000 (watch), web :5173 (Vite, proxies /api and the socket to :3000)
```

On a fresh dev database, first create the one owner account:
`OWNER_PASSWORD='...' pnpm owner:create --email you@example.com --name Tim --household "Our home" --timezone America/Chicago`.

## Test

```bash
pnpm test       # 417 API (needs Postgres) + 116 web tests, ~1 min
```

`pnpm test` also rebuilds `chores_test`, so **stop the :3100 server first**. A
`GoogleApiError: invalid_grant` line in the output is a test of the Google
stand-in, not a failure.

## Gotchas

- **`TEST_DATABASE_URL` in `.env` is ignored** by `apps/api/test/support/*.ts`
  and `e2e/support/env.ts`. They read `process.env` and fall back to
  `localhost:5432`. Only the app and Prisma load `.env`. Export it (Setup).
- **Port 5432 may already be taken.** On the original Mac a system PgBouncer
  (`/Library/PgBouncer`) holds it, and `lsof` without sudo doesn't show it, but
  `netstat -an -p tcp | grep 5432` does. The fix is a git-ignored override that
  moves the container to 5433, plus the same port in `.env`:
  ```bash
  printf "services:\n  db:\n    ports: !override\n      - '5433:5432'\n" > docker-compose.override.yml
  echo docker-compose.override.yml >> .git/info/exclude
  sed -i '' 's#@localhost:5432/#@localhost:5433/#' .env    # GNU sed: sed -i
  docker compose up -d --wait
  ```
  Plain `ports:` in an override **appends** to the list. `!override` is what
  replaces it.
- **The isolated server serves `dist/`, not source.** Run `pnpm build` after
  changing code, or the driver tests the old code.
- **`pnpm build` kills a running `pnpm dev` API.** Both use `apps/api/dist`. The
  build wipes it, the dev watcher restarts mid-build, and the API dies with
  `Cannot find module '.../apps/api/dist/main'`. The web app on :5173 stays up,
  so the page loads but every `/api` call fails (Vite logs `http proxy error ...
ECONNREFUSED`). If the developer has `pnpm dev` running, tell them before you
  build, and restart `pnpm dev` afterwards.
- **One app owner per database.** `owner:create` refuses a second owner ("An app
  owner already exists."). That's why the agent path uses the isolated server
  and its fixed owner.
- **Client-side nav vs `goto`.** If you click sidebar links in your own
  Playwright code, the old page stays rendered while the lazily loaded route
  arrives. A screenshot right after `networkidle` showed Calendar under the
  `/household` URL. The driver uses `goto` for this reason. If you click, wait
  for the new `h1`.
- **Expected 401 before sign-in.** The app asks for the current session on load.
  The driver filters that one out, so any error it reports is real.
- **Playwright lives in the e2e package**, not the repo root. Under ESM,
  `NODE_PATH` doesn't help, so the driver loads it with `createRequire` from
  `e2e/package.json`.

## Troubleshooting

| Symptom                                                                                | Fix                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose up`: `bind: address already in use` on 5432                            | Something else owns 5432. Move the container to 5433 (see Gotchas).                                                                                                                                                                    |
| `pnpm test` (api): `FATAL 28P01 auth_failed`                                           | `TEST_DATABASE_URL` isn't exported, so the tests hit whatever owns :5432. Export it.                                                                                                                                                   |
| `web build: TS1261 ... differs from file name ... only in casing`                      | Two files in the same folder differ only in case. On macOS's case-insensitive disk, `./ChoreForm` resolved to `choreForm.ts`. Already fixed by renaming the logic file to `choreFormValues.ts`. Keep names distinct by more than case. |
| :5173 loads but every `/api` call fails; Vite logs `http proxy error ... ECONNREFUSED` | The dev API on :3000 died, usually from a `pnpm build` run while `pnpm dev` was running. Restart `pnpm dev`.                                                                                                                           |
| `No version is set for command node`                                                   | asdf has no version for this repo. `export ASDF_NODEJS_VERSION=22.22.2`.                                                                                                                                                               |
