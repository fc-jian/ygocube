// The largest binomial coefficient for n <= 1000 fits in a finite double.
export const MAX_DECK_SIZE = 1000;

function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  const size = Math.min(k, n - k);
  let value = 1;
  for (let i = 1; i <= size; i++) value *= (n - size + i) / i;
  return value;
}

/** Hypergeometric distribution for one set of distinct physical target cards. */
export function openingHand(deck: number, targets: number, draw: number, minimum: number) {
  if (![deck, targets, draw, minimum].every(Number.isInteger) || deck < 1 || deck > MAX_DECK_SIZE ||
      targets < 0 || targets > deck || draw < 1 || draw > deck || minimum < 1 || minimum > draw) return null;
  const total = choose(deck, draw);
  const distribution = Array.from({ length: Math.min(targets, draw) + 1 }, (_, k) =>
    choose(targets, k) * choose(deck - targets, draw - k) / total);
  const probability = minimum <= draw - (deck - targets) ? 1 :
    Math.min(1, distribution.slice(minimum).reduce((sum, value) => sum + value, 0));
  return { distribution, probability, expected: draw * targets / deck };
}
