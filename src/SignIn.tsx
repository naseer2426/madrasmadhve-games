import { useState, type FormEvent } from 'react';
import { auth, type Config } from './account';

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20">
      <path
        fill="#4285F4"
        d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.33 2.98-7.36Z"
      />
      <path
        fill="#34A853"
        d="M12 22c2.7 0 4.96-.9 6.62-2.41l-3.24-2.51c-.9.6-2.04.96-3.38.96-2.6 0-4.8-1.76-5.59-4.12H3.06v2.59A10 10 0 0 0 12 22Z"
      />
      <path
        fill="#FBBC05"
        d="M6.41 13.92A6 6 0 0 1 6.1 12c0-.67.12-1.32.31-1.92V7.49H3.06A10 10 0 0 0 2 12c0 1.61.39 3.14 1.06 4.51l3.35-2.59Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.96c1.47 0 2.79.5 3.82 1.49l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.94 5.49l3.35 2.59C7.2 7.72 9.4 5.96 12 5.96Z"
      />
    </svg>
  );
}

export function SignIn({ config, onSuccess }: { config: Config; onSuccess: () => void }) {
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState<'google' | 'password' | null>(null);
  const [error, setError] = useState(new URLSearchParams(location.search).has('error')
    ? "Google sign-in didn't complete. Please try again." : '');

  async function google() {
    setBusy('google');
    setError('');
    try {
      const result = await auth.signIn.social({
        provider: 'google', callbackURL: '/', errorCallbackURL: '/?error=sign_in_failed',
      });
      if (result.error) throw result.error;
    } catch {
      setError("Google sign-in didn't complete. Please try again.");
      setBusy(null);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const value = (key: string) => String(fields.get(key) ?? '');
    const credentials = { username: value('username').trim(), password: value('password') };
    setBusy('password');
    setError('');
    try {
      const result = register
        ? await auth.signUp.email({ ...credentials, email: value('email').trim(), name: value('name').trim() })
        : await auth.signIn.username(credentials);
      if (result.error) {
        setError(result.error.message || 'Check your account details and try again.');
      } else {
        onSuccess();
      }
    } catch {
      setError('Could not connect. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  return <>
    <h2 id="welcome-title">Join the games</h2>
    {config.googleSignIn && <button className="google-button" onClick={google} disabled={!!busy}>
      <GoogleMark />{busy === 'google' ? 'Opening Google…' : 'Continue with Google'}
    </button>}
    {config.passwordSignIn && <section className="test-access">
      <h3>Test accounts</h3>
      <p>Use a username and password to test the games.</p>
      <div className="mode-switch" aria-label="Account action" role="group">
        {['Sign in', 'Register'].map(label => <button key={label} type="button"
          disabled={!!busy} aria-pressed={register === (label === 'Register')}
          onClick={() => { setRegister(label === 'Register'); setError(''); }}>{label}</button>)}
      </div>
      <form key={String(register)} onSubmit={submit}>
        <fieldset disabled={!!busy}>
          {register && <>
            <label>Display name<input name="name" autoComplete="name" required /></label>
            <label>Email<input name="email" type="email" autoComplete="email" required /></label>
          </>}
          <label>Username<input name="username" autoCapitalize="none" spellCheck={false} autoComplete="username" required /></label>
          <label>Password{register && <small>At least 12 characters</small>}
            <input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'}
              minLength={register ? 12 : undefined} required />
          </label>
          <button className="action" type="submit">{busy === 'password'
            ? register ? 'Creating account…' : 'Signing in…'
            : register ? 'Create test account' : 'Sign in'}</button>
        </fieldset>
      </form>
    </section>}
    {!config.googleSignIn && !config.passwordSignIn && <p className="account-note">Sign-in opens soon. Please check back.</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </>;
}
