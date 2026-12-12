'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { portalText as text } from './text';
import styles from './portal.module.css';

const paths = {
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  close: 'm6 6 12 12M6 18 18 6',
  plus: 'M5 12h14M12 5v14',
  enter: 'M14 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5M3 12h12m-5-5 5 5-5 5',
  menu: 'M3 5h18M3 12h18M3 19h18',
  book: 'M12 6q-4-3-10-1v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  shield: 'M12 2 3.5 5.5v5q0 7 8.5 11.5 8.5-4.5 8.5-11.5v-5L12 2ZM9 12l2 2 4-4',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  chart: 'M3 3v18h18M8 16v-4m5 4V6m5 10V9',
  calculator: 'M5 2.5h14q1 0 1 1v17q0 1-1 1H5q-1 0-1-1v-17q0-1 1-1ZM8 7h8m-8 5h.1m3.9 0h.1m3.9 0h.1M8 16h.1m3.9 0h.1m3.9 0h.1',
  copy: 'M9 9h12v12H9zM15 5V3H3v12h2',
  check: 'm5 12 4 4L20 5',
  trophy: 'M7 3h10v6a5 5 0 0 1-10 0ZM7 5H2q0 7 6 7m9-7h5q0 7-6 7m-4 2v4m-4 3h8m-6 0v-2h4v2',
};

export function Icon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

export function PortalDialog({ title, closeLabel, onClose, children }: {
  title: string; closeLabel: string; onClose: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector('input')?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className={styles.dialog} aria-label={title} onCancel={onClose}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={styles.dialogContent}>
        <div className={styles.dialogTitle}>
          <h2>{title}</h2>
          <button type="button" onClick={onClose} aria-label={closeLabel}><Icon name="close" /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Portal({ active, children }: { active?: 'home' | 'tools'; children: ReactNode }) {
  const [guide, setGuide] = useState(false);
  const [menu, setMenu] = useState<'games' | 'mobile' | null>(null);
  const header = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!menu) return;
    function dismiss(event: Event) {
      if (!header.current?.contains(event.target as Node)) setMenu(null);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenu(null);
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [menu]);

  function toggleMenu(button: HTMLButtonElement, value: 'games' | 'mobile') {
    trigger.current = button;
    setMenu(menu === value ? null : value);
  }

  return (
    <div className={styles.shell}>
      <header ref={header} className={styles.header}>
        <div className={styles.bar}>
          <a className={styles.logo} href="/" aria-label="YGO Cube">
            <svg width="38" height="42" viewBox="0 0 38 42" fill="currentColor" aria-hidden="true">
              <path fill="#9bdeff" d="M19 1 36.5 11 19 21 1.5 11 8 7.3 19 13.5 23.6 11 12.6 4.7Z"/>
              <path fill="#46aaff" d="M1.5 13.8 17.8 23v7l-10-5.7V30l10 5.8V42L1.5 32.6Z"/>
              <path fill="#2671ec" d="m20.2 23 16.3-9.2v18.8L20.2 42v-6.2l10-5.8v-5.7l-10 5.7Z"/>
            </svg>
            <span>YGO <b>Cube</b></span>
          </a>
          <button className={styles.mobileMenu} type="button" aria-label={text.menu}
            aria-expanded={menu === 'mobile'} onClick={e => toggleMenu(e.currentTarget, 'mobile')}>
            <Icon name={menu === 'mobile' ? 'close' : 'menu'} size={23} />
          </button>
          <nav className={styles.nav} aria-label={text.navigation} data-open={menu === 'mobile'}>
            <a href="/" aria-current={active === 'home' ? 'page' : undefined}>{text.home}</a>
            <a href="/duel">{text.duel}</a>
            <a href="/duel/decks">{text.decks}</a>
            <div className={styles.games}>
              <button type="button" aria-expanded={menu === 'games'} onClick={e => toggleMenu(e.currentTarget, 'games')}>
                {text.games}<Icon name="down" size={15} />
              </button>
              <div className={styles.gameLinks} data-open={menu === 'games'}>
                <a href="/games/guess">{text.guess}</a>
                <a href="/games/dg/">{text.draw}</a>
              </div>
            </div>
            <a href="/tools" aria-current={active === 'tools' ? 'page' : undefined}>{text.tools}</a>
            <a href="/admin" className={styles.mobileAdmin}>{text.admin}</a>
          </nav>
          <div className={styles.actions}>
            <button type="button" aria-label={text.guide} onClick={() => { setGuide(true); setMenu(null); }}>
              <Icon name="book" size={18} /><span>{text.guide}</span>
            </button>
            <a className={styles.admin} href="/admin"><Icon name="shield" size={18} />{text.admin}</a>
          </div>
        </div>
      </header>
      {children}
      {guide && (
        <PortalDialog title={text.guide} closeLabel={text.close} onClose={() => setGuide(false)}>
          <ol className={styles.steps}>
            {text.guideSteps.map(([title, description], index) => (
              <li key={title}><span>0{index + 1}</span><div><b>{title}</b><p>{description}</p></div></li>
            ))}
          </ol>
        </PortalDialog>
      )}
    </div>
  );
}

export function CopyButton({ value }: { value: string }) {
  const [status, setStatus] = useState<'copied' | 'copyFailed' | 'copy'>('copy');
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus('copied');
    } catch {
      setStatus('copyFailed');
    }
  }
  return (
    <button type="button" className={styles.link} onClick={copy} aria-live="polite">
      <Icon name={status === 'copied' ? 'check' : 'copy'} size={16} />{text[status]}
    </button>
  );
}
