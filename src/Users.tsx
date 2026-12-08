import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, type Role, type User } from './account';
import './directory.css';
import { Link } from 'react-router-dom';
const roleNames = { admin: 'Admin', leader: 'Leader', player: 'Player' };

function RoleBadge({ role }: { role: Role }) {
  return <span className={'role ' + role}>{roleNames[role]}</span>;
}

function Avatar({ name }: { name: string }) {
  const words = name.trim().split(/\s+/);
  const initials = [words[0], ...(words.length > 1 ? [words[words.length - 1]] : [])]
    .map(word => Array.from(word)[0]).join('').toUpperCase();
  return <span className={'avatar tone-' + ((name.codePointAt(0) || 0) % 4)} aria-hidden="true">{initials}</span>;
}

function AccessEditor({ user, suggestions, close, saved, reload }: {
  user: User; suggestions: string[]; close: () => void; saved: (user: User) => void; reload: () => void;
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
      if (err instanceof ApiError && [401, 403].includes(err.status)) return reload();
      setStale(err instanceof ApiError && err.status === 409);
      setError(err instanceof Error ? err.message : 'Could not save changes. Try again.');
    } finally { setBusy(false); }
  }
  return <dialog ref={dialog} aria-labelledby="edit-title" onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <div className="editor-head"><h2 id="edit-title">Edit access</h2><button className="close" disabled={busy} onClick={close} aria-label="Close editor">×</button></div>
    <div className="edit-person"><Avatar name={user.name} /><div><strong>{user.name}</strong><small>{user.email}</small></div></div>
    <form onSubmit={save}><fieldset disabled={busy || stale}>
      <label>Role<select value={role} disabled={user.protectedAdmin} onChange={e => setRole(e.target.value as Role)}>
        {Object.entries(roleNames).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select></label>
      {user.protectedAdmin && <small>This account always has the admin role.</small>}
      <label htmlFor="group">Groups</label>
      <div className="group-entry"><input id="group" list="group-options" value={draft} maxLength={50}
        disabled={groups.length >= 20} placeholder={groups.length >= 20 ? '20 groups assigned' : 'Choose or type a group'}
        onChange={e => setDraft(e.target.value)} onKeyDown={e => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add(); }
        }} />
        <datalist id="group-options">{suggestions.filter(g => !groups.includes(g)).map(g => <option key={g} value={g} />)}</datalist>
        <button disabled={!label} type="button" onClick={add}>Add</button></div>
      <div className="chips">{groups.map(g => <button className="chip" key={g} type="button" aria-label={'Remove ' + g}
        onClick={() => setGroups(groups.filter(v => v !== g))}>{g} ×</button>)}</div>
    </fieldset>
    {error && <p role="alert" className="error">{error}</p>}
    <footer><button disabled={busy} type="button" onClick={close}>Cancel</button>
      {stale ? <button className="action" type="button" onClick={reload}>Reload user details</button> :
        <button className="action" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>}</footer></form>
  </dialog>;
}

export function Users({ currentId, refreshAccount }: { currentId: string; refreshAccount: () => void }) {
  const filterControl = useRef<HTMLSelectElement>(null);
  const [reloadAttempt, setReloadAttempt] = useState(0);
  const reload = () => { setEditing(null); setReloadAttempt(value => value + 1); refreshAccount(); };
  const [data, setData] = useState<{users: User[]; total: number} | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState<User | null>(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    api<{users: User[]; total: number}>('/api/admin/users', {signal: controller.signal}).then(setData).catch(err => {
      if (!controller.signal.aborted) setError(err instanceof ApiError ? err.message : 'Could not load users.');
    });
    return () => controller.abort();
  }, [reloadAttempt]);
  const users = data?.users || [];
  const term = query.trim().toLowerCase();
  const visible = users.filter(u => (!filter || u.role === filter) &&
    [u.name, u.email, u.username && '@' + u.username, ...u.groups].some(v => v?.toLowerCase().includes(term)))
    .sort((a, b) => a.name.localeCompare(b.name));
  function saved(user: User) {
    setEditing(null);
    if (user.id === currentId && user.role !== 'admin') return refreshAccount();
    setData(d => d && {...d, users: d.users.map(u => u.id === user.id ? user : u)});
    setMessage('Saved changes to ' + user.name + '.');
    requestAnimationFrame(() => {
      const target = [...document.querySelectorAll<HTMLButtonElement>('.access-directory button.edit')]
        .find(button => button.dataset.userId === user.id);
      (target || filterControl.current)?.focus();
    });
  }
  return <div className="access-directory"><header className="mast"><div className="mast-inner">
    <Link className="brand" to="/"><img src="/favicon.svg" width="32" height="32" alt="" />Madras Madhve Games</Link>
    <nav aria-label="Main navigation"><Link to="/">Home</Link><Link to="/admin/users" aria-current="page">Users</Link></nav>
  </div></header><main className="container"><h1>Users</h1><p className="subtitle">Manage account roles and groups.</p>
    {error ? <div className="error" role="alert">{error} <button onClick={reload}>Reload users</button></div> :
      !data ? <p role="status">Loading users…</p> : <section className="panel list-panel" aria-label="User directory">
        <div className="tools"><div className="directory-title"><h2>Directory</h2><span>{data.total}</span></div>
          <div className="filters"><div className="search"><input type="search" aria-label="Search users" placeholder="Search users" value={query} onChange={e => setQuery(e.target.value)} /></div>
          <select ref={filterControl} aria-label="Filter by role" value={filter} onChange={e => setFilter(e.target.value)}><option value="">All roles</option>
            {Object.entries(roleNames).map(([key, name]) => <option value={key} key={key}>{name}</option>)}</select></div></div>
        {message && <p role="status" className="saved">{message}</p>}
        <div className="row column-head" aria-hidden="true"><span>Name and contact</span><span>Role</span><span>Groups</span><span /></div>
        <ul className="roster">{visible.map(u => <li className="row" key={u.id}>
          <div className="person"><Avatar name={u.name} /><div><strong>{u.name}</strong><small>{u.email}</small>{u.username && <small>@{u.username}</small>}</div></div>
          <RoleBadge role={u.role} /><div className="chips">{u.groups.length ? u.groups.map(g => <span key={g} className="chip">{g}</span>) : <small>No groups</small>}</div>
          <button className="edit" data-user-id={u.id} aria-label={'Edit ' + u.name} onClick={() => { setEditing(u); setMessage(''); }}>Edit</button>
        </li>)}</ul>
        {!visible.length && <div className="empty">{users.length ? <>No matching users. <button onClick={() => { setQuery(''); setFilter(''); }}>Clear filters</button></> : 'No users have registered yet.'}</div>}
      </section>}
    {editing && <AccessEditor user={editing} suggestions={[...new Set(users.flatMap(u => u.groups))].sort()} close={() => setEditing(null)} saved={saved} reload={reload} />}
  </main></div>;
}
