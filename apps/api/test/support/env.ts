// Runs before each integration test file is imported, so the app's
// configuration module sees these values when it validates the environment.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/chores_test';
process.env.APP_URL = 'http://localhost:3000';
process.env.AUTH_RATE_LIMIT = process.env.AUTH_RATE_LIMIT ?? '100000';
process.env.BACKGROUND_JOBS = 'false';
process.env.LOG_LEVEL = 'error';
process.env.GOOGLE_CLIENT_ID = 'test-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
