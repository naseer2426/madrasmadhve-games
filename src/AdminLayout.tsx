import type { ReactNode } from 'react';
import { AdminNav } from './AdminNav';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';

export type AdminLayoutProps = {
  children: ReactNode;
  signOut: () => void;
  signingOut: boolean;
  accountError: string;
};

export function AdminLayout({ children, signOut, signingOut, accountError }: AdminLayoutProps) {
  return <div className="min-h-svh bg-muted text-foreground [&_h1]:text-[clamp(2.15rem,4vw,3rem)] [&_h1]:leading-[1.12] [&_h1]:font-bold [&_h1]:tracking-[-.055em] [&_h2]:text-[1.2rem] [&_h2]:font-bold [&_h2]:tracking-[-.035em] [&_small]:block [&_small]:text-[.833333em] [&_small]:leading-[1.45] [&_small]:text-muted-foreground">
    <header className="bg-olive text-paper">
      <div className="mx-auto grid min-h-18 max-w-296 grid-cols-[minmax(0,1fr)_auto] items-center px-4 pt-2 nav:flex nav:gap-[42px] nav:px-8 nav:pt-0">
        <span className="col-span-full inline-flex min-h-11 items-center text-[1.04rem] font-bold tracking-[-.035em] nav:text-[1.18rem]">Madras Madhve Games</span>
        <AdminNav />
        <Button variant="ghost" className="ml-auto" onClick={signOut} disabled={signingOut}>{signingOut ? 'Signing out…' : 'Sign out'}</Button>
      </div>
    </header>
    <main className="mx-auto max-w-296 px-4 py-7 nav:px-8 nav:pt-11 nav:pb-16">
      {accountError && <Alert variant="destructive" className="mb-4 p-4 text-base">{accountError}</Alert>}
      {children}
    </main>
  </div>;
}
