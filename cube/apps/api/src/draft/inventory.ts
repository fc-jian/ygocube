import {
  draftRequirements, EDISON_E3_MAX_PLAYERS, packLayout, type DraftRules, type PoolComposition,
} from '@ygocube/shared';
import { CardsService, isExtraDeckType, TYPE_TOKEN } from '../cards/cards.service';

/** Preserve physical copies, including duplicate Edison codes. */
export function partitionPool(codes: readonly number[], types: ReadonlyMap<number, number>) {
  const main: number[] = [], extra: number[] = [];
  let unavailable = 0;
  for (const code of codes) {
    const type = types.get(code);
    if (type === undefined || (type & TYPE_TOKEN)) unavailable++;
    else (isExtraDeckType(type) ? extra : main).push(code);
  }
  const composition: PoolComposition = { main: main.length, extra: extra.length, unavailable };
  return { main, extra, composition };
}

export function checkedInventory(codes: readonly number[], cards: CardsService, rules: DraftRules) {
  const edison = rules.draftFormat === 'edison_e3';
  if (rules.players < 2 || (edison && rules.players > EDISON_E3_MAX_PLAYERS)) throw new Error('BAD_PAYLOAD');
  const layout = packLayout(codes.length, rules);
  if (!edison && layout.invalid) throw new Error('PACKCOUNT_NOT_MULTIPLE');
  const pool = partitionPool(codes, cards.typesFor(codes));
  if (!codes.length || pool.composition.unavailable) throw new Error('BAD_POOL_IMPORT');
  const required = draftRequirements(pool.composition, rules);
  if (!required.ready) {
    throw Object.assign(new Error('INSUFFICIENT_PACK_RATIO'), {
      details: {
        ...required,
        ...(edison ? {} : { packSize: rules.packSize, packCount: layout.packs, extraRatioPercent: rules.extraRatioPercent }),
      },
    });
  }
  return { ...pool, layout, required };
}
