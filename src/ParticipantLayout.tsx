import type { ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { GameArtwork } from './GameArtwork';
import { cn } from '@/lib/utils';

export function ParticipantLayout({ passwordSignIn, children }: { passwordSignIn: boolean; children: ReactNode }) {
  return <div className={cn('relative grid min-h-svh items-center p-12 before:pointer-events-none before:absolute before:inset-5 before:rounded-[20px] before:border before:border-[#d5d8bc40] max-welcome:h-svh max-welcome:px-7 max-welcome:py-8 max-welcome:before:inset-3 max-welcome:before:rounded-xl max-[360px]:px-[26px] max-[360px]:py-7',
    passwordSignIn && 'max-welcome:h-auto max-welcome:px-7 max-welcome:pt-12 max-welcome:pb-10')}>
    <main className={cn('mx-auto grid w-full max-w-295 grid-cols-[.9fr_1.1fr] grid-rows-[1fr_auto_auto_1fr] items-center gap-x-8 max-welcome:h-full max-welcome:min-h-0 max-welcome:max-w-110 max-welcome:grid-cols-1 max-welcome:grid-rows-[auto_minmax(100px,1fr)_auto] max-welcome:gap-0',
      passwordSignIn && 'max-welcome:h-auto max-welcome:grid-rows-[auto]')}>
      <div className={cn('row-start-2 text-center max-welcome:row-start-1', passwordSignIn && 'max-welcome:row-auto')}>
        <h1 className={cn('mx-auto w-fit font-serif text-[clamp(5rem,8vw,7.5rem)] leading-[.8] font-normal tracking-[-.055em] max-welcome:text-[clamp(4.25rem,17vw,5.5rem)] max-[360px]:text-6xl', passwordSignIn && 'welcome:text-[5.5rem] max-welcome:text-6xl')} aria-label="Madras Madhve Games"><span className="block">madras</span><span className="ml-[.4em] block">madhve</span></h1>
        <p className={cn('mt-7 font-serif text-[1.75rem] leading-none max-welcome:mt-[18px] max-welcome:text-[1.375rem] max-[360px]:mt-4', passwordSignIn && 'max-welcome:mt-2.5')} aria-hidden="true">Games</p>
      </div>
      <div className={cn('col-start-2 row-[1/5] min-w-0 max-welcome:col-start-1 max-welcome:row-start-2 max-welcome:row-end-auto max-welcome:my-1.5 max-welcome:-mx-3 max-welcome:grid max-welcome:min-h-0 max-welcome:place-items-center max-welcome:self-stretch', passwordSignIn && 'max-welcome:row-auto max-welcome:m-0 max-welcome:self-auto')}>
        <GameArtwork className={cn('block h-auto max-h-[calc(100svh-96px)] w-full max-welcome:h-full max-welcome:max-h-90 max-welcome:max-w-90', passwordSignIn && 'max-welcome:h-auto max-welcome:max-h-none max-welcome:max-w-[170px]')} />
      </div>
      <section className={cn('row-start-3 pt-10 text-center [&_h2]:mb-[18px] [&_h2]:text-base [&_h2]:leading-[1.4] [&_h2]:font-normal [&_h2]:text-secondary max-welcome:p-0 max-welcome:[&_h2]:mb-3.5', passwordSignIn && 'welcome:pt-6 max-welcome:row-auto max-welcome:pb-2')} aria-label="Account">
        <div className="mx-auto max-w-85">{children}</div>
      </section>
    </main>
  </div>;
}

export function AccountError({ children }: { children: ReactNode }) {
  return <Alert className="mt-5 border-lavender bg-primary p-3 text-center text-[.85rem] leading-[1.6] text-paper">{children}</Alert>;
}

export function Description({ children }: { children: ReactNode }) {
  return <p className="mb-5 text-[.9375rem] leading-[1.7] text-secondary">{children}</p>;
}
