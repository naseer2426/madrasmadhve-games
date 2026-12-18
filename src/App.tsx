import { AdminTrivia } from './Trivia';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, auth, type Config, type User } from './account';
import { ParticipantLayout, AccountError } from './ParticipantLayout';
import { Button } from '@/components/ui/button';
import { SignIn } from './SignIn';
import { Users } from './Users';
import { useLocation, useNavigate } from 'react-router-dom';
import { Games } from './Games';
import { TeamHunt } from './TeamHunt';

export function App() {
  const { pathname: path } = useLocation();
  const navigate = useNavigate();
  const { data: session } = auth.useSession();
  const [profile, setProfile] = useState<User | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => setAttempt(value => value + 1), []);
  const denied = useCallback(() => { setProfile(null); refresh(); }, [refresh]);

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
    if (profile?.role === 'admin' && !['/admin/users', '/admin/game/control', '/admin/game/configuration', '/admin/trivia', '/admin/trivia/presentation'].includes(path))
      navigate('/admin/game/control', { replace: true });
    if (profile && profile.role !== 'admin' && path.startsWith('/admin')) navigate('/', { replace: true });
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
  if (directory) return <Users key={profile.id} currentId={profile.id} refreshAccount={refresh} signOut={signOut} signingOut={busy} accountError={error} />;
  if (admin && path.startsWith('/admin/trivia')) return <AdminTrivia key={profile.id} denied={denied} presentation={path.endsWith('/presentation')} signOut={signOut} signingOut={busy} accountError={error} />;
  if (admin) return <Games key={profile.id} configuration={path === '/admin/game/configuration'} denied={denied} signOut={signOut} signingOut={busy} accountError={error} />;
  if (profile) return <TeamHunt key={profile.id} denied={denied} leader={profile.role === 'leader'}>
    <p className="mb-3 text-xs wrap-anywhere">Signed in as {profile.email}</p>
    <Button variant="outline" disabled={busy} onClick={signOut}>{busy ? 'Signing out…' : 'Sign out'}</Button>
    {error && <AccountError>{error}</AccountError>}
  </TeamHunt>;
  return <ParticipantLayout passwordSignIn={Boolean(config?.passwordSignIn)}>
    {config ? <SignIn config={config} onSuccess={refresh} />
      : !error && <p role="status">Loading your account…</p>}
    {error && <><AccountError>{error}</AccountError>
      {!profile && <Button variant="outline" className="mt-2 text-primary" onClick={refresh}>Try again</Button>}</>}
  </ParticipantLayout>;
}
