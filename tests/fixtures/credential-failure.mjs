import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const origin = 'http://localhost:8787';
const worker = new Miniflare(convertV4MiniflareOptions({
  modules: true, scriptPath: '.wrangler/test/index.js', compatibilityDate: '2026-12-01',
  compatibilityFlags: ['nodejs_compat'], d1Databases: ['DB'],
  bindings: { APP_URL: origin, ENVIRONMENT: 'test', PASSWORD_AUTH_ENABLED: 'true',
    BETTER_AUTH_SECRET: 'test-only-secret-with-at-least-32-characters' },
}));
try {
  const db = await worker.getD1Database('DB');
  for (const migration of ['0001_app_metadata.sql', '0002_auth.sql', '0003_user_access.sql'])
    for (const sql of readFileSync(`migrations/${migration}`, 'utf8').split(';').filter(s => s.trim()))
      await db.prepare(sql).run();
  await db.prepare("CREATE TRIGGER fail_credential_insert BEFORE INSERT ON account BEGIN SELECT RAISE(FAIL, 'credential insert failed'); END").run();
  const response = await worker.dispatchFetch(origin + '/api/auth/sign-up/email', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ name: 'Failure Test', username: 'failuretest', email: 'failure@example.com', password: 'PRIVATE_TEST_PASSWORD_FOR_LOG_CHECK' }),
  });
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /PRIVATE_TEST_PASSWORD_FOR_LOG_CHECK/);
} finally { await worker.dispose(); }
