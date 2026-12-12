'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Icon, Portal, PortalDialog } from '@/components/portal/Portal';
import type { PublicMeta } from '@ygocube/shared';
import { api } from '@/lib/api';
import { portalText as text } from '@/components/portal/text';
import ui from '@/components/portal/portal.module.css';
import { tournamentPath } from '@/lib/tournamentEntry';
import styles from './home.module.css';

const modes = [
  { key: 'duel', hint: '与好友在线对战', href: '/duel' },
  { key: 'decks', hint: '编辑和管理卡组', href: '/duel/decks' },
  { key: 'guess', hint: '根据线索猜卡名', href: '/games/guess' },
  { key: 'draw', hint: '画出卡片让好友猜', href: '/games/dg/' },
] as const;

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
});

function CatalogTime() {
  const [updatedAt, setUpdatedAt] = useState<string | null>();
  const [version, setVersion] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api<PublicMeta>('/meta', { identity: null, signal })
      .then(({ cardPoolUpdatedAt, cardPoolVersion }) => {
        if (signal.aborted) return;
        setVersion(cardPoolVersion ?? undefined);
        setUpdatedAt(cardPoolUpdatedAt && Number.isFinite(Date.parse(cardPoolUpdatedAt)) ? cardPoolUpdatedAt : null);
      })
      .catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);

  return (
    <div className={styles.updated} title="主卡库和扩展卡库的最近更新时间（北京时间）">
      {version && <span className={styles.version} title={version}>版本 {version}</span>}
      <Icon name="clock" size={16} />总卡池更新
      {failed ? <button type="button" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>重试</button>
        : updatedAt ? <time dateTime={updatedAt}>{dateFormat.format(new Date(updatedAt))}</time>
          : <span>{updatedAt === undefined ? '读取中…' : '暂无记录'}</span>}
    </div>
  );
}

export default function HomePage() {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const [invalid, setInvalid] = useState(false);

  function enter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('invitation');
    const path = tournamentPath(String(value), location.origin);
    if (!path) {
      setInvalid(true);
      return;
    }
    router.push(path);
  }

  return (
    <Portal active="home">
      <main className={styles.home}>
        <section className={styles.hero}>
          <div className={ui.wrap}>
            <div className={styles.eyebrow}>
              <svg width="26" height="26" viewBox="0 0 26 26" fill="currentColor" aria-hidden="true">
                <path d="M13 0q1.4 11.6 13 13-11.6 1.4-13 13Q11.6 14.4 0 13 11.6 11.6 13 0Z"/>
                <path d="M20 1q.5 4.5 5 5-4.5.5-5 5-.5-4.5-5-5 4.5-.5 5-5Z"/>
              </svg>
              游戏王卡牌竞技
            </div>
            <h1>{text.headline.map(word => <span key={word}>{word}</span>)}</h1>
            <p>{text.intro}</p>
            <div className={styles.ctas}>
              <button type="button" className={ui.primary} onClick={() => { setInvalid(false); setJoining(true); }}>
                <Icon name="enter" />{text.join}
              </button>
              <a className={ui.secondary} href="/create-tournament"><Icon name="plus" />{text.create}</a>
            </div>
          </div>
        </section>

        <section className={ui.wrap} aria-labelledby="quick-title">
          <div className={styles.sectionTitle}>
            <h2 id="quick-title"><Icon name="grid" size={22} />{text.quick}</h2>
            <CatalogTime />
          </div>
          <div className={styles.tiles}>
            {modes.map(({ key, hint, href }) => (
              <a key={key} href={href} className={styles.tile} data-mode={key}>
                <div>
                  <h3>{text[key]}</h3>
                  <span>{hint}</span>
                </div>
                <Icon name="arrow" size={21} />
              </a>
            ))}
          </div>
        </section>
      </main>
      {joining && (
        <PortalDialog title={text.join} closeLabel={text.close} onClose={() => setJoining(false)}>
          <form onSubmit={enter} className={ui.stack}>
            <label className={ui.field}>
              {text.invitation}
              <input name="invitation" placeholder={text.example} autoComplete="off" maxLength={512} dir="ltr"
                onChange={() => setInvalid(false)} aria-invalid={invalid} aria-describedby={invalid ? 'invitation-error' : undefined} />
            </label>
            {invalid && <p role="alert" id="invitation-error" className={ui.error}>{text.invalid}</p>}
            <button className={ui.primary}>{text.next}<Icon name="arrow" size={18} /></button>
          </form>
        </PortalDialog>
      )}
    </Portal>
  );
}
