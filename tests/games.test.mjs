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
  await db.prepare(`UPDATE circle_state SET version = 0, data = '{"multipliers":[3,5,10],"teams":[],"rounds":[],"adjustments":[]}' WHERE id = 1`).run();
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
  for (const user of players) {
    const { run } = await (await request('/api/game', { cookieHeader: user.cookie })).json();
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

async function circleSetup() {
  const admin = await createUser('admin');
  const leaders = [await createUser('leader'), await createUser('leader')];
  const players = [await createUser(), await createUser()];
  const call = async (action, body = {}, user = admin, version) => {
    const state = await (await request('/api/admin/circle', { cookieHeader: admin.cookie })).json();
    return request(user === admin ? '/api/admin/circle/' + action : '/api/game/circle/' + action, {
      method: 'POST', cookieHeader: user.cookie, body: { version: version ?? state.version, ...body },
    });
  };
  await request('/api/admin/game/config', { method: 'PUT', cookieHeader: admin.cookie, body: { ...configBody(0, teamsWith(2)), allottedPoints: [100, 50], wrongLinkPenalty: 5 } });
  await request('/api/admin/game/start', { method: 'POST', cookieHeader: admin.cookie, body: { version: 1 } });
  const imported = await call('import');
  assert.equal(imported.status, 200, await imported.clone().text());
  let state = await imported.json();
  for (let i = 0; i < 2; i++) {
    const response = await call('leader', { teamId: state.teams[i].id, leaderId: leaders[i].id });
    assert.equal(response.status, 200, await response.clone().text());
    state = await response.json();
  }
  return { admin, leaders, players, call, state };
}

test('circle plays three rounds, multiplies sends, settles returns and preserves scores', async () => {
  const { admin, leaders, players, call, state: initial } = await circleSetup();
  assert.deepEqual(initial.teams.map(team => team.balance), [100, 100]);
  assert.equal((await call('config', { multipliers: [2, 3, 4] })).status, 200);
  let state;
  for (let i = 0; i < 3; i++) {
    state = await (await call('start')).json();
    const round = state.rounds.at(-1);
    assert.equal(round.multiplier, i + 2);
    assert.equal((await call('start')).status, 400);
    assert.equal((await call('reset')).status, 400);
    assert.equal((await call('config', { multipliers: [1, 1, 1] })).status, 400);
    const before = state.teams.map(team => team.balance);
    for (const leader of leaders) {
      const result = await call('decide', { roundId: round.id, phase: 'send', amount: 10 }, leader);
      assert.equal(result.status, 200, await result.clone().text());
    }
    state = await (await request('/api/admin/circle', { cookieHeader: admin.cookie })).json();
    assert.deepEqual(state.teams.map(team => team.balance), before.map(value => value - 10 + 10 * (i + 2)));
    assert.equal(state.rounds.at(-1).phase, 'return');
    for (const leader of leaders) assert.equal((await call('decide', { roundId: round.id, phase: 'return', amount: 7 }, leader)).status, 200);
    const player = await (await request('/api/game/circle', { cookieHeader: players[0].cookie })).json();
    assert.equal(player.round.phase, 'complete');
    assert.equal(player.canDecide, false);
    assert.equal(player.round.receivedBack, 7);
    assert.equal(typeof player.round.senderName, 'string');
    assert.equal(JSON.stringify(player).includes('circles'), false);
    assert.equal(JSON.stringify(player).includes('leaderId'), false);
  }
  assert.equal((await call('start')).status, 400);
  state = await (await request('/api/admin/circle', { cookieHeader: admin.cookie })).json();
  assert.deepEqual(state.teams.map(team => team.balance), [160, 160]);
  const reset = await (await call('reset')).json();
  assert.equal(reset.rounds.length, 0);
  assert.equal(reset.previousRounds.length, 3);
  assert.deepEqual(reset.teams.map(team => team.balance), [160, 160]);
  await request('/api/admin/game/end', { method: 'POST', cookieHeader: admin.cookie, body: { version: 2 } });
  assert.equal((await (await request('/api/game/circle', { cookieHeader: leaders[0].cookie })).json()).team.balance, 160);
});

test('circle restricts decisions to assigned current leaders and prevents stale or duplicate writes', async () => {
  const { admin, leaders, players, call, state } = await circleSetup();
  const outsider = await createUser('leader');
  assert.equal((await call('leader', { teamId: state.teams[1].id, leaderId: leaders[0].id })).status, 400);
  assert.equal((await call('leader', { teamId: state.teams[1].id, leaderId: players[0].id })).status, 400);
  const started = await (await call('start')).json();
  const body = { roundId: started.rounds[0].id, phase: 'send', amount: 10 };
  assert.equal((await request('/api/admin/circle', { cookieHeader: players[0].cookie })).status, 403);
  assert.equal((await call('decide', body, players[0])).status, 400);
  assert.equal((await call('decide', body, outsider)).status, 400);
  assert.equal((await request('/api/admin/circle/adjust', { method: 'POST', cookieHeader: leaders[0].cookie, body: { version: started.version } })).status, 403);
  assert.equal((await call('decide', { ...body, amount: 101 }, leaders[0])).status, 400);
  assert.equal((await call('decide', { ...body, amount: -1 }, leaders[0])).status, 400);
  assert.equal((await call('decide', { ...body, amount: 0.5 }, leaders[0])).status, 400);
  const results = await Promise.all(leaders.map(leader => call('decide', body, leader, started.version)));
  assert.deepEqual(results.map(response => response.status).sort(), [200, 409]);
  const accepted = leaders[results.findIndex(response => response.status === 200)];
  const rejected = leaders[results.findIndex(response => response.status === 409)];
  assert.equal((await call('decide', body, accepted)).status, 400);
  assert.equal((await call('decide', body, rejected)).status, 200);
  assert.equal((await call('decide', body, accepted)).status, 400);
  await db.prepare("UPDATE user SET role = 'player' WHERE id = ?").bind(accepted.id).run();
  assert.equal((await call('decide', { ...body, phase: 'return' }, accepted)).status, 400);
  await call('leader', { teamId: state.teams[leaders.indexOf(accepted)].id, leaderId: outsider.id });
  assert.equal((await call('decide', { ...body, phase: 'return' }, outsider)).status, 200);
  const visible = await (await request('/api/game/circle', { cookieHeader: accepted.cookie })).json();
  assert.equal(visible.team, null);
  assert.equal((await request('/api/admin/circle/adjust', { method: 'POST', cookieHeader: admin.cookie, requestOrigin: 'https://wrong.example', body: {} })).status, 403);
});

test('admin adjustments support negative balances, reasons, stale rejection and safe integer bounds', async () => {
  const { admin, leaders, call, state } = await circleSetup();
  const teamId = state.teams[0].id;
  assert.equal((await call('adjust', { teamId, amount: -150, reason: 'Penalty' })).status, 200);
  const changed = await (await call('adjust', { teamId, amount: 5, reason: 'Correction' })).json();
  assert.equal(changed.teams[0].balance, -45);
  assert.equal(changed.adjustments[0].actor, admin.id);
  assert.equal(changed.adjustments[0].reason, 'Penalty');
  assert.equal((await call('adjust', { teamId, amount: 5, reason: 'Retry' }, admin, state.version)).status, 409);
  for (const amount of [0, 0.1, '10', Number.MAX_SAFE_INTEGER + 1]) assert.equal((await call('adjust', { teamId, amount, reason: 'Invalid' })).status, 400);
  assert.equal((await call('adjust', { teamId, amount: 1, reason: '' })).status, 400);
  assert.equal((await call('config', { multipliers: [1, 0, 2] })).status, 400);
  assert.equal((await call('import')).status, 400);
  const started = await (await call('start')).json();
  const body = { roundId: started.rounds[0].id, phase: 'send' };
  assert.equal((await call('decide', { ...body, amount: 1 }, leaders[0])).status, 400);
  assert.equal((await call('decide', { ...body, amount: 0 }, leaders[0])).status, 200);
  assert.equal((await call('adjust', { teamId, amount: Number.MAX_SAFE_INTEGER, reason: 'Large balance' })).status, 200);
  assert.equal((await call('adjust', { teamId, amount: 46, reason: 'Overflow' })).status, 400);
  const secondTeam = state.teams[1].id;
  assert.equal((await call('adjust', { teamId: secondTeam, amount: Number.MAX_SAFE_INTEGER - 100, reason: 'Large balance' })).status, 200);
  assert.equal((await call('decide', { ...body, amount: Number.MAX_SAFE_INTEGER }, leaders[1])).status, 400);
  const unchanged = await (await request('/api/game/circle', { cookieHeader: leaders[1].cookie })).json();
  assert.equal(unchanged.team.balance, Number.MAX_SAFE_INTEGER);
  assert.equal(unchanged.round.sent, null);
  assert.equal(unchanged.round.senderName, null);
});

test('circle uses directed chains for multiplied incoming points and reverse returns', async () => {
  const admin = await createUser('admin');
  const leaders = await Promise.all(Array.from({ length: 5 }, () => createUser('leader')));
  const teams = leaders.map((leader, i) => ({ id: `team-${i}`, name: `Team ${i}`, leaderId: leader.id, members: [], balance: 100 }));
  await db.prepare('UPDATE circle_state SET data = ? WHERE id = 1').bind(JSON.stringify({ multipliers: [3, 5, 10], teams, rounds: [], adjustments: [] })).run();
  let response = await request('/api/admin/circle/start', { method: 'POST', cookieHeader: admin.cookie, body: { version: 0 } });
  assert.equal(response.status, 200);
  let state = await response.json();
  assert.equal(state.rounds[0].circles.flat().length, 5);
  assert.equal(new Set(state.rounds[0].circles.flat()).size, 5);
  assert.ok(state.rounds[0].circles.every(circle => circle.length >= 2));
  const round = state.rounds[0];
  const next = {}, previous = {};
  for (const circle of round.circles) for (let i = 0; i < circle.length; i++) {
    next[circle[i]] = circle[(i + 1) % circle.length];
    previous[circle[i]] = circle[(i + circle.length - 1) % circle.length];
  }
  const sends = Object.fromEntries(teams.map((team, i) => [team.id, i + 1]));
  const returns = Object.fromEntries(teams.map((team, i) => [team.id, i + 6]));
  for (const phase of ['send', 'return']) for (let i = 0; i < teams.length; i++) {
    const snapshot = await (await request('/api/admin/circle', { cookieHeader: admin.cookie })).json();
    response = await request('/api/game/circle/decide', { method: 'POST', cookieHeader: leaders[i].cookie,
      body: { version: snapshot.version, roundId: round.id, phase, amount: (phase === 'send' ? sends : returns)[teams[i].id] } });
    assert.equal(response.status, 200, await response.clone().text());
  }
  state = await (await request('/api/admin/circle', { cookieHeader: admin.cookie })).json();
  for (const team of state.teams) assert.equal(team.balance, 100 - sends[team.id] + sends[previous[team.id]] * 3 - returns[team.id] + returns[next[team.id]]);
  assert.equal(state.rounds[0].phase, 'complete');
});
