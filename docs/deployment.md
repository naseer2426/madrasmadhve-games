# Deployment

Cloudflare Builds connects both Workers to this repository. The test Worker
tracks `test`; the production Worker tracks `main`. Preview builds are disabled.
Both environments use Workers Free and separate D1 databases in APAC.
Trivia uses separate SQLite-backed Durable Object namespaces in each environment.
Wrangler applies the `trivia-v1` class migration during the normal build deployment.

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
starting the quick deployed happy-path check. Use Wrangler to inspect the
deployment:

```sh
npm exec -- wrangler deployments list --env test
npm exec -- wrangler deployments status --env test --json
npm exec -- wrangler versions view <version-id> --env test --json
```

Cloudflare Builds tags each Worker version with its Git commit. After pushing,
start the deployment waiter with the pushed test commit:

```sh
npm run wait:deploy:test -- <test-commit>
```

The script checks that commit's Cloudflare build result through GitHub and uses
Wrangler to confirm all active versions have the matching commit tag. It waits
without an agent or cron polling. It exits successfully when that version is
active, or fails on a failed build, repeated lookup errors, or a 30-minute timeout.
The final output includes the tested commit, deployment ID, and Worker versions.
An older healthy deployment cannot satisfy the wait. A newer shared-test
version also cannot silently satisfy a wait for a different commit.

Run a quick happy-path check of the changed flow on the deployed app. Keep
thorough regression, edge-case, and failure-state testing local. Record the
commit, active Worker version, URL, result, and UI screenshots. Confirm the
version again after the check. If it changed, confirm the replacement contains
the feature commit and repeat only the quick happy-path check.

Keep technical deployment records outside the PR body. In the
feature-to-`main` PR, show only concise observed results and deployed screenshots. Follow the
[feature workflow](../CONTRIBUTING.md#feature-workflow). Never merge shared
`test` back into a feature branch; it can contain unrelated features that are
not ready for production.
