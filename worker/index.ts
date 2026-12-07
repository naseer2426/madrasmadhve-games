import { authEnabled, createAuth, type AuthEnv } from './auth';

interface Env extends AuthEnv {
  ASSETS: Fetcher;
  DB: D1Database;
  ENVIRONMENT: 'test' | 'prod';
  APP_URL: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/config') {
      return Response.json(
        { googleSignIn: authEnabled(env) },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }
    if (url.pathname.startsWith('/api/auth/')) {
      const origin = request.headers.get('Origin');
      if (
        !['GET', 'HEAD'].includes(request.method) &&
        origin &&
        origin !== new URL(env.APP_URL).origin
      ) {
        return Response.json({ message: 'Invalid origin.' }, { status: 403 });
      }
      if (!authEnabled(env)) {
        if (
          url.pathname === '/api/auth/get-session' &&
          request.method === 'GET'
        ) {
          return Response.json(null, {
            headers: { 'Cache-Control': 'no-store' },
          });
        }
        return Response.json(
          { message: 'Sign-in is not available yet.' },
          { status: 503 },
        );
      }
      return createAuth(env).handler(request);
    }
    if (url.pathname === '/api/health' && request.method === 'GET') {
      try {
        const metadata = await env.DB.prepare(
          "SELECT value FROM app_metadata WHERE key = 'schema_version'",
        ).first<{ value: string }>();
        if (!metadata) throw new Error('Database schema is not initialized');
        return Response.json(
          { status: 'ok', environment: env.ENVIRONMENT, database: 'ok' },
          {
            headers: {
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            },
          },
        );
      } catch (error) {
        console.error({
          event: 'health_check_failed',
          environment: env.ENVIRONMENT,
          error: String(error),
        });
        return Response.json(
          { status: 'unavailable' },
          { status: 503, headers: { 'Cache-Control': 'no-store' } },
        );
      }
    }
    if (url.pathname.startsWith('/api/')) {
      return Response.json(
        { error: 'Not found' },
        { status: 404, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
