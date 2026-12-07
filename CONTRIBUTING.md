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
- [ ] Include reviewable testing evidence in the PR. Describe the scenarios, results, and limitations. Attach screenshots or recordings when they help demonstrate behavior.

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
