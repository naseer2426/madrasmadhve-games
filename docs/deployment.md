# Deployment

Cloudflare Builds connects both Workers to this repository. The test Worker
tracks `test`; the production Worker tracks `main`. Preview builds are disabled.
Both environments use Workers Free and separate D1 databases in APAC.

Each deployment validates the configuration, builds assets, applies D1 migrations,
then deploys the Worker. Reverting code does not revert database migrations.

Use push-to-deploy for remote migrations and deployments. Local Wrangler
deployments and remote migrations are reserved for last-resort recovery. See the
[contributor recovery policy](../CONTRIBUTING.md#deployments-and-migrations).

Runtime log streams use `npm run logs:test` and `npm run logs:prod`. Cloudflare's
build history contains deployment logs. Each environment exposes `/api/health`.
