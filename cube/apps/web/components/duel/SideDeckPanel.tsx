"use client";
import { useState, type ReactNode } from "react";
import type { DuelState } from "@ygocube/duel-protocol";
import type { CardInfo } from "@/lib/types";
import { CardImage } from "@/components/CardImage";
import { isExtraType } from "./deck-edit";
import { duelText, type DuelLanguage } from "./duel-text";

type Deck = DuelState["deck"];
const areas = ["main", "extra", "side"] as const;

export function SideDeckPanel({
  deck, metadata, cardsFailed, lang, busy, connected, error, result,
  onSubmit, onRetryCards,
}: {
  deck: Deck;
  metadata: Record<number, CardInfo>;
  cardsFailed: boolean;
  lang: DuelLanguage;
  busy: boolean;
  connected: boolean;
  error: string;
  result: ReactNode;
  onSubmit: (deck: Deck) => void;
  onRetryCards: () => void;
}) {
  const text = duelText[lang];
  const [changes, setChanges] = useState<Deck | null>(null);
  const draft = changes ?? deck;
  const isExtra = (code: number) => isExtraType(metadata[code]?.type ?? 0);
  const loaded = [...deck.main, ...deck.side].every((code) => metadata[code]);
  const originalExtra = deck.main.filter(isExtra).length;
  const required = {
    main: deck.main.length - originalExtra,
    extra: originalExtra,
    side: deck.side.length,
  };
  const combined = draft.main.map((code, index) => ({ code, index }));
  const rows = {
    main: combined.filter(({ code }) => !isExtra(code)),
    extra: combined.filter(({ code }) => isExtra(code)),
    side: draft.side.map((code, index) => ({ code, index })),
  };
  const balanced = areas.every((area) => rows[area].length === required[area]);
  const locked = busy || !connected || !loaded;
  const message = !connected ? text.connect : busy ? text.submitting
    : !loaded ? (cardsFailed ? text.sideLoadError : text.sideLoading)
    : balanced ? text.sideCounts : text.sideBalance;
  const move = (from: keyof Deck, index: number, code: number) => {
    setChanges((edits) => {
      const previous = edits ?? deck;
      if (previous[from][index] !== code) return previous;
      const next = { main: [...previous.main], side: [...previous.side] };
      next[from].splice(index, 1);
      next[from === "side" ? "main" : "side"].push(code);
      return next;
    });
  };
  return (
    <div className="duel-modal">
      <section className="duel-dialog duel-side-dialog" role="dialog"
        aria-modal="true" aria-labelledby="side-title">
        <h2 id="side-title">{text.siding}</h2>
        {result}
        <p>{text.sideMove}</p>
        {areas.map((area) => (
          <div key={area} className="duel-side-section" data-deck-area={area}>
            <h3>
              {text[area]}
              <span className="duel-side-count" data-mismatch={loaded && rows[area].length !== required[area]}>
                {loaded || area === "side" ? `${rows[area].length} / ${required[area]}` : "…"}
              </span>
            </h3>
            <div className="duel-side-grid">
              {(loaded || area === "side") && rows[area].map(({ code, index }) => {
                const name = metadata[code]?.name ?? String(code);
                const destination = area === "side"
                  ? `${text.fromSide} ${text[isExtra(code) ? "extra" : "main"]}`
                  : text.toSide;
                return (
                  <button
                    key={`${index}-${code}`}
                    data-card-code={code}
                    disabled={locked}
                    aria-label={`${name} · ${destination}`}
                    title={destination}
                    onClick={() => move(area === "side" ? "side" : "main", index, code)}
                  >
                    <CardImage code={code} name={name} className="duel-image" />
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <footer className="duel-side-footer">
          {error && <p className="duel-side-error" role="alert">{error}</p>}
          <p role="status">{message}</p>
          <div className="duel-actions">
            {!loaded && connected && cardsFailed && <button onClick={onRetryCards}>{text.tryAgain}</button>}
            <button disabled={locked || !changes} onClick={() => setChanges(null)}>
              {text.resetSide}
            </button>
            <button disabled={locked || !balanced} onClick={() => onSubmit(draft)}>
              {text.submitSide}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
