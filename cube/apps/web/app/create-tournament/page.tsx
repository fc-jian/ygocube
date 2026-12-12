'use client';

import { useEffect, useState } from 'react';
import { api, apiErrorCode } from '@/lib/api';
import { CopyButton, Icon, Portal, PortalDialog } from '@/components/portal/Portal';
import ui from '@/components/portal/portal.module.css';
import { packPreview } from '@/lib/packPreview';
import { portalText as text } from '@/components/portal/text';
import { setupText as t } from './setup-text';
import styles from './setup.module.css';
import { DraftCheck } from '@/components/DraftCheck';
import { EdisonDraftRules } from '@/components/EdisonDraftRules';
import { draftRequirements, extraForPack, type PoolComposition, EDISON_E3_MAX_PLAYERS, EDISON_E3_ROUNDS, type MatchFormat, type PoolDraftFormat } from '@ygocube/shared';

interface PoolInfo {
  id: number;
  name: string;
  count: number;
  composition?: PoolComposition;
  draftFormat?: PoolDraftFormat;
  isDefault?: boolean;
  url?: string | null;
}

const recommendFormat = (n: number): { matchFormat: MatchFormat; swissRoundCount: number; playoffSize: number } =>
  n <= 2 ? { matchFormat: 'round_robin', swissRoundCount: 1, playoffSize: 0 }
    : n <= 8 ? { matchFormat: 'swiss', swissRoundCount: 3, playoffSize: 0 }
      : n <= 16 ? { matchFormat: 'swiss', swissRoundCount: 4, playoffSize: 4 }
        : { matchFormat: 'swiss', swissRoundCount: Math.ceil(Math.log2(n)) + 1, playoffSize: 8 };

function NumberField({ label, value, onChange, min, max, disabled }: {
  label: string; value: number; onChange: (n: number) => void; min: number; max: number; disabled?: boolean;
}) {
  return (
    <label className={ui.field}>
      {label}
      <input type="number" required value={Number.isFinite(value) ? value : ''} min={min} max={max}
        disabled={disabled} onChange={event => onChange(event.target.valueAsNumber)} />
    </label>
  );
}

