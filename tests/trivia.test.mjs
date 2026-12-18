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
  durableObjects: { TRIVIA: { className: 'TriviaRoom', useSQLite: true } },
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

async function connect(user, requestOrigin = origin) {
  const response = await worker.dispatchFetch(origin + '/api/trivia/socket', { headers: {
    Upgrade: 'websocket', Origin: requestOrigin, Cookie: user.cookie,
  } });
  if (response.status !== 101) return response;
  const socket = response.webSocket;
  const inbox = [];
  const waits = [];
  socket.addEventListener('message', event => {
    const value = JSON.parse(event.data);
    const index = waits.findIndex(wait => wait.predicate(value));
    if (index >= 0) { const [wait] = waits.splice(index, 1); clearTimeout(wait.timer); wait.resolve(value); }
    else inbox.push(value);
  });
  socket.accept();
  const next = (predicate = () => true) => {
    const index = inbox.findIndex(predicate);
    if (index >= 0) return Promise.resolve(inbox.splice(index, 1)[0]);
    return new Promise((resolve, reject) => {
      const wait = { predicate, resolve, timer: setTimeout(() => reject(new Error('Missing WebSocket message')), 4000) };
      waits.push(wait);
    });
  };
  return { socket, next, send: message => socket.send(JSON.stringify(message)) };
}

test('poll requests return both server timestamps', async () => {
  const leader = await createUser('leader');
  const response = await request('/api/game', { cookieHeader: leader.cookie });
  assert.equal(response.status, 200);
  assert(Number(response.headers.get('X-Server-Sent')) >= Number(response.headers.get('X-Server-Received')));
});

test('Trivia gates access and ranks corrected tap times within a persistent 700ms window', async () => {
  const admin = await createUser('admin');
  const first = await createUser('leader');
  const second = await createUser('leader');
  const player = await createUser();
  const late = await createUser('leader');
  assert.equal((await connect(player)).status, 403);
  assert.equal((await connect(admin, 'https://evil.example')).status, 403);
  const a = await connect(admin), one = await connect(first), two = await connect(second);
  let state = await a.next(v => v.type === 'state');
  await one.next(v => v.type === 'state'); await two.next(v => v.type === 'state');
  a.send({ type: 'reset', questionId: state.questionId, version: state.version });
  state = await a.next(v => v.type === 'state' && v.version > state.version);
  one.send({ type: 'open', questionId: state.questionId, version: state.version });
  assert.match((await one.next(v => v.type === 'error')).message, /Admin/);
  a.send({ type: 'open', questionId: state.questionId, version: state.version });
  state = await a.next(v => v.type === 'state' && v.phase === 'open');
  one.send({ type: 'clock', deviceTime: Date.now() - 1000 });
  const clock = await one.next(v => v.type === 'clock');
  assert(clock.serverSent >= clock.serverReceived);
  one.send({ type: 'buzz', questionId: state.questionId, deviceTime: state.openedAt - 1, correction: 0 });
  assert.match((await one.next(v => v.type === 'error')).message, /clock/);
  one.send({ type: 'buzz', questionId: state.questionId, deviceTime: Date.now() + 100000, correction: 0 });
  assert.match((await one.next(v => v.type === 'error')).message, /clock/);
  await new Promise(resolve => setTimeout(resolve, 50));
  const tap = Date.now();
  one.send({ type: 'buzz', questionId: state.questionId, deviceTime: tap - 1000, correction: 1000 });
  const collecting = await a.next(v => v.type === 'state' && v.phase === 'collecting');
  assert(collecting.deadline >= tap + 700 && collecting.deadline < tap + 1000);
  two.send({ type: 'buzz', questionId: state.questionId, deviceTime: tap + 2000 - 20, correction: -2000 });
  one.send({ type: 'buzz', questionId: state.questionId, deviceTime: tap - 500, correction: 0 });
  const finished = await a.next(v => v.type === 'state' && v.phase === 'finished');
  assert.equal(finished.buzzes.length, 2);
  assert.deepEqual(finished.buzzes.map(v => [v.userId, v.rank]), [[second.id, 1], [first.id, 2]]);
  const lateConnection = await connect(late);
  await lateConnection.next(v => v.type === 'state');
  lateConnection.send({ type: 'buzz', questionId: state.questionId, deviceTime: tap, correction: 0 });
  assert.match((await lateConnection.next(v => v.type === 'error')).message, /closed/);
  lateConnection.socket.close();
  const reconnect = await connect(first);
  assert.equal((await reconnect.next(v => v.type === 'state')).phase, 'finished');
  a.send({ type: 'reset', questionId: finished.questionId, version: finished.version });
  const reset = await a.next(v => v.type === 'state' && v.phase === 'closed');
  one.send({ type: 'buzz', questionId: state.questionId, deviceTime: Date.now(), correction: 0 });
  assert.match((await one.next(v => v.type === 'error')).message, /changed/);
  assert.notEqual(reset.questionId, state.questionId);
  await db.prepare('UPDATE user SET role = ? WHERE id = ?').bind('player', first.id).run();
  const closed = new Promise(resolve => one.socket.addEventListener('close', resolve, { once: true }));
  one.send({ type: 'clock', deviceTime: Date.now() });
  await closed;
  for (const connection of [a, two, reconnect]) connection.socket.close();
});
