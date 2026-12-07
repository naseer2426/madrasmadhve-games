# Working in this repository

## Product scope

Build a Cloudflare-hosted app for game masters and 40–50 players. Google login
will identify both players and admins. Admins will configure game parameters.
Game rules and final visual design have not been specified; do not invent them.
No presentation system or AI-simulation repository is in scope.
Do not copy designs, game rules, architecture, or other specifics from `gtn2`.

## Start here

Read README.md, docs/architecture.md, and docs/deployment.md before changing
infrastructure. Keep these documents accurate when implementation changes.

## Repository map

- `src/`: client code and styles; never import server secrets or database access.
- `worker/`: server API and, in future, authentication and game logic.
- `migrations/`: append-only D1 SQL migrations shared by both environments.
- `scripts/`: environment validation and deployment entry points.
- `wrangler.json`: explicit environment names, domains, bindings, and public vars.
- `.github/workflows/`: repository checks; Cloudflare Builds owns deployment.

## Implementation rules

- Use TypeScript and npm; commit package-lock.json. Use pinned tool versions.
- Use the repository's Wrangler CLI for Workers; do not convert configuration to
  another CLI format as an incidental change.
- Specify `--env test` or `--env prod` for every remote Wrangler operation.
- Never bind test to production data or secrets. Never commit `.dev.vars`,
  environment files, credentials, cookies, or OAuth tokens.
- Keep Workers Free until the user explicitly requests an upgrade.
- Use server-side authorization for every admin action. Hiding UI is insufficient.
- Never trust client-supplied identities, roles, scores, timers, or game outcomes.
- Do not log tokens or OAuth callback codes. Add useful structured event fields.
- Keep local development on local D1. Remote production migrations and data edits
  must be intentional and appropriate to the user's requested task.
- Do not rewrite applied migrations; add a migration. Use backwards-compatible
  schema changes because migrations happen before application deployment.
- Do not create a new game, add Durable Objects, or introduce a framework until
  the task requires it. Live-state ownership must be explicit when added.

## Validation and delivery

Run `npm run check` and `npm run build` for code/config changes. Add meaningful
tests when introducing auth, authorization, or game rules. Verify migrations on
local/test data before production. Describe checks performed and remaining gaps;
never claim login works before completing a real Google login.

Use feature branches and pull requests for subsequent work. `test` is the shared
test branch; `main` is production. Do not force-push either branch. Deploy only
through the documented environment commands. Do not deploy PR previews with
production bindings. Do not merge/deploy unrelated contributors' work.
