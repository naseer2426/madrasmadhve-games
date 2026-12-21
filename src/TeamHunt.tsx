import { PlayerCircle } from './Circle';
import { Trivia } from './Trivia';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Navigate, NavLink, useLocation } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { Gamepad2, Users } from 'lucide-react';
import { AccountError, Description } from './ParticipantLayout';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { api, ApiError } from './account';
import { useGamePolling, type PlayerGameState } from './game';

export function TeamHunt({ denied, leader, children }: { denied: () => void; leader: boolean; children?: ReactNode }) {
  const { pathname } = useLocation();
  return <div className="min-h-svh bg-background text-foreground">
    <header className="border-b px-5 py-4"><p className="font-serif text-2xl">madras madhve</p></header>
    <main className="mx-auto max-w-lg px-5 pt-6 pb-28">
      {pathname === '/circle' ? <PlayerCircle denied={denied} /> : pathname === '/trivia' ? leader ? <Trivia denied={denied} /> : null : leader ? <LeaderWaiting denied={denied} />
        : <PlayerTeamHunt denied={denied} />}
      <div className="mt-10 border-t pt-5">{children}</div>
    </main>
    <nav aria-label="Player navigation" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-4 border-t bg-background pb-[env(safe-area-inset-bottom)]">
      {([{ to: '/', label: 'Game', Icon: Gamepad2 }, { to: '/team', label: 'Team', Icon: Users }, { to: '/trivia', label: 'Trivia', Icon: Gamepad2 }, { to: '/circle', label: 'Circle', Icon: Gamepad2 }]).map(({ to, label, Icon }) =>
        <NavLink key={to} to={to} end className={({ isActive }) => 'flex min-h-18 flex-col items-center justify-center gap-1 no-underline ' + (isActive ? 'bg-secondary text-primary' : 'text-muted-foreground')}><Icon aria-hidden="true" className="size-5" />{label}</NavLink>)}
    </nav>
  </div>;
}

function LeaderWaiting({ denied }: { denied: () => void }) {
  const { error } = useGamePolling<PlayerGameState>('/api/game', denied);
  return <><h2>Waiting for your team</h2><Description>Your game master will assign a team to you.</Description>
    {error && <AccountError>{error}</AccountError>}</>;
}

