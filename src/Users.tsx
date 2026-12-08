import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, type Role, type User } from './account';
import './directory.css';
import { Link } from 'react-router-dom';
import { AdminNav } from './AdminNav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { NativeSelect } from '@/components/ui/native-select';

const roleNames = { admin: 'Admin', leader: 'Leader', player: 'Player' };

function RoleBadge({ role }: { role: Role }) {
  const colors = { admin: 'bg-purple-100 text-purple-900', leader: 'bg-emerald-100 text-emerald-900', player: 'bg-blue-100 text-blue-900' };
  return <Badge variant="secondary" className={colors[role]}>{roleNames[role]}</Badge>;
}

function Avatar({ name }: { name: string }) {
  const words = name.trim().split(/\s+/);
  const initials = [words[0], ...(words.length > 1 ? [words[words.length - 1]] : [])]
    .map(word => Array.from(word)[0]).join('').toUpperCase();
  return <span className={'avatar tone-' + ((name.codePointAt(0) || 0) % 4)} aria-hidden="true">{initials}</span>;
}

function Person({ user }: { user: User }) {
  return <div className="person flex min-w-0 items-center gap-3 wrap-anywhere">
    <Avatar name={user.name} />
    <div className="min-w-0"><strong>{user.name}</strong><small>{user.email}</small>
      {user.username && <small>@{user.username}</small>}
    </div>
  </div>;
}

function accessDenied(err: unknown): err is ApiError {
  return err instanceof ApiError && [401, 403].includes(err.status);
}

function AccessEditor({ user, suggestions, close, saved, reload, denied }: {
  user: User; suggestions: string[]; close: () => void; saved: (user: User) => void; reload: () => void; denied: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [role, setRole] = useState(user.role);
  const [groups, setGroups] = useState(user.groups);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const label = draft.trim();
  const nextGroups = label && !groups.includes(label) ? [...groups, label] : groups;
  function add() {
    setGroups(nextGroups);
    setDraft('');
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api<{user: User}>('/api/admin/users/' + encodeURIComponent(user.id), {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role, groups: nextGroups, version: user.version }),
      });
      saved(result.user);
    } catch (err) {
      if (accessDenied(err)) return denied(err.message);
      setStale(err instanceof ApiError && err.status === 409);
      setError(err instanceof Error ? err.message : 'Could not save changes. Try again.');
    } finally { setBusy(false); }
  }
  return <dialog ref={dialog} aria-labelledby="edit-title" onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <header className="flex items-center justify-between border-b border-border px-5 py-2">
      <h2 id="edit-title">Edit access</h2>
      <Button variant="ghost" size="icon" disabled={busy} onClick={close} aria-label="Close editor">×</Button>
    </header>
    <div className="bg-muted px-5 py-4"><Person user={user} /></div>
    <form onSubmit={save}>
      <fieldset className="grid gap-2 p-5" disabled={busy || stale}>
        <Label htmlFor="role">Role</Label>
        <NativeSelect id="role" className="w-full" value={role} disabled={user.protectedAdmin} onChange={e => setRole(e.target.value as Role)}>
          {Object.entries(roleNames).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </NativeSelect>
        {user.protectedAdmin && <small>This account always has the admin role.</small>}
        <Label htmlFor="group" className="mt-3">Groups</Label>
        <div className="flex items-center gap-2">
          <Input id="group" list="group-options" value={draft} maxLength={50}
            disabled={groups.length >= 20} placeholder={groups.length >= 20 ? '20 groups assigned' : 'Choose or type a group'}
            onChange={e => setDraft(e.target.value)} onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add(); }
            }} />
          <datalist id="group-options">{suggestions.filter(g => !groups.includes(g)).map(g => <option key={g} value={g} />)}</datalist>
          <Button variant="outline" disabled={!label} type="button" onClick={add}>Add</Button>
        </div>
        <div className="flex flex-wrap gap-2">{groups.map(g =>
          <Button variant="secondary" size="sm" className="max-w-full wrap-anywhere" key={g} type="button" aria-label={'Remove ' + g}
            onClick={() => setGroups(groups.filter(v => v !== g))}>{g} ×</Button>)}</div>
      </fieldset>
      {error && <p role="alert" className="px-5 pb-4 text-destructive">{error}</p>}
      <footer className="flex flex-wrap justify-end gap-2 border-t border-border p-4">
        <Button variant="outline" disabled={busy} type="button" onClick={close}>Cancel</Button>
        {stale ? <Button type="button" onClick={reload}>Reload user details</Button> :
          <Button disabled={busy} type="submit">{busy ? 'Saving…' : 'Save changes'}</Button>}
      </footer>
    </form>
  </dialog>;
}

