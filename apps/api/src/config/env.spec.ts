import { validateEnv } from './env.js';

const KEY = Buffer.alloc(32, 7).toString('base64');
const DEV_KEY = 'ZGV2LW9ubHkta2V5LWRvLW5vdC11c2UtaW4tcHJvZCE=';

const production = (overrides: Record<string, string | undefined> = {}) => ({
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://app@db/chores',
  APP_URL: 'https://chores.example.com',
  TOKEN_ENCRYPTION_KEY: KEY,
  ...overrides,
});

describe('validateEnv', () => {
  it('accepts a complete production environment', () => {
    const env = validateEnv(production());
    expect(env).toMatchObject({
      nodeEnv: 'production',
      port: 3000,
      appUrl: 'https://chores.example.com',
      googleClientId: null,
      authRateLimit: 5,
      backgroundJobs: true,
      trustProxy: 0,
      usingDevKey: false,
    });
    expect(env.tokenEncryptionKey).toHaveLength(32);
  });

  it('needs only a database in development, and says the development key is in use', () => {
    const env = validateEnv({ DATABASE_URL: 'postgresql://localhost/chores' });
    expect(env).toMatchObject({
      nodeEnv: 'development',
      appUrl: 'http://localhost:3000',
      usingDevKey: true,
    });
  });

  it('lists everything that is wrong at once', () => {
    expect(() => validateEnv({ NODE_ENV: 'production' })).toThrow(
      /DATABASE_URL is required[\s\S]*APP_URL is required in production[\s\S]*TOKEN_ENCRYPTION_KEY is required in production/,
    );
  });

  it('refuses a NODE_ENV it does not know, instead of treating it as development', () => {
    for (const value of ['prod', 'staging', 'Production']) {
      expect(() => validateEnv(production({ NODE_ENV: value }))).toThrow(/NODE_ENV must be one of/);
    }
  });

  it('refuses the development key in production, even when it is set on purpose', () => {
    expect(() => validateEnv(production({ TOKEN_ENCRYPTION_KEY: DEV_KEY }))).toThrow(
      /development key/,
    );
  });

  it('accepts a key as base64 or as hex, and nothing of another length', () => {
    expect(
      validateEnv(production({ TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32) })).tokenEncryptionKey,
    ).toHaveLength(32);
    expect(() => validateEnv(production({ TOKEN_ENCRYPTION_KEY: 'too-short' }))).toThrow(
      /must be 32 bytes/,
    );
  });

  it('needs HTTPS in production, except on this machine', () => {
    expect(() => validateEnv(production({ APP_URL: 'http://chores.example.com' }))).toThrow(
      /https/,
    );
    expect(validateEnv(production({ APP_URL: 'http://localhost:3000' })).appUrl).toBe(
      'http://localhost:3000',
    );
    expect(validateEnv(production({ APP_URL: 'http://127.0.0.1:3000/' })).appUrl).toBe(
      'http://127.0.0.1:3000',
    );
  });

  it('keeps only the origin of APP_URL, in its normal spelling', () => {
    expect(validateEnv(production({ APP_URL: 'HTTPS://Chores.Example.com/' })).appUrl).toBe(
      'https://chores.example.com',
    );
    expect(
      validateEnv(production({ APP_URL: 'https://chores.example.com:8443/app/' })).appUrl,
    ).toBe('https://chores.example.com:8443');
    expect(() => validateEnv(production({ APP_URL: 'not a url' }))).toThrow(
      /APP_URL must be a URL/,
    );
  });

  it('takes an address of its own for Projects, if given, held to the same rules', () => {
    expect(validateEnv(production({})).projectsUrl).toBeNull();
    expect(
      validateEnv(production({ PROJECTS_URL: 'HTTPS://Projects.Example.com/' })).projectsUrl,
    ).toBe('https://projects.example.com');
    expect(
      validateEnv(production({ PROJECTS_URL: 'http://projects.localhost:3100' })).projectsUrl,
    ).toBe('http://projects.localhost:3100');
    expect(() => validateEnv(production({ PROJECTS_URL: 'http://projects.example.com' }))).toThrow(
      /PROJECTS_URL must start with https/,
    );
    expect(() => validateEnv(production({ PROJECTS_URL: 'nope' }))).toThrow(
      /PROJECTS_URL must be a URL/,
    );
  });

  it('needs both Google settings or neither', () => {
    expect(() => validateEnv(production({ GOOGLE_CLIENT_ID: 'id' }))).toThrow(
      /must be set together/,
    );
    expect(
      validateEnv(production({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' })),
    ).toMatchObject({
      googleClientId: 'id',
      googleClientSecret: 'secret',
    });
  });

  it('switches the assistant off by default, and needs a key when a provider is set', () => {
    expect(validateEnv(production())).toMatchObject({
      aiProvider: null,
      aiModel: null,
      aiApiKey: null,
      aiHourlyLimit: 30,
      appVersion: null,
    });
    expect(() => validateEnv(production({ AI_PROVIDER: 'anthropic' }))).toThrow(/AI_API_KEY/);
    expect(() => validateEnv(production({ AI_PROVIDER: 'someone', AI_API_KEY: 'k' }))).toThrow(
      /AI_PROVIDER must be one of anthropic/,
    );
    expect(() => validateEnv(production({ AI_HOURLY_LIMIT: '0' }))).toThrow(/AI_HOURLY_LIMIT/);
    expect(
      validateEnv(
        production({ AI_PROVIDER: 'Anthropic', AI_API_KEY: 'k', AI_MODEL: 'claude-sonnet-5-5' }),
      ),
    ).toMatchObject({ aiProvider: 'anthropic', aiModel: 'claude-sonnet-5-5', aiApiKey: 'k' });
    expect(validateEnv(production({ APP_VERSION: 'abc1234' })).appVersion).toBe('abc1234');
  });

  it('reads how many proxies to trust, and trusts none by default', () => {
    expect(validateEnv(production({ TRUST_PROXY: '1' })).trustProxy).toBe(1);
    for (const value of ['-1', 'true', '1.5', '99']) {
      expect(() => validateEnv(production({ TRUST_PROXY: value }))).toThrow(/TRUST_PROXY/);
    }
  });

  it('checks the port, the log level, and the rate limit', () => {
    expect(() => validateEnv(production({ PORT: '70000' }))).toThrow(/PORT/);
    expect(() => validateEnv(production({ LOG_LEVEL: 'loud' }))).toThrow(/LOG_LEVEL/);
    expect(() => validateEnv(production({ AUTH_RATE_LIMIT: '0' }))).toThrow(/AUTH_RATE_LIMIT/);
    expect(validateEnv(production({ BACKGROUND_JOBS: 'false' })).backgroundJobs).toBe(false);
  });

  it('treats an empty value as not set', () => {
    expect(
      validateEnv(production({ GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '  ' })).googleClientId,
    ).toBeNull();
  });
});
