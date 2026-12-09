import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, type Role, type User } from './account';
import { AdminLayout, type AdminLayoutProps } from './AdminLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { NativeSelect } from '@/components/ui/native-select';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Card } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';

const roleNames = { admin: 'Admin', leader: 'Leader', player: 'Player' };

function RoleBadge({ role }: { role: Role }) {
  const colors = { admin: 'bg-primary/10 text-primary', leader: 'bg-secondary text-foreground', player: 'bg-muted text-muted-foreground' };
  return <Badge variant="secondary" className={colors[role]}>{roleNames[role]}</Badge>;
}

function InitialsAvatar({ name }: { name: string }) {
  const words = name.trim().split(/\s+/);
  const initials = [words[0], ...(words.length > 1 ? [words[words.length - 1]] : [])]
    .map(word => Array.from(word)[0]).join('').toUpperCase();
  const tones = ['bg-secondary text-olive', 'bg-[#eeefe6] text-foreground', 'bg-[#eaece0] text-olive', 'bg-lilac text-primary'];
  return <Avatar className="size-10 rounded-xl after:hidden" aria-hidden="true"><AvatarFallback className={'rounded-xl text-base font-bold ' + tones[(name.codePointAt(0) || 0) % 4]}>{initials}</AvatarFallback></Avatar>;
}

function Person({ user }: { user: User }) {
  return <div className="max-nav:col-span-2 flex min-w-0 items-center gap-3 wrap-anywhere">
    <InitialsAvatar name={user.name} />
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
  const [role, setRole] = useState(user.role);
  const [groups, setGroups] = useState(user.groups);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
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
  return <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
    <DialogContent showCloseButton={false} className="[&_small]:block [&_small]:text-[.833333em] [&_small]:leading-[1.45] [&_small]:text-muted-foreground"
      onInteractOutside={event => event.preventDefault()} onEscapeKeyDown={event => { if (busy) event.preventDefault(); }} onCloseAutoFocus={event => event.preventDefault()}>
    <DialogDescription className="sr-only">Change the role and groups for {user.name}.</DialogDescription>
    <header className="flex items-center justify-between border-b border-border px-5 py-2">
      <DialogTitle className="text-[1.2rem] leading-[normal] font-bold tracking-[-.035em]">Edit access</DialogTitle>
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
      {error && <Alert variant="destructive" className="rounded-none border-0 px-5 pt-0 pb-4 text-base">{error}</Alert>}
      <footer className="flex flex-wrap justify-end gap-2 border-t border-border p-4">
        <Button variant="outline" disabled={busy} type="button" onClick={close}>Cancel</Button>
        {stale ? <Button type="button" onClick={reload}>Reload user details</Button> :
          <Button disabled={busy} type="submit">{busy ? 'Saving…' : 'Save changes'}</Button>}
      </footer>
    </form>
    </DialogContent>
  </Dialog>;
}

const directoryRow = 'grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 border-t border-border px-4 py-3.5 nav:grid-cols-[minmax(0,1.4fr)_minmax(74px,.43fr)_minmax(0,1fr)_52px] nav:gap-[18px] nav:px-6 nav:py-[15px]';

export function Users({ currentId, refreshAccount, ...layout }: { currentId: string; refreshAccount: () => void } & Omit<AdminLayoutProps, 'children'>) {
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
  return <AdminLayout {...layout}><h1>Users</h1><p className="mt-2 mb-6 text-muted-foreground">Manage account roles and groups.</p>
    {error && <Alert variant="destructive" className="mb-4 flex flex-wrap items-center gap-3 p-4 text-base">
      {error} <Button variant="outline" onClick={reload}>Reload users</Button>
    </Alert>}
    {!data && loading && <p role="status">Loading users…</p>}
    {data && <Card className="overflow-hidden shadow-sm" role="region" aria-label="User directory">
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
      {message && <Alert role="status" className="rounded-none border-0 bg-secondary px-6 py-3 text-base text-foreground wrap-anywhere">{message}</Alert>}
      <div className={directoryRow + " hidden bg-muted py-2.5 text-[.8rem] font-bold text-muted-foreground nav:grid nav:py-2.5"} aria-hidden="true"><span>Name and contact</span><span>Role</span><span>Groups</span></div>
      <ul className="m-0 list-none p-0">{visible.map(u => <li className={directoryRow} key={u.id}>
        <Person user={u} />
        <RoleBadge role={u.role} />
        <div className="max-nav:col-start-2 max-nav:col-end-[-1] flex min-w-0 flex-wrap items-center gap-1">{u.groups.length ? u.groups.map(g =>
          <Badge key={g} variant="outline" className="h-auto max-w-full rounded-md whitespace-normal wrap-anywhere">{g}</Badge>) : <small>No groups</small>}</div>
        <Button variant="outline" size="sm" className="max-nav:col-start-3 max-nav:row-start-1" disabled={loading} aria-label={'Edit ' + u.name}
          onClick={event => { editTrigger.current = event.currentTarget; setEditing(u); setMessage(''); }}>Edit</Button>
      </li>)}</ul>
      {!visible.length && <div className="px-6 py-4">{users.length ? <>No matching users. <Button variant="link" onClick={() => { setQuery(''); setFilter(''); }}>Clear filters</Button></> : 'No users have registered yet.'}</div>}
    </Card>}
    {editing && <AccessEditor user={editing} suggestions={[...new Set(users.flatMap(u => u.groups))].sort()}
      close={() => { setEditing(null); restoreFocus(); }} saved={saved} reload={reload} denied={denied} />}
  </AdminLayout>;
}
