# Madras Madhve Games

A web app for game masters running custom games for 40 to 50 participants.
The app uses a Vite SPA, Cloudflare Workers, and D1.

## Development

Use the Node version in `.nvmrc`.

```sh
npm ci
npm run db:migrate:local
npm run dev
```

Restart `npm run dev` after frontend edits. Development uses local D1 data.

```sh
npm run check
npm run build
```

## Environments

Pushes to each branch deploy through Cloudflare Builds.

| Branch | URL |
| --- | --- |
| `test` | https://test.madrasmadhve-games.com |
| `main` | https://madrasmadhve-games.com |

See [architecture](docs/architecture.md), [deployment](docs/deployment.md),
[contributing](CONTRIBUTING.md), and [pending tasks](docs/pending-tasks.md).
