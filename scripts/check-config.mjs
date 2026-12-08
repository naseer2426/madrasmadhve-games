import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('../wrangler.json', import.meta.url), 'utf8'));
const ids = new Set();
for (const environment of ['test', 'prod']) {
  const value = config.env[environment];
  assert.equal(value.name, `madrasmadhve-games-${environment}`);
  assert.equal(value.vars.ENVIRONMENT, environment);
  assert.equal(value.routes[0].pattern, new URL(value.vars.APP_URL).hostname);
  assert.equal(value.d1_databases.length, 1);
  const database = value.d1_databases[0];
  assert.equal(database.binding, 'DB');
  assert.equal(database.database_name, value.name);
  assert.match(database.database_id, /^[a-f0-9-]{36}$/);
  assert(!ids.has(database.database_id), 'Environments must use distinct databases');
  ids.add(database.database_id);
}
assert.equal(config.env.prod.vars.APP_URL, 'https://madrasmadhve-games.com');
assert.equal(config.env.test.vars.APP_URL, 'https://test.madrasmadhve-games.com');
assert.equal(config.env.test.vars.PASSWORD_AUTH_ENABLED, 'true');
assert.notEqual(config.env.prod.vars.PASSWORD_AUTH_ENABLED, 'true');
assert.deepEqual(config.assets.run_worker_first, ['/api/*']);
console.log('Environment configuration is valid; test and production databases are separate.');