function PlayerTeamHunt({ denied }: { denied: () => void }) {
  const { data, setData, error, reload } = useGamePolling<PlayerGameState>('/api/game', denied);
  const { pathname } = useLocation();
  const [message, setMessage] = useState('');
  const [linkError, setLinkError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = data?.run;
  useEffect(() => { setScanning(false); setMessage(''); setLinkError(''); }, [run?.id, pathname]);
  async function link(value: string) {
    setScanning(false); setLinkError(''); setMessage('');
    let code: { game?: string; runId?: string; token?: string };
    try { code = JSON.parse(value); if (code?.game !== 'team-hunt' || !code.runId || !code.token) throw new Error(); }
    catch { setLinkError('This is not a Team hunt QR code. Scan a player’s code in the Game tab.'); return; }
    setBusy(true);
    try {
      const next = await api<PlayerGameState & { message: string }>('/api/game/link', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(code),
      });
      setData(current => current && current.version > next.version ? current : next); setMessage(next.message);
    } catch (err) {
      if (err instanceof ApiError && [401, 403].includes(err.status)) denied();
      setLinkError(err instanceof Error ? err.message : 'Could not link. Try scanning again.'); reload();
    } finally { setBusy(false); }
  }
  if (pathname === '/link') return <Navigate to="/" replace />;
  return <>
    {run ? <section aria-label="Team hunt">
      <h2 className="text-2xl font-semibold">{pathname === '/team' ? 'Your team' : 'Team hunt'}</h2>
      {pathname === '/team' ? <>
        <p className="my-4" role="status">{run.members.length} of {run.teamSize} players connected{run.rank !== null ? `. Finished in place ${run.rank}.` : '.'}</p>
        <h3 className="mt-6 font-semibold">Team members</h3>
        <Card className="my-4 p-4"><ul className="space-y-3">{run.members.map(member => <li key={member.id} className="wrap-anywhere">{member.name}{member.self ? ' (you)' : ''}</li>)}</ul></Card>
        <h3 className="mt-6 font-semibold">Score</h3>
        <p className="my-2">{run.awardedPoints} awarded − {run.penaltyPoints} penalties = {run.score} points</p>
        {!run.rank && <p className="text-muted-foreground">Finishing points are awarded when every player is connected.</p>}
        <h3 className="mt-6 font-semibold">Wrong links</h3>
        {run.penalties.length ? <ul className="mt-3 space-y-3">{run.penalties.map((penalty, i) => <li key={i} className="wrap-anywhere">{penalty.scanner}: −{penalty.points} points <time className="text-sm text-muted-foreground" dateTime={penalty.at}>{new Date(penalty.at).toLocaleTimeString()}</time></li>)}</ul>
          : <p className="mt-2 text-muted-foreground">No penalties so far.</p>}
      </> : <>
        <blockquote className="my-5 border-l-3 border-primary bg-lilac p-4 text-[1.2rem] whitespace-pre-wrap text-primary wrap-anywhere">{run.dialogue}</blockquote>
        <p className="my-4 text-muted-foreground">Talk to other players to find the people whose dialogues come from the same movie or show.</p>
        <p className="my-4">Let another player scan your code, or scan theirs to link your groups.</p>
        {run.qrToken ? <Card className="my-5 items-center bg-white p-5"><QRCodeSVG role="img" title="Your Team hunt QR code" value={JSON.stringify({ game: 'team-hunt', runId: run.id, token: run.qrToken })} size={240} level="M" marginSize={4} className="h-auto w-full max-w-64" /></Card>
          : <Alert className="my-4 p-4">The game master needs to restart this run to enable QR linking.</Alert>}
        {scanning ? <Camera key={run.id} onScan={value => void link(value)} onError={setLinkError} onClose={() => setScanning(false)} />
          : <Button className="w-full" disabled={busy || !run.qrToken || run.rank !== null} onClick={() => { setLinkError(''); setMessage(''); setScanning(true); }}>{busy ? 'Linking…' : 'Open camera'}</Button>}
        {run.rank !== null && <p className="mt-4">Your team has finished in place {run.rank}.</p>}
      </>}
    </section> : <><h2>{data ? 'Signed in' : 'Loading game…'}</h2><Description>Your game master will let you know when it's time to play.</Description></>}
    {message && <Alert role="status" className="mt-4 p-4">{message}</Alert>}
    {linkError && <Alert variant="destructive" className="mt-4 p-4">{linkError}</Alert>}
    {error && <><AccountError>{error}</AccountError><Button variant="outline" className="mt-2" onClick={reload}>Try again</Button></>}
  </>;
}

function Camera({ onScan, onError, onClose }: { onScan: (value: string) => void; onError: (message: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const scan = useRef(onScan);
  scan.current = onScan;
  useEffect(() => {
    let disposed = false;
    let controls: { stop: () => void } | undefined;
    let detected = false;
    async function start() {
      try {
        const { BrowserQRCodeReader } = await import('@zxing/browser');
        if (disposed) return;
        controls = await new BrowserQRCodeReader().decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } }, audio: false }, video.current!, (result, _error, active) => {
          if (result && !disposed && !detected) { detected = true; active.stop(); scan.current(result.getText()); }
        });
        if (disposed) controls.stop();
      } catch { if (!disposed) onError('Could not open the camera. Allow camera access in your browser, then try again.'); }
    }
    void start();
    return () => { disposed = true; controls?.stop(); };
  }, [onError]);
  return <div className="space-y-3"><video ref={video} muted playsInline aria-label="QR scanner camera" className="aspect-square w-full rounded-lg bg-black object-cover" /><p>Point the camera at another player’s QR code.</p><Button variant="outline" className="w-full" onClick={onClose}>Close camera</Button></div>;
}
