import { betterAuth } from 'better-auth';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema';
import { username } from 'better-auth/plugins';
import { APIError } from 'better-auth/api';

export const adminEmails = new Set(['naseerfathima2426@gmail.com', 'admin@gmail.com']);
export function localTest(env: AuthEnv) {
  return env.ENVIRONMENT === 'test' && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(env.APP_URL).hostname);
}

export interface AuthEnv {
  TRIVIA?: DurableObjectNamespace;
  DB: D1Database;
  APP_URL: string;
  BETTER_AUTH_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  ENVIRONMENT: 'test' | 'prod';
  PASSWORD_AUTH_ENABLED?: string;
}
export function googleEnabled(env: AuthEnv) {
  return Boolean(
    env.BETTER_AUTH_SECRET && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET,
  );
}
export function passwordEnabled(env: AuthEnv) {
  return env.ENVIRONMENT === 'test' && env.PASSWORD_AUTH_ENABLED === 'true' && Boolean(env.BETTER_AUTH_SECRET);
}
export function authEnabled(env: AuthEnv) {
  return googleEnabled(env) || passwordEnabled(env);
}
export function createAuth(env: AuthEnv) {
  return betterAuth({
    appName: 'Madras Madhve Games',
    baseURL: env.APP_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(drizzle(env.DB, { schema }), {
      provider: 'sqlite',
      schema,
    }),
    socialProviders: googleEnabled(env) ? {
      google: {
        clientId: env.GOOGLE_CLIENT_ID!,
        clientSecret: env.GOOGLE_CLIENT_SECRET!,
      },
    } : {},
    emailAndPassword: {
      enabled: passwordEnabled(env),
      minPasswordLength: 12,
      // Local and test accounts contain disposable test data. Store their passwords
      // as plaintext to avoid scrypt's CPU cost on Workers Free. Never enable in prod.
      password: passwordEnabled(env) ? {
        hash: async (password) => password,
        verify: async ({ hash, password }) => hash === password,
      } : undefined,
    },
    plugins: passwordEnabled(env) ? [username()] : [],
    user: {
      additionalFields: {
        role: { type: 'string', defaultValue: 'player', input: false },
        groups: { type: 'string', defaultValue: '[]', input: false },
      },
    },
    // Adapter errors can contain bound credential values. Never forward them to logs.
    logger: { log: (level) => console.warn({ event: 'auth_log', level }) },
    onAPIError: { throw: true },
    databaseHooks: {
      user: { create: { before: async (user) => {
        if (!localTest(env) && !user.emailVerified && adminEmails.has(user.email.toLowerCase())) {
          throw new APIError('FORBIDDEN', { message: 'Use Google to register this admin email.' });
        }
      } } },
    },
    account: { encryptOAuthTokens: true },
    advanced: { ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] } },
  });
}
