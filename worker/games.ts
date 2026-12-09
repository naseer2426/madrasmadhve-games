import { adminEmails, localTest, type AuthEnv } from './auth';

interface Team { name: string; dialogues: string[] }
interface Configuration { teamCount: number; teams: Team[] }
interface Participant { id: string; groups: string }
interface Run {
  id: string; startedAt: string; teams: Team[]; reusedDialogueCount: number;
  assignments: { userId: string; teamIndex: number; dialogue: string }[];
}
interface State { version: number; config: string; run: string | null }

function readConfiguration(source: string): Configuration {
  const stored = JSON.parse(source) as { teamCount: number; teams: (Team & { dialogue?: string })[] };
  // An old Worker can still save a single dialogue while a deployment is switching versions.
  return { teamCount: stored.teamCount, teams: stored.teams.map(team => ({
    name: team.name, dialogues: Array.isArray(team.dialogues) ? team.dialogues : [team.dialogue ?? ''],
  })) };
}

function shuffle<T>(items: T[]) {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const limit = Math.floor(0x100000000 / (i + 1)) * (i + 1);
    let value: number;
    do { value = crypto.getRandomValues(new Uint32Array(1))[0]; } while (value >= limit);
    const j = value % (i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

// Keep allocation independent of transport and persistence so group rules can replace this policy.
export function allocateTeams(participants: Participant[], teams: Team[]) {
  const choices = shuffle(teams.flatMap((team, teamIndex) =>
    team.dialogues.filter(line => line.trim()).map(dialogue => ({ teamIndex, dialogue }))));
  const sizes = teams.map(() => 0);
  const uses = new Map<string, number>();
  return shuffle(participants).map(person => {
    // Use every distinct dialogue before reuse. Among equally used dialogues,
    // prefer the smallest team; the shuffled order breaks remaining ties.
    const choice = choices.reduce((best, next) => {
      const bestUses = uses.get(best.dialogue) ?? 0;
      const nextUses = uses.get(next.dialogue) ?? 0;
      return nextUses < bestUses || (nextUses === bestUses && sizes[next.teamIndex] < sizes[best.teamIndex]) ? next : best;
    });
    sizes[choice.teamIndex]++;
    uses.set(choice.dialogue, (uses.get(choice.dialogue) ?? 0) + 1);
    return { userId: person.id, ...choice };
  });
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
    if (identity.role !== 'player') return json({ run: null });
    const assignment = run?.assignments.find(item => item.userId === identity.id);
    return json({ run: run && assignment ? { id: run.id, startedAt: run.startedAt, dialogue: assignment.dialogue } : null });
  }
  if (identity.role !== 'admin') return json({ message: 'Admin access required.' }, 403);
  const { results: participants } = await env.DB.prepare(`SELECT id, groups FROM user WHERE role = 'player'
    AND NOT (LOWER(email) IN (?, ?) AND (email_verified = 1 OR ?)) ORDER BY id`)
    .bind(...adminEmails, localTest(env) ? 1 : 0).all<Participant>();
  const snapshot = (version: number, config: Configuration, active: Run | null) => ({
    version, config, participantCount: participants.length, run: active ? { id: active.id, startedAt: active.startedAt, participantCount: active.assignments.length, reusedDialogueCount: active.reusedDialogueCount ?? (active.assignments.length - new Set(active.assignments.map(item => item.dialogue)).size) } : null,
  });
  const config = readConfiguration(state.config);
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
        !Array.isArray(team.dialogues) || team.dialogues.length > 100 ||
        team.dialogues.some((line: unknown) => typeof line !== 'string' || line.trim().length > 2000)))
      return json({ message: 'Choose 1 to 50 teams. Each team can have up to 100 dialogues of 2,000 characters each. Names can have up to 100 characters.' }, 400);
    nextConfig = { teamCount: teamCount as number, teams: teams.map(team => ({ name: team.name.trim(), dialogues: team.dialogues.map((line: string) => line.trim()) })) };
  } else if (action === 'start') {
    if (run) return json({ message: 'Team hunt is already running. End it before starting again.' }, 409);
    if (config.teams.some(team => !team.name || !team.dialogues.some(line => line.trim())) ||
      new Set(config.teams.map(team => team.name.toLowerCase())).size !== config.teamCount)
      return json({ message: 'Add a different movie or show name and at least one dialogue for every team before starting.' }, 400);
    if (!participants.length) return json({ message: 'At least one player must register before starting.' }, 409);
    if (participants.length < config.teamCount) return json({ message: 'There must be at least one participant per team. Reduce the number of teams or wait for more participants.' }, 400);
    const assignments = allocateTeams(participants, config.teams);
    nextRun = { id: crypto.randomUUID(), startedAt: new Date().toISOString(), teams: config.teams,
      assignments, reusedDialogueCount: assignments.length - new Set(assignments.map(item => item.dialogue)).size };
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
