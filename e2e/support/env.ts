/** The settings the end-to-end run shares between the server it starts and the tests. */
export const PORT = Number(process.env.E2E_PORT ?? 3100);
export const BASE_URL = `http://localhost:${PORT}`;
/** Projects' own address. Browsers send every *.localhost name to this machine. */
export const PROJECTS_URL = `http://projects.localhost:${PORT}`;

/** The same database the API's integration tests use. Its name must contain "test". */
export const DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/chores_test';

/** The app owner the server script creates. Only they can invite new households. */
export const OWNER = {
  email: 'owner@example.com',
  password: 'correct horse battery staple',
  name: 'Olive',
  household: 'Owner House',
};

/** One password for every account the tests create. */
export const PASSWORD = 'a long test password';
