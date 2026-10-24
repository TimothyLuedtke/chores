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
  /**
   * Where the Projects app is served, when it has an address of its own. The
   * same app answers there; this lets its live connection in. No trailing slash.
   */
  projectsUrl: string | null;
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
  /**
   * How many proxies sit in front of the app and can be trusted to report the
   * visitor's address. 0 when the app is reached directly.
   */
  trustProxy: number;
  /** True when the development encryption key is in use. Never in production. */
  usingDevKey: boolean;
  /** Which AI provider reads chores described in words. Null switches the feature off. */
  aiProvider: AiProviderName | null;
  /** The provider's model. Each provider has a default. */
  aiModel: string | null;
  aiApiKey: string | null;
  /** Requests one member may send to the AI provider per hour. */
  aiHourlyLimit: number;
  /** The running version, such as a commit, kept with problem reports. */
  appVersion: string | null;
}

export const AI_PROVIDERS = ['anthropic'] as const;
export type AiProviderName = (typeof AI_PROVIDERS)[number];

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

  // A misspelt NODE_ENV must not quietly become "development", where the
  // safeguards for a real deployment are off.
  const nodeEnvRaw = get('NODE_ENV') ?? 'development';
  if (!(NODE_ENVS as readonly string[]).includes(nodeEnvRaw)) {
    problems.push(`NODE_ENV must be one of ${NODE_ENVS.join(', ')}, not "${nodeEnvRaw}"`);
  }
  const nodeEnv = nodeEnvRaw as Env['nodeEnv'];
  const isProduction = nodeEnv === 'production';

  const port = Number(get('PORT') ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    problems.push('PORT must be a port number');

  const databaseUrl = get('DATABASE_URL');
  if (!databaseUrl) problems.push('DATABASE_URL is required');

  let appUrl = get('APP_URL');
  if (!appUrl) {
    if (isProduction) problems.push('APP_URL is required in production');
    appUrl = `http://localhost:${port}`;
  }
  if (!URL.canParse(appUrl)) {
    problems.push('APP_URL must be a URL');
  } else {
    const parsed = new URL(appUrl);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
    // Over plain HTTP the session cookie could be read off the network.
    if (isProduction && parsed.protocol !== 'https:' && !local) {
      problems.push('APP_URL must start with https:// in production');
    }
    // Only the origin matters: scheme, host, and port, in their normal spelling.
    appUrl = parsed.origin;
  }

  let projectsUrl = get('PROJECTS_URL') ?? null;
  if (projectsUrl !== null) {
    if (!URL.canParse(projectsUrl)) {
      problems.push('PROJECTS_URL must be a URL');
    } else {
      const parsed = new URL(projectsUrl);
      const local = parsed.hostname === 'localhost' || parsed.hostname.endsWith('.localhost');
      if (isProduction && parsed.protocol !== 'https:' && !local) {
        problems.push('PROJECTS_URL must start with https:// in production');
      }
      projectsUrl = parsed.origin;
    }
  }

  const keyRaw = get('TOKEN_ENCRYPTION_KEY');
  const devKey = parseKey(DEV_ENCRYPTION_KEY) as Buffer;
  let tokenEncryptionKey: Buffer | null = null;
  if (keyRaw) {
    tokenEncryptionKey = parseKey(keyRaw);
    if (!tokenEncryptionKey) {
      problems.push(
        'TOKEN_ENCRYPTION_KEY must be 32 bytes, written as base64 or 64 hex characters',
      );
    }
  } else if (isProduction) {
    problems.push('TOKEN_ENCRYPTION_KEY is required in production');
  } else {
    tokenEncryptionKey = devKey;
  }
  const usingDevKey = Boolean(tokenEncryptionKey?.equals(devKey));
  // The development key is in the repository for anyone to read.
  if (isProduction && usingDevKey) {
    problems.push('TOKEN_ENCRYPTION_KEY is the development key. Make your own for production');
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

  const trustProxy = Number(get('TRUST_PROXY') ?? 0);
  if (!Number.isInteger(trustProxy) || trustProxy < 0 || trustProxy > 10) {
    problems.push('TRUST_PROXY must be the number of proxies in front of the app, from 0 to 10');
  }

  const aiProviderRaw = get('AI_PROVIDER')?.toLowerCase() ?? null;
  if (aiProviderRaw && !(AI_PROVIDERS as readonly string[]).includes(aiProviderRaw)) {
    problems.push(
      `AI_PROVIDER must be one of ${AI_PROVIDERS.join(', ')}, or empty to switch it off`,
    );
  }
  const aiApiKey = get('AI_API_KEY') ?? null;
  if (aiProviderRaw && !aiApiKey) problems.push('AI_API_KEY is required when AI_PROVIDER is set');

  const aiHourlyLimit = Number(get('AI_HOURLY_LIMIT') ?? 30);
  if (!Number.isInteger(aiHourlyLimit) || aiHourlyLimit < 1) {
    problems.push('AI_HOURLY_LIMIT must be a positive whole number');
  }

  if (problems.length > 0) {
    throw new Error(`Invalid environment:\n  - ${problems.join('\n  - ')}`);
  }

  return {
    nodeEnv,
    port,
    databaseUrl: databaseUrl as string,
    appUrl,
    projectsUrl,
    tokenEncryptionKey: tokenEncryptionKey as Buffer,
    googleClientId,
    googleClientSecret,
    logLevel: logLevelRaw as Env['logLevel'],
    authRateLimit,
    webDistPath: get('WEB_DIST_PATH') ?? null,
    backgroundJobs: (get('BACKGROUND_JOBS') ?? 'true') !== 'false',
    trustProxy,
    usingDevKey,
    aiProvider: aiProviderRaw as AiProviderName | null,
    aiModel: get('AI_MODEL') ?? null,
    aiApiKey,
    aiHourlyLimit,
    appVersion: get('APP_VERSION') ?? null,
  };
}
