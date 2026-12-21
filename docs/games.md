# Game information

## Team hunt

Admins land on Game and use Users for account access. Game has Control and
Configuration pages. Set the number of teams, then enter a movie or show name
and a Markdown bullet list of dialogues for each team. Incomplete configuration
can be saved as a draft. Every team needs a different name and at least one
nonempty dialogue before starting.

Start Team hunt shuffles registered players and assigns dialogues.
It gives every team a player first, then chooses the least-used dialogues.
Among equally used dialogues it prefers the smallest team.
With too few distinct dialogues, Control warns that some participants will share
a dialogue, but the game can still start. The running game shows the number of
assignments that reused a dialogue. Add more dialogues to avoid sharing. There
must be at least one player per team.

Players use the Game and Team bottom tabs. Game shows their assigned quote,
their player QR code, and an Open camera button to scan another player.
A correct scan merges both full groups. Team lists the members found so far,
the team's score, and penalties. Unlinked players and their assignments stay hidden.

Configure allotted points for every finishing place and a wrong-link penalty.
A wrong scan deducts that penalty from both players' teams. Each unordered pair
can incur the penalty only once per run. Repeat correct scans change nothing.
A team finishes when all its players belong to one group. Its finishing place
sets its awarded points; penalties reduce the score and can make it negative.
Single-player teams finish at the start and tie for first place. Later ranks
skip the tied places. Finished teams cannot make or receive new wrong links.
Admin Control shows team progress, finishing places, and scores.
Runs started before QR linking was deployed must be restarted to enable scans.
Assignments survive refreshes and reconnects. People who register after the game
starts wait for the next run. End Team hunt hides the dialogues.
Leaders do not receive dialogues and wait for a team to be assigned to them.
Configuration edits apply to the next run.

Visible player and admin game screens refresh about every two seconds, with
backoff after failures and an immediate refresh when the page returns to the
foreground.
Existing content stays visible during temporary failures.

## Trivia

Admins open Trivia to control the buzzers. Open buzzers starts a new question;
Reset buzzers clears the order and closes them. Open presentation opens an empty
question slide in another tab, with the same controls and a full-screen button.
Questions, configuration, scoring, and slide navigation will be added later.
A future slide reveal can use the existing `open` action and question ID.

Leaders open the Trivia tab and tap Buzz once per question. Non-leaders have an
empty Trivia view. WebSockets send question state and results. Reconnecting
restores the current question and any recorded buzz. The server checks the live
session and role on every message and before broadcasting state.

Earlier game polls collect client send/receive and server receive/send times.
The device averages the last 20 NTP offset estimates and stores them in
localStorage. Trivia also samples its WebSocket connection every 15 seconds.
Samples expire after 30 minutes. A device clock change clears old samples, and a
fresh connection must obtain a sample before buzzing. Devices without browser
storage can still use samples in memory.

Each buzz sends the device tap time and correction. The server ranks corrected
times and accepts only one buzz per leader, including across tabs. The first
accepted buzz starts a 700 ms collection window. After that deadline, the order
is final and later arrivals are rejected. Exact corrected-time ties use arrival
time, then user ID. The deadline and current question survive server restarts in
a SQLite-backed Durable Object. `BUZZ_WINDOW_MS` in `worker/trivia.ts` sets the
window for future experiments.

Timing assumes similar upload and download delays and honest client timestamps.
Averaging reduces variation but cannot remove persistent network asymmetry.
The server rejects corrected times before opening or implausibly far from
receipt. This does not make client-reported timing tamper-proof.

## What goes around comes around

Finish Team hunt before ending it, then use Import finished Team hunt in Game
Control. This copies the teams, participants, finishing points, and penalties
into persistent balances. Import happens once. Ending or restarting Team hunt
does not change these balances or team memberships.

Set each leader's role to Leader in Users. In Game Control, choose one leader
for each imported team. A leader can control one team. Only the assigned user
with the current Leader role can submit that team's decisions. Admins can replace
a leader during a round if someone leaves or loses access. Players can see their
own team's balance and decisions in the Circle tab.

Admins start each of three rounds. Each start shuffles teams into closed circles
with at least two teams each. Every team sends to one hidden recipient and
receives from one hidden sender. Leaders choose whole points within their
available balance, including zero. Submitting spends those points immediately.
When all teams have sent, recipients receive the multiplied amounts together.
The sender's team name is revealed with the receipt. Leaders then choose points
to return to their original sender. Returns spend
points immediately and settle together without a multiplier. Decisions are final
for that phase. Negative balances can send or return only zero until funded.

Game Configuration has separate outgoing multipliers for rounds 1, 2, and 3.
Defaults are 3, 5, and 10. Set whole multipliers from 1 to 1,000 between rounds.
Started rounds retain their multiplier. Admin Control shows the circles, outgoing
arrows, submission progress, and amounts sent, received, and returned. The round
selector retains earlier circles. After a completed round, Reset circle rounds
starts another three-round game with the current balances and leaders. Earlier
circles remain available for inspection.

### Adjust team points

Game Control has a separate points adjustment section for imported teams.
Choose a team, enter a signed whole number, add a reason, and review the change.
Positive numbers add points and negative numbers subtract points. Adjustments
apply immediately, including during a round, and can make balances negative.
They do not change decisions already submitted. History records the team,
amount, reason, admin account ID, and time. Add a balancing adjustment to undo
a mistake. Balances and calculations must stay within JavaScript's safe integer
range. Circle decisions, balances, and admin adjustments survive refreshes and
Worker restarts in D1. Writes reject stale versions to prevent duplicate spending.
