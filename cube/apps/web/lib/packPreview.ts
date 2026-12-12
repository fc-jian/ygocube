import { packLayout, recommendedPacks } from '@ygocube/shared';

/** The UI represents an implicit pack count as a blank numeric field. */
export function packPreview(
  pool: number, seats: number, size: number, requested: number | '' | undefined, even: boolean,
) {
  if (!Number.isInteger(seats) || seats < 2 || seats > 32 || !Number.isInteger(size) || size < 1 || size > 1000) return null;
  const { full, recommended } = recommendedPacks(pool, seats, size, even);
  const count = requested ?? (even && recommended < seats ? '' : recommended);
  // Clearing the field omits packCount from the request. The creation API
  // selects the recommended count when the pool can supply a full round.
  const effectiveCount = count || (full >= seats ? recommended : undefined);
  return {
    recommended, full, count, effectiveCount,
    ...packLayout(pool, { players: seats, packSize: size, packCount: effectiveCount, evenPackCount: even }),
  };
}
