import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AiProviderName, Env } from './env.js';

/** Typed access to the validated environment. */
@Injectable()
export class AppConfig {
  constructor(private readonly config: ConfigService<Env, true>) {}

  get nodeEnv(): Env['nodeEnv'] {
    return this.config.get('nodeEnv', { infer: true });
  }
  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  }
  get port(): number {
    return this.config.get('port', { infer: true });
  }
  get databaseUrl(): string {
    return this.config.get('databaseUrl', { infer: true });
  }
  /** The site's origin: scheme, host, and port, with no trailing slash. */
  get appUrl(): string {
    return this.config.get('appUrl', { infer: true });
  }

  get projectsUrl(): string | null {
    return this.config.get('projectsUrl', { infer: true });
  }
  /** True when the site is served over HTTPS, which is what makes Secure cookies possible. */
  get isHttps(): boolean {
    return this.appUrl.startsWith('https://');
  }
  /**
   * The session cookie's name. Over HTTPS it carries the `__Host-` prefix, which
   * makes browsers refuse a copy planted by another subdomain.
   */
  get sessionCookieName(): string {
    return this.isHttps ? '__Host-sid' : 'sid';
  }
  get tokenEncryptionKey(): Buffer {
    return this.config.get('tokenEncryptionKey', { infer: true });
  }
  get googleClientId(): string | null {
    return this.config.get('googleClientId', { infer: true });
  }
  get googleClientSecret(): string | null {
    return this.config.get('googleClientSecret', { infer: true });
  }
  get googleConfigured(): boolean {
    return Boolean(this.googleClientId && this.googleClientSecret);
  }
  get logLevel(): Env['logLevel'] {
    return this.config.get('logLevel', { infer: true });
  }
  get authRateLimit(): number {
    return this.config.get('authRateLimit', { infer: true });
  }
  get webDistPath(): string | null {
    return this.config.get('webDistPath', { infer: true });
  }
  get backgroundJobs(): boolean {
    return this.config.get('backgroundJobs', { infer: true });
  }
  get trustProxy(): number {
    return this.config.get('trustProxy', { infer: true });
  }
  get usingDevKey(): boolean {
    return this.config.get('usingDevKey', { infer: true });
  }
  get aiProvider(): AiProviderName | null {
    return this.config.get('aiProvider', { infer: true });
  }
  get aiModel(): string | null {
    return this.config.get('aiModel', { infer: true });
  }
  get aiApiKey(): string | null {
    return this.config.get('aiApiKey', { infer: true });
  }
  get aiHourlyLimit(): number {
    return this.config.get('aiHourlyLimit', { infer: true });
  }
  get appVersion(): string | null {
    return this.config.get('appVersion', { infer: true });
  }
}
