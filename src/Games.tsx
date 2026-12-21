import { AdminCircle } from './Circle';
import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { api, ApiError } from './account';
import { Card } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { ConfirmAction } from '@/components/confirm-action';
import { AdminLayout } from './AdminLayout';
import { useGamePolling, type AdminGameState, type GameConfig } from './game';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { parseDialogues, formatDialogues } from './dialogues';

export function Games({ configuration, denied, signOut, signingOut, accountError }: {
  configuration: boolean; denied: () => void; signOut: () => void; signingOut: boolean; accountError: string;
}) {
  const { data, setData, error: syncError, reload } = useGamePolling<AdminGameState>('/api/admin/game', denied);
  const [draft, setDraft] = useState<GameConfig | null>(null);
  const [dialogueDrafts, setDialogueDrafts] = useState<Record<number, string>>({});
  const [draftVersion, setDraftVersion] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [stale, setStale] = useState(false);
  const form = draft ?? data?.config;
  const dialogueCount = new Set(form?.teams.flatMap(team => team.dialogues.map(line => line.trim()).filter(Boolean)) ?? []).size;
  const savedDialogueCount = new Set(data?.config.teams.flatMap(team => team.dialogues.filter(Boolean)) ?? []).size;
  function edit(next: GameConfig) {
    if (!draft) setDraftVersion(data!.version);
    setDraft(next); setMessage('');
  }
  async function mutate(action: 'config' | 'start' | 'end') {
    setBusy(true); setError(''); setMessage('');
    try {
      const next = await api<AdminGameState>('/api/admin/game/' + action, {
        method: action === 'config' ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: action === 'config' ? draftVersion ?? data!.version : data!.version,
          ...(action === 'config' ? form : {}) }),
      });
      setData(current => current && current.version > next.version ? current : next);
      if (action === 'config') { setDraft(null); setDraftVersion(null); setDialogueDrafts({}); }
      setMessage(action === 'config' ? 'Configuration saved.' : action === 'start' ? 'Team hunt started.' : 'Team hunt ended.');
    } catch (err) {
      if (err instanceof ApiError && [401, 403].includes(err.status)) denied();
      if (err instanceof ApiError && err.status === 409) setStale(true);
      setError(err instanceof Error ? err.message : 'Could not save. Try again.');
    } finally { setBusy(false); }
  }
  function reloadGame() {
    setDraft(null); setDraftVersion(null); setDialogueDrafts({}); setError(''); setStale(false); reload();
  }
  return <AdminLayout signOut={signOut} signingOut={signingOut} accountError={accountError}>
    <h1>Game</h1>
    <nav aria-label="Game navigation" className="my-6 flex gap-4">
      <NavLink to="/admin/game/control" className={({ isActive }) => 'no-underline rounded-lg px-4 py-3 ' + (isActive ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground')}>Control</NavLink>
      <NavLink to="/admin/game/configuration" className={({ isActive }) => 'no-underline rounded-lg px-4 py-3 ' + (isActive ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground')}>Configuration</NavLink>
    </nav>
    {(error || syncError) && <Alert variant="destructive" className="mb-4 p-4 text-base">
      <p>{error || syncError}</p>
      {draft ? <ConfirmAction title="Discard unsaved configuration?" description="Reloading replaces your unsaved changes with the saved game configuration." action="Discard and reload" onConfirm={reloadGame}>
        <Button variant="outline" className="mt-3" disabled={busy}>Reload game</Button>
      </ConfirmAction> : <Button variant="outline" className="mt-3" disabled={busy} onClick={reloadGame}>Reload game</Button>}
    </Alert>}
    {message && <Alert role="status" className="mb-4 border-0 bg-secondary p-4 text-base">{message}</Alert>}
    {!data && !syncError && <p role="status">Loading game…</p>}
    {data && form && (configuration ? <form onSubmit={event => { event.preventDefault(); void mutate('config'); }} className="flex max-w-3xl flex-col gap-6">
      <Card className="p-5">
        <h2>Global configuration</h2>
        <Label htmlFor="team-count" className="mt-4 mb-2">Number of teams</Label>
        <Input id="team-count" type="number" min={1} max={50} required disabled={busy} value={form.teamCount || ''}
          onChange={event => {
            const count = Number(event.target.value);
            if (count === 0) { edit({ ...form, teamCount: 0 }); return; }
            if (Number.isInteger(count) && count >= 1 && count <= 50) {
              setDialogueDrafts(current => Object.fromEntries(Object.entries(current).filter(([index]) => Number(index) < count)));
              edit({ ...form, allottedPoints: Array.from({ length: count }, (_, i) => form.allottedPoints[i] ?? 0), teamCount: count, teams: Array.from({ length: count }, (_, i) => form.teams[i] ?? { name: '', dialogues: [] }) });
            }
          }} />
      </Card>
      <Card className="p-5">
        <h2>Team hunt</h2>
        <fieldset disabled={busy} className="my-5 space-y-3">
          <legend className="font-bold">Allotted points</legend>
          <p>Points for each finishing place, before penalties.</p>
          {Array.from({ length: form.teamCount }, (_, index) => <div key={index}>
            <Label htmlFor={`place-${index}`} className="mb-2">Place {index + 1}</Label>
            <Input id={`place-${index}`} type="number" min={0} max={1000000} step={1} required value={form.allottedPoints[index]}
              onChange={event => edit({ ...form, allottedPoints: form.allottedPoints.map((points, i) => i === index ? Number(event.target.value) : points) })} />
          </div>)}
          <Label htmlFor="wrong-link-penalty">Wrong link penalty</Label>
          <Input id="wrong-link-penalty" type="number" min={0} max={1000000} step={1} required value={form.wrongLinkPenalty}
            onChange={event => edit({ ...form, wrongLinkPenalty: Number(event.target.value) })} />
          <p className="text-sm text-muted-foreground">Each wrong pair costs both teams this many points once.</p>
        </fieldset><p className="mt-2 text-muted-foreground">Name each team after a movie or show. Add a different dialogue for each player on that team.</p>
        <p className="mt-3">{dialogueCount} different dialogues for {data.participantCount} players. Add one dialogue per player to avoid sharing.</p>
        {form.teams.map((team, index) => <fieldset key={index} disabled={busy} className="mt-6 min-w-0 border-t pt-4">
          <legend className="px-2 font-bold">Team {index + 1}</legend>
          <Label htmlFor={'team-name-' + index} className="mb-2">Movie or show</Label>
          <Input id={'team-name-' + index} maxLength={100} value={team.name} onChange={event => edit({ ...form,
            teams: form.teams.map((item, i) => i === index ? { ...item, name: event.target.value } : item) })} />
          <Label htmlFor={`dialogues-${index}`} className="mt-4 mb-2">Dialogues</Label>
          <Textarea id={`dialogues-${index}`} rows={10} value={dialogueDrafts[index] ?? formatDialogues(team.dialogues)}
            aria-describedby={`dialogues-help-${index}`}
            placeholder={'- First dialogue\n- Second dialogue'}
            onChange={event => {
              const text = event.target.value;
              setDialogueDrafts(current => ({ ...current, [index]: text }));
              edit({ ...form, teams: form.teams.map((item, i) => i === index ? { ...item, dialogues: parseDialogues(text) } : item) });
            }} />
          <p id={`dialogues-help-${index}`} className="mt-2 text-sm text-muted-foreground">One dialogue per bullet. Start bullets with -, * or +. Indented lines continue the same dialogue.</p>
        </fieldset>)}
      </Card>
      <p className="text-muted-foreground">Changes apply the next time Team hunt starts. Participants who join after it starts will wait for the next run.</p>
      <Button type="submit" disabled={busy || stale}>{busy ? 'Saving…' : 'Save configuration'}</Button>
    </form> : <Card className="max-w-3xl p-5">
      <h2>Team hunt</h2>
      <p className="mt-2 text-muted-foreground">Players find their teammates by discussing the movie or show their dialogue comes from.</p>
      <p className="my-4" role="status">{data.run ? `Running with ${data.run.participantCount} ${data.run.participantCount === 1 ? 'player' : 'players'}.` : 'Not started.'}</p>
      {!data.run && <p className="mb-4 text-muted-foreground">Starting assigns a dialogue to each registered player across {data.config.teamCount} teams. Save configuration changes before starting.</p>}
      {!data.run && <p className="mb-4">{savedDialogueCount} different dialogues configured for {data.participantCount} players. Extra dialogues reduce sharing.</p>}
      {!data.run && savedDialogueCount < data.participantCount && <Alert role="status" className="mb-4 border-0 bg-secondary p-4 text-base">
        Some players will receive the same dialogue. Add {data.participantCount - savedDialogueCount} more different {data.participantCount - savedDialogueCount === 1 ? 'dialogue' : 'dialogues'} to avoid sharing, or start with the current configuration.
      </Alert>}
      {data.run && data.run.reusedDialogueCount > 0 && <Alert role="status" className="mb-4 border-0 bg-secondary p-4 text-base">
        {data.run.reusedDialogueCount} {data.run.reusedDialogueCount === 1 ? 'assignment reuses' : 'assignments reuse'} a dialogue. Repeats were spread as evenly as possible.
      </Alert>}
      {data.run && <section aria-label="Team standings" className="my-6">
        <h3 className="font-bold">Team standings</h3>
        <p className="my-2 text-sm text-muted-foreground">Places follow full-team connection time. Penalties reduce points, not rank.</p>
        <ul className="space-y-3">{data.run.standings.map((team, i) => <li key={i} className="rounded-lg border p-3">
          <p className="font-semibold wrap-anywhere">{team.rank ? `Place ${team.rank}: ` : ''}{team.name}</p>
          <p>{team.connected}/{team.size} in largest group. {team.awarded} awarded − {team.penalties} penalties = {team.score} points.</p>
        </li>)}</ul>
      </section>}
      {data.run ? <ConfirmAction title="End Team hunt?" description="Players will stop seeing their dialogue." action="End Team hunt" destructive onConfirm={() => void mutate('end')}>
        <Button variant="destructive" disabled={busy || stale}>{busy ? 'Ending…' : 'End Team hunt'}</Button>
      </ConfirmAction>
        : <Button disabled={busy || stale || Boolean(draft)} onClick={() => void mutate('start')}>{busy ? 'Starting…' : 'Start Team hunt'}</Button>}
      {draft && <p className="mt-3 text-muted-foreground">You have unsaved configuration changes.</p>}
    </Card>)}
    <AdminCircle configuration={configuration} denied={denied} />
  </AdminLayout>;
}
