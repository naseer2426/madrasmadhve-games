# Contributing

Use Node from `.nvmrc` and `npm ci`. Follow AGENTS.md whether contributing manually
or with an AI coding agent. Branch from `test`; open a pull request into `test`.
Promote reviewed work from `test` to `main` for production.

Run `npm run check` and `npm run build` before review. Describe changed behavior,
validation, migrations, and any required secrets in the pull request. Do not put
secret values in source, issues, pull requests, or logs.

GitHub repository access and Cloudflare account access are separate. Contributors
need repository access to propose changes. Grant Cloudflare access only when
operational work requires it, scoped to the resources they need.
