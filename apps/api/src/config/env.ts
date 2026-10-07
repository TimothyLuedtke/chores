/**
 * Reads and validates the environment once at startup. The app refuses to
 * start when a required value is missing or malformed.
 */
export interface Env {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  databaseUrl: string;
  /** The public base URL, used in the Google redirect and in links. No trailing slash. */
  appUrl: string;
  /** 32 bytes. Encrypts Google refresh tokens and household invite tokens. */
  tokenEncryptionKey: Buffer;
  googleClientId: string | null;
  googleClientSecret: string | null;
  logLevel: 'error' | 'warn' | 'log' | 'debug' | 'verbose';
  /** Sign-in, sign-up, and token-lookup attempts allowed per minute, per address. */
  authRateLimit: number;
  /** Where the built web app lives. Null disables static serving. */
  webDistPath: string | null;
  /** Set to false to stop the background jobs, as tests do. */
  backgroundJobs: boolean;
}

const LOG_LEVELS = ['error', 'warn', 'log', 'debug', 'verbose'] as const;
const NODE_ENVS = ['development', 'test', 'production'] as const;

/** A fixed key for development and tests only. Production must set its own. */
const DEV_ENCRYPTION_KEY = 'ZGV2LW9ubHkta2V5LWRvLW5vdC11c2UtaW4tcHJvZCE=';

function parseKey(raw: string): Buffer | null {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return Buffer.from(trimmed, 'hex');
  const fromBase64 = Buffer.from(trimmed, 'base64');
  return fromBase64.length === 32 ? fromBase64 : null;
}

export function validateEnv(raw: Record<string, unknown>): Env {
  const problems: string[] = [];
  const get = (name: string): string | undefined => {
    const value = raw[name];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
  };

  const nodeEnvRaw = get('NODE_ENV') ?? 'development';
  const nodeEnv = (NODE_ENVS as readonly string[]).includes(nodeEnvRaw)
    ? (nodeEnvRaw as Env['nodeEnv'])
    : 'development';
  const isProduction = nodeEnv === 'production';

  const port = Number(get('PORT') ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('PORT must be a port number');

  const databaseUrl = get('DATABASE_URL');
  if (!databaseUrl) problems.push('DATABASE_URL is required');

  let appUrl = get('APP_URL');
  if (!appUrl) {
    if (isProduction) problems.push('APP_URL is required in production');
    appUrl = `http://localhost:${port}`;
  }
  try {
    new URL(appUrl);
  } catch {
    problems.push('APP_URL must be a URL');
  }
  appUrl = appUrl.replace(/\/+$/, '');

  const keyRaw = get('TOKEN_ENCRYPTION_KEY');
  let tokenEncryptionKey: Buffer | null = null;
  if (keyRaw) {
    tokenEncryptionKey = parseKey(keyRaw);
    if (!tokenEncryptionKey) {
      problems.push('TOKEN_ENCRYPTION_KEY must be 32 bytes, written as base64 or 64 hex characters');
    }
  } else if (isProduction) {
    problems.push('TOKEN_ENCRYPTION_KEY is required in production');
  } else {
    tokenEncryptionKey = parseKey(DEV_ENCRYPTION_KEY);
  }

  const googleClientId = get('GOOGLE_CLIENT_ID') ?? null;
  const googleClientSecret = get('GOOGLE_CLIENT_SECRET') ?? null;
  if (Boolean(googleClientId) !== Boolean(googleClientSecret)) {
    problems.push('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together');
  }

  const logLevelRaw = get('LOG_LEVEL') ?? (nodeEnv === 'test' ? 'error' : 'log');
  if (!(LOG_LEVELS as readonly string[]).includes(logLevelRaw)) {
    problems.push(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}`);
  }

  const authRateLimit = Number(get('AUTH_RATE_LIMIT') ?? 5);
  if (!Number.isInteger(authRateLimit) || authRateLimit < 1) {
    problems.push('AUTH_RATE_LIMIT must be a positive whole number');
  }

  if (problems.length > 0) {
    throw new Error(`Invalid environment:\n  - ${problems.join('\n  - ')}`);
  }

  return {
    nodeEnv,
    port,
    databaseUrl: databaseUrl as string,
    appUrl,
    tokenEncryptionKey: tokenEncryptionKey as Buffer,
    googleClientId,
    googleClientSecret,
    logLevel: logLevelRaw as Env['logLevel'],
    authRateLimit,
    webDistPath: get('WEB_DIST_PATH') ?? null,
    backgroundJobs: (get('BACKGROUND_JOBS') ?? 'true') !== 'false',
  };
}
