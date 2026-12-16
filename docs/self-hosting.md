# Host it yourself

Chores is one container plus a PostgreSQL database. The `deploy` folder has a Docker Compose setup that runs both, with [Caddy](https://caddyserver.com/) in front for HTTPS if you want it.

- [Try it on your computer first](#try-it-on-your-computer-first)
- [Set it up on a server](#set-it-up-on-a-server)
- [Behind your own reverse proxy](#behind-your-own-reverse-proxy)
- [On a managed host](#on-a-managed-host)
- [Update it](#update-it), [back it up](#back-it-up), and [restore a backup](#restore-a-backup)
- [Accounts and invitations](#accounts-and-invitations)
- [Google Calendar](#google-calendar)
- [All settings](#all-settings)
- [When something goes wrong](#when-something-goes-wrong)

## What you need

- A computer or server with Docker and Docker Compose. Intel, AMD, and 64-bit ARM all work.
- To use it from other devices, an address with HTTPS. The app refuses plain `http://` anywhere but `localhost`, because a sign-in could be read off the network.

## Try it on your computer first

Follow [Try it](../README.md#try-it) in the README. It uses this same setup, without Caddy. Remove the trial and its `.env` before setting up for real on the same machine: `docker compose down -v && rm .env`.

## Set it up on a server

### 1. Point an address at the server

Create a DNS record for the address, such as `chores.example.com`, and open ports 80 and 443 to the server. Caddy needs both to get its certificate. For Projects, add a second address that starts with `projects.`, such as `projects.example.com`.

### 2. Configure and start it

```bash
git clone https://github.com/TimothyLuedtke/chores.git
cd chores/deploy
cp .env.example .env
```

Fill in `.env`: `APP_URL`, `PROJECTS_URL` if you want Projects, `DB_PASSWORD`, and `TOKEN_ENCRYPTION_KEY`. The file says how to make the last two. **Keep a copy of the encryption key somewhere safe:** a restored backup needs the same one.

```bash
docker compose up -d --build --wait
docker compose ps        # app and db should say "healthy"
```

The container creates and updates its own tables each time it starts.

### 3. Create your account

There is no public sign-up page, so the first account is made on the server. Type the password at the prompt, so it stays out of your shell history. It needs at least 10 characters.

```bash
read -rs OWNER_PASSWORD && export OWNER_PASSWORD
docker compose exec -e OWNER_PASSWORD app node dist/cli/create-owner.js \
  --email you@example.com --name "Your name" \
  --household "Our home" --timezone America/Chicago
unset OWNER_PASSWORD
```

Open your address, sign in, and add the starter chores or your own.

### 4. Invite your household

Open **Household**, copy the invite link, and send it to the people you live with. On a phone, add the site to the home screen to use it like an app.

## Behind your own reverse proxy

If you already run Traefik, nginx, Caddy, or a tunnel, leave `COMPOSE_PROFILES` empty in `.env` and point the proxy at `127.0.0.1:3000` (change the port with `APP_PORT`). The proxy must:

- serve both addresses over HTTPS,
- pass WebSocket connections through, which carry the live updates,
- set `X-Forwarded-For`. Keep `TRUST_PROXY` at the number of proxies in front of the app, usually `1`.

## On a managed host

Any host that runs a Dockerfile and keeps WebSocket connections open should do, such as Render, Fly.io, or Railway.

1. Create a PostgreSQL database.
2. Deploy this repository with its `Dockerfile`.
3. Set `DATABASE_URL`, `APP_URL` (your `https://` address), `TOKEN_ENCRYPTION_KEY`, and usually `TRUST_PROXY=1`.
4. Point the host's health check at `/api/v1/health`.
5. Create the first account in the container's shell, in `/app/api`, with the `node dist/cli/create-owner.js` command above.

**Run one instance.** Live updates and the sign-in rate limit are kept in the memory of one process. People connected to different instances would not see each other's changes until they refreshed.

## Update it

Back up first. Then, from the `deploy` folder:

```bash
git pull
docker compose up -d --build
```

## Back it up

The database is the only place anything is kept. From the `deploy` folder:

```bash
docker compose exec -T db pg_dump -U chores -Fc chores > chores-$(date +%F).dump
```

Keep the file somewhere other than the server, along with your `TOKEN_ENCRYPTION_KEY`.

## Restore a backup

On a new server, do steps 1 and 2 above with the same `TOKEN_ENCRYPTION_KEY`, but start only the database. This replaces whatever the database holds:

```bash
docker compose up -d --wait db
docker compose exec -T db pg_restore -U chores -d chores --clean --if-exists < chores-2026-01-31.dump
docker compose up -d --build
```

## Accounts and invitations

Nobody can sign up without a link.

1. **You create the first account** on the server ([step 3](#3-create-your-account)). That account is the _app owner_ and an admin of its own household.
2. **Each household has an invite link**, on the Household page. Anyone who opens it can create an account and join, so send it only to the people you live with. An admin can replace the link at any time, and the old one stops working. Removing a member replaces it too.
3. **The app owner can invite other households** with "Make a sign-up link" at the bottom of the Household page. Each link works once and lasts 14 days. A new household sees none of yours.

The app sends no email. If someone forgets their password, an admin of their household makes a reset link under Household, in the menu beside the member's name, and passes it on. A link works once and lasts 24 hours.

If the only admin of a household is locked out, or the app owner is, make the link on the server, from the `deploy` folder:

```bash
docker compose exec app node dist/cli/reset-password.js --email you@example.com
```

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

## All settings

Everything is set through environment variables. With the `deploy` setup they go in `deploy/.env`; a setting that isn't in `deploy/docker-compose.yml` has to be added there too. In development they are read from `.env` at the root of the repository.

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

## When something goes wrong

Start with `docker compose ps` and `docker compose logs app`.

| What you see                                  | What to check                                                                                                             |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| The app stops with "Invalid environment"      | The lines under it name each setting to fix.                                                                              |
| "APP_URL must start with https://"            | Only `localhost` may use `http://`. Use an HTTPS address.                                                                 |
| The browser warns about the certificate       | `docker compose logs caddy`. The DNS record must point at the server, and ports 80 and 443 must be open.                  |
| Changes don't show up for others until reload | The proxy isn't passing WebSocket connections through.                                                                    |
| Sign-in says there were too many attempts     | Wait a minute. If it happens to everyone at once, `TRUST_PROXY` is probably too low.                                      |
| The database rejects the password             | `DB_PASSWORD` is only used when the database is first created. Put the old one back, or start again with an empty volume. |
