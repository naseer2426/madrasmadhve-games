import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { spawnSync } from 'node:child_process';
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
let worker, db;
const cookie = (token) =>
  'better-auth.session_token=' +
  encodeURIComponent(
    token + '.' + createHmac('sha256', secret).update(token).digest('base64'),
  );
const post = (path, body, headers = {}) =>
  worker.dispatchFetch(origin + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, ...headers },
    body: JSON.stringify(body),
  });
before(async () => {
  worker = new Miniflare(convertV4MiniflareOptions(options));
  db = await worker.getD1Database('DB');
  for (const migration of ['0001_app_metadata.sql', '0002_auth.sql', '0003_user_access.sql']) {
    for (const sql of readFileSync(`migrations/${migration}`, 'utf8').split(';').filter((s) => s.trim()))
      await db.prepare(sql).run();
  }
});
after(async () => {
  await worker?.dispose();
});

test('missing credentials disable login without breaking anonymous session checks', async () => {
  const disabled = new Miniflare(
    convertV4MiniflareOptions({
      ...options,
      bindings: { APP_URL: origin, ENVIRONMENT: 'test' },
    }),
  );
  try {
    assert.deepEqual(
      await (await disabled.dispatchFetch(origin + '/api/config')).json(),
      { googleSignIn: false, passwordSignIn: false },
    );
    assert.equal(
      await (
        await disabled.dispatchFetch(origin + '/api/auth/get-session')
      ).json(),
      null,
    );
    assert.equal(
      (
        await disabled.dispatchFetch(origin + '/api/auth/sign-in/social', {
          method: 'POST',
        })
      ).status,
      503,
    );
  } finally {
    await disabled.dispose();
  }
});

