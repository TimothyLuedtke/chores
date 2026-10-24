# Chores

A web app for sharing household chores. Each chore has a schedule and someone whose turn it is. Checking one off takes a single press, and the people you live with see the change at once.

It replaces a Google Sheet and an AppSheet front end, and it is also a working example of a NestJS API with a React front end.

| Today, on a phone                                                             | One chore                                                                     | The calendar, in dark mode                                                          |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| <img src="docs/screenshots/today-phone.png" width="240" alt="The Today list"> | <img src="docs/screenshots/chore-phone.png" width="240" alt="A chore's page"> | <img src="docs/screenshots/calendar-phone-dark.png" width="240" alt="The calendar"> |

<img src="docs/screenshots/calendar-wide.png" width="760" alt="The calendar on a wide screen, with expected repeats and finished chores switched on">

## What it does

- **Chores with real schedules.** Every N days, weeks, months, or years, counted from when the chore was last done or from when it was due. Or fixed days of the week, a day of the month, or "the last Friday". Or as needed, or just once. Any of them can be limited to certain months.
- **Fair turns.** A chore belongs to one person, to anyone, or to a rotation. A rotation goes in order, or to whoever has done the chore least.
- **One press to check off.** "Someone else did it", "we did it together", an earlier date, and the minutes it took are one step further in. Every check-off has an Undo.
- **Parts.** A big chore can list steps to tick off along the way. The ticks clear each time the chore is done.
- **Skip, snooze, and away dates**, none of which changes whose turn it is.
- **Views.** Today, the full list with sorting, filters, and a forgiving search, by area, by tag, and the as-needed list.
- **Search** that forgives typos ("vaccum", "laundy"), finds a chore by its name, area, tags, or notes, and suggests as you type: chores to open, areas, tags, and people to filter by, recent searches, and the closest name when nothing matches. Press `/` to search on a computer.
- **Tidy up.** The broom on the Chores page counts the chores missing an area, tags, or a time, and opens all of them in one sheet to fill in and save together, with a new tag added on the spot. Where the assistant is set up, **Ask the assistant** hands the whole job to it: areas and tags, and its guess at each missing time, as cards to check.
- **A calendar** with month, week, and list layouts, and filters that are saved for each person. It shows chores and project steps planned for a day, with a switch for chores, projects, or both (gone when there is no Projects app).
- **Today and the calendar in both apps.** Chores and Projects show the same Today and calendar: chores due and project steps planned or late, each ticked off where it is. In Projects a chore opens on its own page there, with **Edit in Chores** for changing it; in Chores a step opens its project in Projects.
- **Projects**, a sister app for one-off work such as setting up a homelab, at an address of its own: a checklist of steps with estimates, notes, and who is on each, supplies, a dated log, projects inside projects, and timers. See [Projects](#projects).
- **Reports.** Time spent on chores, projects, or both, by person, area, tag, project, or over time, narrowed to certain people, areas, tags, or projects; the split against a target; and what is coming up.
- **Google Calendar**, optional and per person. Chores are copied one way into a calendar of their own.
- **Feedback.** A place for the household's suggestions, notes, and problem reports, with a status and a reply on each. Every error the app shows has a **Report this** link that brings what led up to it along.
- **An assistant**, optional. A short conversation, typed or spoken, in which an AI model proposes new chores, changes to existing ones, and check-offs ("I did the dishes, Timberly took out the trash") as cards you can adjust and confirm. In Projects it plans projects, keeps them up to date, and logs time.
- **Live updates** between everyone in the household.
- **Installable** on a phone's home screen, with light and dark modes.

Several households can share one copy of the app. Their data is kept apart.

## How it is built

| Part              | What                                                                              |
| ----------------- | --------------------------------------------------------------------------------- |
| `apps/api`        | NestJS 12 on Node 22. REST under `/api/v1`, Socket.IO for live updates.           |
| `apps/web`        | React 19 with Vite, React Router, TanStack Query, and Tailwind CSS 4.             |
| `packages/shared` | The types and small helpers both sides use, so they cannot drift apart.           |
| `e2e`             | Playwright tests that drive the built app in a browser.                           |
| Database          | PostgreSQL, through Prisma 7.                                                     |
| Tests             | Vitest for the API and the web app, Playwright end to end, axe for accessibility. |
| Lint and format   | oxlint and Prettier.                                                              |

In production one process serves everything: the API, the live connection, and the built web app as static files.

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

## Settings

Everything is set through environment variables. In development they are read from `.env` at the root of the repository. `.env.example` describes each one.

| Variable                                    | Needed              | What it is                                                                                                     |
| ------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                              | Always              | The PostgreSQL connection string.                                                                              |
| `APP_URL`                                   | In production       | The address people open, such as `https://chores.example.com`. Must be `https://` in production.               |
| `PROJECTS_URL`                              | For Projects        | Projects' own address, such as `https://projects.example.com`. The same app shows Projects there.              |
| `TOKEN_ENCRYPTION_KEY`                      | In production       | 32 random bytes, from `openssl rand -base64 32`. Encrypts Google tokens and invite links in the database.      |
| `NODE_ENV`                                  | In production       | `production`. The Docker image sets it. Anything other than `development`, `test`, or `production` is refused. |
| `TRUST_PROXY`                               | Behind a proxy      | How many proxies sit in front of the app. `0` by default. Most managed hosts need `1`. See below.              |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | For Google Calendar | Leave both empty to switch the feature off.                                                                    |
| `AI_PROVIDER` / `AI_API_KEY`                | For the assistant   | `anthropic` and its API key. Leave `AI_PROVIDER` empty to switch the feature off. See below.                   |
| `AI_MODEL`                                  | No                  | The provider's model. `claude-haiku-5-5` by default for Anthropic.                                             |
| `AI_HOURLY_LIMIT`                           | No                  | Requests one member may send to the AI provider per hour. `30` by default.                                     |
| `PORT`                                      | No                  | `3000` by default.                                                                                             |
| `LOG_LEVEL`                                 | No                  | `error`, `warn`, `log` (the default), `debug`, or `verbose`.                                                   |
| `AUTH_RATE_LIMIT`                           | No                  | Sign-in, sign-up, and link attempts allowed per minute from one address. `5` by default.                       |
| `RUN_MIGRATIONS`                            | No                  | Docker image only. Set to `false` if your host applies migrations as its own step.                             |

**About `TRUST_PROXY`.** The sign-in rate limit counts attempts per visitor address. Behind a load balancer every request seems to come from the load balancer, and the real address arrives in a header. `TRUST_PROXY=1` tells the app to believe that header from one proxy. Leave it at `0` when the app is reached directly, or anyone could fake the header and dodge the limit.

## Accounts and invitations

Nobody can sign up without a link.

1. **You create the first account** on the server with `pnpm owner:create`. That account is the _app owner_ and an admin of its own household.
2. **Each household has an invite link**, on the Household page. Anyone who opens it can create an account and join, so send it only to the people you live with. An admin can replace the link at any time, and the old one stops working. Removing a member replaces it too.
3. **The app owner can invite other households** with "Make a sign-up link" at the bottom of the Household page. Each link works once and lasts 14 days. A new household sees none of yours.

The app sends no email. If someone forgets their password, an admin of their household makes a reset link under Household, in the menu beside the member's name, and passes it on. A link works once and lasts 24 hours.

If the only admin of a household is locked out, or the app owner is, make the link on the server:

```bash
pnpm owner:reset-password --email you@example.com
```

In a deployed container the same scripts are `node dist/cli/create-owner.js` and `node dist/cli/reset-password.js`, run in `/app/api`.

## Google Calendar

This is optional. Without it everything else works, including the calendar inside the app.

When a member connects, the app creates one calendar named "Chores" in their Google account and keeps it up to date: a daily summary event for the coming week, and separate events for chores marked to have their own. It asks only for permission to manage calendars it created itself, so it cannot see or change anything else. Changes made in Google do not come back.

To switch it on you need a Google Cloud project of your own:

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project and enable the **Google Calendar API**.
2. Under **Google Auth Platform**, set up the consent screen. Choose **External** unless everyone is in one Google Workspace.
3. Add these scopes: `https://www.googleapis.com/auth/calendar.app.created`, `openid`, and `email`.
4. Create an **OAuth client ID** of type **Web application**. Add this authorised redirect URI, with your own address in place of the example:
   `https://chores.example.com/api/v1/google/callback`
   For local development add `http://localhost:5173/api/v1/google/callback` as well.
5. Put the client ID and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and restart.
6. **Publish the app** on the consent screen page. While it is in "Testing", only the test users you list can connect, and Google ends each connection after seven days.

## Feedback

**More → Feedback** (or the side rail) lists the household's suggestions, notes, and problem reports, newest first, with who wrote each and its status: New, Planned, Done, or Won't do. Admins set the status and can reply; whoever wrote one, or an admin, can remove it. A badge counts what others added or changed since you last looked. Admins can **Copy open items** as plain text, to paste into a conversation about fixing them.

Chores and Projects each keep their own feedback: whatever is sent from an app is listed, counted, and marked seen in that app only (`app` on the feedback, `?app=PROJECTS` on the list, summary, and seen requests; Chores when left out). Feedback from before Projects had its own is Chores'.

- **Reporting a problem where it happens.** Every error the app shows (an error note, an error toast, or a failed reply or card in the assistant) has **Report this**, which opens the form there with that error filled in.
- **What led up to it.** For this browser tab only, the app remembers the last ten screens visited and errors shown, in session storage, cleared when the tab closes. A problem report lists them with checkboxes, so the person sees and chooses what is sent. A form's own complaints, such as a missing name, are not counted as errors.
- **Added by the server:** the running version (`APP_VERSION`) and the browser, from the request itself.
- **Who sees what.** Members see their own household's feedback, and only that; another household's is not found.

## Projects

Projects is a second app for one-off work: "Set up the homelab", "Paint the hall". The same server and database serve it at an address of its own, set by `PROJECTS_URL`: the web app shows Projects whenever its address starts with `projects.` (in development, `http://projects.localhost:5173`, since browsers send every `*.localhost` name to this machine). It has its own screens at the root of that address, its own tab bar (Today, Projects, Calendar, To buy, More on a phone, with Time, Reports, By area, By tag, Lists, and Household under More; the desktop rail has them all), its own green mark and web manifest, so it installs to a phone as an app of its own, and its own sign-in with the same account, since each address keeps its own session. Chores holds no Projects screens apart from the shared Today and calendar; More and Lists link to the Projects address, and old `/projects/…` links on the Chores address are sent on to it.

- **A project** has a status (Planned, In progress, Done, which fill in its start and finish dates), notes, the people involved, an area and tags from the same lists chores use, a date it is hoped to be done by, and a checklist of **steps**, each with an estimate, the day it is planned for, notes, its own people, its own area and tags if they differ, and a tick. The project's notes and every step's notes show on the project's page, and are written or changed right there. **Edit project** changes the steps too: renamed, re-estimated, moved, added, or taken out, saved with the rest of the project; a step taken out keeps its tracked time on the project, and a step someone added meanwhile is kept.
- **Duplicating and templates.** **Duplicate** (in a project's menu) copies a project with its notes, area, tags, people, steps (minutes, notes, people, area, tags), and supplies (none got yet), and the projects inside it unless left out; never its time, log, ticks, start and finish dates, related projects, or chores. Given a **Starting on** day, the copy's step days and target date move together so the earliest lands on it; without one, it has no days. **Save as template** makes such a copy as a template and leaves the project as it is. Templates are listed apart, keep their days as they were, are never timed, ticked, or given a status, and are left out of Coming up, reports, chores, and the assistant; a project made inside a template is part of it. **Start a project** on a template, or a template under **New project**, makes a project from it.
- **Search.** The search box on the Projects list matches project names as you type, and below them, **Found inside**: steps (names and notes), supplies (names, where, and notes), project notes, and the log, with the words marked. Every word must appear in the same field, in any case. Archived projects and templates are found and marked. A result opens its project scrolled to the step, supply, or log entry, which is briefly highlighted and given focus.
- **To buy.** A tab listing every supply not yet got from projects still under way (not done, archived, or templates), by project or by where to get it, with what it all comes to. **Where** is a store's name or a link: names group whatever their case, links group by their site and open in a new tab, and only `http` and `https` addresses become links. Ticking one there marks it got on its project too.
- **Coming up.** The top of the Projects list shows steps that are late or planned for the coming week, from every project still under way (not done or archived), soonest first, with their project, people, and "Today", "Tomorrow", a weekday, or "2 days late" in red. **Mine** narrows it to steps you are named on. Steps can be ticked off right there. A step's day is set in its sheet or on the edit page, and shows beside it in the checklist until it is done.
- **Areas and tags.** New ones are made right in the project form and a step's sheet (**New area…** in the Area menu, a box under Tags; one typed but never added is added on saving), or on Projects' own **By area** and **By tag** pages, which list the projects under way in each. They are the household's one set, shared with Chores. **Lists** in Projects has the areas and tags, without Chores' repeat presets.
- **One household.** Projects is the same household as Chores. Its **Household** page shows the same members, invite link, name, and time zone, says so, and links to the other app's; an invite made in Projects joins from Projects' address. The target split is about chores, so only Chores shows it.
- **Who's involved.** A project and each of its steps can name people from the household. Whoever makes a project starts out on it. Anyone named on a step is on the project too, and stays on it while they are on a step. The project's people show on its page (changed there with **Change**), as initials on the list, and as initials beside each step. Someone made inactive stays where they were named, but cannot be named anew. Naming people is separate from timing: time belongs to whoever ran the timer or logged it. Steps are one level deep: a step that needs steps of its own becomes a project inside this one (**Make it a project**), and stays linked to its step.
- **Projects inside projects.** A project can be part of a bigger one ("Build the Chores app" inside "Set up the homelab") and still be a project of its own. Its time adds up into the bigger one. Up to six levels, never in a loop. **Related** projects are a "see also" whose time stays apart.
- **Supplies** (what, how many, where to get it, cost, which step), ticked as they are got, with a running total; a **log** of dated entries written before, during, and after, each editable by its writer or an admin; and the **chores** that belong to the project, which still show on Today like any chore.
- **Timers.** ▶ on a project or a step starts the signed-in person's timer. Its start is the server's clock, so it survives a reload and reads the same on every device, and a bar on every Projects screen shows it running, with pause and stop. Each person has one running timer, which the database enforces even when two devices race: starting another stops the first at the same moment. A project still being planned goes in progress when it is first timed. Past eight hours the bar asks whether work is still going and offers **Stop at…**; past twelve the server stops it at the twelve-hour mark and marks the entry for the person to correct.
- **Sharing time between steps.** No one needs to stop and start a timer at every step: time on the project as a whole can be shared out afterwards. Stopping a project's timer offers **Share between steps** in the bar, and any finished entry offers it too; each step gets the minutes it roughly took, and the rest stays on the project. The entry becomes one entry per step, back to back in the same span, so the day and the total are unchanged.
- **Time** can also be added by hand, for yourself or someone else, and any entry corrected or removed by anyone in the household, as with check-offs. One person's entries never overlap, so every minute counts once. The **Time** tab is a timesheet by period and person.
- **What it adds up.** Each project shows the time tracked on it and, with the projects inside it, in all; each step shows its own. Reports count project time beside chores (see below).
- **Old project labels.** Projects grew out of the label chores could carry. Each existing label became a project with no steps (done if it was archived, otherwise in progress), and its chores kept it.

### Reports and project time

The **Time** report counts check-offs, tracked project time, or both, over a period, and can be narrowed to certain people (only their share of anything done together), areas, tags, or projects (with the projects inside them, and their chores). It breaks time down by area, tag, what was done (a chore or a step), project, or over time by day, week, or month. Check-offs and time entries are different records, so adding them up never counts the same minutes twice. Grouping by project puts each minute under one project only: the top of its tree, or, with one project chosen, the part of it the minute was spent on. A chore with two tags still counts under each tag, and the report says so. **Fair share** counts chores only, unless asked to count projects too: building an app is not housework. In the Projects app, Reports is the Time report counting projects.

## The assistant

When an AI provider is set up, a sparkles button appears on Today, the Chores list, New chore, and each chore's edit screen. It opens a conversation. Someone types, or presses the microphone and talks, and the assistant answers in a sentence or two with a card for each chore it would add or change. A change shows the chore before and after.

- **Cards are drafts.** Pressing a card opens the normal chore form with it filled in, to adjust anything; **Done** puts that version back in the conversation. **Save** on a card, or **Save all** under the conversation, saves through the usual chore endpoints. Nothing is saved before that, and the assistant never archives a chore.
- **Areas and tags.** Every chore it proposes gets an area (the whole-home one for jobs like the trash) and the tags that fit. When nothing fits, it may propose a new area or up to three new tags, shown on the card as "(new)" and made only when the card is saved; a name that already exists, in any case, is reused, so **Save all** makes each new one once. The chore form opened from a card lists the new names, each of which can be turned off. "Give every chore an area and tags" asks for a change card for each chore missing either, touching nothing else.
- **Names.** It names chores as an action and then what it is done to, in sentence case: "Vacuum the kitchen", "Clean the toilet". The room is in the name when the same job happens in more than one place, even though the area says it too, because the name is what shows on its own in lists, the calendar, and reminders. "Make the names of all my chores consistent" asks for a rename card for each chore that doesn't follow this.
- **Estimates.** It sets how long a chore takes only when told, or when asked to estimate: then it proposes a typical time for each chore without one, rounded to 5 minutes, as guesses to adjust. The broom's **Ask the assistant** asks for exactly that, plus areas and tags.
- **Saying what's been done** gives a **Mark done** card for each chore: who did it (the speaker, someone else, or several people together), the day, and, when it was someone else's turn, whose. Pressing it opens the usual check-off sheet to adjust those. **Mark done** checks it off through the usual endpoint, naming the occurrence the card was about, so a chore someone checked off in the meantime is refused rather than counted twice. A marked card has an **Undo**.
- **It is a conversation.** Each message carries the conversation so far and the cards not yet saved, so "make that one weekly instead" revises the card in place. Opened from a chore's edit screen, "this" means that chore, and the form reloads if a change to it is saved from the conversation. The conversation lasts for the browser tab, until **Start over**.
- **Suggested replies.** Each reply comes with up to three short things you're likely to say next, as chips above the text box: "I did it today" after a new chore, "Timberly helped" after a check-off, or the likely answers to a question it asked. A tap sends one as your message.
- **Speech to text** uses the browser's own speech recognition, where it has it (Chrome, Edge, Safari; not Firefox, and Brave turns it off, which the app then says). Chrome sends the audio to Google to transcribe, and Safari to Apple or the device. The phone keyboard's microphone works everywhere.
- **The talk link, `/talk`,** opens Today with the assistant already listening, in voice mode: a pause of about a second and a half in speech sends what was said, and a large microphone button offers the next turn. Typed words still wait for Send. Where the browser will only listen after a tap (Safari, or a blocked microphone), the button is there instead. Settings has a **Talk to the assistant** section with the link and how to launch it: an iPhone Shortcut (home screen, Action Button, Back Tap, or Siri), the installed app's **Talk** shortcut on Android (touch and hold its icon; only when installed from Chrome, since other browsers add a plain shortcut), or a bookmark.
- **What leaves the server:** the conversation, the unsaved cards, today's date and time zone, and the household's member names and the names, schedules, and turn order of its chores, areas, and tags, with whose turn each chore is now and the last day it was done. Nothing about accounts is sent, and no history beyond that last day. The words are not logged.
- **What comes back is checked** like any other request: a proposal that names a chore, person, area, or tag outside the household, or would not save, becomes a "Not done" note instead.
- **About projects.** Opened from Projects, the assistant has a conversation of its own, with its own instructions. It plans a project (its steps in order, with estimates when asked, and supplies), changes one (its fields, new steps, renamed, re-estimated, or ticked steps, new supplies, and a log entry, all on one card per project), and logs time ("two hours on the rack last night"). Without a time of day, today's time is placed to end now and an earlier day's to start at noon, and the card says it is a guess. A new-project card opens a form to adjust it, steps one per line; a time card opens who, day, from, and to; a change card is adjusted by asking again. Logged time can be undone from its card. It sends the household's member, area, tag, and project names, and for the project open, its notes, steps, supplies, and latest log entries; never chores.
- **Providers.** The AI sits behind one small interface (`apps/api/src/modules/assistant/ai-provider.ts`): instructions and a JSON Schema in, JSON out. Anthropic is the only provider so far, using structured outputs so the answer always has the right shape. Another provider is one class and one case in `assistant.module.ts`.

To switch it on, set `AI_PROVIDER=anthropic` and `AI_API_KEY` to a key from the [Anthropic Console](https://console.anthropic.com/), and restart. A key in a workspace with a monthly spend limit keeps the cost predictable; each request costs a fraction of a cent with the default model.

## Tests

```bash
docker compose up -d
pnpm test          # 558 API tests and 198 web tests
pnpm build
pnpm test:e2e      # 65 journeys in a real browser
```

- **The scheduling engine** (`apps/api/src/engine`) is pure functions with no database, and has the densest tests: every repeat pattern, month limits, skips, snoozes, away dates, and both rotation rules.
- **API integration tests** (`apps/api/test`) start the whole app against a real PostgreSQL database and a clock they control. `isolation.int-spec.ts` goes through every route to check that one household cannot reach another's data. If you add a route and leave it out of that table, the test fails.
- **Web tests** cover the form rules, the check-off sheet, the chore list, the calendar and report logic, the timer bar, and the assistant's cards.
- **End-to-end tests** (`e2e/tests`) start the built app and drive it in Chromium: signing in, invitations, chores, checking off, two people at once, the calendar, settings, a project timed from plan to report, people named on a project and its steps, steps planned for a day and ticked off in Coming up, templates saved and started from, the To buy list, search inside projects, new areas and tags from Projects, the Household page in Projects, each app's own feedback, Today and the calendar in both apps, and automated accessibility checks in light and dark mode.

Both test suites rebuild the test database on every run. They refuse to touch a database whose name does not contain `test`.

## Deploying

The app is one container plus a PostgreSQL database. Any host that runs a Dockerfile and keeps WebSocket connections open will do, such as Render, Fly.io, or Railway.

1. Create a PostgreSQL database.
2. Deploy this repository with its `Dockerfile`.
3. Set `DATABASE_URL`, `APP_URL` (your `https://` address), `TOKEN_ENCRYPTION_KEY`, and usually `TRUST_PROXY=1`.
4. Point the host's health check at `/api/v1/health`.
5. Once it is running, create the first account in the container's shell:

   ```bash
   cd /app/api
   OWNER_PASSWORD='a long password of your own' node dist/cli/create-owner.js \
     --email you@example.com --name "Tim" --household "Our home" --timezone America/Chicago
   ```

The container applies any new migrations each time it starts, then starts the app. That is safe to repeat.

To try the production image on your own machine: `docker compose --profile app up --build`, then open http://localhost:3000.

**Run one instance.** Live updates and the sign-in rate limit are kept in the memory of one process. A second instance would work, but people connected to different instances would not see each other's changes until they refreshed.

**Back up the database.** It is the only place anything is kept. Most managed PostgreSQL services do this for you.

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

The original feature specification and build notes are kept outside this repository. Where the code and those notes differ, the code and its tests are right.

## Limits and known gaps

- **Email addresses are not verified.** The app sends no email, so it cannot check that an address belongs to the person signing up. Invitations are what keep strangers out.
- **Limits per household:** 50 members, 500 chores that are not archived, 50 parts per chore, 200 each of areas, tags, and presets, and 1,000 projects with 200 steps and 200 supplies each. One time entry is 24 hours at most. They are in `packages/shared/src/limits.ts`.
- **No reminders.** There are no push notifications or emails. Google Calendar's own notifications can stand in.
- **Removing a member cannot be fully undone.** Bringing them back restores the person, not the chores and rotations they were taken off.
- **Offline is read-only at best.** The app opens without a connection and says so, but it cannot check anything off until it is back online.

## What has not been tried yet

This was built and tested in a sandbox that could not do everything. These parts are written and reviewed, but have not been run for real:

- **The Docker image has not been built.** The same steps were run by hand outside Docker, and the result was started in production mode and checked. The image itself, and the CI workflow in `.github/workflows/ci.yml`, have not run.
- **`prisma migrate` has not been run through the Prisma command line.** The sandbox could not download Prisma's migration engine. The first migration was generated by that same engine, loaded another way, and both test suites create their database from it on every run. Expect `pnpm db:migrate` to apply it cleanly, and treat any complaint from it as a real finding.
- **Google's servers have never been called.** The Google Calendar feature is tested against a stand-in that behaves as Google's documentation says. Connecting a real account is the first true test of it.
- **Projects has not been installed on a phone.** Its manifest and icons are tested in the browser, not on an iPhone's or Android's home screen.
- **The one-timer-per-person index uses a Prisma preview feature** (`partialIndexes`). The migration it generated is checked, and Prisma sees no drift, but a preview can change between Prisma releases: check it when upgrading.
- **The assistant has had little real use.** Its checks and the conversation are tested against a stand-in provider, and the key was checked against Anthropic. Real conversations are the test of the instructions, especially revising earlier cards. The projects instructions have not met the real model at all yet.
- **Installing to a phone's home screen** has been checked only as far as the browser's own rules: the manifest, the icons, and the service worker are in place.
