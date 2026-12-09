import { useState, type FormEvent, type ComponentProps } from 'react';
import { auth, type Config } from './account';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { AccountError } from './ParticipantLayout';

function GoogleMark() {
  return (
    <svg className="size-5" aria-hidden="true" viewBox="0 0 24 24" width="20" height="20">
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

function AccountField({ label, hint, ...props }: ComponentProps<typeof Input> & { label: string; hint?: string }) {
  return <Label className="mt-4 grid gap-[5px] text-sm leading-[normal]">
    {label}{hint && <small className="text-[.833333em] font-normal">{hint}</small>}
    <Input className="h-11 rounded-md bg-white px-[11px] py-[9px]" {...props} />
  </Label>;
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
    {config.googleSignIn && <Button variant="welcome" size="welcome" onClick={google} disabled={!!busy}>
      <GoogleMark />{busy === 'google' ? 'Opening Google…' : 'Continue with Google'}
    </Button>}
    {config.passwordSignIn && <Card className="mt-4 border-0 p-[22px] text-left">
      <h3 className="font-serif text-[1.75rem] font-medium">Test accounts</h3>
      <p className="mt-1 mb-4 text-sm leading-[1.45] text-muted-foreground">Use a username and password to test the games.</p>
      <Tabs className="gap-0" value={register ? 'register' : 'signin'} onValueChange={value => { setRegister(value === 'register'); setError(''); }}>
        <TabsList className="h-auto w-full bg-[#eeefe6] group-data-[orientation=horizontal]/tabs:h-auto" aria-label="Account action">
          <TabsTrigger value="signin" disabled={!!busy} className="min-h-11 rounded-[5px] text-base text-[#454b36] data-[state=active]:bg-olive-active data-[state=active]:text-white">Sign in</TabsTrigger>
          <TabsTrigger value="register" disabled={!!busy} className="min-h-11 rounded-[5px] text-base text-[#454b36] data-[state=active]:bg-olive-active data-[state=active]:text-white">Register</TabsTrigger>
        </TabsList>
        <TabsContent value={register ? 'register' : 'signin'}>
      <form key={String(register)} onSubmit={submit}>
        <fieldset disabled={!!busy}>
          {register && <>
            <AccountField label="Display name" name="name" autoComplete="name" required />
            <AccountField label="Email" name="email" type="email" autoComplete="email" required />
          </>}
          <AccountField label="Username" name="username" autoCapitalize="none" spellCheck={false} autoComplete="username" required />
          <AccountField label="Password" hint={register ? 'At least 12 characters' : undefined} name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'}
              minLength={register ? 12 : undefined} required />
          <Button className="mt-5 min-h-11 w-full rounded-md py-2 text-[.9rem]" type="submit">{busy === 'password'
            ? register ? 'Creating account…' : 'Signing in…'
            : register ? 'Create test account' : 'Sign in'}</Button>
        </fieldset>
      </form>
        </TabsContent>
      </Tabs>
    </Card>}
    {!config.googleSignIn && !config.passwordSignIn && <p className="mt-3.5 text-xs leading-[1.7] text-secondary">Sign-in opens soon. Please check back.</p>}
    {error && <AccountError>{error}</AccountError>}
  </>;
}
