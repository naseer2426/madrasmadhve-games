# Architecture

Each environment has one Cloudflare Worker with Static Assets and a separate D1
database. Each Worker also has a separate SQLite-backed Trivia Durable Object.
Cloudflare manages DNS and HTTPS for both custom domains.

```mermaid
flowchart LR
    Browser --> Domain[Cloudflare custom domain and HTTPS]
    Domain -->|Pages, JavaScript, CSS| Assets[Workers Static Assets]
    Domain -->|/api/*| API[Worker API]
    API -->|DB binding| D1[(D1 database)]
    API <-->|Trivia WebSockets| Trivia[Trivia Durable Object and SQLite]
    API --> Logs[Workers Logs]
    API <-->|Google OAuth| Google[Google identity]
```

- Static Assets delivers the built SPA through Cloudflare's network. Frontend
  navigation falls back to `index.html`.
- The React SPA calls the Worker at `/api/*` on the same origin. React Router
  handles navigation without document reloads. Account state lives above routes;
  Users owns directory data, and the editor owns its draft. Background refreshes
  preserve loaded state for the same authorized identity. See
  [frontend conventions](frontend.md).
- Better Auth handles Google sign-in in the Worker. D1 stores users, accounts,
  and sessions. Session cookies identify signed-in requests.
- D1 stores persistent data. The Worker accesses it through its `DB` binding.
- Test and local environments can enable username/password accounts. Production
  uses Google only. Test passwords are stored as plaintext to avoid password
  hashing's CPU cost on Workers Free. The Worker checks the current D1 role for
  admin API requests, so role changes take effect on existing sessions. Groups
  are user labels; they do not allocate teams yet.
- D1's singleton `game_state` row stores configuration and the active Team hunt
  run. Version checks prevent concurrent admin actions and player scans from replacing each other.
  Starting saves team configuration and every assignment in one conditional write.
  Teams have dialogue lists. Allocation gives every team a player, then minimizes dialogue use counts. Admins see how many
  assignments reused a dialogue; participants see only their own assignment.
  The allocation function accepts participant groups so a future policy can use
  them without changing the game API. Each assignment has a random QR token and a cluster ID. A correct scan merges
  both clusters in one conditional write. Wrong pairs receive one penalty on
  each team, with both directions deduplicated. Completing the final merge saves
  the team's rank and timestamp. Run snapshots freeze scoring configuration.
  Player responses expose their own dialogue, QR token, connected member names,
  and team penalties. Admin Control also receives progress and standings. Leaders receive no Team hunt assignment and wait for a future team
  assignment. Admin responses expose configuration and the player count.
- Game screens poll authenticated endpoints while visible, with request timeouts
  and retry backoff. Admin snapshots reconcile by version so a delayed poll cannot
  replace a successful save or control action. Confirmed access loss clears game
  content. Test and production keep independent game state.
- Trivia uses one Durable Object per environment to order buzzes and persist the
  question and collection deadline. Hibernating WebSockets deliver state changes;
  an alarm finalizes the buzz order. D1 still owns sessions and roles. Polls and
  Trivia clock messages collect four timestamps for device clock correction.
  See [Trivia rules and timing limits](games.md#trivia).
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
validation before deployment. Features are verified on shared `test` before a
feature-to-`main` production PR. See the [feature workflow](../CONTRIBUTING.md#feature-workflow)
and [deployment verification](deployment.md#verify-a-test-deployment).
