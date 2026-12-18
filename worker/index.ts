export { TriviaRoom } from './trivia';
import { accessApi } from './access';
import { authEnabled, googleEnabled, passwordEnabled, createAuth, type AuthEnv } from './auth';

interface Env extends AuthEnv {
  ASSETS: Fetcher;
  DB: D1Database;
  ENVIRONMENT: 'test' | 'prod';
  APP_URL: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const serverReceived = Date.now();
    const url = new URL(request.url);
    if (url.pathname === '/api/config') {
      return Response.json(
        { googleSignIn: googleEnabled(env), passwordSignIn: passwordEnabled(env) },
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
      if (!passwordEnabled(env) && ['/api/auth/sign-up/email', '/api/auth/sign-in/email', '/api/auth/sign-in/username'].includes(url.pathname)) {
        return Response.json({ message: 'Password sign-in is disabled.' }, { status: 403 });
      }
      try {
        return await createAuth(env).handler(request);
      } catch {
        // Drizzle errors can contain plaintext test credentials in bound values.
        console.error({ event: 'auth_request_failed' });
        return Response.json({ message: 'Authentication is temporarily unavailable.' }, { status: 503 });
      }
    }
    if (url.pathname === '/api/trivia/socket' || url.pathname === '/api/game' || url.pathname.startsWith('/api/game/') || url.pathname === '/api/me' || url.pathname.startsWith('/api/admin/')) {
      if (!authEnabled(env)) return Response.json({ message: 'Sign in to continue.' }, { status: 401 });
      const response = await accessApi(request, env);
      if (response.status !== 101) {
        response.headers.set('X-Server-Received', String(serverReceived));
        response.headers.set('X-Server-Sent', String(Date.now()));
      }
      return response;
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
