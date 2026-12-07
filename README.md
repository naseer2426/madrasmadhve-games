# Madras Madhve Games

A web app for game masters running custom games for 40 to 50 participants.
The app uses React, Cloudflare Workers, and D1.

## Development

Use the Node version in `.nvmrc`.

```sh
npm ci
npm run db:migrate:local
npm run dev
```

Restart `npm run dev` after frontend edits. Development uses local D1 data.

For Google sign-in, copy `.dev.vars.example` to `.dev.vars`. Ask Naseer to help
with Google client credentials. Generate a separate random `BETTER_AUTH_SECRET`
of at least 32 characters. Keep `.dev.vars` private.

```sh
npm run check
npm test
```

## Environments

Pushes to each branch deploy through Cloudflare Builds.

| Branch | URL |
| --- | --- |
| `test` | https://test.madrasmadhve-games.com |
| `main` | https://madrasmadhve-games.com |

See [architecture](docs/architecture.md), [deployment](docs/deployment.md),
[contributing](CONTRIBUTING.md), and [pending tasks](docs/pending-tasks.md).
