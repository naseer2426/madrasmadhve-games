import { useEffect, useState } from 'react';
import { createAuthClient } from 'better-auth/react';

const auth = createAuthClient();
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
function GamePieces() {
  return (
    <svg className="game-pieces" aria-hidden="true" viewBox="0 0 240 96">
      <path d="M26 67C65 95 170 9 216 39" fill="none" stroke="currentColor" strokeDasharray="3 7" />
      <g transform="translate(25 17) rotate(-12 30 30)">
        <rect width="60" height="60" rx="13" fill="#f8f6ee" />
        {[ [17, 17], [43, 17], [30, 30], [17, 43], [43, 43] ].map(([cx, cy]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="4" fill="#596438" />
        ))}
      </g>
      <circle cx="124" cy="58" r="27" fill="#858956" />
      <circle cx="124" cy="58" r="19" fill="none" stroke="#f8f6ee" strokeOpacity=".65" />
      <g transform="translate(174 13) rotate(13 22 28)">
        <rect width="44" height="56" rx="11" fill="#69387c" stroke="#cbb6d3" />
        <path d="M22 14l10 14-10 14-10-14z" fill="#f8f6ee" />
      </g>
    </svg>
  );
}
export function App() {
  const { data: session, isPending } = auth.useSession();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(
    new URLSearchParams(location.search).has('error')
      ? "Google sign-in didn't complete. Please try again."
      : '',
  );
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/config', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Unavailable');
        const config = (await response.json()) as { googleSignIn: boolean };
        setEnabled(config.googleSignIn);
      })
      .catch((err) => {
        if (err.name !== 'AbortError')
          setError(
            "We couldn't connect. Please refresh the page to try again.",
          );
      });
    return () => controller.abort();
  }, []);
  async function signIn() {
    setBusy(true);
    setError('');
    try {
      const result = await auth.signIn.social({
        provider: 'google',
        callbackURL: '/',
        errorCallbackURL: '/?error=sign_in_failed',
      });
      if (result.error) throw result.error;
    } catch {
      setError("Google sign-in didn't complete. Please try again.");
      setBusy(false);
    }
  }
  async function signOut() {
    setBusy(true);
    try {
      const result = await auth.signOut();
      if (result.error) throw result.error;
    } catch {
      setError("We couldn't sign you out. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page">
      <main className="welcome">
        <div className="brand-panel" role="img" aria-label="Madras Madhve Games">
          <div className="wordmark">
            <span>madras</span>
            <span>madhve</span>
          </div>
          <p className="brand-title">Games</p>
          <GamePieces />
        </div>
        <section className="sign-in" aria-labelledby="welcome-title">
          {session ? (
            <>
              <h1 id="welcome-title">Signed in</h1>
              <p className="description">
                Your game master will let you know when it's time to play.
              </p>
              <p className="identity">Signed in as {session.user.email}</p>
              <button
                className="google-button"
                onClick={signOut}
                disabled={busy}
              >
                {busy ? 'Signing out…' : 'Sign out'}
              </button>
            </>
          ) : (
            <>
              <h1 id="welcome-title">Sign in</h1>
              <p className="description">
                Use your Google account to join the games.
              </p>
              <button
                className="google-button"
                onClick={signIn}
                disabled={!enabled || busy || isPending}
              >
                <GoogleMark />
                <span>{busy ? 'Opening Google…' : 'Continue with Google'}</span>
              </button>
              <p className="account-note">
                {enabled === false
                  ? 'Sign-in opens soon. Please check back.'
                  : 'Your first sign-in creates your player account.'}
              </p>
            </>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </section>
      </main>
    </div>
  );
}
