import type { PoolDraftFormat } from './index';

export const EDISON_E3_MAX_PLAYERS = 9;

export const EDISON_E3_ROUNDS = [
  { main: 20, extra: 0, direction: 'clockwise' },
  { main: 20, extra: 15, direction: 'counterclockwise' },
  { main: 20, extra: 0, direction: 'clockwise' },
] as const;

export interface PoolComposition {
  main: number;
  extra: number;
  unavailable: number;
}

export interface DraftRules {
  players: number;
  draftFormat?: PoolDraftFormat;
  packSize: number;
  packCount?: number;
  evenPackCount?: boolean;
  extraRatioPercent?: number | null;
  dropMode?: 'drop_leftover' | 'drop_leftover_exact' | 'use_all';
}

function roundDown(count: number, players: number, even: boolean) {
  return even && count >= players ? count - count % players : count;
}

/** New tournaments aim for four rounds. A short first round must remain implicit. */
export function recommendedPacks(total: number, players: number, size: number, even: boolean) {
  const full = Math.floor(total / size);
  const recommended = Math.max(1, roundDown(Math.min(players * 4, full), players, even));
  return { full: roundDown(full, players, even), recommended };
}

/** Explicit over-cap requests use a partial final pack before rounding to rounds. */
export function packLayout(total: number, rules: DraftRules) {
  const { players, packSize, packCount = 0, dropMode, evenPackCount = true } = rules;
  const full = Math.floor(total / packSize);
  const explicit = packCount >= 1;
  const capped = explicit && packCount > full;
  const count = capped || (!explicit && dropMode === 'use_all') ? Math.ceil(total / packSize)
    : explicit ? Math.floor(packCount)
    : dropMode === 'drop_leftover_exact' ? full - full % players : full;
  const packs = Math.max(1, roundDown(count, players, evenPackCount));
  const used = Math.min(total, packs * packSize);
  return {
    invalid: explicit && evenPackCount && packCount % players !== 0,
    capped, packs, used, discarded: total - used, rounds: Math.ceil(packs / players),
    uneven: packs % players !== 0, low: Math.floor(used / players), high: Math.ceil(used / players),
  };
}

export const extraForPack = (size: number, percent: number) => Math.round(size * percent / 100);

/** Count physical copies only. No shuffling, private card identities, seats or event writes. */
export function draftRequirements(pool: PoolComposition, rules: DraftRules) {
  const { players, extraRatioPercent: ratio, packSize } = rules;
  const total = pool.main + pool.extra;
  let requiredMain: number;
  let requiredExtra: number;
  if (rules.draftFormat === 'edison_e3') {
    requiredMain = EDISON_E3_ROUNDS.reduce((n, round) => n + round.main, 0) * players;
    const full = EDISON_E3_ROUNDS[1].extra;
    requiredExtra = players * (players <= 5 ? full : Math.min(full, Math.floor(pool.extra / players)));
  } else {
    const { used } = packLayout(total, rules);
    // Only the last pack can be short. Round its target separately, just like the dealer.
    requiredExtra = ratio == null
      ? Math.max(used - pool.main, Math.min(pool.extra, Math.round(used * (pool.extra / Math.max(1, total)))))
      : Math.floor(used / packSize) * extraForPack(packSize, ratio) + extraForPack(used % packSize, ratio);
    requiredMain = used - requiredExtra;
  }
  const missingMain = Math.max(0, requiredMain - pool.main);
  const missingExtra = Math.max(0, requiredExtra - pool.extra);
  return {
    requiredMain, requiredExtra, availableMain: pool.main, availableExtra: pool.extra,
    missingMain, missingExtra, unavailable: pool.unavailable,
    ready: total > 0 && !pool.unavailable && !missingMain && !missingExtra,
  };
}

export type DraftRequirements = ReturnType<typeof draftRequirements>;
