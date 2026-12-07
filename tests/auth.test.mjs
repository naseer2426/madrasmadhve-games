import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  for (const sql of readFileSync('migrations/0002_auth.sql', 'utf8')
    .split(';')
    .filter((s) => s.trim()))
    await db.prepare(sql).run();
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
      { googleSignIn: false },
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
    .prepare('INSERT INTO user VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind('u1', 'Test Player', 'player@example.com', 1, null, now, now)
    .run();
  await db
    .prepare('INSERT INTO session VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind('s1', now + 86400000, 'valid-token', now, now, null, null, 'u1')
    .run();
  await db
    .prepare('INSERT INTO session VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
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
