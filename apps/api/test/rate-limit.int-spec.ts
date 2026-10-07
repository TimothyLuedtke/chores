// This file needs a low limit, so it sets the environment before the app's
// configuration is loaded, and imports the app only after that.
process.env.AUTH_RATE_LIMIT = '3';

describe('rate limiting', () => {
  it('limits sign-in attempts and token lookups, and leaves other routes alone', async () => {
    const { createTestApp } = await import('./support/app.js');
    const { anonymous, createHousehold } = await import('./support/factory.js');
    const t = await createTestApp();
    try {
      await t.resetDb();
      const home = await createHousehold(t);
      const attempt = () =>
        anonymous(t).post('/auth/login', { email: home.admin.email, password: 'a wrong password' });

      for (let i = 0; i < 3; i++) await attempt().expect(401);
      const limited = await attempt().expect(429);
      expect(limited.body).toMatchObject({ statusCode: 429, code: 'RATE_LIMITED' });

      // Token lookups have their own count.
      for (let i = 0; i < 3; i++) await anonymous(t).get('/invites/nope').expect(404);
      await anonymous(t).get('/invites/nope').expect(429);

      // Signed-in routes are not throttled.
      for (let i = 0; i < 10; i++) await home.admin.client.get('/members').expect(200);
    } finally {
      await t.close();
    }
  });
});
