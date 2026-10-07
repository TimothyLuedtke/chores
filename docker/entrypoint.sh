#!/bin/sh
# Brings the database up to date, then starts the app. Applying migrations is
# safe to repeat: ones already applied are skipped. Set RUN_MIGRATIONS=false
# if your host runs them as a separate release step.
set -e

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  ./node_modules/.bin/prisma migrate deploy
fi

# exec, so the app receives the host's stop signal and can shut down cleanly.
exec node dist/main.js