export function Users({ currentId, refreshAccount }: { currentId: string; refreshAccount: () => void }) {
  const editTrigger = useRef<HTMLButtonElement>(null);
  const filterControl = useRef<HTMLSelectElement>(null);
  const [reloadAttempt, setReloadAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  function reload() {
    setEditing(null);
    if (editing) restoreFocus();
    setLoading(true);
    setReloadAttempt(value => value + 1);
    refreshAccount();
  }
  const [data, setData] = useState<{users: User[]; total: number} | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState<User | null>(null);
  const [message, setMessage] = useState('');
  function denied(message: string) {
    setEditing(null);
    setData(null);
    setMessage('');
    setError(message);
    refreshAccount();
  }
  const onDenied = useEffectEvent(denied);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    api<{users: User[]; total: number}>('/api/admin/users', { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(err => {
        if (controller.signal.aborted) return;
        if (accessDenied(err)) onDenied(err.message);
        else setError(err instanceof ApiError ? err.message : 'Could not load users.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [reloadAttempt]);
  const users = data?.users || [];
  const term = query.trim().toLowerCase();
  const visible = users.filter(u => (!filter || u.role === filter) &&
    [u.name, u.email, u.username && '@' + u.username, ...u.groups].some(v => v?.toLowerCase().includes(term)))
    .sort((a, b) => a.name.localeCompare(b.name));
  function saved(user: User) {
    setEditing(null);
    if (user.id === currentId && user.role !== 'admin') return denied('Your role has changed.');
    setData(d => d && {...d, users: d.users.map(u => u.id === user.id ? user : u)});
    setMessage('Saved changes to ' + user.name + '.');
    restoreFocus();
  }
  function restoreFocus() {
    requestAnimationFrame(() => {
      const button = editTrigger.current;
      (button?.isConnected && !button.disabled ? button : filterControl.current)?.focus();
    });
  }
  return <div className="admin-ui access-directory"><header className="mast"><div className="mast-inner">
    <Link className="brand" to="/"><img src="/favicon.svg" width="32" height="32" alt="" />Madras Madhve Games</Link>
    <AdminNav />
  </div></header>
  <main className="directory-content"><h1>Users</h1><p className="mt-2 mb-6 text-muted-foreground">Manage account roles and groups.</p>
    {error && <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-card p-4 text-destructive">
      {error} <Button variant="outline" onClick={reload}>Reload users</Button>
    </div>}
    {!data && loading && <p role="status">Loading users…</p>}
    {data && <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm" aria-label="User directory">
      <div className="flex flex-wrap items-center justify-between gap-4 p-4 md:px-6">
        <div className="flex items-center gap-3"><h2>Directory</h2><Badge variant="secondary">{data.total}</Badge></div>
        <div className="flex w-full items-center gap-2 md:w-auto">
          <Input type="search" className="md:w-64" aria-label="Search users" placeholder="Search users" value={query} onChange={e => setQuery(e.target.value)} />
          <NativeSelect className="shrink-0" ref={filterControl} aria-label="Filter by role" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="">All roles</option>
            {Object.entries(roleNames).map(([key, name]) => <option value={key} key={key}>{name}</option>)}
          </NativeSelect>
        </div>
      </div>
      {message && <p role="status" className="bg-emerald-50 px-6 py-3 text-emerald-900 wrap-anywhere">{message}</p>}
      <div className="directory-row column-head" aria-hidden="true"><span>Name and contact</span><span>Role</span><span>Groups</span></div>
      <ul className="m-0 list-none p-0">{visible.map(u => <li className="directory-row" key={u.id}>
        <Person user={u} />
        <RoleBadge role={u.role} />
        <div className="row-groups flex min-w-0 flex-wrap items-center gap-1">{u.groups.length ? u.groups.map(g =>
          <Badge key={g} variant="outline" className="h-auto max-w-full rounded-md whitespace-normal wrap-anywhere">{g}</Badge>) : <small>No groups</small>}</div>
        <Button variant="outline" size="sm" className="edit" disabled={loading} aria-label={'Edit ' + u.name}
          onClick={event => { editTrigger.current = event.currentTarget; setEditing(u); setMessage(''); }}>Edit</Button>
      </li>)}</ul>
      {!visible.length && <div className="px-6 py-4">{users.length ? <>No matching users. <Button variant="link" onClick={() => { setQuery(''); setFilter(''); }}>Clear filters</Button></> : 'No users have registered yet.'}</div>}
    </section>}
    {editing && <AccessEditor user={editing} suggestions={[...new Set(users.flatMap(u => u.groups))].sort()}
      close={() => { setEditing(null); restoreFocus(); }} saved={saved} reload={reload} denied={denied} />}
  </main></div>;
}
