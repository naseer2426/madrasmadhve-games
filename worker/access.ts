import { circleApi } from './circle';
import { gameApi } from './games';
import { adminEmails, localTest, createAuth, type AuthEnv } from './auth';

export const roles = ['admin', 'leader', 'player'] as const;
type UserRow = {
  id: string; name: string; email: string; image: string | null;
  username: string | null; role: string; groups: string; created_at: number;
  email_verified: number; access_version: number;
};
function publicUser(user: UserRow, env: AuthEnv) {
  // Local test accounts can bootstrap an admin without Google or an email service.
  const local = localTest(env);
  const protectedAdmin = adminEmails.has(user.email.toLowerCase()) && (Boolean(user.email_verified) || local);
  return {
    id: user.id, name: user.name, email: user.email, image: user.image,
    username: user.username, role: protectedAdmin ? 'admin' : user.role,
    groups: JSON.parse(user.groups) as string[], createdAt: new Date(user.created_at).toISOString(),
    protectedAdmin, version: user.access_version,
  };
}
const columns = 'id, name, email, image, username, role, groups, created_at, email_verified, access_version';
export async function accessApi(request: Request, env: AuthEnv) {
  const { response: session, headers } = await createAuth(env).api.getSession({ headers: request.headers, returnHeaders: true });
  const json = (body: unknown, status = 200) => {
    const responseHeaders = new Headers(headers);
    responseHeaders.set('Cache-Control', 'no-store');
    return Response.json(body, { status, headers: responseHeaders });
  };
  if (!session) return json({ message: 'Sign in to continue.' }, 401);
  // Read roles from D1 on every request so changes take effect for existing sessions.
  const current = await env.DB.prepare(`SELECT ${columns} FROM user WHERE id = ?`)
    .bind(session.user.id).first<UserRow>();
  if (!current) return json({ message: 'Sign in to continue.' }, 401);
  const url = new URL(request.url);
  if (url.pathname === '/api/trivia/socket') {
    const user = publicUser(current, env);
    if (!['admin', 'leader'].includes(user.role)) return json({ message: 'Leader or admin access required.' }, 403);
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return json({ message: 'WebSocket required.' }, 426);
    if (request.headers.get('Origin') !== new URL(env.APP_URL).origin) return json({ message: 'Invalid origin.' }, 403);
    if (!env.TRIVIA) return json({ message: 'Trivia is unavailable.' }, 503);
    const socketHeaders = new Headers(request.headers);
    socketHeaders.set('X-Trivia-Identity', JSON.stringify({ id: user.id, name: user.name, role: user.role, sessionId: session.session.id }));
    return env.TRIVIA.get(env.TRIVIA.idFromName('trivia')).fetch(new Request(request, { headers: socketHeaders }));
  }
  if (url.pathname === '/api/me') {
    if (request.method !== 'GET') return json({ message: 'Method not allowed.' }, 405);
    return json({ user: publicUser(current, env), roles });
  }
  const authorized = `EXISTS (SELECT 1 FROM user actor JOIN session s ON s.user_id = actor.id
    WHERE actor.id = ? AND s.id = ? AND s.expires_at > ? AND
    (actor.role = 'admin' OR (LOWER(actor.email) IN (?, ?) AND (actor.email_verified = 1 OR ?))))`;
  const actor = [current.id, session.session.id, Date.now(), ...adminEmails, localTest(env) ? 1 : 0];
  if (url.pathname === '/api/game/circle' || url.pathname.startsWith('/api/game/circle/') || url.pathname === '/api/admin/circle' || url.pathname.startsWith('/api/admin/circle/'))
    return circleApi(request, env, publicUser(current, env), json, authorized, actor);
  if (url.pathname === '/api/game' || url.pathname.startsWith('/api/game/') || url.pathname.startsWith('/api/admin/game'))
    return gameApi(request, env, publicUser(current, env), json, authorized, actor);
  if (publicUser(current, env).role !== 'admin') return json({ message: 'Admin access required.' }, 403);
  if (url.pathname === '/api/admin/users' && request.method === 'GET') {
    const { results } = await env.DB.prepare(`SELECT ${columns} FROM user ORDER BY created_at DESC, id`).all<UserRow>();
    return json({ users: results.map(user => publicUser(user, env)), total: results.length });
  }
  const match = url.pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
  if (!match) return json({ message: 'Not found.' }, 404);
  if (request.method !== 'PATCH') return json({ message: 'Method not allowed.' }, 405);
  // Cookie-authenticated mutations must come from our own browser origin.
  if (request.headers.get('Origin') !== new URL(env.APP_URL).origin)
    return json({ message: 'Invalid origin.' }, 403);
  let body: unknown;
  try { body = await request.json(); } catch { return json({ message: 'Invalid JSON.' }, 400); }
  if (!body || typeof body !== 'object') return json({ message: 'Invalid changes.' }, 400);
  const { role, groups, version } = body as Record<string, unknown>;
  if (!Number.isSafeInteger(version) || (version as number) < 0) return json({ message: 'Reload this user before saving changes.' }, 400);
  if (!roles.includes(role as typeof roles[number]) || !Array.isArray(groups) || groups.length > 20 ||
      groups.some((group) => typeof group !== 'string' || !group.trim() || group.trim().length > 50))
    return json({ message: 'Choose a valid role and up to 20 groups of 1 to 50 characters.' }, 400);
  let id: string;
  try { id = decodeURIComponent(match[1]); }
  catch { return json({ message: 'Invalid user ID.' }, 400); }
  const target = await env.DB.prepare(`SELECT ${columns} FROM user WHERE id = ?`).bind(id).first<UserRow>();
  if (!target) return json({ message: 'User not found.' }, 404);
  if (publicUser(target, env).protectedAdmin && role !== 'admin')
    return json({ message: 'This account always has the admin role.' }, 400);
  const normalizedGroups = [...new Set((groups as string[]).map((group) => group.trim()))];
  // Check the actor's access in the write itself, including concurrent demotion/sign-out.
  const result = await env.DB.prepare(`UPDATE user SET role = ?, groups = ?, updated_at = ?,
    access_version = access_version + 1 WHERE id = ? AND access_version = ? AND ${authorized}`)
    .bind(role, JSON.stringify(normalizedGroups), Date.now(), id, version, ...actor).run();
  if (!result.meta.changes) {
    const access = await env.DB.prepare(`SELECT ${authorized} AS allowed`).bind(...actor).first<{ allowed: number }>();
    if (!access?.allowed) return json({ message: 'Admin access required.' }, 403);
    return json({ message: 'This user changed since you opened the editor. Reload before saving.' }, 409);
  }
  return json({ user: publicUser({ ...target, role: role as string, groups: JSON.stringify(normalizedGroups), access_version: (version as number) + 1 }, env) });
}
