# Contributing

## Contributing checklist

Cloudflare access is not required for local development or pull requests.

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
- [ ] Branch from `test` and open pull requests into `test`. Promote reviewed changes to `main` for production.
- [ ] Run `npm run check`, `npm run build`, and tests relevant to the change.
- [ ] Verify the changed behavior in the browser. Code and unit tests alone are insufficient, except for tiny changes or documentation edits.
- [ ] Follow the [PR description guide](docs/pull-request-descriptions.md). Lead with the issue and changes, then show visual proof of verified behavior. Keep build and unit test results out of the description.
- [ ] For UI changes, attach screenshots of the affected screens to the PR. Include phone views and laptop views where supported. Add recordings when they help demonstrate interactions.

## Debug deployed application checklist

Complete these steps when you need remote logs, settings, or database access.

- [ ] Create a Cloudflare user account. Ask Naseer to help invite that user to the Cloudflare account that owns this project.
- [ ] Ask Naseer to help grant read access for debugging. Worker logs and settings need `Metadata Read-Only`; direct D1 reads need separate `D1 Read` permission. Ask Naseer to help with production access separately.
- [ ] Sign in as the contributor and verify that Naseer's account appears:

  ```sh
  npm exec -- wrangler login
  npm exec -- wrangler whoami
  ```

  Wrangler saves the login for that local user. An agent running under the same
  user on the same machine can use it. Keep `account_id` in `wrangler.json` unchanged.

- [ ] If granular resource-scoped permissions or unattended automation require a token, ask Naseer to help provision one. Configure `CLOUDFLARE_API_TOKEN` in that environment. Browser login does not currently support granular authorization.
- [ ] Confirm that `npm run logs:test` can stream test logs. Use the Cloudflare dashboard's build history for deployment logs.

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
