import { adminEmails, localTest, type AuthEnv } from './auth';

interface Team { name: string; dialogues: string[] }
interface Configuration { teamCount: number; teams: Team[]; allottedPoints: number[]; wrongLinkPenalty: number }
interface Participant { id: string; groups: string }
interface Run {
  id: string; startedAt: string; teams: Team[]; reusedDialogueCount: number;
  assignments: { userId: string; teamIndex: number; dialogue: string; token?: string; cluster?: string }[];
  allottedPoints?: number[]; wrongLinkPenalty?: number;
  penalties?: { scanner: string; target: string; teamIndex: number; points: number; at: string }[];
  completions?: { teamIndex: number; rank: number; at: string }[];
}
interface State { version: number; config: string; run: string | null }

function readConfiguration(source: string): Configuration {
  const stored = JSON.parse(source) as { allottedPoints?: number[]; wrongLinkPenalty?: number; teamCount: number; teams: (Team & { dialogue?: string })[] };
  // An old Worker can still save a single dialogue while a deployment is switching versions.
  return { allottedPoints: stored.allottedPoints ?? Array(stored.teamCount).fill(0), wrongLinkPenalty: stored.wrongLinkPenalty ?? 0, teamCount: stored.teamCount, teams: stored.teams.map(team => ({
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
    // Give every team a player, then prefer the least-used dialogue.
    // Team size and shuffled order break ties.
    const candidates = sizes.some(size => size === 0) ? choices.filter(choice => sizes[choice.teamIndex] === 0) : choices;
    const choice = candidates.reduce((best, next) => {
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
  if (path === '/api/game' || path === '/api/game/link') {
    if (identity.role === 'admin') return json({ message: 'Open Game to control Team hunt.' }, 403);
    if (request.method !== (path === '/api/game' ? 'GET' : 'POST')) return json({ message: 'Method not allowed.' }, 405);
    const assignment = run?.assignments.find(item => item.userId === identity.id);
    if (identity.role !== 'player' || !run || !assignment) return path === '/api/game'
      ? json({ version: state.version, run: null }) : json({ message: 'You are not playing in this run.' }, 403);
    if (path === '/api/game') return json(await playerSnapshot(env, state.version, run, identity.id));
    if (request.headers.get('Origin') !== new URL(env.APP_URL).origin) return json({ message: 'Invalid origin.' }, 403);
    let body: { runId?: string; token?: string };
    try { body = await request.json(); if (!body || typeof body !== 'object') throw new Error(); }
    catch { return json({ message: 'Invalid QR code.' }, 400); }
    if (body.runId !== run.id) return json({ message: 'This QR code is from another run. Open the current Link tab.' }, 400);
    const target = typeof body.token === 'string' && run.assignments.find(item => item.token === body.token);
    if (!target) return json({ message: 'This is not a current Team hunt QR code.' }, 400);
    if (target.userId === identity.id) return json({ message: 'Scan another player’s QR code.' }, 400);
    const wrong = assignment.teamIndex !== target.teamIndex;
    const duplicate = wrong ? run.penalties?.some(item => [item.scanner, item.target].includes(identity.id) && [item.scanner, item.target].includes(target.userId))
      : (assignment.cluster ?? assignment.userId) === (target.cluster ?? target.userId);
    if (duplicate) return json({ ...await playerSnapshot(env, state.version, run, identity.id), message: wrong ? 'This wrong link was already recorded.' : 'You are already linked.' });
    if (run.completions?.some(item => item.teamIndex === assignment.teamIndex))
      return json({ message: 'Your team has finished Team hunt.' }, 409);
    if (wrong) {
      if (run.completions?.some(item => item.teamIndex === target.teamIndex)) return json({ message: 'That player’s team has already finished.' }, 409);
      (run.penalties ??= []).push({ scanner: identity.id, target: target.userId, teamIndex: assignment.teamIndex,
        points: run.wrongLinkPenalty ?? 0, at: new Date().toISOString() });
      run.penalties.push({ scanner: target.userId, target: identity.id, teamIndex: target.teamIndex, points: run.wrongLinkPenalty ?? 0, at: new Date().toISOString() });
    } else {
      const sourceCluster = assignment.cluster ?? assignment.userId;
      const targetCluster = target.cluster ?? target.userId;
      for (const member of run.assignments) if ([sourceCluster, targetCluster].includes(member.cluster ?? member.userId)) member.cluster = sourceCluster;
      const team = run.assignments.filter(item => item.teamIndex === assignment.teamIndex);
      if (team.every(item => (item.cluster ?? item.userId) === sourceCluster)) {
        const completions = run.completions ??= [];
        completions.push({ teamIndex: assignment.teamIndex, rank: completions.length + 1, at: new Date().toISOString() });
      }
    }
    // Recheck the player's live session and role in the same write as the merge.
    const result = await env.DB.prepare(`UPDATE game_state SET run = ?, version = version + 1
      WHERE id = 1 AND version = ? AND EXISTS (SELECT 1 FROM user u JOIN session s ON s.user_id = u.id
      WHERE u.id = ? AND u.role = 'player' AND s.id = ? AND s.expires_at > ?)`)
      .bind(JSON.stringify(run), state.version, identity.id, actor[1], Date.now()).run();
    if (!result.meta.changes) return json({ message: 'The game changed. Try scanning again.' }, 409);
    return json({ ...await playerSnapshot(env, state.version + 1, run, identity.id),
      message: wrong ? `Wrong team. Both teams lost ${run.wrongLinkPenalty ?? 0} points.` : 'Teams linked. Both groups are now connected.' });
  }
  if (identity.role !== 'admin') return json({ message: 'Admin access required.' }, 403);
  const { results: participants } = await env.DB.prepare(`SELECT id, groups FROM user WHERE role = 'player'
    AND NOT (LOWER(email) IN (?, ?) AND (email_verified = 1 OR ?)) ORDER BY id`)
    .bind(...adminEmails, localTest(env) ? 1 : 0).all<Participant>();
  const snapshot = (version: number, config: Configuration, active: Run | null) => ({
    version, config, participantCount: participants.length, run: active ? { id: active.id, startedAt: active.startedAt, participantCount: active.assignments.length, standings: standings(active), reusedDialogueCount: active.reusedDialogueCount ?? (active.assignments.length - new Set(active.assignments.map(item => item.dialogue)).size) } : null,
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
    const allottedPoints = body.allottedPoints === undefined ? Array(Number.isInteger(teamCount) && (teamCount as number) > 0 && (teamCount as number) <= 50 ? teamCount as number : 0).fill(0) : body.allottedPoints;
    const wrongLinkPenalty = body.wrongLinkPenalty === undefined ? 0 : body.wrongLinkPenalty;
    const validPoints = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 1000000;
    if (!Array.isArray(allottedPoints) || allottedPoints.length !== teamCount || !allottedPoints.every(validPoints) || !validPoints(wrongLinkPenalty))
      return json({ message: 'Set points for every finishing place and a wrong-link penalty using whole numbers from 0 to 1,000,000.' }, 400);
    if (!Number.isInteger(teamCount) || (teamCount as number) < 1 || (teamCount as number) > 50 ||
      !Array.isArray(teams) || teams.length !== teamCount || teams.some(team => !team ||
        typeof team.name !== 'string' || team.name.trim().length > 100 ||
        !Array.isArray(team.dialogues) || team.dialogues.length > 100 ||
        team.dialogues.some((line: unknown) => typeof line !== 'string' || line.trim().length > 2000)))
      return json({ message: 'Choose 1 to 50 teams. Each team can have up to 100 dialogues of 2,000 characters each. Names can have up to 100 characters.' }, 400);
    nextConfig = { allottedPoints, wrongLinkPenalty: wrongLinkPenalty as number, teamCount: teamCount as number, teams: teams.map(team => ({ name: team.name.trim(), dialogues: team.dialogues.map((line: string) => line.trim()) })) };
  } else if (action === 'start') {
    if (run) return json({ message: 'Team hunt is already running. End it before starting again.' }, 409);
    if (config.teams.some(team => !team.name || !team.dialogues.some(line => line.trim())) ||
      new Set(config.teams.map(team => team.name.toLowerCase())).size !== config.teamCount)
      return json({ message: 'Add a different movie or show name and at least one dialogue for every team before starting.' }, 400);
    if (!participants.length) return json({ message: 'At least one player must register before starting.' }, 409);
    if (participants.length < config.teamCount) return json({ message: 'There must be at least one participant per team. Reduce the number of teams or wait for more participants.' }, 400);
    const assignments = allocateTeams(participants, config.teams).map(item => ({ ...item, token: crypto.randomUUID(), cluster: item.userId }));
    nextRun = { id: crypto.randomUUID(), startedAt: new Date().toISOString(), teams: config.teams,
      assignments, allottedPoints: config.allottedPoints, wrongLinkPenalty: config.wrongLinkPenalty, penalties: [],
      completions: assignments.filter(item => assignments.filter(other => other.teamIndex === item.teamIndex).length === 1)
        .map(item => ({ teamIndex: item.teamIndex, rank: 1, at: new Date().toISOString() })), reusedDialogueCount: assignments.length - new Set(assignments.map(item => item.dialogue)).size };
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

async function playerSnapshot(env: AuthEnv, version: number, run: Run, userId: string) {
  const self = run.assignments.find(item => item.userId === userId)!;
  const cluster = self.cluster ?? self.userId;
  const members = run.assignments.filter(item => (item.cluster ?? item.userId) === cluster);
  const { results: users } = await env.DB.prepare('SELECT id, name FROM user').all<{ id: string; name: string }>();
  const name = (id: string) => users.find(user => user.id === id)?.name ?? 'Former player';
  const penalties = (run.penalties ?? []).filter(item => item.teamIndex === self.teamIndex);
  const completion = run.completions?.find(item => item.teamIndex === self.teamIndex);
  const awardedPoints = completion ? run.allottedPoints?.[completion.rank - 1] ?? 0 : 0;
  const penaltyPoints = penalties.reduce((sum, item) => sum + item.points, 0);
  return { version, run: { id: run.id, startedAt: run.startedAt, dialogue: self.dialogue,
    qrToken: self.token ?? null, members: members.map(item => ({ id: item.userId, name: name(item.userId), self: item.userId === userId })),
    teamSize: run.assignments.filter(item => item.teamIndex === self.teamIndex).length,
    penalties: penalties.map(item => ({ scanner: name(item.scanner), points: item.points, at: item.at })),
    penaltyPoints, awardedPoints, score: awardedPoints - penaltyPoints, rank: completion?.rank ?? null,
    completedAt: completion?.at ?? null } };
}

function standings(run: Run) {
  return (run.teams ?? []).map((team, teamIndex) => {
    const completion = run.completions?.find(item => item.teamIndex === teamIndex);
    const members = run.assignments.filter(item => item.teamIndex === teamIndex);
    const clusters = new Map<string, number>();
    for (const member of members) { const cluster = member.cluster ?? member.userId; clusters.set(cluster, (clusters.get(cluster) ?? 0) + 1); }
    const penalties = (run.penalties ?? []).filter(item => item.teamIndex === teamIndex).reduce((sum, item) => sum + item.points, 0);
    const awarded = completion ? run.allottedPoints?.[completion.rank - 1] ?? 0 : 0;
    return { name: team.name, rank: completion?.rank ?? null, completedAt: completion?.at ?? null,
      connected: Math.max(0, ...clusters.values()), size: members.length, penalties, awarded, score: awarded - penalties };
  }).sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
}
