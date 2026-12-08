import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waitForDeployment } from '../scripts/wait-deployment.mjs';

const base = { environment: 'test', commit: 'wanted', repository: 'owner/repo', worker: 'test-worker', report() {} };
const build = (conclusion) => JSON.stringify({ check_runs: [{ id: 1, name: 'Workers Builds: test-worker', status: conclusion ? 'completed' : 'in_progress', conclusion, details_url: 'https://build.example/1' }] });
test('waiter waits for both build success and the matching active commit', async () => {
  let cycle = 0;
  const result = await waitForDeployment({ ...base, pause: async () => { cycle++; }, run(program, args) {
    if (program === 'gh') return build(cycle ? 'success' : null);
    if (args.includes('status')) return JSON.stringify({ id: 'deployment', versions: [{ version_id: 'v1', percentage: 100 }] });
    return JSON.stringify({ id: 'v1', annotations: { 'workers/tag': cycle > 1 ? 'wanted' : 'old' } });
  } });
  assert.equal(cycle, 2);
  assert.deepEqual(result.versions, ['v1']);
  assert.equal(result.commit, 'wanted');
});
test('waiter exits on a failed Cloudflare build', async () => {
  await assert.rejects(waitForDeployment({ ...base, run: () => build('failure') }), /Cloudflare build failure/);
});
test('waiter times out if the expected commit never becomes active', async () => {
  let time = 0;
  await assert.rejects(waitForDeployment({ ...base, now: () => time, timeoutMs: 20, pause: async () => { time += 10; }, run: () => build(null) }), /Timed out/);
});
test('waiter fails after repeated status lookup errors', async () => {
  let tries = 0;
  await assert.rejects(waitForDeployment({ ...base, pause: async () => {}, run() { tries++; throw new Error('Access denied'); } }), /Access denied/);
  assert.equal(tries, 3);
});
