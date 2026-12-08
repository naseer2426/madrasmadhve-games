import { execFileSync } from 'node:child_process';

const environment = process.argv[2];
if (!['test', 'prod'].includes(environment)) throw new Error('Specify test or prod.');
const expectedBranch = environment === 'prod' ? 'main' : 'test';
const buildBranch = process.env.WORKERS_CI_BRANCH;
if (buildBranch && buildBranch !== expectedBranch) {
  throw new Error(`Refusing to deploy ${buildBranch} to ${environment}; expected ${expectedBranch}.`);
}
function npm(...args) { execFileSync('npm', args, { stdio: 'inherit' }); }
npm('run', 'check');
npm('run', 'build');
npm('exec', '--', 'wrangler', 'd1', 'migrations', 'apply', 'DB', '--remote', '--env', environment);
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
npm('exec', '--', 'wrangler', 'deploy', '--env', environment, '--tag', commit);
