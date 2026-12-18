import { before, beforeEach, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const origin = 'http://localhost:8787';
const secret = 'test-only-session-secret-with-at-least-32-characters';
const options = {
  modules: true,
  scriptPath: '.wrangler/test/index.js',
  compatibilityDate: '2026-12-01',
  compatibilityFlags: ['nodejs_compat'],
  d1Databases: ['DB'],
  bindings: {
    APP_URL: origin,
    ENVIRONMENT: 'test',
    BETTER_AUTH_SECRET: secret,
    PASSWORD_AUTH_ENABLED: 'true',
    GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-only-google-secret',
  },
};

let worker;
let db;
let nextUser = 0;

const cookie = (token) =>
  'better-auth.session_token=' +
  encodeURIComponent(
    token + '.' + createHmac('sha256', secret).update(token).digest('base64'),
  );

const request = (path, { method = 'GET', body, cookieHeader, requestOrigin = origin } = {}) =>
  worker.dispatchFetch(origin + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(requestOrigin === undefined ? {} : { Origin: requestOrigin }),
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const createUser = async (role = 'player') => {
  const index = ++nextUser;
  const id = `game-test-user-${index}`;
  const token = `game-test-token-${index}`;
  const now = Date.now();
  await db.prepare(
    'INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at, username, display_username, role, groups, access_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(id, `Game Test ${index}`, `${id}@example.com`, 1, null, now, now, id, id, role, '[]', 0).run();
  await db.prepare(
    'INSERT INTO session (id, expires_at, token, created_at, updated_at, ip_address, user_agent, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(`game-test-session-${index}`, now + 86400000, token, now, now, null, null, id).run();
  return { id, cookie: cookie(token) };
};

const configBody = (version, teams) => ({ version, teamCount: teams.length, teams });
const teamsWith = (count, { prefix = 'Team', dialoguePrefix = 'Welcome', dialogueCount = 10 } = {}) =>
  Array.from({ length: count }, (_, index) => ({
    name: `${prefix} ${index + 1}`,
    dialogues: Array.from({ length: dialogueCount }, (_, line) => `${dialoguePrefix} ${index + 1}.${line + 1}`),
  }));

before(async () => {
  worker = new Miniflare(convertV4MiniflareOptions(options));
  db = await worker.getD1Database('DB');
  for (const migration of readdirSync('migrations').filter((name) => name.endsWith('.sql')).sort()) {
    const statements = readFileSync(`migrations/${migration}`, 'utf8')
      .split(';')
      .filter((statement) => statement.trim());
    for (const statement of statements) await db.prepare(statement).run();
  }
});

beforeEach(async () => {
  await db.prepare('DELETE FROM session').run();
  await db.prepare('DELETE FROM user').run();
  await db.prepare("UPDATE game_state SET version = 0, config = ?, run = NULL WHERE id = 1")
    .bind(JSON.stringify({ teamCount: 4, teams: Array.from({ length: 4 }, () => ({ name: '', dialogues: [] })) }))
    .run();
});

after(async () => {
  await worker?.dispose();
});

test('game endpoints restrict admin access and mutations require a session and trusted origin', async () => {
  const player = await createUser();
  const admin = await createUser('admin');
  assert.equal((await request('/api/admin/game')).status, 401);
  assert.equal((await request('/api/admin/game', { cookieHeader: player.cookie })).status, 403);
  assert.equal((await request('/api/game')).status, 401);

  const state = await request('/api/admin/game', { cookieHeader: admin.cookie });
  assert.equal(state.status, 200, await state.clone().text());
  const initial = await state.json();
  assert.equal(initial.config.teamCount, 4);
  assert.equal(initial.config.teams.length, 4);
  assert.equal(initial.run, null);

  const body = configBody(initial.version, teamsWith(2));
  assert.equal((await request('/api/admin/game/config', { method: 'PUT', body, cookieHeader: admin.cookie, requestOrigin: 'https://attacker.example' })).status, 403);
  assert.equal((await request('/api/admin/game/config', { method: 'PUT', body, cookieHeader: admin.cookie, requestOrigin: '' })).status, 403);
  assert.equal((await request('/api/admin/game/config', { method: 'PUT', body })).status, 401);
});

test('admin can save incomplete drafts but start validates team names and dialogue pools', async () => {
  const admin = await createUser('admin');
  await createUser();
  await createUser();
  const state = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  const draft = [{ name: '  ', dialogues: ['', '  '] }, { name: 'Second', dialogues: ['Ready'] }];
  const saved = await request('/api/admin/game/config', {
    method: 'PUT', body: configBody(state.version, draft), cookieHeader: admin.cookie,
  });
  assert.equal(saved.status, 200, await saved.clone().text());
  const savedState = await saved.json();
  assert.equal(savedState.config.teams[0].name, '');

  const invalidStart = await request('/api/admin/game/start', {
    method: 'POST', body: { version: savedState.version }, cookieHeader: admin.cookie,
  });
  assert.equal(invalidStart.status, 400, await invalidStart.clone().text());

  const duplicateNames = [{ name: 'Same', dialogues: ['A'] }, { name: ' same ', dialogues: ['B'] }];
  const duplicateSave = await request('/api/admin/game/config', {
    method: 'PUT', body: configBody(savedState.version, duplicateNames), cookieHeader: admin.cookie,
  });
  assert.equal(duplicateSave.status, 200, await duplicateSave.clone().text());
  const duplicateState = await duplicateSave.json();
  const duplicateStart = await request('/api/admin/game/start', {
    method: 'POST', body: { version: duplicateState.version }, cookieHeader: admin.cookie,
  });
  assert.equal(duplicateStart.status, 400);

  const duplicateLines = [{ name: 'First', dialogues: [' Line ', 'Line'] }, { name: 'Second', dialogues: ['Other'] }];
  const duplicateLineSave = await request('/api/admin/game/config', {
    method: 'PUT', body: configBody(duplicateState.version, duplicateLines), cookieHeader: admin.cookie,
  });
  assert.equal(duplicateLineSave.status, 200, await duplicateLineSave.clone().text());
  const duplicateLineState = await duplicateLineSave.json();
  const duplicateLineStart = await request('/api/admin/game/start', {
    method: 'POST', body: { version: duplicateLineState.version }, cookieHeader: admin.cookie,
  });
  assert.equal(duplicateLineStart.status, 200, await duplicateLineStart.clone().text());
  const running = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  const endedDuplicateRun = await request('/api/admin/game/end', {
    method: 'POST', body: { version: running.version }, cookieHeader: admin.cookie,
  });
  assert.equal(endedDuplicateRun.status, 200, await endedDuplicateRun.clone().text());

  for (const teams of [
    [{ name: 'A'.repeat(101), dialogues: ['Text'] }],
    [{ name: 'Valid', dialogues: ['D'.repeat(2001)] }],
    [{ name: 'Valid', dialogues: Array(101).fill('Line') }],
  ]) {
    const latest = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
    const response = await request('/api/admin/game/config', {
      method: 'PUT', body: configBody(latest.version, teams), cookieHeader: admin.cookie,
    });
    assert.equal(response.status, 400, await response.clone().text());
  }
});

test('start assigns balanced stable teams and player responses reveal only assigned dialogue', async () => {
  const admin = await createUser('admin');
  const players = await Promise.all(Array.from({ length: 7 }, () => createUser()));
  const leader = await createUser('leader');
  const initial = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  const teams = teamsWith(3, { prefix: 'Secret team', dialoguePrefix: 'Private line' });
  const saved = await request('/api/admin/game/config', {
    method: 'PUT', body: configBody(initial.version, teams), cookieHeader: admin.cookie,
  });
  assert.equal(saved.status, 200, await saved.clone().text());
  const savedState = await saved.json();
  const start = await request('/api/admin/game/start', {
    method: 'POST', body: { version: savedState.version }, cookieHeader: admin.cookie,
  });
  assert.equal(start.status, 200, await start.clone().text());
  const started = await start.json();
  assert.ok(started.run.id);

  const playerStates = [];
  for (const user of players) {
    const response = await request('/api/game', { cookieHeader: user.cookie });
    assert.equal(response.status, 200, await response.clone().text());
    const payload = await response.json();
    assert.equal(payload.run.id, started.run.id);
    assert.ok(teams.some((team) => team.dialogues.includes(payload.run.dialogue)));
    assert.equal(Object.hasOwn(payload.run, 'team'), false);
    assert.equal(Object.hasOwn(payload.run, 'teamName'), false);
    assert.doesNotMatch(JSON.stringify(payload), /Secret team/);
    for (const team of teams) {
      for (const dialogue of team.dialogues) {
        if (dialogue !== payload.run.dialogue) assert.equal(JSON.stringify(payload).includes(JSON.stringify(dialogue)), false);
      }
    }
    playerStates.push([user, payload]);
  }
  assert.equal((await (await request('/api/game', { cookieHeader: leader.cookie })).json()).run, null);
  const assignedLines = playerStates.map(([, payload]) => payload.run.dialogue);
  assert.equal(new Set(assignedLines).size, playerStates.length);
  const teamCounts = teams.map((team) => assignedLines.filter((line) => team.dialogues.includes(line)).length);
  assert.ok(Math.max(...teamCounts) - Math.min(...teamCounts) <= 1);
  for (const team of teams) assert.ok(teamCounts[teams.indexOf(team)] <= team.dialogues.length);

  const refreshed = await request('/api/game', { cookieHeader: players[0].cookie });
  assert.deepEqual(await refreshed.json(), playerStates[0][1]);
  const lateJoin = await createUser();
  assert.equal((await (await request('/api/game', { cookieHeader: lateJoin.cookie })).json()).run, null);

  const adminState = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  assert.equal(adminState.run.id, started.run.id);
  assert.equal(adminState.participantCount, players.length + 1);
  assert.equal(adminState.run.participantCount, players.length);
  assert.equal(Object.hasOwn(adminState.run, 'assignments'), false);
  assert.equal(Object.hasOwn(adminState.run, 'dialogue'), false);

  await db.prepare("UPDATE user SET role = 'leader' WHERE id = ?").bind(players[0].id).run();
  assert.equal((await (await request('/api/game', { cookieHeader: players[0].cookie })).json()).run, null);
  const afterPromotion = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  assert.equal(afterPromotion.participantCount, players.length);
  assert.equal(afterPromotion.run.participantCount, players.length);
});

test('config edits do not change active run snapshots; concurrent starts and stale versions fail', async () => {
  const admin = await createUser('admin');
  const player = await createUser();
  await createUser();
  const firstState = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  const firstTeams = teamsWith(2, { prefix: 'Original', dialoguePrefix: 'Original dialogue', dialogueCount: 2 });
  const firstSave = await request('/api/admin/game/config', {
    method: 'PUT', body: { ...configBody(firstState.version, firstTeams), allottedPoints: [40, 20], wrongLinkPenalty: 3 }, cookieHeader: admin.cookie,
  });
  const saveResult = await firstSave.json();
  assert.equal(firstSave.status, 200);

  const attempts = await Promise.all([
    request('/api/admin/game/start', { method: 'POST', body: { version: saveResult.version }, cookieHeader: admin.cookie }),
    request('/api/admin/game/start', { method: 'POST', body: { version: saveResult.version }, cookieHeader: admin.cookie }),
  ]);
  assert.equal(attempts.filter((response) => response.status === 200).length, 1);
  assert.equal(attempts.filter((response) => response.status === 409).length, 1);
  const startedRun = (await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json()).run;

  const updated = await request('/api/admin/game/config', {
    method: 'PUT', body: { ...configBody((await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json()).version,
      teamsWith(2, { prefix: 'Edited', dialoguePrefix: 'Edited dialogue' })), allottedPoints: [999, 888], wrongLinkPenalty: 77 }, cookieHeader: admin.cookie,
  });
  assert.equal(updated.status, 200, await updated.clone().text());
  const playerRun = await (await request('/api/game', { cookieHeader: player.cookie })).json();
  assert.equal(playerRun.run.id, startedRun.id);
  assert.equal(playerRun.run.awardedPoints, 40);
  assert.ok(firstTeams.some((team) => team.dialogues.includes(playerRun.run.dialogue)));

  const staleConfig = await request('/api/admin/game/config', {
    method: 'PUT', body: configBody(saveResult.version, firstTeams), cookieHeader: admin.cookie,
  });
  assert.equal(staleConfig.status, 409);
  const current = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  const staleEnd = await request('/api/admin/game/end', {
    method: 'POST', body: { version: saveResult.version }, cookieHeader: admin.cookie,
  });
  assert.equal(staleEnd.status, 409);
  const ended = await request('/api/admin/game/end', {
    method: 'POST', body: { version: current.version }, cookieHeader: admin.cookie,
  });
  assert.equal(ended.status, 200, await ended.clone().text());
  assert.equal((await (await request('/api/game', { cookieHeader: player.cookie })).json()).run, null);
});

test('start rejects an empty participant set and enforces team count bounds', async () => {
  const admin = await createUser('admin');
  const state = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  const teams = teamsWith(1);
  const saved = await request('/api/admin/game/config', {
    method: 'PUT', body: configBody(state.version, teams), cookieHeader: admin.cookie,
  });
  assert.equal(saved.status, 200, await saved.clone().text());
  const version = (await saved.json()).version;
  const empty = await request('/api/admin/game/start', {
    method: 'POST', body: { version }, cookieHeader: admin.cookie,
  });
  assert.equal(empty.status, 409, await empty.clone().text());

  for (const count of [0, 51]) {
    const latest = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
    const response = await request('/api/admin/game/config', {
      method: 'PUT', body: { version: latest.version, teamCount: count, teams: [] }, cookieHeader: admin.cookie,
    });
    assert.equal(response.status, 400, await response.clone().text());
  }
});

test('short dialogue pools reuse lines and uneven pools fit their dialogue capacity', async () => {
  const admin = await createUser('admin');
  const players = await Promise.all(Array.from({ length: 8 }, () => createUser()));
  const initial = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  const shortPools = [
    { name: 'One', dialogues: ['Only line'] },
    { name: 'Seven', dialogues: ['Only line', 'Seven line 1', 'Seven line 2'] },
  ];
  const saveShort = await request('/api/admin/game/config', {
    method: 'PUT', body: configBody(initial.version, shortPools), cookieHeader: admin.cookie,
  });
  assert.equal(saveShort.status, 200, await saveShort.clone().text());
  const shortState = await saveShort.json();
  const shortStart = await request('/api/admin/game/start', {
    method: 'POST', body: { version: shortState.version }, cookieHeader: admin.cookie,
  });
  assert.equal(shortStart.status, 200, await shortStart.clone().text());
  const reusedRun = (await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json()).run;
  assert.equal(reusedRun.reusedDialogueCount, 5);
  const reusedLines = [];
  for (const player of players) reusedLines.push((await (await request('/api/game', { cookieHeader: player.cookie })).json()).run.dialogue);
  const reuseCounts = [...new Set(reusedLines)].map((line) => reusedLines.filter((item) => item === line).length);
  assert.equal(new Set(reusedLines).size, 3);
  assert.ok(Math.max(...reuseCounts) - Math.min(...reuseCounts) <= 1);

  const afterShortRun = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  const ended = await request('/api/admin/game/end', {
    method: 'POST', body: { version: afterShortRun.version }, cookieHeader: admin.cookie,
  });
  assert.equal(ended.status, 200, await ended.clone().text());

  const exactPools = [
    { name: 'One', dialogues: ['Only line'] },
    { name: 'Seven', dialogues: Array.from({ length: 7 }, (_, i) => `Seven line ${i + 1}`) },
  ];
  const current = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  const saveExact = await request('/api/admin/game/config', {
    method: 'PUT', body: configBody(current.version, exactPools), cookieHeader: admin.cookie,
  });
  assert.equal(saveExact.status, 200, await saveExact.clone().text());
  const exactState = await saveExact.json();
  const started = await request('/api/admin/game/start', {
    method: 'POST', body: { version: exactState.version }, cookieHeader: admin.cookie,
  });
  assert.equal(started.status, 200, await started.clone().text());
  const dialogues = [];
  for (const player of players) {
    const payload = await (await request('/api/game', { cookieHeader: player.cookie })).json();
    dialogues.push(payload.run.dialogue);
  }
  assert.equal(new Set(dialogues).size, 8);
  assert.equal(dialogues.filter((line) => exactPools[0].dialogues.includes(line)).length, 1);
  assert.equal(dialogues.filter((line) => exactPools[1].dialogues.includes(line)).length, 7);
});

test('team hunt links clusters, scores bilateral mistakes once, and ranks completed teams', async () => {
  const admin = await createUser('admin');
  const players = await Promise.all(Array.from({ length: 8 }, () => createUser()));
  const initial = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  const teams = [
    { name: 'North', dialogues: ['North clue'] },
    { name: 'South', dialogues: ['South clue'] },
  ];
  const saved = await request('/api/admin/game/config', {
    method: 'PUT', body: { ...configBody(initial.version, teams), allottedPoints: [50, 25], wrongLinkPenalty: 7 }, cookieHeader: admin.cookie,
  });
  assert.equal(saved.status, 200, await saved.clone().text());
  const savedState = await saved.json();
  assert.deepEqual(savedState.config.allottedPoints, [50, 25]);
  assert.equal(savedState.config.wrongLinkPenalty, 7);
  for (const [allottedPoints, wrongLinkPenalty] of [
    [[-1, 25], 7], [[1.5, 25], 7], [[1000001, 25], 7], [[50, 25], -1], [[50, 25], 1.5], [[50, 25], 1000001],
  ]) {
    const invalid = await request('/api/admin/game/config', { method: 'PUT',
      body: { ...configBody(savedState.version, teams), allottedPoints, wrongLinkPenalty }, cookieHeader: admin.cookie });
    assert.equal(invalid.status, 400, await invalid.clone().text());
  }
  const started = await request('/api/admin/game/start', {
    method: 'POST', body: { version: savedState.version }, cookieHeader: admin.cookie,
  });
  assert.equal(started.status, 200, await started.clone().text());
  const runId = (await started.json()).run.id;
  const snapshots = await Promise.all(players.map(async user => ({ user,
    state: await (await request('/api/game', { cookieHeader: user.cookie })).json() })));
  const teamsByLine = new Map();
  for (const entry of snapshots) {
    const line = entry.state.run.dialogue;
    const group = teamsByLine.get(line) ?? [];
    group.push(entry);
    teamsByLine.set(line, group);
  }
  const [north, south] = [...teamsByLine.values()];
  assert.equal(north.length, 4);
  assert.equal(south.length, 4);
  const link = (scanner, target, override = {}) => request('/api/game/link', {
    method: 'POST', body: { runId, token: target.state.run.qrToken, ...override }, cookieHeader: scanner.user.cookie,
  });

  const wrong = await link(north[0], south[0]);
  assert.equal(wrong.status, 200, await wrong.clone().text());
  assert.equal((await wrong.json()).run.penaltyPoints, 7);
  const bilateral = await (await request('/api/game', { cookieHeader: south[0].user.cookie })).json();
  assert.equal(bilateral.run.penaltyPoints, 7);
  assert.equal(bilateral.run.penalties.length, 1);
  const reverseRepeat = await link(south[0], north[0]);
  assert.equal(reverseRepeat.status, 200);
  assert.equal((await reverseRepeat.json()).run.penaltyPoints, 7);

  const firstMerge = await link(north[0], north[1]);
  assert.equal(firstMerge.status, 200, await firstMerge.clone().text());
  assert.equal((await firstMerge.json()).run.members.length, 2);
  const secondPair = await link(north[2], north[3]);
  assert.equal(secondPair.status, 200, await secondPair.clone().text());
  assert.equal((await secondPair.json()).run.members.length, 2);
  const duplicate = await link(north[3], north[2]);
  assert.equal((await duplicate.json()).run.members.length, 2);

  const southMerge = await link(south[0], south[1]);
  assert.equal(southMerge.status, 200);
  await link(south[2], south[3]);
  const firstFinish = await link(south[1], south[2]);
  assert.equal(firstFinish.status, 200);
  assert.equal((await firstFinish.json()).run.rank, 1);
  const firstFinishState = await request('/api/game', { cookieHeader: south[0].user.cookie });
  assert.equal((await firstFinishState.json()).run.rank, 1);
  assert.equal((await (await request('/api/game', { cookieHeader: south[0].user.cookie })).json()).run.awardedPoints, 50);
  const secondFinish = await link(north[1], north[2]);
  assert.equal(secondFinish.status, 200);
  assert.equal((await secondFinish.json()).run.rank, 2);
  const adminState = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  assert.deepEqual(adminState.run.standings.map(row => [row.rank, row.score]), [[1, 43], [2, 18]]);

  const finishedLink = await link(north[1], south[2]);
  assert.equal(finishedLink.status, 409);
  const end = await request('/api/admin/game/end', {
    method: 'POST', body: { version: adminState.version }, cookieHeader: admin.cookie,
  });
  assert.equal(end.status, 200);
  const nextStart = await request('/api/admin/game/start', {
    method: 'POST', body: { version: (await end.json()).version }, cookieHeader: admin.cookie,
  });
  assert.equal(nextStart.status, 200);
  const staleQr = await link(north[0], south[0]);
  assert.equal(staleQr.status, 400);
  assert.match((await staleQr.json()).message, /another run/);
});

test('three allocated teams receive place points and only linked teams receive penalties', async () => {
  const admin = await createUser('admin');
  const players = await Promise.all(Array.from({ length: 6 }, () => createUser()));
  const initial = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  const teams = [
    { name: 'Cedar', dialogues: ['Cedar clue'] },
    { name: 'Jasmine', dialogues: ['Jasmine clue'] },
    { name: 'Lotus', dialogues: ['Lotus clue'] },
  ];
  const saved = await request('/api/admin/game/config', { method: 'PUT', cookieHeader: admin.cookie,
    body: { ...configBody(initial.version, teams), allottedPoints: [100, 50, 20], wrongLinkPenalty: 7 } });
  assert.equal(saved.status, 200, await saved.clone().text());
  const started = await request('/api/admin/game/start', { method: 'POST', cookieHeader: admin.cookie,
    body: { version: (await saved.json()).version } });
  assert.equal(started.status, 200, await started.clone().text());
  const runId = (await started.json()).run.id;
  const assigned = await Promise.all(players.map(async user => ({ user,
    state: await (await request('/api/game', { cookieHeader: user.cookie })).json() })));
  const grouped = new Map(teams.map(team => [team.dialogues[0], []]));
  for (const item of assigned) grouped.get(item.state.run.dialogue).push(item);
  const [cedar, jasmine, lotus] = teams.map(team => grouped.get(team.dialogues[0]));
  assert.deepEqual([cedar.length, jasmine.length, lotus.length], [2, 2, 2]);
  const link = (scanner, target) => request('/api/game/link', { method: 'POST', cookieHeader: scanner.user.cookie,
    body: { runId, token: target.state.run.qrToken } });

  const wrong = await link(cedar[0], jasmine[0]);
  assert.equal(wrong.status, 200, await wrong.clone().text());
  const reverseRepeat = await link(jasmine[0], cedar[0]);
  assert.equal(reverseRepeat.status, 200);
  const pending = await (await request('/api/game', { cookieHeader: cedar[0].user.cookie })).json();
  assert.equal(pending.run.rank, null);
  assert.equal(pending.run.awardedPoints, 0);
  assert.equal(pending.run.penaltyPoints, 7);
  assert.equal(pending.run.score, -7);
  const untouched = await (await request('/api/game', { cookieHeader: lotus[0].user.cookie })).json();
  assert.equal(untouched.run.penaltyPoints, 0);
  assert.equal(untouched.run.score, 0);

  const finish = async (team) => {
    const response = await link(team[0], team[1]);
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).run;
  };
  assert.equal((await finish(jasmine)).rank, 1);
  assert.equal((await finish(cedar)).rank, 2);
  assert.equal((await finish(lotus)).rank, 3);

  const expected = new Map([
    ['Cedar clue', { rank: 2, awardedPoints: 50, penaltyPoints: 7, score: 43 }],
    ['Jasmine clue', { rank: 1, awardedPoints: 100, penaltyPoints: 7, score: 93 }],
    ['Lotus clue', { rank: 3, awardedPoints: 20, penaltyPoints: 0, score: 20 }],
  ]);
  for (const { user, state } of assigned) {
    const response = await request('/api/game', { cookieHeader: user.cookie });
    assert.equal(response.status, 200);
    const playerState = await response.json();
    const result = expected.get(state.run.dialogue);
    assert.deepEqual({ rank: playerState.run.rank, awardedPoints: playerState.run.awardedPoints,
      penaltyPoints: playerState.run.penaltyPoints, score: playerState.run.score }, result);
    assert.equal(playerState.run.members.length, 2);
  }
});

test('concurrent scans merge a same-team cluster once and reject stale writes', async () => {
  const admin = await createUser('admin');
  const players = await Promise.all(Array.from({ length: 4 }, () => createUser()));
  const state = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  const teams = [{ name: 'One', dialogues: ['One clue'] }, { name: 'Two', dialogues: ['Two clue'] }];
  const saved = await request('/api/admin/game/config', {
    method: 'PUT', body: configBody(state.version, teams), cookieHeader: admin.cookie,
  });
  const started = await request('/api/admin/game/start', {
    method: 'POST', body: { version: (await saved.json()).version }, cookieHeader: admin.cookie,
  });
  const runId = (await started.json()).run.id;
  const assigned = await Promise.all(players.map(async user => ({ user,
    state: await (await request('/api/game', { cookieHeader: user.cookie })).json() })));
  const groups = [...new Map(assigned.map(item => [item.state.run.dialogue, assigned.filter(other => other.state.run.dialogue === item.state.run.dialogue)])).values()];
  const [pair] = groups;
  const scan = (from, to) => request('/api/game/link', { method: 'POST',
    body: { runId, token: to.state.run.qrToken }, cookieHeader: from.user.cookie });
  const outcomes = await Promise.all([scan(pair[0], pair[1]), scan(pair[1], pair[0])]);
  assert.ok(outcomes.every(response => [200, 409].includes(response.status)), await Promise.all(outcomes.map(response => response.clone().text())));
  let results = await Promise.all(outcomes.filter(response => response.status === 200).map(response => response.json()));
  if (!results.some(result => result.message === 'Teams linked. Both groups are now connected.')) {
    const retry = await scan(pair[0], pair[1]);
    assert.equal(retry.status, 200, await retry.clone().text());
    results.push(await retry.json());
  }
  assert.equal(results.filter(result => result.message === 'Teams linked. Both groups are now connected.').length, 1);
  for (const member of pair) {
    const current = await (await request('/api/game', { cookieHeader: member.user.cookie })).json();
    assert.equal(current.run.members.length, 2);
  }
});

test('singleton teams share first place and receive first-place points', async () => {
  const admin = await createUser('admin');
  const players = await Promise.all([createUser(), createUser()]);
  const state = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  const teams = [{ name: 'Solo One', dialogues: ['One'] }, { name: 'Solo Two', dialogues: ['Two'] }];
  const saved = await request('/api/admin/game/config', { method: 'PUT', cookieHeader: admin.cookie,
    body: { ...configBody(state.version, teams), allottedPoints: [10, 5] } });
  const started = await request('/api/admin/game/start', { method: 'POST', cookieHeader: admin.cookie,
    body: { version: (await saved.json()).version } });
  assert.equal(started.status, 200, await started.clone().text());
  const results = await Promise.all(players.map(user => request('/api/game', { cookieHeader: user.cookie })));
  for (const response of results) {
    const { run } = await response.json();
    assert.equal(run.rank, 1);
    assert.equal(run.awardedPoints, 10);
    assert.equal(run.members.length, 1);
  }
  const current = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  assert.deepEqual(current.run.standings.map(row => row.rank), [1, 1]);
});

test('migration converts legacy dialogue values and preserves active run snapshots', async () => {
  const legacy = new Miniflare(convertV4MiniflareOptions(options));
  try {
    const legacyDB = await legacy.getD1Database('DB');
    const migrations = readdirSync('migrations').filter((name) => name.endsWith('.sql')).sort();
    const beforeDialoguePools = migrations.filter((name) => Number(name.slice(0, 4)) < 5);
    for (const migration of beforeDialoguePools) {
      for (const statement of readFileSync(`migrations/${migration}`, 'utf8').split(';').filter((item) => item.trim()))
        await legacyDB.prepare(statement).run();
    }
    const now = Date.now();
    await legacyDB.prepare('INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at, username, display_username, role, groups, access_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind('legacy-admin', 'Legacy Admin', 'legacy-admin@example.com', 1, null, now, now, 'legacyadmin', 'legacyadmin', 'admin', '[]', 0).run();
    await legacyDB.prepare('INSERT INTO session (id, expires_at, token, created_at, updated_at, ip_address, user_agent, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind('legacy-admin-session', now + 86400000, 'legacy-admin-token', now, now, null, null, 'legacy-admin').run();
    await legacyDB.prepare('INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at, username, display_username, role, groups, access_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind('legacy-leader', 'Legacy Leader', 'legacy-leader@example.com', 1, null, now, now, 'legacyleader', 'legacyleader', 'leader', '[]', 0).run();
    await legacyDB.prepare('INSERT INTO session (id, expires_at, token, created_at, updated_at, ip_address, user_agent, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind('legacy-leader-session', now + 86400000, 'legacy-leader-token', now, now, null, null, 'legacy-leader').run();
    const legacyConfig = { teamCount: 2, teams: [{ name: 'First', dialogue: 'Old line one' }, { name: 'Second', dialogue: 'Old line two' }] };
    const run = { id: 'legacy-run', startedAt: '2026-01-01T00:00:00.000Z', assignments: [{ userId: 'legacy-player', dialogue: 'Old line one' }, { userId: 'legacy-leader', dialogue: 'Old line one' }] };
    await legacyDB.prepare('UPDATE game_state SET version = 7, config = ?, run = ? WHERE id = 1')
      .bind(JSON.stringify(legacyConfig), JSON.stringify(run)).run();
    const migration = migrations.find((name) => Number(name.slice(0, 4)) === 5);
    assert.ok(migration, 'expected migration 0005 to exist');
    for (const statement of readFileSync(`migrations/${migration}`, 'utf8').split(';').filter((item) => item.trim()))
      await legacyDB.prepare(statement).run();
    const result = await legacyDB.prepare('SELECT version, config, run FROM game_state WHERE id = 1').first();
    assert.equal(result.version, 8);
    assert.deepEqual(JSON.parse(result.config), {
      teamCount: 2,
      teams: [
        { name: 'First', dialogue: 'Old line one', dialogues: ['Old line one'] },
        { name: 'Second', dialogue: 'Old line two', dialogues: ['Old line two'] },
      ],
    });
    assert.deepEqual(JSON.parse(result.run), run);
    const active = await legacy.dispatchFetch(origin + '/api/admin/game', { headers: { Cookie: cookie('legacy-admin-token') } });
    const activeState = await active.json();
    assert.equal(activeState.run.reusedDialogueCount, 1);
    assert.equal(activeState.participantCount, 0);
    const legacyLeaderState = await legacy.dispatchFetch(origin + '/api/game', { headers: { Cookie: cookie('legacy-leader-token') } });
    assert.equal((await legacyLeaderState.json()).run, null);

    await legacyDB.prepare('UPDATE game_state SET config = ?, run = NULL WHERE id = 1')
      .bind(JSON.stringify({ teamCount: 1, teams: [{ name: 'Legacy API', dialogue: 'Legacy only' }] })).run();
    const read = await legacy.dispatchFetch(origin + '/api/admin/game', { headers: { Cookie: cookie('legacy-admin-token') } });
    assert.equal(read.status, 200, await read.clone().text());
    const apiState = await read.json();
    assert.deepEqual(apiState.config.teams, [{ name: 'Legacy API', dialogues: ['Legacy only'] }]);
  } finally {
    await legacy.dispose();
  }
});
