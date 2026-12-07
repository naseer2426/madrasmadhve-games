# Madras Madhve Games

A web app for game masters and an audience of approximately 40–50 participants.

The first milestone establishes two isolated Cloudflare environments. Google login,
registration, admin authorization, and the custom games are subsequent work. The
current landing page is temporary; it does not implement authentication.

## Development

Use Node from `.nvmrc`, then:

```sh
npm ci
npm run db:migrate:local
npm run dev
```

Open the address printed by Wrangler. `npm run dev` serves a built SPA and the
Worker together; restart it after frontend edits. Local D1 data stays in
`.wrangler/` and does not touch either remote database.

```sh
npm run check
npm run build
```

## Environments

| Branch | Worker and database | URL |
| --- | --- | --- |
| `test` | `madrasmadhve-games-test` | https://test.madrasmadhve-games.com |
| `main` | `madrasmadhve-games-prod` | https://madrasmadhve-games.com |

Both use Workers Free. Paid upgrades require an explicit user request.
See [deployment](docs/deployment.md), [architecture](docs/architecture.md),
[contributing](CONTRIBUTING.md), and [agent instructions](AGENTS.md).
