'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { GUESS_PATH } from './guess-client';
import { guessText } from './guess-text';

export function GuessFrame({ children, lobby }: {
  children: ReactNode;
  lobby?: { href: string; label: string };
}) {
  return (
    <main className="guess-shell">
      <header className="guess-nav">
        <div className="flex flex-wrap items-center gap-2 sm:gap-4">
          <Link href="/" className="guess-brand">YGO CUBE</Link>
          <Link href={lobby?.href ?? GUESS_PATH} className="guess-nav-link">{lobby?.label ?? guessText.lobby}</Link>
          <Link href={`${GUESS_PATH}/pools`} className="guess-nav-link">{guessText.pools}</Link>
        </div>
      </header>
      {children}
    </main>
  );
}
