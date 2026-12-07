# Architecture

Each environment has one Cloudflare Worker with Static Assets and a separate D1
database. Cloudflare manages DNS and HTTPS for both custom domains.

```mermaid
flowchart LR
    Browser --> Domain[Cloudflare custom domain and HTTPS]
    Domain -->|Pages, JavaScript, CSS| Assets[Workers Static Assets]
    Domain -->|/api/*| API[Worker API]
    API -->|DB binding| D1[(D1 database)]
    API --> Logs[Workers Logs]
    API <-->|Google OAuth| Google[Google identity]
```

- Static Assets delivers the built SPA through Cloudflare's network. Frontend
  navigation falls back to `index.html`.
- The React SPA calls the Worker at `/api/*` on the same origin.
- Better Auth handles Google sign-in in the Worker. D1 stores users, accounts,
  and sessions. Session cookies identify signed-in requests.
- D1 stores persistent data. The Worker accesses it through its `DB` binding.
- Workers Logs stores Worker request logs and application errors.

| Branch | Worker and D1 database | Custom domain |
| --- | --- | --- |
| `test` | `madrasmadhve-games-test` | `test.madrasmadhve-games.com` |
| `main` | `madrasmadhve-games-prod` | `madrasmadhve-games.com` |

Both D1 databases are in APAC. Environments have separate variables and secrets.

## Deployment

GitHub pushes trigger Cloudflare Builds for the matching environment. Cloudflare
Builds validates the code, builds the SPA, applies D1 migrations, and deploys the Worker
with its assets. Preview builds are disabled.

GitHub Actions runs repository checks separately. Cloudflare Builds runs its own
validation before deployment. See [deployment commands](deployment.md).
