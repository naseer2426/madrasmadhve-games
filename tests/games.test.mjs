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
  assert.deepEqual(await (await request('/api/game', { cookieHeader: leader.cookie })).json(), { run: null });
  const assignedLines = playerStates.map(([, payload]) => payload.run.dialogue);
  assert.equal(new Set(assignedLines).size, playerStates.length);
  const teamCounts = teams.map((team) => assignedLines.filter((line) => team.dialogues.includes(line)).length);
  assert.ok(Math.max(...teamCounts) - Math.min(...teamCounts) <= 1);
  for (const team of teams) assert.ok(teamCounts[teams.indexOf(team)] <= team.dialogues.length);

  const refreshed = await request('/api/game', { cookieHeader: players[0].cookie });
  assert.deepEqual(await refreshed.json(), playerStates[0][1]);
  const lateJoin = await createUser();
  assert.deepEqual(await (await request('/api/game', { cookieHeader: lateJoin.cookie })).json(), { run: null });

  const adminState = await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json();
  assert.equal(adminState.run.id, started.run.id);
  assert.equal(adminState.participantCount, players.length + 1);
  assert.equal(adminState.run.participantCount, players.length);
  assert.equal(Object.hasOwn(adminState.run, 'assignments'), false);
  assert.equal(Object.hasOwn(adminState.run, 'dialogue'), false);

  await db.prepare("UPDATE user SET role = 'leader' WHERE id = ?").bind(players[0].id).run();
  assert.deepEqual(await (await request('/api/game', { cookieHeader: players[0].cookie })).json(), { run: null });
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
    method: 'PUT', body: configBody(firstState.version, firstTeams), cookieHeader: admin.cookie,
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
    method: 'PUT', body: configBody((await (await request('/api/admin/game', { cookieHeader: admin.cookie })).json()).version, teamsWith(2, { prefix: 'Edited', dialoguePrefix: 'Edited dialogue' })), cookieHeader: admin.cookie,
  });
  assert.equal(updated.status, 200, await updated.clone().text());
  const playerRun = await (await request('/api/game', { cookieHeader: player.cookie })).json();
  assert.equal(playerRun.run.id, startedRun.id);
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
  assert.deepEqual(await (await request('/api/game', { cookieHeader: player.cookie })).json(), { run: null });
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
    assert.deepEqual(await legacyLeaderState.json(), { run: null });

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
