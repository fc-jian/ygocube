import { EDISON_E3_ROUNDS } from '@ygocube/shared';
import type { CardsService } from '../cards/cards.service';
import { checkedInventory } from './inventory';
import type { PackState } from '../events/events.service';

export function shuffle<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function createEdisonPacks(codes: number[], players: number, cards: CardsService, dropPublic: boolean) {
  const pool = checkedInventory(codes, cards, { players, draftFormat: 'edison_e3', packSize: EDISON_E3_ROUNDS[0].main });
  const main = shuffle(pool.main), extra = shuffle(pool.extra);
  const extraPerPack = pool.required.requiredExtra / players;
  const packs: PackState[] = [];
  let mainOffset = 0;
  let extraOffset = 0;
  for (const [roundIndex, rule] of EDISON_E3_ROUNDS.entries()) {
    for (let seat = 0; seat < players; seat++) {
      const extraCount = rule.extra ? extraPerPack : 0;
      const order = shuffle([...main.slice(mainOffset, mainOffset + rule.main), ...extra.slice(extraOffset, extraOffset + extraCount)]);
      packs.push({ index: packs.length, size: order.length, order, draftRound: roundIndex + 1, dropCard: null });
      mainOffset += rule.main;
      extraOffset += extraCount;
    }
  }
  const droppedCards = dropPublic ? shuffle([...main.slice(mainOffset), ...extra.slice(extraOffset)]) : [];
  return { packs, droppedCards };
}

export function requiresEdisonPair(pack: PackState, cardsLeft: number): boolean {
  if (pack.draftRound !== 2) return false;
  const startingMain = EDISON_E3_ROUNDS[1].main;
  const startingExtra = pack.size - startingMain;
  // Each paired hand removes one of each. Only the surplus main cards are single picks.
  return cardsLeft > startingMain - startingExtra;
}
