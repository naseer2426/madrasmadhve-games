interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  ENVIRONMENT: 'test' | 'prod';
  APP_URL: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/health' && request.method === 'GET') {
      try {
        const metadata = await env.DB.prepare(
          "SELECT value FROM app_metadata WHERE key = 'schema_version'",
        ).first<{ value: string }>();
        if (!metadata) throw new Error('Database schema is not initialized');
        return Response.json(
          { status: 'ok', environment: env.ENVIRONMENT, database: 'ok' },
          { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
        );
      } catch (error) {
        console.error({ event: 'health_check_failed', environment: env.ENVIRONMENT, error: String(error) });
        return Response.json({ status: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }
    }
    if (url.pathname.startsWith('/api/')) {
      return Response.json({ error: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
