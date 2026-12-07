# Deployment

## CLI and account

The project pins Wrangler in devDependencies. Sign in with `npm exec wrangler login`.
Never store login tokens in the repository. Workers Free is sufficient for this
development milestone; no paid subscription has been enabled.

## Environment commands

```sh
npm run deploy:test
npm run deploy:prod
```

Each command checks types and environment isolation, builds frontend assets,
applies that environment's remote D1 migrations, and deploys the matching Worker.
Use additive migrations: code rollback does not roll back a database migration.
Local migrations: `npm run db:migrate:local`.

There is deliberately no default remote database binding. Do not use bare
`wrangler deploy` or database commands without an explicit environment.

## Workers Builds: GitHub push-to-deploy

Connect `naseer2426/madrasmadhve-games` to each Worker under Settings > Builds.
Authorize Cloudflare's GitHub App for this repository if prompted.

| Setting | Test Worker | Production Worker |
| --- | --- | --- |
| Deployment branch | `test` | `main` |
| Root directory | `/` | `/` |
| Build command | `npm run check` | `npm run check` |
| Deploy command | `npm run deploy:test` | `npm run deploy:prod` |
| Preview builds | Disabled | Disabled |

The deployment command builds assets; the build command runs validation. Use
Node 22.23.1 (set the Builds `NODE_VERSION` variable if required). Each Worker has
its own production/deployment branch, even though one is our test environment.
The deploy script additionally rejects a conflicting `WORKERS_CI_BRANCH`.
Never connect the prod Worker with `test` as its deployment branch.

The build token needs permission to deploy its Worker and apply migrations to
its D1 database. Build-system authorization is separate from local Wrangler login.
GitHub Actions performs checks only; it does not require Cloudflare secrets.

## Domains and checks

Worker Custom Domains create DNS records and certificates. `workers.dev` and
version preview URLs are disabled so the public hostnames are canonical.

- Test: https://test.madrasmadhve-games.com/api/health
- Production: https://madrasmadhve-games.com/api/health

Check both homepages, SPA navigation, and the matching environment in each health
response. Runtime logs: `npm run logs:test` or `npm run logs:prod` (live stream).
Build logs are in Cloudflare's build history. Historical log search can use
Cloudflare's Observability API; no project wrapper exists yet.

## Google authentication: next milestone

Google OAuth is not configured yet. It will need a Google Cloud OAuth client and
separate test/prod session secrets. Register exact HTTPS callbacks after the
authentication library is wired up. Never paste secret values into documentation.
