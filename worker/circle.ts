import { adminEmails, localTest, type AuthEnv } from './auth';

export interface CircleTeam { id: string; name: string; balance: number; leaderId: string | null; members: string[] }
export interface CircleRound { id: string; multiplier: number; phase: 'send' | 'return' | 'complete'; circles: string[][]; sends: Record<string, number>; returns: Record<string, number> }
export interface CircleState { multipliers: number[]; teams: CircleTeam[]; rounds: CircleRound[]; previousRounds?: CircleRound[]; adjustments: { teamId: string; amount: number; reason: string; actor: string; at: string }[] }
const has = (values: Record<string, number>, id: string) => Object.hasOwn(values, id);
function ensure(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
function balance(value: number) { ensure(Number.isSafeInteger(value), 'The resulting balance is too large.'); return value; }
function makeCircles(ids: string[]) {
  const shuffled = [...ids];
  for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
  const circles: string[][] = [];
  while (shuffled.length > 3 && Math.random() < 0.5) circles.push(shuffled.splice(0, shuffled.length === 5 ? 3 : 2));
  circles.push(shuffled);
  return circles;
}
function neighbor(round: CircleRound, id: string, offset: number) {
  const circle = round.circles.find(items => items.includes(id))!;
  return circle[(circle.indexOf(id) + offset + circle.length) % circle.length];
}
function decide(state: CircleState, team: CircleTeam, round: CircleRound, amount: unknown, phase: unknown) {
  ensure(round.phase !== 'complete' && phase === round.phase, 'The phase changed. Reload before deciding.');
  ensure(Number.isSafeInteger(amount) && (amount as number) >= 0 && (amount as number) <= Math.max(0, team.balance), 'Choose whole points within your available balance.');
  if (round.phase === 'send') balance((amount as number) * round.multiplier);
  const values = round.phase === 'send' ? round.sends : round.returns;
  ensure(!has(values, team.id), 'Your team already decided in this phase.');
  values[team.id] = amount as number;
  team.balance = balance(team.balance - (amount as number));
  if (state.teams.every(item => has(values, item.id))) {
    for (const sender of state.teams) {
      const recipient = state.teams.find(item => item.id === neighbor(round, sender.id, round.phase === 'send' ? 1 : -1))!;
      recipient.balance = balance(recipient.balance + balance(values[sender.id] * (round.phase === 'send' ? round.multiplier : 1)));
    }
    round.phase = round.phase === 'send' ? 'return' : 'complete';
  }
}
export async function circleApi(request: Request, env: AuthEnv, identity: { id: string; role: string }, json: (body: unknown, status?: number) => Response, authorized: string, actor: (string | number)[]) {
  const admin = identity.role === 'admin';
  const path = new URL(request.url).pathname;
  if (path.startsWith('/api/admin/') && !admin) return json({ message: 'Admin access required.' }, 403);
  const stored = await env.DB.prepare('SELECT version, data FROM circle_state WHERE id = 1').first<{ version: number; data: string }>();
  if (!stored) return json({ message: 'Circle game is unavailable.' }, 503);
  const state = JSON.parse(stored.data) as CircleState;
  const { results: leaders } = admin ? await env.DB.prepare(`SELECT id, name FROM user WHERE role = 'leader'
    AND NOT (LOWER(email) IN (?, ?) AND (email_verified = 1 OR ?)) ORDER BY name`).bind(...adminEmails, localTest(env) ? 1 : 0).all<{ id: string; name: string }>() : { results: [] };
  const snapshot = (version: number) => {
    if (admin) return { version, ...state, leaders };
    const team = state.teams.find(item => identity.role === 'leader' ? item.leaderId === identity.id : item.members.includes(identity.id));
    const round = state.rounds.at(-1);
    if (!team) return { version, team: null, round: null };
    return { version, team: { id: team.id, name: team.name, balance: team.balance }, canDecide: identity.role === 'leader', round: round ? {
      id: round.id, number: state.rounds.length, multiplier: round.multiplier, phase: round.phase,
      sent: round.sends[team.id] ?? null, returned: round.returns[team.id] ?? null,
      received: round.phase === 'send' ? null : round.sends[neighbor(round, team.id, -1)] * round.multiplier,
      senderName: round.phase === 'send' ? null : state.teams.find(item => item.id === neighbor(round, team.id, -1))!.name,
      receivedBack: round.phase === 'complete' ? round.returns[neighbor(round, team.id, 1)] : null,
    } : null };
  };
  if (request.method === 'GET' && ['/api/game/circle', '/api/admin/circle'].includes(path)) return json(snapshot(stored.version));
  if (request.method !== 'POST') return json({ message: 'Method not allowed.' }, 405);
  if (request.headers.get('Origin') !== new URL(env.APP_URL).origin) return json({ message: 'Invalid origin.' }, 403);
  let body: Record<string, unknown>;
  try { body = await request.json(); if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error(); }
  catch { return json({ message: 'Invalid JSON.' }, 400); }
  if (body.version !== stored.version) return json({ message: 'The game changed. Reload and try again.' }, 409);
  try {
    const round = state.rounds.at(-1);
    if (path === '/api/game/circle/decide') {
      ensure(identity.role === 'leader', 'Only leaders can decide.');
      const team = state.teams.find(item => item.leaderId === identity.id);
      ensure(team && round && body.roundId === round.id, 'You have no active round.');
      decide(state, team, round, body.amount, body.phase);
    } else {
      if (!admin) return json({ message: 'Admin access required.' }, 403);
      if (path === '/api/admin/circle/import') {
        ensure(!state.teams.length, 'Teams have already been imported.');
        const hunt = await env.DB.prepare('SELECT run FROM game_state WHERE id = 1').first<{ run: string | null }>();
        const run = hunt?.run ? JSON.parse(hunt.run) : null;
        ensure(run && run.teams.length >= 2 && run.teams.every((_: unknown, i: number) => run.completions?.some((entry: { teamIndex: number }) => entry.teamIndex === i)), 'Finish Team hunt with at least two teams before importing.');
        state.teams = run.teams.map((team: { name: string }, i: number) => {
          const rank = run.completions.find((entry: { teamIndex: number }) => entry.teamIndex === i).rank;
          const penalties = (run.penalties ?? []).filter((entry: { teamIndex: number }) => entry.teamIndex === i).reduce((sum: number, entry: { points: number }) => sum + entry.points, 0);
          return { id: crypto.randomUUID(), name: team.name, balance: (run.allottedPoints?.[rank - 1] ?? 0) - penalties, leaderId: null,
            members: run.assignments.filter((entry: { teamIndex: number }) => entry.teamIndex === i).map((entry: { userId: string }) => entry.userId) };
        });
      } else if (path === '/api/admin/circle/config') {
        ensure(!round || round.phase === 'complete', 'Finish the active round before changing settings.');
        ensure(Array.isArray(body.multipliers) && body.multipliers.length === 3 && body.multipliers.every(value => Number.isSafeInteger(value) && value >= 1 && value <= 1000), 'Set three whole multipliers from 1 to 1,000.');
        state.multipliers = body.multipliers as number[];
      } else if (path === '/api/admin/circle/leader') {
        const team = state.teams.find(item => item.id === body.teamId);
        ensure(team, 'Choose a team.');
        ensure(body.leaderId === null || leaders.some(item => item.id === body.leaderId), 'Choose a current leader.');
        ensure(body.leaderId === null || !state.teams.some(item => item.id !== team.id && item.leaderId === body.leaderId), 'That leader already has a team.');
        team.leaderId = body.leaderId as string | null;
      } else if (path === '/api/admin/circle/adjust') {
        const team = state.teams.find(item => item.id === body.teamId);
        ensure(team, 'Choose a team.');
        ensure(Number.isSafeInteger(body.amount) && body.amount !== 0, 'Enter a nonzero whole number. Use a negative number to subtract.');
        ensure(typeof body.reason === 'string' && body.reason.trim().length > 0 && body.reason.trim().length <= 200, 'Enter a reason of up to 200 characters.');
        team.balance = balance(team.balance + (body.amount as number));
        state.adjustments.push({ teamId: team.id, amount: body.amount as number, reason: body.reason.trim(), actor: identity.id, at: new Date().toISOString() });
      } else if (path === '/api/admin/circle/reset') {
        ensure(round?.phase === 'complete', 'Finish the active round before resetting.');
        (state.previousRounds ??= []).push(...state.rounds);
        state.rounds = [];
      } else if (path === '/api/admin/circle/start') {
        ensure(state.teams.length >= 2, 'Import teams first.');
        ensure(!round || round.phase === 'complete', 'Finish the active round first.');
        ensure(state.rounds.length < 3, 'All three rounds are complete.');
        ensure(state.teams.every(team => leaders.some(leader => leader.id === team.leaderId)), 'Assign a current leader to every team.');
        state.rounds.push({ id: crypto.randomUUID(), multiplier: state.multipliers[state.rounds.length], phase: 'send', circles: makeCircles(state.teams.map(team => team.id)), sends: {}, returns: {} });
      } else return json({ message: 'Not found.' }, 404);
    }
  } catch (error) { return json({ message: error instanceof Error ? error.message : 'Could not update the game.' }, 400); }
  const guard = admin ? authorized : `EXISTS (SELECT 1 FROM user actor JOIN session s ON s.user_id = actor.id WHERE actor.id = ? AND s.id = ? AND s.expires_at > ? AND actor.role = 'leader')`;
  const result = await env.DB.prepare(`UPDATE circle_state SET data = ?, version = version + 1 WHERE id = 1 AND version = ? AND ${guard}`)
    .bind(JSON.stringify(state), stored.version, ...(admin ? actor : actor.slice(0, 3))).run();
  if (!result.meta.changes) return json({ message: 'The game or your access changed. Reload and try again.' }, 409);
  return json(snapshot(stored.version + 1));
}
