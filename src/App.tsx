import { useEffect, useState } from 'react';
import { ApiError, api, auth, type Config, type User } from './account';
import { GameArtwork } from './GameArtwork';
import { SignIn } from './SignIn';
import { Users } from './Users';
import { Link, useLocation, useNavigate } from 'react-router-dom';

export function App() {
  const { pathname: path } = useLocation();
  const navigate = useNavigate();
  const { data: session } = auth.useSession();
  const [profile, setProfile] = useState<User | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = () => setAttempt(value => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    setError('');
    async function load() {
      try {
        const { user } = await api<{ user: User }>('/api/me', options);
        if (controller.signal.aborted) return;
        setProfile(user);
        setConfig(null);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 401)) throw err;
        if (controller.signal.aborted) return;
        setProfile(null);
        const config = await api<Config>('/api/config', options);
        if (!controller.signal.aborted) setConfig(config);
      }
    }
    load().catch(() => {
      if (!controller.signal.aborted) setError('Could not load your account. Please try again.');
    });
    return () => controller.abort();
  }, [attempt, session?.session.id]);

  useEffect(() => {
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);

  useEffect(() => {
    if (profile && profile.role !== 'admin' && path === '/admin/users') navigate('/', { replace: true });
  }, [profile, path, navigate]);

  async function signOut() {
    setBusy(true);
    setError('');
    try {
      const result = await auth.signOut();
      if (result.error) throw result.error;
      setProfile(null);
      navigate('/', { replace: true });
      refresh();
    } catch {
      setError("Couldn't sign out. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const admin = profile?.role === 'admin';
  const directory = admin && path === '/admin/users';
  if (directory) return <Users key={profile.id} currentId={profile.id} refreshAccount={refresh} />;
  return <div className="page">
    {admin && <nav className="main-nav" aria-label="Main navigation">
      <Link to="/" aria-current="page">Home</Link>
      <Link to="/admin/users">Users</Link>
    </nav>}
    <main className={'welcome' + (config?.passwordSignIn ? ' with-password' : '')}>
      <div className="introduction">
        <h1 className="wordmark" aria-label="Madras Madhve Games"><span>madras</span><span>madhve</span></h1>
        <p className="brand-title" aria-hidden="true">Games</p>
      </div>
      <div className="artwork-panel"><GameArtwork /></div>
      <section className="sign-in" aria-label="Account"><div className="sign-in-content">
        {profile ? <>
          <h2>Signed in</h2>
          <p className="description">Your game master will let you know when it's time to play.</p>
          <p className="identity">Signed in as {profile.email}</p>
          <button className="google-button" disabled={busy} onClick={signOut}>{busy ? 'Signing out…' : 'Sign out'}</button>
        </> : config ? <SignIn config={config} onSuccess={refresh} />
          : !error && <p role="status">Loading your account…</p>}
        {error && <><p className="error" role="alert">{error}</p>
          {!profile && <button className="retry" onClick={refresh}>Try again</button>}</>}
      </div></section>
    </main>
  </div>;
}
