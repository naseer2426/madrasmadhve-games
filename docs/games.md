# Game information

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
Runs started before QR linking was deployed must be restarted to enable scans. Assignments survive refreshes and reconnects. People who register
after the game starts wait for the next run. End Team hunt hides the dialogues.
Leaders do not receive dialogues and wait for a team to be assigned to them.
Configuration edits apply to the next run.

Visible player and admin game screens refresh about every two seconds, with backoff after
failures and an immediate refresh when the page returns to the foreground.
Existing content stays visible during temporary failures. Buzzer synchronization
is outside this implementation.

