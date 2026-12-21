import { useEffect, useId, useState } from 'react';
import { api, ApiError } from './account';
import { useGamePolling } from './game';
import type { CircleState, CircleRound } from '../worker/circle';
import { Card } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ConfirmAction } from '@/components/confirm-action';

type AdminState = CircleState & { version: number; leaders: { id: string; name: string }[] };
interface PlayerState {
  version: number; team: { id: string; name: string; balance: number } | null; canDecide?: boolean;
  round: { id: string; number: number; multiplier: number; phase: CircleRound['phase']; sent: number | null; returned: number | null; received: number | null; receivedBack: number | null; senderName?: string | null } | null;
}
const selectClass = 'h-11 w-full min-w-0 rounded-lg border bg-card px-3 text-base';

export function AdminCircle({ configuration, denied }: { configuration: boolean; denied: () => void }) {
  const { data, setData, error: syncError, reload } = useGamePolling<AdminState>('/api/admin/circle', denied);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState<{ values: string[]; version: number } | null>(null);
  const [selected, setSelected] = useState('latest');
  const [teamId, setTeamId] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const latest = data?.rounds.at(-1);
  const inspected = (selected === 'latest' ? latest : [...(data?.previousRounds ?? []), ...(data?.rounds ?? [])].find(round => round.id === selected)) ?? latest ?? data?.previousRounds?.at(-1);
  async function mutate(action: string, body: Record<string, unknown> = {}) {
    setBusy(true); setError(''); setMessage('');
    try {
      const next = await api<AdminState>('/api/admin/circle/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: data!.version, ...body }) });
      setData(current => current && current.version > next.version ? current : next);
      if (action === 'config') setDraft(null);
      if (action === 'adjust') { setAmount(''); setReason(''); }
      setMessage(action === 'adjust' ? 'Points adjusted.' : action === 'start' ? 'Round started.' : action === 'import' ? 'Teams and finishing scores imported.' : 'Changes saved.');
    } catch (err) {
      if (err instanceof ApiError && [401, 403].includes(err.status)) denied();
      setError(err instanceof Error ? err.message : 'Could not save. Try again.'); reload();
    } finally { setBusy(false); }
  }
  return <section aria-label="What goes around comes around" className="mt-8 max-w-3xl space-y-5">
    <h2>What goes around comes around</h2>
    {(error || syncError) && <Alert variant="destructive" className="p-4"><p>{error || syncError}</p><Button variant="outline" className="mt-3" onClick={reload}>Reload circle game</Button></Alert>}
    {message && <Alert role="status" className="p-4">{message}</Alert>}
    {!data ? <p>Loading circle game…</p> : configuration ? <Card className="p-5">
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void mutate('config', { multipliers: (draft?.values ?? data.multipliers).map(Number), version: draft?.version ?? data.version }); }}>
        <p>Three rounds. Outgoing points are multiplied. Returns are not multiplied.</p>
        <p className="text-sm text-muted-foreground">Changes apply to rounds that have not started.</p>
        {data.multipliers.map((value, i) => <div key={i}><Label htmlFor={`multiplier-${i}`} className="mb-2">Round {i + 1} multiplier</Label><Input id={`multiplier-${i}`} type="number" min={1} max={1000} step={1} required value={draft?.values[i] ?? value} disabled={busy} onChange={event => setDraft(current => ({ version: current?.version ?? data.version, values: (current?.values ?? data.multipliers.map(String)).map((item, index) => index === i ? event.target.value : item) }))} /></div>)}
        <Button disabled={busy || Boolean(latest && latest.phase !== 'complete')}>Save round multipliers</Button>
        {draft && <Button type="button" variant="outline" className="ml-2" onClick={() => { setDraft(null); reload(); }}>Discard changes</Button>}
        {latest && latest.phase !== 'complete' && <p>Finish the active round before saving multipliers.</p>}
      </form>
    </Card> : <>
      <Card className="p-5 space-y-4">
        <h3 className="font-semibold">Teams and leaders</h3>
        {!data.teams.length ? <><p>Finish Team hunt, then import its teams and scores before ending it.</p><Button disabled={busy} onClick={() => void mutate('import')}>Import finished Team hunt</Button></> : <>
          <p className="text-sm text-muted-foreground">Choose one leader per team. Set each person's role to Leader in Users first.</p>
          {data.teams.map(team => <div key={team.id} className="min-w-0 border-t pt-4"><p className="font-semibold wrap-anywhere">{team.name}</p><p className="my-2">{team.balance} points</p><Label htmlFor={'leader-' + team.id} className="mb-2">Leader for {team.name}</Label><select id={'leader-' + team.id} className={selectClass} disabled={busy} value={team.leaderId ?? ''} onChange={event => void mutate('leader', { teamId: team.id, leaderId: event.target.value || null })}><option value="">Choose a leader</option>{team.leaderId && !data.leaders.some(item => item.id === team.leaderId) && <option value={team.leaderId}>Former leader. Choose a replacement.</option>}{data.leaders.map(leader => <option key={leader.id} value={leader.id} disabled={data.teams.some(other => other.id !== team.id && other.leaderId === leader.id)}>{leader.name}</option>)}</select></div>)}
        </>}
      </Card>
      <Card className="p-5 space-y-4">
        <h3 className="font-semibold">Circle game control</h3>
        <p>Leaders send points to a hidden team, then decide how much to return to their sender.</p>
        <p role="status">{latest ? `Round ${data.rounds.length} of 3. ${latest.phase === 'send' ? 'Waiting for outgoing points.' : latest.phase === 'return' ? 'Waiting for returns.' : 'Complete.'}` : 'Circle game has not started.'}</p>
        <p>Round multipliers: {data.multipliers.map(value => `${value}×`).join(', ')}.</p>
        {data.rounds.length < 3 && <Button disabled={busy || !data.teams.length || Boolean(latest && latest.phase !== 'complete') || data.teams.some(team => !data.leaders.some(leader => leader.id === team.leaderId))} onClick={() => void mutate('start')}>Start round {data.rounds.length + 1}</Button>}
        {latest?.phase === 'complete' && <ConfirmAction title="Reset circle rounds?" description="Start again at round 1 with the current team balances and leaders. Earlier circles remain available for inspection." action="Reset circle rounds" onConfirm={() => { void mutate('reset'); setSelected('latest'); }}><Button variant="outline" disabled={busy}>Reset circle rounds</Button></ConfirmAction>}
        {inspected && <><Label htmlFor="circle-round">Round to inspect</Label><select id="circle-round" className={selectClass} value={selected} onChange={event => setSelected(event.target.value)}><option value="latest">Latest round</option>{(data.previousRounds ?? []).map((round, i) => <option key={round.id} value={round.id}>Earlier round {i + 1}</option>)}{data.rounds.map((round, i) => <option key={round.id} value={round.id}>Round {i + 1}</option>)}</select><CircleDiagram round={inspected} teams={data.teams} /></>}
      </Card>
      <Card className="p-5 space-y-4">
        <h3 className="font-semibold">Adjust team points</h3>
        <p>Add or subtract points at any time. Negative balances are allowed.</p>
        {!data.teams.length ? <p>Import teams above to adjust their balances.</p> : <form className="space-y-4" onSubmit={event => event.preventDefault()}>
          <Label htmlFor="adjust-team">Team</Label><select id="adjust-team" required className={selectClass} value={teamId} disabled={busy} onChange={event => setTeamId(event.target.value)}><option value="">Choose a team</option>{data.teams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}</select>
          <Label htmlFor="adjust-amount">Point adjustment</Label><Input id="adjust-amount" type="number" step={1} required placeholder="100 to add, -100 to subtract" disabled={busy} value={amount} onChange={event => setAmount(event.target.value)} />
          <Label htmlFor="adjust-reason">Reason</Label><Input id="adjust-reason" maxLength={200} required disabled={busy} value={reason} onChange={event => setReason(event.target.value)} />
          <ConfirmAction title="Adjust team points?" description={`${data.teams.find(team => team.id === teamId)?.name ?? 'Team'} will ${Number(amount) < 0 ? 'lose' : 'gain'} ${Math.abs(Number(amount)) || 0} points. Reason: ${reason}`} action="Apply adjustment" onConfirm={() => void mutate('adjust', { teamId, amount: Number(amount), reason })}><Button type="button" disabled={busy || !teamId || !amount || !Number.isSafeInteger(Number(amount)) || Number(amount) === 0 || !reason.trim()}>Review adjustment</Button></ConfirmAction>
        </form>}
        {!!data.adjustments.length && <><h4 className="font-semibold">Adjustment history</h4><ul className="space-y-3">{[...data.adjustments].reverse().map((item, i) => <li key={i} className="border-t pt-3 wrap-anywhere"><p>{data.teams.find(team => team.id === item.teamId)?.name}: {item.amount > 0 ? '+' : ''}{item.amount} points</p><p>{item.reason}</p><time className="text-sm text-muted-foreground" dateTime={item.at}>{new Date(item.at).toLocaleString()}</time></li>)}</ul></>}
      </Card>
    </>}
  </section>;
}