export default function CreateTournamentPage() {
  const [name, setName] = useState('');
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [packSize, setPackSize] = useState(24);
  const [requestedPacks, setRequestedPacks] = useState<number | ''>();
  const [dropPublic, setDropPublic] = useState(false);
  const [mode, setMode] = useState<'single' | 'match'>('match');
  const [pools, setPools] = useState<PoolInfo[]>([]);
  const [poolStatus, setPoolStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [busy, setBusy] = useState(false);
  const [cardPool, setCardPool] = useState('');
  const [mainMin, setMainMin] = useState(40);
  const [mainMax, setMainMax] = useState(60);
  const [extraMax, setExtraMax] = useState(30);
  const [sideMax, setSideMax] = useState(30);
  const [maxCopies, setMaxCopies] = useState(1);
  const [timeLimit, setTimeLimit] = useState(999);
  const [pickSeconds, setPickSeconds] = useState(40);
  const [deckbuildingSeconds, setDeckbuildingSeconds] = useState(600);
  const [limitDeckbuilding, setLimitDeckbuilding] = useState(false);
  const [packStrategy, setPackStrategy] = useState('stratify');
  const [extraRatioEnabled, setExtraRatioEnabled] = useState(false);
  const [extraRatioPercent, setExtraRatioPercent] = useState(25);
  const [evenPackCount, setEvenPackCount] = useState(true);
  const [reseatEachRound, setReseatEachRound] = useState(true);
  const [reserveSeconds, setReserveSeconds] = useState(400);
  const [confirmFairness, setConfirmFairness] = useState(false);
  const [createUsername, setCreateUsername] = useState('');
  const [createToken, setCreateToken] = useState('');
  const [created, setCreated] = useState<{ tid: number; url: string; createdBy: string } | null>(null);
  const [error, setError] = useState('');
  const initialFormat = recommendFormat(4);
  const [matchFormat, setMatchFormat] = useState<MatchFormat>(initialFormat.matchFormat);
  const [swissRoundCount, setSwissRoundCount] = useState(initialFormat.swissRoundCount);
  const [playoffSize, setPlayoffSize] = useState(initialFormat.playoffSize);
  const [formatTouched, setFormatTouched] = useState(false);

  const applyRecommendation = (n: number) => {
    const r = recommendFormat(n);
    setMatchFormat(r.matchFormat);
    setSwissRoundCount(r.swissRoundCount);
    setPlayoffSize(r.playoffSize);
  };

  useEffect(() => {
    if (poolStatus !== 'loading') return;
    const controller = new AbortController();
    const { signal } = controller;
    api<PoolInfo[]>('/pools', { identity: null, signal })
      .then(p => {
        if (signal.aborted) return;
        setPools(p);
        setCardPool(current => current
          ? p.some(pool => pool.name === current) ? current : ''
          : p.find(pool => pool.isDefault)?.name ?? p[0]?.name ?? '');
        setPoolStatus('ready');
      })
      .catch(() => { if (!signal.aborted) setPoolStatus('failed'); });
    return () => controller.abort();
  }, [poolStatus]);

  const selectedPool = pools.find(p => p.name === cardPool);
  const edison = selectedPool?.draftFormat === 'edison_e3';
  const preview = !edison && selectedPool ? packPreview(selectedPool.count, maxPlayers, packSize, requestedPacks, evenPackCount) : null;
  const packCount = preview?.count ?? '';
  const extraPerPack = extraForPack(packSize, extraRatioPercent);
  const check = selectedPool?.composition && Number.isInteger(maxPlayers) && maxPlayers >= 2 &&
    (edison ? maxPlayers <= EDISON_E3_MAX_PLAYERS : preview && !preview.invalid &&
      (!extraRatioEnabled || (Number.isInteger(extraRatioPercent) && extraRatioPercent >= 0 && extraRatioPercent <= 100)))
    ? draftRequirements(selectedPool.composition, {
        players: maxPlayers, draftFormat: selectedPool.draftFormat, packSize,
        packCount: preview?.effectiveCount, evenPackCount, extraRatioPercent: extraRatioEnabled ? extraRatioPercent : null,
      })
    : null;
  const blocked = busy || poolStatus !== 'ready' || !cardPool || check?.ready === false;
  const maxRounds = maxPlayers % 2 === 0 ? maxPlayers - 1 : maxPlayers;
  const playoffOptions = [0, 2, 4, 8, 16, 32].filter(n => n <= maxPlayers);
  const ruleError = preview?.invalid ? t.multiple(maxPlayers)
    : mainMin > mainMax ? t.zoneError
    : matchFormat === 'swiss' && playoffSize > maxPlayers ? t.playoffError : '';

  async function doCreate() {
    if (blocked || ruleError) return;
    setBusy(true);
    setError('');
    try {
      const r = await api<{ tid: number; url: string; created_by: string }>('/tournaments', {
        method: 'POST',
        body: { name, maxPlayers, mode, cardPool, mainMin, mainMax, extraMax, sideMax, timeLimit, pickSeconds,
          deckbuildingSeconds: limitDeckbuilding ? deckbuildingSeconds : null, dropPublic, reserveSeconds, matchFormat,
          swissRoundCount: matchFormat === 'swiss' ? swissRoundCount : undefined, playoffSize: matchFormat === 'swiss' ? playoffSize : 0,
          ...(!edison && { packSize, maxCopies, packStrategy, extraRatioPercent: extraRatioEnabled ? extraRatioPercent : null,
            packCount: packCount === '' ? undefined : Number(packCount), evenPackCount, reseatEachRound }),
        },
        createUsername: createUsername.trim() || undefined,
        createToken,
      });
      setCreated({ tid: r.tid, url: new URL(r.url, location.origin).href, createdBy: r.created_by });
      setCreateToken('');
      window.scrollTo(0, 0);
    } catch (e) {
      const errors: Record<string, string> = {
        AUTH_REQUIRED: t.authError, FORBIDDEN: t.authError, BAD_PAYLOAD: t.validation,
        BAD_EXTRA_RATIO: t.ratioError, BAD_POOL_NAME: t.missingPool, POOL_NOT_FOUND: t.missingPool,
        PACKCOUNT_NOT_MULTIPLE: t.multiple(maxPlayers), FORMAT_PLAYER_COUNT: t.playoffError,
        BAD_SWISS_ROUNDS: t.swissRounds + ' (1–' + maxRounds + ')', BAD_PLAYOFF_SIZE: t.playoffError,
      };
      setError(errors[apiErrorCode(e)] ?? t.failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Portal>
      <main className={ui.subpage}>
        <div className={styles.content}>
          <p className={ui.kicker}>赛事管理</p>
          <h1>{created ? t.success : text.create}</h1>
          {created ? (
            <section className={ui.panel + ' ' + ui.stack + ' ' + styles.success}>
              <h2>{name} · #{created.tid}</h2>
              <p>{t.invite}</p>
              <div className={styles.invite}>
                <a href={created.url}>{created.url}</a>
                <CopyButton value={created.url} />
              </div>
              <p className={ui.hint}>{t.creator(created.createdBy)}</p>
              <a href="/admin" className={ui.primary}>{text.admin}<Icon name="arrow" /></a>
            </section>
          ) : (
            <form className={styles.setup} onChange={() => setError('')} onInvalidCapture={event => {
              const details = (event.target as HTMLElement).closest('details');
              if (details) details.open = true;
            }} onSubmit={event => {
              event.preventDefault();
              if (blocked || ruleError) return;
              if (!name.trim()) return setError(t.required);
              if (preview?.uneven) setConfirmFairness(true);
              else void doCreate();
            }}>
              <fieldset className={ui.stack} disabled={busy}>
                <section className={ui.panel + ' ' + ui.stack}>
                  <h2>{t.basics}</h2>
                  <div className={styles.pair}>
                    <label className={ui.field}>
                      {t.name}
                      <input placeholder={t.name} required value={name} onChange={e => setName(e.target.value)} />
                    </label>
                    <label className={ui.field}>
                      {text.pool}
                      <select required disabled={!pools.length} value={cardPool} onChange={e => setCardPool(e.target.value)}>
                        {!cardPool && <option value="">{poolStatus === 'loading' ? t.loading : '请选择卡池'}</option>}
                        {pools.map(p => <option key={p.name} value={p.name}>{p.name} ({p.count})</option>)}
                      </select>
                    </label>
                    <NumberField label={t.players} min={2} max={edison ? EDISON_E3_MAX_PLAYERS : 32} value={maxPlayers}
                      onChange={n => {
                        setMaxPlayers(n);
                        if (!formatTouched && n >= 2 && n <= 32) applyRecommendation(n);
                      }} />
                    <label className={ui.field}>
                      {text.mode}
                      <select value={mode} onChange={e => setMode(e.target.value as 'single' | 'match')}>
                        <option value="match">{text.modes.match}</option>
                        <option value="single">{text.modes.single}</option>
                      </select>
                    </label>
                  </div>
                  {poolStatus === 'failed' && (
                    <div role="alert" className={styles.row}>
                      <p className={ui.error}>{t.loadFailed}</p>
                      <button className={ui.link} type="button" onClick={() => setPoolStatus('loading')}>{text.retry}</button>
                    </div>
                  )}
                  {poolStatus === 'ready' && !pools.length && <p role="status" className={ui.hint}>{t.noPool}</p>}
                </section>

                <section className={ui.panel + ' ' + ui.stack}>
                  <div className={styles.row}>
                    <h2>{text.format}</h2>
                    {Number.isInteger(maxPlayers) && maxPlayers >= 2 && maxPlayers <= 32 && (
                      <button type="button" className={ui.link} onClick={() => { applyRecommendation(maxPlayers); setFormatTouched(false); }}>
                        {t.recommend(maxPlayers)}
                      </button>
                    )}
                  </div>
                  <div className={styles.formats}>
                    {(['round_robin', 'swiss', 'double_elimination'] as const).map(value => (
                      <button key={value} type="button" aria-pressed={matchFormat === value}
                        onClick={() => { setMatchFormat(value); setFormatTouched(true); }}>
                        <b>{text.formats[value]}{matchFormat === value && <Icon name="check" size={17} />}</b>
                        <span className={ui.hint}>{t.formats[value]}</span>
                      </button>
                    ))}
                  </div>
                  {matchFormat === 'swiss' && (
                    <div className={styles.pair}>
                      <NumberField label={t.swissRounds} min={1} max={maxRounds || 1} value={swissRoundCount}
                        onChange={n => { setSwissRoundCount(n); setFormatTouched(true); }} />
                      <label className={ui.field}>
                        {t.playoff}
                        <select value={playoffSize} onChange={e => { setPlayoffSize(Number(e.target.value)); setFormatTouched(true); }}>
                          {!playoffOptions.includes(playoffSize) && <option disabled value={playoffSize}>前 {playoffSize} 名</option>}
                          {playoffOptions.map(n => <option key={n} value={n}>{n === 0 ? t.noPlayoff : `前 ${n} 名`}</option>)}
                        </select>
                      </label>
                    </div>
                  )}
                </section>

                <section className={ui.panel + ' ' + ui.stack}>
                  <h2>{t.draft}</h2>
                  {edison ? <EdisonDraftRules /> : (
                    <>
                      <div className={styles.pair}>
                        <NumberField label={t.packSize} min={1} max={1000} value={packSize} onChange={setPackSize} />
                        <label className={ui.field}>
                          {t.packCount}
                          <input type="number" min={1} max={10000} placeholder={t.auto} value={requestedPacks ?? packCount}
                            onChange={e => setRequestedPacks(e.target.value === '' ? '' : e.target.valueAsNumber)} />
                        </label>
                      </div>
                      {preview && (
                        <p className={ui.hint}>{preview.capped ? t.capped(preview.packs) : t.autoPacks(preview.recommended, preview.full)}</p>
                      )}
                      <div className={styles.checks}>
                        <label><input type="checkbox" checked={evenPackCount} onChange={e => setEvenPackCount(e.target.checked)} />{t.even}</label>
                        <label><input type="checkbox" checked={reseatEachRound} onChange={e => setReseatEachRound(e.target.checked)} />{t.reseat}</label>
                        <label><input type="checkbox" checked={extraRatioEnabled} onChange={e => setExtraRatioEnabled(e.target.checked)} />{t.ratio}</label>
                      </div>
                      {extraRatioEnabled ? (
                        <>
                          <NumberField label={t.percent} min={0} max={100} value={extraRatioPercent} onChange={setExtraRatioPercent} />
                          {Number.isFinite(extraPerPack) && extraRatioPercent >= 0 && extraRatioPercent <= 100 && (
                            <p className={ui.hint}>{t.perPack(packSize - extraPerPack, extraPerPack)}</p>
                          )}
                        </>
                      ) : (
                        <label className={ui.field}>
                          {t.strategy}
                          <select value={packStrategy} onChange={e => setPackStrategy(e.target.value)}>
                            <option value="stratify">{t.stratify}</option>
                            <option value="random">{t.random}</option>
                            <option value="main_then_extra">{t.mainFirst}</option>
                          </select>
                        </label>
                      )}
                    </>
                  )}
                  <label className={styles.check}><input type="checkbox" checked={dropPublic} onChange={e => setDropPublic(e.target.checked)} />{t.publicDrops}</label>
                </section>

                <details className={ui.panel}>
                  <summary>
                    <b>{t.deck}</b>
                    <span>{[mainMin, mainMax, extraMax, sideMax].every(Number.isFinite) && t.deckSummary(mainMin, mainMax, extraMax, sideMax)}</span>
                    <Icon name="down" />
                  </summary>
                  <div className={styles.pair}>
                    <NumberField label={t.mainMin} min={0} max={250} value={mainMin} onChange={setMainMin} />
                    <NumberField label={t.mainMax} min={1} max={250} value={mainMax} onChange={setMainMax} />
                    <NumberField label={t.extra} min={0} max={250} value={extraMax} onChange={setExtraMax} />
                    <NumberField label={t.side} min={0} max={250} value={sideMax} onChange={setSideMax} />
                    <NumberField label={t.copies} min={1} max={100} value={edison ? 3 : maxCopies} disabled={edison} onChange={setMaxCopies} />
                  </div>
                </details>

                <details className={ui.panel}>
                  <summary>
                    <b>{t.time}</b>
                    <span>{[pickSeconds, reserveSeconds].every(Number.isFinite) && t.timeSummary(pickSeconds, reserveSeconds)}</span>
                    <Icon name="down" />
                  </summary>
                  <div className={styles.pair}>
                    <NumberField label={t.pick} min={1} max={604800} value={pickSeconds} onChange={setPickSeconds} />
                    <NumberField label={t.reserve} min={0} max={604800} value={reserveSeconds} onChange={setReserveSeconds} />
                    <NumberField label={t.turn} min={1} max={999} value={timeLimit} onChange={setTimeLimit} />
                    {limitDeckbuilding && <NumberField label={t.building} min={1} max={604800} value={deckbuildingSeconds} onChange={setDeckbuildingSeconds} />}
                  </div>
                  <label className={styles.check}>
                    <input type="checkbox" checked={limitDeckbuilding} onChange={e => setLimitDeckbuilding(e.target.checked)} />
                    {t.limitBuilding}
                  </label>
                  {!limitDeckbuilding && <p className={ui.hint}>{t.unlimited}</p>}
                </details>
              </fieldset>

              <aside className={styles.sidebar}>
                <section className={ui.panel + ' ' + ui.stack}>
                  <h2>{t.summary}</h2>
                  <dl className={styles.preview} aria-live="polite">
                    <div><dt>{text.format}</dt><dd>{text.formats[matchFormat]}</dd></div>
                    <div><dt>{text.mode}</dt><dd>{mode === 'match' ? 'BO3' : 'BO1'}</dd></div>
                    {edison && <div><dt>{t.rounds}</dt><dd>{EDISON_E3_ROUNDS.length}</dd></div>}
                    {preview && (
                      <>
                        <div><dt>{t.rounds}</dt><dd>{preview.rounds}</dd></div>
                        <div><dt>{t.packCount}</dt><dd>{preview.packs}</dd></div>
                        <div><dt>{t.used}</dt><dd>{t.cards(preview.used)}</dd></div>
                        <div><dt>{t.discarded}</dt><dd>{t.cards(preview.discarded)}</dd></div>
                        <div className={styles.total}><dt>{t.each}</dt>
                          <dd>{t.cards(preview.low === preview.high ? preview.low : preview.low + '–' + preview.high)}</dd>
                        </div>
                      </>
                    )}
                  </dl>
                  {check && (
                    <div className="border-t border-slate-600/50 pt-3">
                      <DraftCheck result={check} players={maxPlayers}
                        refresh={busy || poolStatus === 'loading' ? undefined : () => setPoolStatus('loading')} />
                    </div>
                  )}
                  {check?.ready === false && <p className={styles.warning}>请调整轮抽设置或更换卡池后再创建比赛。</p>}
                  {preview && preview.low < mainMin && <p className={styles.warning}>{t.seatWarning}</p>}
                </section>
                <fieldset disabled={busy} className={ui.panel + ' ' + ui.stack}>
                  <h2>{t.credentials}</h2>
                  <label className={ui.field}>
                    {t.user}
                    <input placeholder={t.userPlaceholder} autoComplete="username" value={createUsername} onChange={e => setCreateUsername(e.target.value)} />
                  </label>
                  <label className={ui.field}>
                    {t.token}
                    <input placeholder={t.token} type="password" autoComplete="off" required value={createToken} onChange={e => setCreateToken(e.target.value)} />
                  </label>
                  <p className={ui.hint}>{t.permission}</p>
                  {(ruleError || error) && <p role="alert" className={ui.error}>{ruleError || error}</p>}
                  <button disabled={blocked || !!ruleError} className={ui.primary}>
                    <Icon name="plus" />{busy ? t.creating : text.create}
                  </button>
                </fieldset>
              </aside>
            </form>
          )}
          {confirmFairness && (
            <PortalDialog title={t.fairness} closeLabel={text.close} onClose={() => setConfirmFairness(false)}>
              <div className={ui.stack}>
                <p className={ui.hint}>{t.warning}</p>
                <div className={styles.row}>
                  <button className={ui.secondary} onClick={() => setConfirmFairness(false)}>{t.cancel}</button>
                  <button className={ui.primary} onClick={() => { setConfirmFairness(false); void doCreate(); }}>{t.proceed}</button>
                </div>
              </div>
            </PortalDialog>
          )}
        </div>
      </main>
    </Portal>
  );
}
