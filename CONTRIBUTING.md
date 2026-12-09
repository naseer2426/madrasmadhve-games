# Contributing

## Contributing checklist

Completing a contribution requires GitHub access and Cloudflare access to the test
project. Contributors must check deployment status and investigate build or runtime
logs before handing work back for production review.

- [ ] Install Git and the Node version in `.nvmrc`. Node includes npm.
- [ ] Use the human contributor's GitHub identity. Ask Naseer to help grant repository access.
- [ ] Clone the repository and prepare the local app:

  ```sh
  git clone https://github.com/naseer2426/madrasmadhve-games.git
  cd madrasmadhve-games
  npm ci
  npm run db:migrate:local
  npm run dev
  ```

  `npm ci` installs Wrangler, Vite, and TypeScript. Wrangler runs D1 locally.
  Restart `npm run dev` after frontend edits.

- [ ] Give the agent browser automation tooling that can open the local app, interact with it, and capture screenshots or recordings.
- [ ] Apply the bundled [unslop skill](.agents/skills/unslop/SKILL.md) to documentation and replies.

## Feature workflow

Production uses `main`. The `test` branch and its deployed app are shared by
contributors and agents working on different features.

1. Create a feature branch from current `main`. Implement and test locally until
   the change works. Run `npm run check`, `npm run build`, and relevant tests.
   Verify UI behavior locally on phones and laptops where supported. Follow the
   [frontend conventions](docs/frontend.md): use populated fixtures, complete the
   main action with long values present, and reopen the same state after fixes.
2. Fetch the latest branches, merge the feature branch into `test`, and push
   `test` to trigger Cloudflare Builds. Use Wrangler to wait until the deployment
   containing the pushed commit is active. Check build and runtime logs if it
   fails. An older healthy deployment does not count as a successful deployment
   of the new change. See [deployment verification](docs/deployment.md#verify-a-test-deployment).
3. Run a quick happy-path check of the changed flow against
   `https://test.madrasmadhve-games.com`. Confirm the main action succeeds. Keep
   thorough regression, edge-case, and failure-state checks local; do not repeat
   them on the deployed app. Capture phone and laptop screenshots for affected
   UI in ignored `.artifacts/review/`. Upload them as GitHub PR attachments.
   Keep the tested commit, Worker version, and full results in verification
   records, outside the PR body.
4. Open the final PR from the feature branch into `main`, the production branch.
   Never merge shared `test` into the feature branch; it can contain unrelated
   features that are not ready for production. Update the feature branch from
   `main` when needed, then repeat relevant local checks and the deployed
   happy-path check if the update affects the change.
   Follow the [PR description guide](docs/pull-request-descriptions.md). Include
   at most three short Changes bullets about user-visible behavior. Verification
   should show observed actions and results, with deployed screenshots for UI
   changes. Use one idea per sentence or bullet and aim for one desktop line.
   Omit test counts, agent/model details, review history, deployment identifiers,
   and fixture cleanup logs. Keep full verification records outside the PR body.
   Resolve failing checks and known issues
   before marking the PR ready for human review.

Fetch before every update to shared `test`. Preserve other contributors' commits;
never force-push or reset that branch. If a push loses a race, fetch and merge
again on `test` only. Confirm the active Worker version before and after the
happy-path check. If another deployment replaces it, confirm the replacement
contains the feature commit and repeat only the quick happy-path check. Evidence
must cover the final feature code; record that shared `test` may also contain
unrelated changes.

Documentation-only changes need link and consistency checks, not deployment or
app testing.

## Cloudflare access

Complete these steps before the shared test deployment and verification steps.

- [ ] Create a Cloudflare user account. Ask Naseer to help invite that user to the Cloudflare account that owns this project.
- [ ] Obtain access to the test Worker, deployment/version status, build history,
  build logs, and runtime logs. Direct D1 reads need separate database permission.
  Ask Naseer for missing access and for any production access separately.
- [ ] Sign in as the contributor and verify that Naseer's account appears:

  ```sh
  npm exec -- wrangler login
  npm exec -- wrangler whoami
  ```

  Wrangler saves the login for that local user. An agent running under the same
  user on the same machine can use it. Keep `account_id` in `wrangler.json` unchanged.

- [ ] If granular resource-scoped permissions or unattended automation require a token, ask Naseer to help provision one. Configure `CLOUDFLARE_API_TOKEN` in that environment. Browser login does not currently support granular authorization.
- [ ] Confirm that `npm exec -- wrangler deployments status --env test` works and
  `npm run logs:test` can stream test logs. Confirm access to Cloudflare Builds
  history and build logs as well.

See Cloudflare's [browser login documentation](https://developers.cloudflare.com/workers/wrangler/commands/general/#login)
and [permission documentation](https://developers.cloudflare.com/workers/authorization/#use-granular-permissions-with-wrangler).

## Deployments and migrations

Commit migrations in `migrations/`. Cloudflare Builds applies each branch's
migrations to its database and deploys its Worker when changes reach `test` or `main`.

Do not deploy Workers or apply remote migrations through local Wrangler during
normal work. These commands are a last resort only when reviewed Git fixes,
code reverts, and Cloudflare build retries cannot recover the project.
Ask Naseer to help before using this recovery path.

Local D1 migrations remain part of local development.

## Publishing secrets checklist

- [ ] Ask Naseer to help grant access to update Worker secrets. Debugging access alone is insufficient.
- [ ] Store runtime credentials as Cloudflare Worker secrets. Never put them in `wrangler.json`, `VITE_*` variables, frontend code, Git, PRs, screenshots, or logs. Build secrets and runtime secrets are separate settings.
- [ ] Keep local values in ignored `.dev.vars`. Commit only blank placeholders in `.dev.vars.example`. Agents must use their tool's private secret input rather than asking for values in chat.
- [ ] Confirm the Cloudflare account and target environment before publishing. Secrets are configured separately for `test` and `prod`; use separate credentials where supported.
- [ ] Enter values through Wrangler's hidden prompt, or pipe them from a secret manager. Never include secret values in command arguments or shell history. For example:

  ```sh
  npm exec -- wrangler secret put GOOGLE_CLIENT_SECRET --env test
  ```

  Use `--env prod` only when updating production. `wrangler secret put` immediately
  publishes a Worker version. Treat it as a live configuration change. This is
  the exception to the local deployment restriction above; code and migrations
  still go through push-to-deploy.

- [ ] Verify the affected behavior without printing values. Rotate exposed credentials at their source and replace them in every affected environment. Session-secret rotation can sign users out.

See Cloudflare's [Worker secrets documentation](https://developers.cloudflare.com/workers/configuration/secrets/).
