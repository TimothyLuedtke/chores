# Chores

A self-hosted web app for sharing household chores. Each chore has a schedule and someone whose turn it is. Checking one off takes a single press, and the people you live with see the change at once.

It replaces a Google Sheet and an AppSheet front end, and it is also a working example of a NestJS API with a React front end.

**[Host it yourself](docs/self-hosting.md)** · [Try it in five minutes](#try-it) · [Work on the code](docs/development.md)

| What needs doing today                                                        | Check off, alone or together                                                                | The calendar, in dark mode                                                          |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| <img src="docs/screenshots/today-phone.png" width="240" alt="The Today list"> | <img src="docs/screenshots/check-off-phone.png" width="240" alt="Choosing who did a chore"> | <img src="docs/screenshots/calendar-phone-dark.png" width="240" alt="The calendar"> |

## A look around

**The calendar** shows what is due, what is late, and when repeats are expected next.

<img src="docs/screenshots/calendar-wide.png" width="760" alt="The calendar on a wide screen, with expected repeats and finished chores switched on">

**Every chore in one list**, with search, sorting, and filters. The fill of each dish shows how close a chore is to due.

<img src="docs/screenshots/chores-wide.png" width="760" alt="The list of all chores">

**Fair share** compares the time each person spent with the split you agreed on.

<img src="docs/screenshots/fair-share-wide.png" width="760" alt="The fair share report, with each person's share against their target">

**Projects**, the sister app, plans one-off work with steps, supplies, and timers.

<img src="docs/screenshots/project-wide.png" width="760" alt="A project with its steps and supplies">

| A chore's page                                                                | Adding a chore                                                                        | Projects on a phone                                                                    |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/chore-phone.png" width="240" alt="A chore's page"> | <img src="docs/screenshots/new-chore-phone.png" width="240" alt="The new chore form"> | <img src="docs/screenshots/projects-phone.png" width="240" alt="A project on a phone"> |

## How it works

1. **Add your chores.** Start from a ready-made list or write your own. Each one gets a schedule, an area of the home, and an owner, a rotation, or "anyone".
2. **Open Today.** It lists what is yours, what anyone can do, and what is late.
3. **Check it off.** One press. The next due date and whose turn is next are worked out from there, and everyone's screen updates.
4. **Adjust when life happens.** Snooze a chore, skip it once, or set the dates someone is away.
5. **See how it's going.** Reports show who did what, and how that compares with your target split.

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
- **Projects**, a sister app for one-off work such as setting up a homelab, at an address of its own: a checklist of steps with estimates, notes, and who is on each, supplies, a dated log, projects inside projects, and timers. See [Projects](docs/projects.md).
- **Reports.** Time spent on chores, projects, or both, by person, area, tag, project, or over time, narrowed to certain people, areas, tags, or projects; the split against a target; and what is coming up.
- **Google Calendar**, optional and per person. Chores are copied one way into a calendar of their own.
- **Feedback.** A place for the household's suggestions, notes, and problem reports, with a status and a reply on each. Every error the app shows has a **Report this** link that brings what led up to it along.
- **An assistant**, optional. A short conversation, typed or spoken, in which an AI model proposes new chores, changes to existing ones, and check-offs ("I did the dishes, Timberly took out the trash") as cards you can adjust and confirm. In Projects it plans projects, keeps them up to date, and logs time.
- **Live updates** between everyone in the household.
- **Installable** on a phone's home screen, with light and dark modes.

Several households can share one copy of the app. Their data is kept apart.

## Try it

You need Docker. This runs the app on your computer with an empty database and freshly made keys. The first build takes a few minutes.

```bash
git clone https://github.com/TimothyLuedtke/chores.git
cd chores/deploy
cat > .env <<EOF
APP_URL=http://localhost:3000
PROJECTS_URL=http://projects.localhost:3000
DB_PASSWORD=$(openssl rand -hex 24)
TOKEN_ENCRYPTION_KEY=$(openssl rand -base64 32)
TRUST_PROXY=0
EOF
docker compose up -d --build --wait
```

Create your account. Type a password of at least 10 characters at the prompt, then press Enter:

```bash
read -rs OWNER_PASSWORD && export OWNER_PASSWORD
docker compose exec -e OWNER_PASSWORD app node dist/cli/create-owner.js \
  --email you@example.com --name "Your name" \
  --household "Our home" --timezone America/Chicago
```

Open http://localhost:3000 and sign in. To remove it all again, data included: `docker compose down -v`.

To run it for real, with HTTPS and backups, follow **[Host it yourself](docs/self-hosting.md)**.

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

## Guides

| Guide                                    | What's in it                                                                        |
| ---------------------------------------- | ----------------------------------------------------------------------------------- |
| [Host it yourself](docs/self-hosting.md) | Setting it up, updating, backups, accounts, Google Calendar, settings, and problems |
| [Projects](docs/projects.md)             | Everything the sister app does, and how its time is reported                        |
| [The assistant](docs/assistant.md)       | What the optional AI assistant can do, and what leaves your server                  |
| [Feedback](docs/feedback.md)             | How a household reports problems and ideas inside the app                           |
| [Development](docs/development.md)       | Running it locally, tests, and how the code is organized                            |

## Limits and known gaps

- **Email addresses are not verified.** The app sends no email, so it cannot check that an address belongs to the person signing up. Invitations are what keep strangers out.
- **Limits per household:** 50 members, 500 chores that are not archived, 50 parts per chore, 200 each of areas, tags, and presets, and 1,000 projects with 200 steps and 200 supplies each. One time entry is 24 hours at most. They are in `packages/shared/src/limits.ts`.
- **No reminders.** There are no push notifications or emails. Google Calendar's own notifications can stand in.
- **Removing a member cannot be fully undone.** Bringing them back restores the person, not the chores and rotations they were taken off.
- **Offline is read-only at best.** The app opens without a connection and says so, but it cannot check anything off until it is back online.

## What has not been tried yet

These parts are written and tested, but have had little or no real use yet:

- **Google's servers have never been called.** The Google Calendar feature is tested against a stand-in that behaves as Google's documentation says. Connecting a real account is the first true test of it.
- **Projects has not been installed on a phone.** Its manifest and icons are tested in the browser, not on an iPhone's or Android's home screen.
- **The one-timer-per-person index uses a Prisma preview feature** (`partialIndexes`). The migration it generated is checked, and Prisma sees no drift, but a preview can change between Prisma releases: check it when upgrading.
- **The assistant has had little real use.** Its checks and the conversation are tested against a stand-in provider, and the key was checked against Anthropic. Real conversations are the test of the instructions, especially revising earlier cards. The projects instructions have not met the real model at all yet.
- **Installing to a phone's home screen** has been checked only as far as the browser's own rules: the manifest, the icons, and the service worker are in place.

## License

[MIT](LICENSE)