function CircleDiagram({ round, teams }: { round: CircleRound; teams: CircleState['teams'] }) {
  const marker = useId().replace(/[^a-zA-Z0-9]/g, '');
  const name = (id: string) => teams.find(team => team.id === id)?.name ?? 'Former team';
  return <div className="space-y-6"><p className="text-sm text-muted-foreground">Arrows show outgoing points. Returns travel back to the sender. Only admins can see the circles.</p>
    {round.circles.map((circle, ci) => {
      const size = Math.max(500, circle.length * 70);
      const height = circle.length === 2 ? 220 : size;
      const points = circle.length === 2 ? [{ x: 115, y: 110 }, { x: 385, y: 110 }] : circle.map((_, i) => ({ x: size / 2 + (size / 2 - 85) * Math.cos(-Math.PI / 2 + i * Math.PI * 2 / circle.length), y: size / 2 + (size / 2 - 85) * Math.sin(-Math.PI / 2 + i * Math.PI * 2 / circle.length) }));
      return <section key={ci} className="min-w-0 rounded-lg border p-3"><h4 className="font-semibold">Circle {ci + 1}, {circle.length} teams</h4>
        <div className="overflow-x-auto"><svg viewBox={`0 0 ${size} ${height}`} style={{ minWidth: circle.length <= 5 ? 280 : size * 0.75 }} role="img" aria-label={`Circle ${ci + 1}: ${[...circle, circle[0]].map(name).join(' sends to ')}`} className="mx-auto w-full min-w-80 max-w-lg text-primary">
          <defs><marker id={`${marker}-${ci}`} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8Z" fill="currentColor" /></marker></defs>
          {circle.map((id, i) => { const a = points[i], b = points[(i + 1) % points.length]; const dx = b.x - a.x, dy = b.y - a.y, distance = Math.hypot(dx, dy); return <path key={id} d={`M${a.x + dx / distance * 66},${a.y + dy / distance * 38} Q${(a.x + b.x) / 2 - dy / distance * 48},${(a.y + b.y) / 2 + dx / distance * 48} ${b.x - dx / distance * 70},${b.y - dy / distance * 40}`} fill="none" stroke="currentColor" strokeWidth="2" markerEnd={`url(#${marker}-${ci})`} />; })}
          {circle.map((id, i) => <g key={id}><rect x={points[i].x - 70} y={points[i].y - 32} width="140" height="64" rx="10" className="fill-card stroke-border" /><foreignObject x={points[i].x - 64} y={points[i].y - 28} width="128" height="56"><div title={name(id)} className="h-full content-center overflow-hidden text-center text-sm leading-tight text-foreground wrap-anywhere"><span className="line-clamp-3">{name(id)}</span></div></foreignObject></g>)}
        </svg></div>
        <p className="my-3 text-sm wrap-anywhere">{[...circle, circle[0]].map(name).join(' → ')}</p>
        <div className="overflow-x-auto"><table className="w-full min-w-110 text-left text-sm"><caption className="sr-only">Circle {ci + 1} transfers at {round.multiplier} times</caption><thead><tr>{['Team', 'Sent', `Received ×${round.multiplier}`, 'Returned'].map(label => <th key={label} className="p-2">{label}</th>)}</tr></thead><tbody>{circle.map((id, i) => <tr key={id} className="border-t"><th scope="row" className="max-w-48 p-2 font-medium wrap-anywhere">{name(id)}</th><td className="p-2">{round.sends[id] ?? 'Pending'}</td><td className="p-2">{round.phase === 'send' ? 'Pending' : round.sends[circle[(i + circle.length - 1) % circle.length]] * round.multiplier}</td><td className="p-2">{round.returns[id] ?? 'Pending'}</td></tr>)}</tbody></table></div>
      </section>;
    })}
  </div>;
}

