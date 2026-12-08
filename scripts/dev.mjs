import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { parseEnv } from 'node:util';

// Wrangler's env-specific file takes precedence over .dev.vars.
const path = existsSync('.dev.vars.test') ? '.dev.vars.test' : '.dev.vars';
let vars = existsSync(path) ? readFileSync(path, 'utf8') : '';
if (!parseEnv(vars).BETTER_AUTH_SECRET) {
  vars = vars.replace(/^\s*BETTER_AUTH_SECRET\s*=.*\n?/gm, '');
  vars += `\nBETTER_AUTH_SECRET=${randomBytes(32).toString('hex')}\n`;
  writeFileSync(path, vars, { mode: 0o600 });
}
const result = spawnSync('npx', ['wrangler', 'dev', '--env', 'test', '--port', '8787', '--infer-origin-from-routes=false', '--var', 'APP_URL:http://localhost:8787', '--var', 'PASSWORD_AUTH_ENABLED:true'], { stdio: 'inherit' });
process.exit(result.status ?? 1);
