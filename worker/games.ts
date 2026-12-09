import type { AuthEnv } from './auth';

interface Team { name: string; dialogue: string }
interface Configuration { teamCount: number; teams: Team[] }
interface Participant { id: string; groups: string }
interface Run {
  id: string; startedAt: string; teams: Team[];
  assignments: { userId: string; teamIndex: number; dialogue: string }[];
}
interface State { version: number; config: string; run: string | null }

// Keep allocation independent of transport and persistence so group rules can replace this policy.
export function allocateTeams(participants: Participant[], teams: Team[]) {
  const shuffled = [...participants];
  for (let i = shuffled.length - 1; i > 0; i--) {
    // Rejection sampling avoids modulo bias.
    const limit = Math.floor(0x100000000 / (i + 1)) * (i + 1);
    let value: number;
    do { value = crypto.getRandomValues(new Uint32Array(1))[0]; } while (value >= limit);
    const j = value % (i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.map((person, index) => ({ userId: person.id, teamIndex: index % teams.length, dialogue: teams[index % teams.length].dialogue }));
}

export async function gameApi(request: Request, env: AuthEnv, identity: { id: string; role: string },
  json: (body: unknown, status?: number) => Response, authorized: string, actor: (string | number)[]) {
  const path = new URL(request.url).pathname;
  const state = await env.DB.prepare('SELECT version, config, run FROM game_state WHERE id = 1').first<State>();
  if (!state) return json({ message: 'Game configuration is unavailable.' }, 503);
  const run = state.run ? JSON.parse(state.run) as Run : null;
  if (path === '/api/game') {
    if (request.method !== 'GET') return json({ message: 'Method not allowed.' }, 405);
    if (identity.role === 'admin') return json({ message: 'Open Game to control Team hunt.' }, 403);
    const assignment = run?.assignments.find(item => item.userId === identity.id);
    return json({ run: run && assignment ? { id: run.id, startedAt: run.startedAt, dialogue: assignment.dialogue } : null });
  }
  if (identity.role !== 'admin') return json({ message: 'Admin access required.' }, 403);
  const snapshot = (version: number, config: Configuration, active: Run | null) => ({
    version, config, run: active ? { id: active.id, startedAt: active.startedAt, participantCount: active.assignments.length } : null,
  });
  const config = JSON.parse(state.config) as Configuration;
  if (path === '/api/admin/game' && request.method === 'GET') return json(snapshot(state.version, config, run));
  const action = path === '/api/admin/game/config' ? 'config' : path === '/api/admin/game/start' ? 'start'
    : path === '/api/admin/game/end' ? 'end' : null;
  if (!action) return json({ message: 'Not found.' }, 404);
  if (request.method !== (action === 'config' ? 'PUT' : 'POST')) return json({ message: 'Method not allowed.' }, 405);
  if (request.headers.get('Origin') !== new URL(env.APP_URL).origin) return json({ message: 'Invalid origin.' }, 403);
  let body: Record<string, unknown>;
  try {
    body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
  } catch { return json({ message: 'Invalid JSON.' }, 400); }
  if (!Number.isSafeInteger(body.version) || body.version !== state.version)
    return json({ message: 'Game settings changed. Reload before trying again.' }, 409);
  let nextConfig = config;
  let nextRun = run;
  if (action === 'config') {
    const { teamCount, teams } = body;
    if (!Number.isInteger(teamCount) || (teamCount as number) < 1 || (teamCount as number) > 50 ||
      !Array.isArray(teams) || teams.length !== teamCount || teams.some(team => !team ||
        typeof team.name !== 'string' || team.name.trim().length > 100 ||
        typeof team.dialogue !== 'string' || team.dialogue.trim().length > 2000))
      return json({ message: 'Choose 1 to 50 teams. Names can have up to 100 characters and dialogues up to 2,000.' }, 400);
    nextConfig = { teamCount: teamCount as number, teams: teams.map(team => ({ name: team.name.trim(), dialogue: team.dialogue.trim() })) };
  } else if (action === 'start') {
    if (run) return json({ message: 'Team hunt is already running. End it before starting again.' }, 409);
    if (config.teams.some(team => !team.name || !team.dialogue) ||
      new Set(config.teams.map(team => team.name.toLowerCase())).size !== config.teamCount)
      return json({ message: 'Add a different movie or show name and a dialogue for every team before starting.' }, 400);
    const { results } = await env.DB.prepare(`SELECT id, groups FROM user WHERE role IN ('player', 'leader')
      AND NOT (LOWER(email) IN (?, ?) AND (email_verified = 1 OR ?)) ORDER BY id`)
      .bind(...actor.slice(3)).all<Participant>();
    if (!results.length) return json({ message: 'At least one player or leader must sign in before starting.' }, 409);
    if (results.length < config.teamCount) return json({ message: 'There must be at least one participant per team. Reduce the number of teams or wait for more participants.' }, 400);
    nextRun = { id: crypto.randomUUID(), startedAt: new Date().toISOString(), teams: config.teams, assignments: allocateTeams(results, config.teams) };
  } else {
    if (!run) return json({ message: 'Team hunt is not running.' }, 409);
    nextRun = null;
  }
  // A single compare-and-swap commits the complete run, including every assignment.
  const result = await env.DB.prepare(`UPDATE game_state SET config = ?, run = ?, version = version + 1
    WHERE id = 1 AND version = ? AND ${authorized}`)
    .bind(JSON.stringify(nextConfig), nextRun ? JSON.stringify(nextRun) : null, state.version, ...actor).run();
  if (!result.meta.changes) {
    const access = await env.DB.prepare(`SELECT ${authorized} AS allowed`).bind(...actor).first<{ allowed: number }>();
    return access?.allowed ? json({ message: 'Game settings changed. Reload before trying again.' }, 409)
      : json({ message: 'Admin access required.' }, 403);
  }
  return json(snapshot(state.version + 1, nextConfig, nextRun));
}
