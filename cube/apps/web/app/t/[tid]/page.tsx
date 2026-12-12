'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useParams, useRouter } from 'next/navigation';
import type { TournamentConfig, TournamentPhase } from '@ygocube/shared';
import { ApiError, api, apiErrorCode, encodePathSegment, readIdentity, readableApiError, storeToken } from '@/lib/api';
import { CopyButton, Icon, Portal } from '@/components/portal/Portal';
import { portalText as text } from '@/components/portal/text';
import ui from '@/components/portal/portal.module.css';
import styles from './entry.module.css';

interface TournamentSummary {
  name: string;
  config: TournamentConfig;
  status: TournamentPhase;
  frozen: boolean;
  players: { playerId: string }[];
}

export default function TournamentEntryPage() {
  const { tid } = useParams<{ tid: string }>()!;
  return <TournamentEntry key={tid} tid={tid} />;
}

function TournamentEntry({ tid }: { tid: string }) {
  const router = useRouter();
  const path = '/t/' + encodePathSegment(tid);
  const [info, setInfo] = useState<TournamentSummary | null>(null);
  const [retry, setRetry] = useState(0);
  const [loadError, setLoadError] = useState<'missing' | 'offline' | null>(null);
  const [playerId, setPlayerId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [saved, setSaved] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api<TournamentSummary>(path, { identity: null, signal }).then(summary => {
      if (signal.aborted) return;
      const pid = readIdentity(tid)?.pid;
      if (pid && summary.players.some(p => p.playerId === pid)) setSaved(pid);
      setInfo(summary);
    }).catch(e => {
      if (!signal.aborted) setLoadError(e instanceof ApiError && (e.status === 404 || e.code === 'TOURNAMENT_NOT_FOUND') ? 'missing' : 'offline');
    });
    return () => controller.abort();
  }, [path, retry, tid]);

  const pid = playerId.trim();
  const playerPage = (id: string) => path + '/draft/' + encodePathSegment(id);
  const registered = info?.players.some(p => p.playerId === pid);
  const full = info && info.players.length >= info.config.maxPlayers;
  const closed = info?.frozen || info?.status !== 'registration' || full;

  async function findRegistration() {
    const latest = await api<TournamentSummary>(path, { identity: null });
    setInfo(latest);
    if (!latest.players.some(p => p.playerId === pid)) return false;
    router.push(playerPage(pid));
    return true;
  }

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !info) return;
    if (!/^[\x20-\x7E]{1,19}$/.test(pid) || pid.includes('$')) {
      setError(text.playerError);
      return;
    }
    // Returning players verify their token on the player page, including on another device.
    if (registered) {
      router.push(playerPage(pid));
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (closed) {
        // Recheck the roster in case the player joined in another tab after the first load.
        if (!await findRegistration()) setError(text.unknown);
        return;
      }
      const result = await api<{ token: string }>(path + '/join', {
        method: 'POST', identity: null, body: { player_id: pid, display_name: displayName.trim() || pid },
      });
      setToken(result.token);
      setSaved(pid);
      storeToken(tid, pid, result.token);
    } catch (e) {
      // Another registration may have claimed the ID or filled the last seat.
      if (['ALREADY_JOINED', 'TOURNAMENT_FULL', 'WRONG_PHASE'].includes(apiErrorCode(e))) {
        try {
          if (await findRegistration()) return;
        } catch { /* Preserve the original registration error. */ }
      }
      const fallback = closed ? text.offline : text.failed;
      setError(readableApiError(e, fallback));
    } finally {
      setBusy(false);
    }
  }

  const count = (info?.players.length ?? 0) + (token ? 1 : 0);
  const phase = info && (info.frozen ? text.frozen
    : info.status === 'registration' && count >= info.config.maxPlayers ? text.full : text.status[info.status]);

  return (
    <Portal>
      <main className={ui.subpage}>
        <div className={styles.entry}>
          {!info ? (
            <section className={ui.panel + ' ' + ui.stack}>
              <p className={ui.kicker}>比赛 #{tid}</p>
              {loadError ? (
                <>
                  <p className={ui.error} role="alert">{text[loadError]}</p>
                  <button className={ui.secondary} onClick={() => { setLoadError(null); setRetry(n => n + 1); }}>{text.retry}</button>
                  <a href="/" className={ui.link}>{text.home}</a>
                </>
              ) : <p role="status">{text.loading}</p>}
            </section>
          ) : (
            <>
              <section className={styles.summary}>
                <p className={ui.kicker}><Icon name="trophy" /> 比赛 #{tid}</p>
                <h1>{info.name}</h1>
                <div className={styles.count}>
                  <span>{phase}</span>
                  <span>{text.players} <b>{count}</b> / {info.config.maxPlayers}</span>
                </div>
                <progress aria-label={text.players} max={info.config.maxPlayers} value={count} />
                <dl>
                  {info.config.cardPool && <div><dt>{text.pool}</dt><dd>{info.config.cardPool}</dd></div>}
                  {info.config.matchFormat && <div><dt>{text.format}</dt><dd>{text.formats[info.config.matchFormat]}</dd></div>}
                  {info.config.mode && <div><dt>{text.mode}</dt><dd>{text.modes[info.config.mode]}</dd></div>}
                </dl>
              </section>
              <section className={ui.panel}>
                {saved ? (
                  <div className={ui.stack}>
                    <h2>{token ? text.success : text.saved}</h2>
                    <p>{text.playerId} · <b>{saved}</b></p>
                    {token && (
                      <div>
                        <p className={ui.hint}>{text.tokenHelp}</p>
                        <code className={styles.token} aria-label={text.token}>{token}</code>
                        <CopyButton value={token} />
                      </div>
                    )}
                    <a className={ui.primary} href={playerPage(saved)}>{text.enter}<Icon name="arrow" /></a>
                    {!token && <button className={ui.link} onClick={() => setSaved('')}>{text.switchPlayer}</button>}
                  </div>
                ) : (
                  <form className={ui.stack} onSubmit={join}>
                    <h2>{registered || closed ? text.return : text.register}</h2>
                    <div>
                      <label className={ui.field}>
                        {text.playerId}
                        <input placeholder={text.playerId} maxLength={19} value={playerId} disabled={busy}
                          onChange={e => { setPlayerId(e.target.value); setError(''); }}
                          autoComplete="off" spellCheck={false} autoCapitalize="none" aria-describedby="id-help" />
                      </label>
                      <p className={ui.hint + ' mt-2'} id="id-help">{closed || registered ? text.registeredHelp : text.playerHelp}</p>
                    </div>
                    {!closed && !registered && (
                      <label className={ui.field}>
                        {text.displayName}
                        <input placeholder={text.defaultName} maxLength={64} value={displayName} disabled={busy}
                          onChange={e => { setDisplayName(e.target.value); setError(''); }} />
                      </label>
                    )}
                    {error && <p role="alert" className={ui.error}>{error}</p>}
                    <button className={ui.primary} disabled={busy}>
                      {busy ? text.busy : registered || closed ? text.enter : text.register}<Icon name="arrow" size={19} />
                    </button>
                  </form>
                )}
              </section>
            </>
          )}
        </div>
      </main>
    </Portal>
  );
}
