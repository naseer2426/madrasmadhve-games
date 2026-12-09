import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { api, ApiError } from './account';
import { AdminNav } from './AdminNav';
import { useGamePolling, type AdminGameState, type GameConfig } from './game';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import './directory.css';

export function Games({ configuration, denied, signOut, signingOut, accountError }: {
  configuration: boolean; denied: () => void; signOut: () => void; signingOut: boolean; accountError: string;
}) {
  const { data, setData, error: syncError, reload } = useGamePolling<AdminGameState>('/api/admin/game', denied);
  const [draft, setDraft] = useState<GameConfig | null>(null);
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
      if (action === 'config') { setDraft(null); setDraftVersion(null); }
      setMessage(action === 'config' ? 'Configuration saved.' : action === 'start' ? 'Team hunt started.' : 'Team hunt ended.');
    } catch (err) {
      if (err instanceof ApiError && [401, 403].includes(err.status)) denied();
      if (err instanceof ApiError && err.status === 409) setStale(true);
      setError(err instanceof Error ? err.message : 'Could not save. Try again.');
    } finally { setBusy(false); }
  }
  return <div className="access-directory admin-ui">
    <header className="mast"><div className="mast-inner">
      <span className="brand">Madras Madhve Games</span><AdminNav />
      <Button variant="ghost" className="ml-auto" onClick={signOut} disabled={signingOut}>{signingOut ? 'Signing out…' : 'Sign out'}</Button>
    </div></header>
    <main className="directory-content">
      <h1>Game</h1>
      {accountError && <p role="alert" className="mt-4 text-destructive">{accountError}</p>}
      <nav aria-label="Game navigation" className="my-6 flex gap-4">
        <NavLink to="/admin/game/control" className={({ isActive }) => 'no-underline rounded-lg px-4 py-3 ' + (isActive ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground')}>Control</NavLink>
        <NavLink to="/admin/game/configuration" className={({ isActive }) => 'no-underline rounded-lg px-4 py-3 ' + (isActive ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground')}>Configuration</NavLink>
      </nav>
      {(error || syncError) && <div role="alert" className="mb-4 rounded-lg bg-card p-4 text-destructive">
        <p>{error || syncError}</p><Button variant="outline" className="mt-3" disabled={busy} onClick={() => {
          if (draft && !window.confirm('Discard your unsaved configuration and reload?')) return;
          setDraft(null); setDraftVersion(null); setError(''); setStale(false); reload();
        }}>Reload game</Button>
      </div>}
      {message && <p role="status" className="mb-4 rounded-lg bg-secondary p-4">{message}</p>}
      {!data && !syncError && <p role="status">Loading game…</p>}
      {data && form && (configuration ? <form onSubmit={event => { event.preventDefault(); void mutate('config'); }} className="flex max-w-3xl flex-col gap-6">
        <section className="rounded-xl border bg-card p-5">
          <h2>Global configuration</h2>
          <Label htmlFor="team-count" className="mt-4 mb-2">Number of teams</Label>
          <Input id="team-count" type="number" min={1} max={50} required disabled={busy} value={form.teamCount || ''}
            onChange={event => {
              const count = Number(event.target.value);
              if (count === 0) { edit({ ...form, teamCount: 0 }); return; }
              if (Number.isInteger(count) && count >= 1 && count <= 50) edit({ teamCount: count,
                teams: Array.from({ length: count }, (_, i) => form.teams[i] ?? { name: '', dialogues: [''] }) });
            }} />
        </section>
        <section className="rounded-xl border bg-card p-5">
          <h2>Team hunt</h2><p className="mt-2 text-muted-foreground">Name each team after a movie or show. Add a different dialogue for each participant on that team.</p>
          <p className="mt-3">{dialogueCount} different dialogues for {data.participantCount} participants. Add one dialogue per participant to avoid sharing.</p>
          {form.teams.map((team, index) => <fieldset key={index} disabled={busy} className="mt-6 min-w-0 border-t pt-4">
            <legend className="px-2 font-bold">Team {index + 1}</legend>
            <Label htmlFor={'team-name-' + index} className="mb-2">Movie or show</Label>
            <Input id={'team-name-' + index} maxLength={100} value={team.name} onChange={event => edit({ ...form,
              teams: form.teams.map((item, i) => i === index ? { ...item, name: event.target.value } : item) })} />
            {team.dialogues.map((dialogue, dialogueIndex) => <div key={dialogueIndex} className="mt-4">
              <Label htmlFor={`dialogue-${index}-${dialogueIndex}`} className="mb-2">Dialogue {dialogueIndex + 1}</Label>
              <textarea id={`dialogue-${index}-${dialogueIndex}`} maxLength={2000} rows={3} value={dialogue}
                className="w-full min-w-0 resize-y rounded-md border border-input bg-transparent px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-ring"
                onChange={event => edit({ ...form, teams: form.teams.map((item, i) => i === index ? { ...item,
                  dialogues: item.dialogues.map((line, j) => j === dialogueIndex ? event.target.value : line) } : item) })} />
              <Button type="button" variant="ghost" aria-label={`Remove dialogue ${dialogueIndex + 1}`} onClick={() => edit({ ...form,
                teams: form.teams.map((item, i) => i === index ? { ...item, dialogues: item.dialogues.filter((_, j) => j !== dialogueIndex) } : item) })}>Remove dialogue {dialogueIndex + 1}</Button>
            </div>)}
            <Button type="button" variant="outline" className="mt-4" disabled={team.dialogues.length >= 100} onClick={() => edit({ ...form,
              teams: form.teams.map((item, i) => i === index ? { ...item, dialogues: [...item.dialogues, ''] } : item) })}>Add dialogue</Button>
          </fieldset>)}
        </section>
        <p className="text-muted-foreground">Changes apply the next time Team hunt starts. Participants who join after it starts will wait for the next run.</p>
        <Button type="submit" disabled={busy || stale}>{busy ? 'Saving…' : 'Save configuration'}</Button>
      </form> : <section className="max-w-3xl rounded-xl border bg-card p-5">
        <h2>Team hunt</h2>
        <p className="mt-2 text-muted-foreground">Players find their teammates by discussing the movie or show their dialogue comes from.</p>
        <p className="my-4" role="status">{data.run ? `Running with ${data.run.participantCount} ${data.run.participantCount === 1 ? 'participant' : 'participants'}.` : 'Not started.'}</p>
        {!data.run && <p className="mb-4 text-muted-foreground">Starting assigns a dialogue to each registered player and leader across {data.config.teamCount} teams. Save configuration changes before starting.</p>}
        {!data.run && <p className="mb-4">{savedDialogueCount} different dialogues configured for {data.participantCount} participants. Extra dialogues reduce sharing.</p>}
        {!data.run && savedDialogueCount < data.participantCount && <p role="status" className="mb-4 rounded-lg bg-secondary p-4">
          Some participants will receive the same dialogue. Add {data.participantCount - savedDialogueCount} more different {data.participantCount - savedDialogueCount === 1 ? 'dialogue' : 'dialogues'} to avoid sharing, or start with the current configuration.
        </p>}
        {data.run && data.run.reusedDialogueCount > 0 && <p role="status" className="mb-4 rounded-lg bg-secondary p-4">
          {data.run.reusedDialogueCount} {data.run.reusedDialogueCount === 1 ? 'assignment reuses' : 'assignments reuse'} a dialogue. Repeats were spread as evenly as possible.
        </p>}
        {data.run ? <Button variant="destructive" disabled={busy || stale} onClick={() => {
          if (window.confirm('End Team hunt? Players will stop seeing their dialogue.')) void mutate('end');
        }}>{busy ? 'Ending…' : 'End Team hunt'}</Button>
          : <Button disabled={busy || stale || Boolean(draft)} onClick={() => void mutate('start')}>{busy ? 'Starting…' : 'Start Team hunt'}</Button>}
        {draft && <p className="mt-3 text-muted-foreground">You have unsaved configuration changes.</p>}
      </section>)}
    </main>
  </div>;
}
