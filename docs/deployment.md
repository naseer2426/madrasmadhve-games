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

## Verify a test deployment

Merging a feature into shared `test` and pushing triggers deployment. Wait for
that commit's build to succeed and its Worker version to become active before
starting deployed tests. Use Wrangler to inspect the deployment:

```sh
npm exec -- wrangler deployments list --env test
npm exec -- wrangler deployments status --env test --json
npm exec -- wrangler versions view <version-id> --env test --json
```

The installed Wrangler has no deployment-wait command. Recheck status until the
expected version is active; use Cloudflare Builds history to match the version
to the pushed commit and inspect build logs. A successful push, a green GitHub
check, or an older deployment responding to `/api/health` does not prove the new
version is deployed. If another contributor pushes `test`, account for that
newer deployment rather than assuming the app still runs your original version.

Have a subagent verify the deployed app. Record the commit, active Worker version,
URL, results, and UI screenshots. Confirm the version again after verification.
Use this deployed evidence in the feature-to-`main` PR. Follow the
[feature workflow](../CONTRIBUTING.md#feature-workflow) to merge newer `test`
changes back into the feature branch and repeat verification when necessary.
