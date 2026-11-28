export interface DraftCopyKeys {
  artwork: number;
  rulesName: number;
}

type CopyIssue = { reason: 'unpicked' | 'quantity' } | { reason: 'name_limit'; copyLimit: number };

/** Draft ownership is exact. All three deck zones share the card and rules-name limits. */
export class DraftCopyAllowance {
  private readonly owned = new Map<number, number>();
  private readonly usedExact = new Map<number, number>();
  private readonly usedByArtwork = new Map<number, number>();
  private readonly usedByName = new Map<number, number>();
  private readonly nameLimit: number;

  constructor(picks: readonly number[], private readonly maxCopies: number, private readonly physicalOnly: boolean,
    private readonly keysFor: (code: number) => DraftCopyKeys, used: readonly number[] = []) {
    this.nameLimit = physicalOnly ? 3 : Math.max(3, maxCopies);
    for (const code of picks) this.owned.set(code, (this.owned.get(code) ?? 0) + 1);
    for (const code of used) this.record(code);
  }

  available(code: number): { count: number; issue?: CopyIssue } {
    const owned = this.owned.get(code);
    if (!owned) return { count: 0, issue: { reason: 'unpicked' } };
    const { artwork, rulesName } = this.keysFor(code);
    const nameLeft = this.nameLimit - (this.usedByName.get(rulesName) ?? 0);
    if (nameLeft <= 0) return { count: 0, issue: { reason: 'name_limit', copyLimit: this.nameLimit } };
    if (this.physicalOnly) {
      const exactLeft = owned - (this.usedExact.get(code) ?? 0);
      if (exactLeft <= 0) return { count: 0, issue: { reason: 'quantity' } };
      return { count: Math.min(nameLeft, exactLeft) };
    }
    const cardLeft = this.maxCopies - (this.usedByArtwork.get(artwork) ?? 0);
    if (cardLeft <= 0) return { count: 0, issue: { reason: 'name_limit', copyLimit: this.maxCopies } };
    return { count: Math.min(nameLeft, cardLeft) };
  }

  take(code: number): boolean {
    if (!this.available(code).count) return false;
    this.record(code);
    return true;
  }

  private record(code: number): void {
    const { artwork, rulesName } = this.keysFor(code);
    this.usedExact.set(code, (this.usedExact.get(code) ?? 0) + 1);
    this.usedByArtwork.set(artwork, (this.usedByArtwork.get(artwork) ?? 0) + 1);
    this.usedByName.set(rulesName, (this.usedByName.get(rulesName) ?? 0) + 1);
  }
}