test('Google authorization uses the configured callback, state, and PKCE', async () => {
  const response = await post('/api/auth/sign-in/social', {
    provider: 'google',
    callbackURL: '/',
  });
  assert.equal(response.status, 200, await response.clone().text());
  const target = new URL((await response.json()).url);
  assert.equal(target.hostname, 'accounts.google.com');
  assert.equal(
    target.searchParams.get('redirect_uri'),
    origin + '/api/auth/callback/google',
  );
  assert.equal(target.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(target.searchParams.get('state'));
  assert.ok(target.searchParams.get('code_challenge'));
  const cookies = response.headers.get('set-cookie');
  assert.match(cookies, /HttpOnly/i);
  assert.match(cookies, /SameSite=Lax/i);
  assert.doesNotMatch(cookies, /Domain=/i);
});

test('untrusted origins and callback destinations are rejected', async () => {
  const foreignOrigin = await post(
    '/api/auth/sign-in/social',
    { provider: 'google' },
    { Origin: 'https://attacker.example' },
  );
  assert.equal(foreignOrigin.status, 403);
  const foreignCallback = await post('/api/auth/sign-in/social', {
    provider: 'google',
    callbackURL: 'https://attacker.example',
  });
  assert.equal(foreignCallback.status, 403);
});

test('OAuth callback without matching state cannot create a session', async () => {
  const response = await worker.dispatchFetch(
    origin + '/api/auth/callback/google?code=fake&state=wrong',
    { redirect: 'manual' },
  );
  assert.equal(response.status, 302);
  assert.equal(
    (await db.prepare('SELECT count(*) AS count FROM session').first()).count,
    0,
  );
});

test('sessions persist in D1, reject tampering and expiry, and are revoked on sign-out', async () => {
  const now = Date.now();
  await db
    .prepare('INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind('u1', 'Test Player', 'player@example.com', 1, null, now, now)
    .run();
  await db
    .prepare('INSERT INTO session (id, expires_at, token, created_at, updated_at, ip_address, user_agent, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind('s1', now + 86400000, 'valid-token', now, now, null, null, 'u1')
    .run();
  await db
    .prepare('INSERT INTO session (id, expires_at, token, created_at, updated_at, ip_address, user_agent, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind('s2', now - 1000, 'expired-token', now, now, null, null, 'u1')
    .run();
  const getSession = (value) =>
    worker.dispatchFetch(origin + '/api/auth/get-session', {
      headers: { Cookie: value },
    });
  assert.equal(
    (await (await getSession(cookie('valid-token'))).json()).user.email,
    'player@example.com',
  );
  assert.equal(
    await (await getSession(cookie('valid-token') + 'tampered')).json(),
    null,
  );
  assert.equal(await (await getSession(cookie('expired-token'))).json(), null);
  assert.equal(
    (await post('/api/auth/sign-out', {}, { Cookie: cookie('valid-token') }))
      .status,
    200,
  );
  assert.equal(await (await getSession(cookie('valid-token'))).json(), null);
  assert.equal(
    (
      await db
        .prepare(
          "SELECT count(*) AS count FROM session WHERE token = 'valid-token'",
        )
        .first()
    ).count,
    0,
  );
});

const signUp = (username, email = `${username}@example.com`, extra = {}) =>
  post('/api/auth/sign-up/email', {
    name: username, email, username, password: 'long-test-password-123', ...extra,
  });
const signIn = (username, password = 'long-test-password-123') =>
  post('/api/auth/sign-in/username', { username, password });
const userCookie = async (response) => {
  const value = response.headers.get('set-cookie') || '';
  const match = value.match(/((?:__Secure-)?better-auth\.session_token)=([^;,]+)/);
  assert.ok(match, `expected auth cookie, got ${value}`);
  return `${match[1]}=${match[2]}`;
};
const adminPatch = async (id, body, headers = {}) => {
  const target = await db.prepare('SELECT access_version FROM user WHERE id = ?').bind(id).first();
  return worker.dispatchFetch(`${origin}/api/admin/users/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', Origin: origin, ...headers },
    body: JSON.stringify({ version: target?.access_version ?? 0, ...body }),
  });
};

test('username registration ignores injected access fields and supports login and sign-out', async () => {
  const created = await signUp('newplayer', 'newplayer@example.com', { role: 'admin', groups: ['secret'] });
  assert.equal(created.status, 200, await created.clone().text());
  const cookieHeader = await userCookie(created);
  const me = await worker.dispatchFetch(`${origin}/api/me`, { headers: { Cookie: cookieHeader } });
  assert.equal(me.status, 200);
  const { user } = await me.json();
  const credentials = await db.prepare("SELECT password FROM account WHERE user_id = ? AND provider_id = 'credential'")
    .bind(user.id).first();
  assert.equal(credentials.password, 'long-test-password-123');
  assert.equal(user.username, 'newplayer');
  assert.equal(user.role, 'player');
  assert.deepEqual(user.groups, []);
  assert.ok((await signUp('newplayer', 'duplicate@example.com')).status >= 400);
  assert.equal((await signIn('newplayer', 'incorrect-password')).status, 401);
  const login = await signIn('newplayer');
  assert.equal(login.status, 200, await login.clone().text());
  assert.equal((await post('/api/auth/sign-out', {}, { Cookie: cookieHeader })).status, 200);
  assert.equal((await worker.dispatchFetch(`${origin}/api/me`, { headers: { Cookie: cookieHeader } })).status, 401);
});

test('password login stays disabled in production even when the flag is true', async () => {
  const production = new Miniflare(convertV4MiniflareOptions({
    ...options, bindings: { ...options.bindings, ENVIRONMENT: 'prod', PASSWORD_AUTH_ENABLED: 'true' },
  }));
  try {
    assert.deepEqual(await (await production.dispatchFetch(`${origin}/api/config`)).json(), { googleSignIn: true, passwordSignIn: false });
    for (const path of ['/api/auth/sign-up/email', '/api/auth/sign-in/email', '/api/auth/sign-in/username']) {
      assert.equal((await production.dispatchFetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify({ username: 'existing', email: 'existing@example.com', name: 'Existing', password: 'existing-password' }) })).status, 403);
    }
  } finally { await production.dispose(); }
});

test('admin access validates role and groups and revokes access after demotion', async () => {
  const adminReg = await signUp('adminuser', 'ADMIN@GMAIL.COM');
  assert.equal(adminReg.status, 200, await adminReg.clone().text());
  const adminCookie = await userCookie(adminReg);
  const playerReg = await signUp('targetuser');
  assert.equal(playerReg.status, 200, await playerReg.clone().text());
  const playerCookie = await userCookie(playerReg);
  const player = await (await worker.dispatchFetch(`${origin}/api/me`, { headers: { Cookie: playerCookie } })).json();
  assert.equal((await worker.dispatchFetch(`${origin}/api/admin/users`, { headers: { Cookie: playerCookie } })).status, 403);
  const adminList = await worker.dispatchFetch(`${origin}/api/admin/users`, { headers: { Cookie: adminCookie } });
  assert.equal(adminList.status, 200);
  const listed = await adminList.json();
  assert.ok(listed.users.some((row) => row.id === player.user.id));
  assert.doesNotMatch(JSON.stringify(listed), /test-only-session-secret|long-test-password|session_token|password/);
  const playerRow = listed.users.find((row) => row.id === player.user.id);
  assert.equal(listed.users.find((row) => row.email.toLowerCase() === 'admin@gmail.com').protectedAdmin, true);
  for (const body of [{ role: 'root', groups: [] }, { role: 'leader', groups: 'x' }, { role: 'leader', groups: Array(21).fill('x') }, { role: 'leader', groups: ['x'.repeat(51)] }])
    assert.equal((await adminPatch(playerRow.id, body, { Cookie: adminCookie })).status, 400);
  assert.equal((await adminPatch(playerRow.id, { role: 'leader', groups: [' red ', 'red'] }, { Cookie: adminCookie })).status, 200);
  assert.equal((await worker.dispatchFetch(`${origin}/api/admin/users`, { headers: { Cookie: playerCookie } })).status, 403);
  assert.equal((await adminPatch(playerRow.id, { role: 'player', groups: [] }, { Cookie: playerCookie })).status, 403);
  assert.equal((await adminPatch('missing-id', { role: 'player', groups: [] }, { Cookie: adminCookie })).status, 404);
  assert.equal((await adminPatch((await (await worker.dispatchFetch(`${origin}/api/me`, { headers: { Cookie: adminCookie } })).json()).user.id, { role: 'player', groups: [] }, { Cookie: adminCookie })).status, 400);
  assert.equal((await adminPatch(playerRow.id, { role: 'player', groups: [] }, { Cookie: adminCookie, Origin: 'https://attacker.example' })).status, 403);
  assert.equal((await adminPatch(playerRow.id, { role: 'player', groups: [] }, { Cookie: adminCookie, Origin: undefined })).status, 403);
  assert.equal((await adminPatch(playerRow.id, { role: 'admin', groups: ['Family'] }, { Cookie: adminCookie })).status, 200);
  assert.equal((await worker.dispatchFetch(`${origin}/api/admin/users`, { headers: { Cookie: playerCookie } })).status, 200);
  assert.equal((await adminPatch(playerRow.id, { role: 'player', groups: [] }, { Cookie: adminCookie })).status, 200);
  assert.equal((await worker.dispatchFetch(`${origin}/api/admin/users`, { headers: { Cookie: playerCookie } })).status, 403);
});

test('anonymous profile requests return 401 and protected admin email matching ignores case', async () => {
  assert.equal((await worker.dispatchFetch(`${origin}/api/me`)).status, 401);
});

test('password registration and username login work without Google credentials', async () => {
  const passwordOnly = new Miniflare(convertV4MiniflareOptions({
    ...options, bindings: { APP_URL: origin, ENVIRONMENT: 'test', BETTER_AUTH_SECRET: secret, PASSWORD_AUTH_ENABLED: 'true' },
  }));
  try {
    const localDB = await passwordOnly.getD1Database('DB');
    for (const migration of ['0001_app_metadata.sql', '0002_auth.sql', '0003_user_access.sql'])
      for (const sql of readFileSync(`migrations/${migration}`, 'utf8').split(';').filter(s => s.trim()))
        await localDB.prepare(sql).run();
    assert.deepEqual(await (await passwordOnly.dispatchFetch(`${origin}/api/config`)).json(), { googleSignIn: false, passwordSignIn: true });
    const send = (path, body) => passwordOnly.dispatchFetch(origin + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body),
    });
    const registered = await send('/api/auth/sign-up/email', { name: 'Offline Player', email: 'offline@example.com', username: 'offline', password: 'offline-test-password' });
    assert.equal(registered.status, 200, await registered.clone().text());
    const stored = await localDB.prepare("SELECT password FROM account WHERE provider_id = 'credential'").first();
    assert.equal(stored.password, 'offline-test-password');
    const login = await send('/api/auth/sign-in/username', { username: 'offline', password: 'offline-test-password' });
    assert.equal(login.status, 200, await login.clone().text());
    assert.equal((await (await passwordOnly.dispatchFetch(`${origin}/api/me`, { headers: { Cookie: await userCookie(login) } })).json()).user.role, 'player');
  } finally { await passwordOnly.dispose(); }
});

test('stale group saves cannot undo a role demotion', async () => {
  const adminCookie = await userCookie(await signIn('adminuser'));
  const registered = await signUp('staletarget');
  const id = (await registered.json()).user.id;
  await adminPatch(id, { role: 'admin', groups: [] }, { Cookie: adminCookie });
  const stale = (await (await worker.dispatchFetch(`${origin}/api/admin/users`, { headers: { Cookie: adminCookie } })).json()).users.find(u => u.id === id);
  await adminPatch(id, { role: 'player', groups: [] }, { Cookie: adminCookie });
  const response = await adminPatch(id, { role: stale.role, groups: ['Family'], version: stale.version }, { Cookie: adminCookie });
  assert.equal(response.status, 409);
  assert.equal((await db.prepare('SELECT role FROM user WHERE id = ?').bind(id).first()).role, 'player');
});

test('profile responses forward session renewal cookies', async () => {
  const registered = await signUp('renewaluser');
  const id = (await registered.json()).user.id;
  await db.prepare('UPDATE session SET updated_at = ?, expires_at = ? WHERE user_id = ?')
    .bind(Date.now() - 3 * 86400000, Date.now() + 86400000, id).run();
  const token = (await db.prepare('SELECT token FROM session WHERE user_id = ?').bind(id).first()).token;
  const response = await worker.dispatchFetch(`${origin}/api/me`, { headers: { Cookie: cookie(token) } });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie'), /better-auth.session_token=/);
});

test('hosted test uses plaintext credentials and requires verified ownership for protected admins', async () => {
  const hostedOrigin = 'https://test.madrasmadhve-games.com';
  const hosted = new Miniflare(convertV4MiniflareOptions({
    ...options, bindings: { APP_URL: hostedOrigin, ENVIRONMENT: 'test', BETTER_AUTH_SECRET: secret, PASSWORD_AUTH_ENABLED: 'true' },
  }));
  try {
    const hostedDB = await hosted.getD1Database('DB');
    for (const migration of ['0001_app_metadata.sql', '0002_auth.sql', '0003_user_access.sql'])
      for (const sql of readFileSync(`migrations/${migration}`, 'utf8').split(';').filter(s => s.trim()))
        await hostedDB.prepare(sql).run();
    for (const email of ['ADMIN@GMAIL.COM', 'naseerfathima2426@gmail.com']) {
      const rejected = await hosted.dispatchFetch(hostedOrigin + '/api/auth/sign-up/email', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: hostedOrigin },
        body: JSON.stringify({ name: 'Claimed Admin', username: 'reservedadmin', email, password: 'test-password-long' }),
      });
      assert.equal(rejected.status, 403, await rejected.clone().text());
      assert.equal((await hostedDB.prepare('SELECT count(*) AS count FROM user WHERE LOWER(email) = ?').bind(email.toLowerCase()).first()).count, 0);
    }
    const registration = await hosted.dispatchFetch(hostedOrigin + '/api/auth/sign-up/email', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: hostedOrigin },
      body: JSON.stringify({ name: 'Claimed Admin', username: 'claimedadmin', email: 'hostedplayer@example.com', password: 'test-password-long' }),
    });
    assert.equal(registration.status, 200, await registration.clone().text());
    const credentials = await hostedDB.prepare("SELECT password FROM account WHERE provider_id = 'credential'").first();
    assert.equal(credentials.password, 'test-password-long');
    const login = (password) => hosted.dispatchFetch(hostedOrigin + '/api/auth/sign-in/username', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: hostedOrigin },
      body: JSON.stringify({ username: 'claimedadmin', password }),
    });
    assert.equal((await login('wrong-password')).status, 401);
    assert.equal((await login('test-password-long')).status, 200);
    const headers = { Cookie: await userCookie(registration) };
    const me = () => hosted.dispatchFetch(hostedOrigin + '/api/me', { headers });
    assert.equal((await (await me()).json()).user.role, 'player');
    assert.equal((await hosted.dispatchFetch(hostedOrigin + '/api/admin/users', { headers })).status, 403);
    await hostedDB.prepare("UPDATE user SET email_verified = 1, email = 'admin@gmail.com' WHERE email = 'hostedplayer@example.com'").run();
    const verified = (await (await me()).json()).user;
    assert.equal(verified.role, 'admin');
    assert.equal(verified.protectedAdmin, true);
    const directory = await hosted.dispatchFetch(hostedOrigin + '/api/admin/users', { headers });
    assert.equal(directory.status, 200);
    assert.doesNotMatch(await directory.text(), /test-password-long|password|session_token/);
  } finally { await hosted.dispose(); }
});

test('failed credential writes do not expose plaintext passwords in logs or responses', () => {
  const result = spawnSync(process.execPath, ['tests/fixtures/credential-failure.mjs'], { encoding: 'utf8', timeout: 30000 });
  const output = result.stdout + result.stderr;
  assert.equal(result.status, 0, output);
  assert.match(output, /auth_request_failed/);
  assert.doesNotMatch(output, /PRIVATE_TEST_PASSWORD_FOR_LOG_CHECK/);
});
