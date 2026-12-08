import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const command = (program, args) => execFileSync(program, args, {
  encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'],
}).trim();

export async function waitForDeployment({ environment, commit, repository, worker,
  run = command, pause = sleep, now = Date.now, timeoutMs = 30 * 60 * 1000,
  intervalMs = 10000, report = console.log }) {
  const deadline = now() + timeoutMs;
  let previous = '', errors = 0;
  while (now() < deadline) {
    try {
      const checks = JSON.parse(run('gh', ['api', `repos/${repository}/commits/${commit}/check-runs?per_page=100`]));
      const build = checks.check_runs.filter(check => check.name === `Workers Builds: ${worker}`)
        .sort((a, b) => b.id - a.id)[0];
      const state = build ? `${build.status}: ${build.conclusion || 'pending'}` : 'waiting for build';
      if (state !== previous) { report(state); previous = state; }
      if (build?.status === 'completed' && build.conclusion !== 'success') {
        throw new DeploymentFailed(`Cloudflare build ${build.conclusion}: ${build.details_url}`);
      }
      if (build?.conclusion === 'success') {
        const deployment = JSON.parse(run('npx', ['wrangler', 'deployments', 'status', '--env', environment, '--json']));
        const active = deployment.versions.filter(version => version.percentage > 0);
        const versions = active.map(version => JSON.parse(run('npx', ['wrangler', 'versions', 'view', version.version_id, '--env', environment, '--json'])));
        if (versions.length && versions.every(version => version.annotations?.['workers/tag'] === commit)) {
          return { commit, deployment: deployment.id, versions: versions.map(version => version.id), build: build.details_url };
        }
      }
      errors = 0;
    } catch (error) {
      if (error instanceof DeploymentFailed || ++errors >= 3) throw error;
      report('Status lookup failed; retrying.');
    }
    await pause(intervalMs);
  }
  throw new DeploymentFailed(`Timed out waiting for ${commit} on ${environment}.`);
}
class DeploymentFailed extends Error {}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [environment, ref] = process.argv.slice(2);
    if (!['test', 'prod'].includes(environment) || !ref) throw new Error('Usage: node scripts/wait-deployment.mjs <test|prod> <commit>');
    const commit = command('git', ['rev-parse', '--verify', `${ref}^{commit}`]);
    const repository = command('gh', ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']);
    const config = JSON.parse(readFileSync(new URL('../wrangler.json', import.meta.url), 'utf8'));
    const result = await waitForDeployment({ environment, commit, repository, worker: config.env[environment].name });
    console.log(JSON.stringify({ status: 'deployed', ...result }));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Deployment wait failed.');
    process.exitCode = 1;
  }
}
