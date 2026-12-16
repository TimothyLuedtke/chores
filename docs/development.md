# Development

## Run it locally

You need Node 22, pnpm (through `corepack enable`), and Docker for the database.

```bash
corepack enable
pnpm install
cp .env.example .env

docker compose up -d      # PostgreSQL on localhost:5432, with a second database for tests
pnpm db:migrate           # creates the tables
pnpm build                # also compiles the two command-line scripts used below

# Create the first account. The password is read from the environment, so it
# stays out of your shell history.
OWNER_PASSWORD='a long password of your own' pnpm owner:create \
  --email you@example.com --name "Tim" \
  --household "Our home" --timezone America/Chicago

pnpm dev                  # the API on :3000, the web app on http://localhost:5173
```

Open http://localhost:5173 and sign in. The dev server passes `/api` and the live connection through to the API, so everything is on one address.

If you would rather not use Docker, point `DATABASE_URL` and `TEST_DATABASE_URL` in `.env` at any PostgreSQL 14 or newer. The test database's name must contain `test`.

## Everyday commands

| Command                     | What it does                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| `pnpm dev`                  | Runs the API and the web app, both reloading on change.                                     |
| `pnpm build`                | Builds the shared package, the API, and the web app.                                        |
| `pnpm start`                | Runs the built app in production mode on one port. It needs the production settings below.  |
| `pnpm test`                 | Unit and integration tests for the API and the web app. Needs the test database.            |
| `pnpm test:e2e`             | End-to-end tests. Run `pnpm build` first.                                                   |
| `pnpm lint`                 | oxlint.                                                                                     |
| `pnpm format`               | Prettier, writing changes. `pnpm format:check` only reports.                                |
| `pnpm typecheck`            | TypeScript across every package.                                                            |
| `pnpm db:migrate`           | Applies migrations in development, and creates a new one after a change to `schema.prisma`. |
| `pnpm db:deploy`            | Applies migrations without creating any. For production.                                    |
| `pnpm owner:create`         | Creates the first account. See above.                                                       |
| `pnpm owner:reset-password` | Prints a one-time password reset link: `pnpm owner:reset-password --email you@example.com`. |

The first time you run the end-to-end tests, install their browser with `pnpm --filter @chores/e2e exec playwright install chromium`.

## Tests

```bash
docker compose up -d
pnpm test          # 584 API tests and 225 web tests
pnpm build
pnpm test:e2e      # 71 journeys in a real browser
```

- **The scheduling engine** (`apps/api/src/engine`) is pure functions with no database, and has the densest tests: every repeat pattern, month limits, skips, snoozes, away dates, and both rotation rules.
- **API integration tests** (`apps/api/test`) start the whole app against a real PostgreSQL database and a clock they control. `isolation.int-spec.ts` goes through every route to check that one household cannot reach another's data. If you add a route and leave it out of that table, the test fails.
- **Web tests** cover the form rules, the check-off sheet, the chore list, the calendar and report logic, the timer bar, and the assistant's cards.
- **End-to-end tests** (`e2e/tests`) start the built app and drive it in Chromium: signing in, invitations, chores, checking off, two people at once, the calendar, settings, a project timed from plan to report, people named on a project and its steps, steps planned for a day and ticked off in Coming up, templates saved and started from, the To buy list, search inside projects, new areas and tags from Projects, the Household page in Projects, each app's own feedback, Today and the calendar in both apps, and automated accessibility checks in light and dark mode.

Both test suites rebuild the test database on every run. They refuse to touch a database whose name does not contain `test`.

## How the code is organized

```
apps/api/src
  engine/      The scheduling rules, as pure functions. Start here to understand the app.
  modules/     One folder per feature: auth, households, chores, activity (check-off,
               skip, snooze), views, reports, live, google-calendar, assistant, projects,
               time (timers and time entries), and a few more.
  common/      Guards, the error format, date helpers, encryption.
  cli/         The two command-line scripts.
apps/web/src
  features/    One folder per screen or group of screens.
  components/  The pieces screens are built from: buttons, fields, sheets, the dish.
  lib/         The API client, query keys, and date and wording helpers.
packages/shared/src
               The types for every request and response, and the limits.
```

A few rules hold everywhere, and are worth knowing before changing anything:

- **The household comes from the session, never from the request.** Every query filters by it. Something in another household is "not found", not "forbidden".
- **Nothing derived is stored.** When a chore is next due, whose turn it is, and how urgent it is are worked out from the chore and its history each time they are read. There is no "next due" column to fall out of step.
- **Schedule dates have no time of day.** They are `YYYY-MM-DD` throughout, and the household's time zone decides what "today" is. The web app takes today's date from the server, not from the device.
- **Services never read the clock directly.** They ask an injected `Clock`, which tests replace.
- **The live connection carries no data.** It says what changed, and the browser fetches it through the normal API, so permissions are checked in one place.
- **Every write must carry an `X-Requested-With` header**, which a form on another site cannot add. The web app's API client adds it.
