import { DurableObject } from 'cloudflare:workers';
import { adminEmails, localTest, type AuthEnv } from './auth';

export const BUZZ_WINDOW_MS = 700;
interface Identity { id: string; name: string; role: string; sessionId: string }
interface Buzz { userId: string; name: string; deviceTime: number; correction: number; time: number; receivedAt: number }
interface Round { version: number; questionId: string | null; openedAt: number | null; deadline: number | null; phase: 'closed' | 'open' | 'collecting' | 'finished'; buzzes: Buzz[] }
const empty = (): Round => ({ version: 0, questionId: null, openedAt: null, deadline: null, phase: 'closed', buzzes: [] });

// One room orders all leaders' messages and keeps the deadline across restarts.
export class TriviaRoom extends DurableObject<AuthEnv> {
  private round: Round = empty();
  private queue: Promise<void> = Promise.resolve();
  private serialize(work: () => Promise<void>) {
    const next = this.queue.then(work);
    this.queue = next.catch(() => {});
    return next;
  }
  constructor(ctx: DurableObjectState, env: AuthEnv) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => { this.round = await ctx.storage.get<Round>('round') ?? empty(); });
  }
  async fetch(request: Request) {
    const identity = JSON.parse(request.headers.get('X-Trivia-Identity')!) as Identity;
    const pair = new WebSocketPair();
    pair[1].serializeAttachment(identity);
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].send(JSON.stringify(this.snapshot(identity)));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  private snapshot(identity: Identity) {
    return { type: 'state', ...this.round, buzzes: this.round.buzzes.map((buzz, index) => ({
      userId: buzz.userId, name: buzz.name, rank: this.round.phase === 'finished' ? index + 1 : null,
    })), selfId: identity.id };
  }
  private async authorized(identity: Identity) {
    const user = await this.env.DB.prepare(`SELECT u.role, u.email, u.email_verified FROM user u JOIN session s ON s.user_id = u.id
      WHERE u.id = ? AND s.id = ? AND s.expires_at > ?`).bind(identity.id, identity.sessionId, Date.now())
      .first<{ role: string; email: string; email_verified: number }>();
    if (!user) return false;
    const role = adminEmails.has(user.email.toLowerCase()) && (user.email_verified || localTest(this.env)) ? 'admin' : user.role;
    return role === identity.role && ['admin', 'leader'].includes(role);
  }
  async webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer) {
    // Capture receipt before async authorization or earlier messages can delay it.
    const receivedAt = Date.now();
    await this.serialize(async () => {
      const identity = socket.deserializeAttachment() as Identity;
      if (!await this.authorized(identity)) { socket.close(1008, 'Sign in again.'); return; }
      try {
        if (typeof raw !== 'string' || raw.length > 2048) throw new Error('Invalid message.');
        const message = JSON.parse(raw);
        if (message.type === 'clock' && Number.isFinite(message.deviceTime)) {
          socket.send(JSON.stringify({ type: 'clock', deviceTime: message.deviceTime, serverReceived: receivedAt, serverSent: Date.now() }));
          return;
        }
        if (message.questionId !== this.round.questionId || (message.version !== this.round.version && message.type !== 'buzz'))
          throw new Error('Trivia changed. Try again.');
        if (message.type === 'open' || message.type === 'reset') {
          if (identity.role !== 'admin') throw new Error('Admin access required.');
          if (message.type === 'open' && !['closed', 'finished'].includes(this.round.phase)) throw new Error('Reset buzzers before opening again.');
          this.round = { ...empty(), version: this.round.version + 1, questionId: crypto.randomUUID(),
            phase: message.type === 'open' ? 'open' : 'closed', openedAt: message.type === 'open' ? receivedAt : null };
        } else if (message.type === 'buzz') {
          if (identity.role !== 'leader') throw new Error('Only leaders can buzz.');
          // A retry cannot change the original timestamp, including from another tab.
          if (this.round.buzzes.some(buzz => buzz.userId === identity.id)) { socket.send(JSON.stringify(this.snapshot(identity))); return; }
          if (!['open', 'collecting'].includes(this.round.phase) || (this.round.deadline !== null && receivedAt >= this.round.deadline))
            throw new Error('Buzzers are closed.');
          const { deviceTime, correction } = message;
          const time = deviceTime + correction;
          if (!Number.isFinite(deviceTime) || !Number.isFinite(correction) || !Number.isFinite(time) ||
              time < this.round.openedAt! || time > receivedAt + 100 || receivedAt - time > 30000)
            throw new Error('Your clock needs to sync. Wait a moment and try again.');
          if (this.round.deadline === null) {
            this.round.deadline = receivedAt + BUZZ_WINDOW_MS;
          }
          this.round.phase = 'collecting';
          this.round.buzzes.push({ userId: identity.id, name: identity.name, deviceTime, correction, time, receivedAt });
          this.round.buzzes.sort((a, b) => a.time - b.time || a.receivedAt - b.receivedAt || a.userId.localeCompare(b.userId));
          this.round.version++;
        } else throw new Error('Unknown action.');
        await this.ctx.storage.transaction(async storage => {
          await storage.put('round', this.round);
          if (this.round.phase === 'collecting') await storage.setAlarm(this.round.deadline!);
          else await storage.deleteAlarm();
        });
        await this.broadcast();
      } catch (error) {
        socket.send(JSON.stringify({ type: 'error', message: error instanceof Error ? error.message : 'Could not update Trivia.' }));
        socket.send(JSON.stringify(this.snapshot(identity)));
      }
    });
  }
  private async broadcast() {
    const sockets = this.ctx.getWebSockets();
    const sessionIds = [...new Set(sockets.map(socket => (socket.deserializeAttachment() as Identity).sessionId))];
    const allowed = new Map<string, { userId: string; role: string }>();
    // Batch session checks so a busy room does not issue one D1 query per socket.
    for (let start = 0; start < sessionIds.length; start += 80) {
      const ids = sessionIds.slice(start, start + 80);
      const { results } = await this.env.DB.prepare(`SELECT s.id, u.id AS userId, u.role, u.email, u.email_verified
        FROM session s JOIN user u ON u.id = s.user_id WHERE s.expires_at > ? AND s.id IN (${ids.map(() => '?').join(',')})`)
        .bind(Date.now(), ...ids).all<{ id: string; userId: string; role: string; email: string; email_verified: number }>();
      for (const user of results) allowed.set(user.id, { userId: user.userId,
        role: adminEmails.has(user.email.toLowerCase()) && (user.email_verified || localTest(this.env)) ? 'admin' : user.role });
    }
    for (const socket of sockets) {
      const identity = socket.deserializeAttachment() as Identity;
      const user = allowed.get(identity.sessionId);
      if (user?.userId !== identity.id || user.role !== identity.role || !['admin', 'leader'].includes(user.role)) {
        socket.close(1008, 'Sign in again.'); continue;
      }
      try { socket.send(JSON.stringify(this.snapshot(identity))); } catch { socket.close(); }
    }
  }
  async alarm() {
    await this.serialize(async () => {
      if (this.round.phase !== 'collecting' || this.round.deadline === null) return;
      if (Date.now() < this.round.deadline) { await this.ctx.storage.setAlarm(this.round.deadline); return; }
      this.round.phase = 'finished'; this.round.version++;
      await this.ctx.storage.put('round', this.round);
      await this.broadcast();
    });
  }
  webSocketClose(socket: WebSocket, code: number, reason: string) { socket.close(code, reason); }
  webSocketError(socket: WebSocket) { socket.close(1011, 'Reconnect to Trivia.'); }
}
