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

`npm run dev` creates a private session secret in ignored `.dev.vars` when one
is missing. Username/password registration and login work without Google
credentials. Registration also asks for a name and email. Passwords must have
at least 12 characters. Local users live in local D1 only.

For Google sign-in, add Google client credentials to `.dev.vars` using
`.dev.vars.example` as a reference. Keep this file private.

Password auth requires `ENVIRONMENT=test`, `PASSWORD_AUTH_ENABLED=true`, and a
session secret. Local and hosted test accounts store plaintext passwords to
avoid password hashing's CPU cost on Workers Free. Use disposable test passwords.
Production disables password auth and the plaintext hooks even if the flag is set.
Existing test accounts created with hashed passwords need to be recreated with
a different username and email.

Hosted test reserves protected admin emails for Google registration. Localhost permits unverified protected
emails so local admins can be created without Google. Keep participant data out
of local and test databases.

Admins can open Users in the navigation to view registered users and edit
their role and groups. Roles are admin, leader, and player. New accounts are
players. The emails `naseerfathima2426@gmail.com` and `admin@gmail.com` always
have admin access after email verification, except on localhost. Groups are
labels for future team allocation. Concurrent admin edits are rejected when
another save has changed the user.

```sh
npm run check
npm test
npm exec -- playwright install chromium
npm run test:ui
```

## Team hunt

Admins land on Game and use Users for account access. Game has Control and
Configuration pages. Set the number of teams, then enter a movie or show name
and a Markdown bullet list of dialogues for each team. Incomplete configuration
can be saved as a draft. Every team needs a different name and at least one nonempty dialogue before
starting.

Start Team hunt shuffles registered players and assigns dialogues.
It gives every team a player first, then chooses the least-used dialogues.
Among equally used dialogues it prefers the smallest team.
With too few distinct dialogues, Control warns that some participants will share
a dialogue, but the game can still start. The running game shows the number of
assignments that reused a dialogue. Add more dialogues to avoid sharing. There
must be at least one player per team. Players use the Game, Link, and Team bottom tabs. Game shows their assigned
quote. Link displays a QR code and opens the camera to scan another player.
A correct scan merges both full groups. Team shows connected members and the
team's penalties. Unlinked players and their assignments stay hidden.

Configure allotted points for every finishing place and a wrong-link penalty.
A wrong scan deducts that penalty from both players' teams. Each unordered pair
can incur the penalty only once per run. Repeat correct scans change nothing.
A team finishes when all its players belong to one group. Its finishing place
sets its awarded points; penalties reduce the score and can make it negative.
Single-player teams finish at the start and tie for first place. Later ranks
skip the tied places. Finished teams cannot make or receive new wrong links.
Admin Control shows team progress, finishing places, and scores.
Runs started before QR linking was deployed must be restarted to enable scans. Assignments survive refreshes and reconnects. People who register
after the game starts wait for the next run. End Team hunt hides the dialogues.
Leaders do not receive dialogues and wait for a team to be assigned to them.
Configuration edits apply to the next run.

Visible player and admin game screens refresh about every two seconds, with backoff after
failures and an immediate refresh when the page returns to the foreground.
Existing content stays visible during temporary failures. Buzzer synchronization
is outside this implementation.

## Shared test admin

Use this persistent account for admin checks on
https://test.madrasmadhve-games.com:

| Field | Value |
| --- | --- |
| Email | `admin@gmail.com` |
| Username | `sharedadmin` |
| Password | `testadmin123` |

Choose Sign in and enter the username and password. The form uses the username,
not the email. These are public test credentials and grant admin access to test
data only. Production disables password sign-in.

Reuse this account rather than creating and promoting a temporary admin for each
check. Leave its credentials, role, and groups unchanged, and sign out afterward.
Create separate disposable users when a check needs account changes, then clean
up only those users. Keep real participant data out of test.

This account was provisioned directly in the test database because hosted signup
reserves its email for Google. It does not require Google sign-in or access to
the email inbox.

## Environments

Pushes to each branch deploy through Cloudflare Builds.

| Branch | URL |
| --- | --- |
| `test` | https://test.madrasmadhve-games.com |
| `main` | https://madrasmadhve-games.com |

See [architecture](docs/architecture.md), [deployment](docs/deployment.md),
[contributing](CONTRIBUTING.md), and [project status](docs/project-status.md).
