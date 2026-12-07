# Architecture

## Current infrastructure baseline

A Vite-built TypeScript SPA is served by Cloudflare Workers Static Assets.
`/api/*` always executes the Worker, including browser navigation requests. This
is important for future OAuth callbacks. Other paths use SPA fallback.

Each environment owns a Worker, a D1 database, a custom hostname, and its own
variables and secrets. Database IDs are public resource identifiers, not secrets.
Both databases were provisioned in APAC. Static asset responses use `public/_headers`;
Worker responses must set their own headers.

`GET /api/health` checks D1's migrated schema and returns an environment identifier.
It has no cache and returns 503 on failure without exposing database details.
Unknown API routes return JSON 404, never the SPA. No user data is stored yet.

## Planned, not implemented

- Google OAuth through Better Auth, with authentication records in D1.
- Secure cookie sessions, registration on first Google login, and explicit
  server-side admin authorization.
- Admin-editable game configuration; active games should capture their settings.
- Durable Objects only if defined game mechanics require live coordination.

There is no final game schema or UI design yet. Keep infrastructure independent
of unspecified game rules. There is no presentation system or simulation service.