export function PlayerCircle({ denied }: { denied: () => void }) {
  const { data, setData, error: syncError, reload } = useGamePolling<PlayerState>('/api/game/circle', denied);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const round = data?.round;
  const submitted = round ? round.phase === 'send' ? round.sent !== null : round.returned !== null : false;
  useEffect(() => { setAmount(''); setError(''); }, [round?.id, round?.phase, data?.team?.id]);
  async function submit() {
    setBusy(true); setError('');
    try {
      const next = await api<PlayerState>('/api/game/circle/decide', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: data!.version, roundId: round!.id, phase: round!.phase, amount: Number(amount) }) });
      setData(current => current && current.version > next.version ? current : next);
    } catch (err) {
      if (err instanceof ApiError && [401, 403].includes(err.status)) denied();
      setError(err instanceof Error ? err.message : 'Could not send points. Try again.'); reload();
    } finally { setBusy(false); }
  }
  return <section aria-label="What goes around comes around" className="space-y-4">
    <h2>What goes around comes around</h2>
    {(error || syncError) && <Alert variant="destructive" className="p-4"><p>{error || syncError}</p><Button variant="outline" onClick={reload} className="mt-3">Try again</Button></Alert>}
    {!data ? <p>Loading game…</p> : !data.team ? <p>Your game master will assign your team before this game starts.</p> : <>
      <p className="font-semibold wrap-anywhere">{data.team.name}</p><p>{data.team.balance} points available</p>
      <p>Each round, send points to a hidden team. That team receives the multiplied amount. Then choose how much to return to your sender. Returns are not multiplied.</p>
      {!round ? <p>Waiting for the game master to start round 1.</p> : <Card className="p-4 space-y-4">
        <h3 className="font-semibold">Round {round.number} of 3</h3><p>Outgoing multiplier: {round.multiplier}×</p>
        {round.sent !== null && <p>Your team sent {round.sent} points.</p>}
        {round.senderName && <p className="wrap-anywhere">Your sender: {round.senderName}</p>}
        {round.received !== null && <p>Your team received {round.received} points after the multiplier.</p>}
        {round.returned !== null && <p>Your team returned {round.returned} points to its sender.</p>}
        {round.receivedBack !== null && <p>Your team received {round.receivedBack} points back.</p>}
        {round.phase === 'complete' ? <p role="status">{round.number === 3 ? 'All three rounds are complete.' : 'Round complete. Waiting for the next round.'}</p> : !data.canDecide ? <p>Only your team leader can decide how many points to {round.phase === 'send' ? 'send' : 'return'}.</p> : submitted ? <p role="status">Decision saved. Waiting for the other teams.</p> : <form className="space-y-4" onSubmit={event => event.preventDefault()}>
          <Label htmlFor="circle-points">Points to {round.phase === 'send' ? 'send' : 'return to your sender'}</Label><Input id="circle-points" type="number" min={0} max={Math.max(0, data.team.balance)} step={1} required disabled={busy} value={amount} onChange={event => setAmount(event.target.value)} />
          <p className="text-sm text-muted-foreground">You can choose zero. Your decision is final for this phase.</p>
          <ConfirmAction title={round.phase === 'send' ? 'Send these points?' : 'Return these points?'} description={round.phase === 'send' ? `Your team spends ${Number(amount)} points. Its hidden recipient receives ${Number(amount) * round.multiplier} points.` : `Your team returns ${Number(amount)} points to its sender without a multiplier.`} action={round.phase === 'send' ? 'Send points' : 'Return points'} onConfirm={() => void submit()}><Button type="button" className="w-full" disabled={busy || amount === '' || !Number.isSafeInteger(Number(amount)) || Number(amount) < 0 || Number(amount) > Math.max(0, data.team.balance)}>Review {round.phase === 'send' ? 'send' : 'return'}</Button></ConfirmAction>
        </form>}
      </Card>}
    </>}
  </section>;
}
