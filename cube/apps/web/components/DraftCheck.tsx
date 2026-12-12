import type { DraftRequirements } from '@ygocube/shared';

export function DraftCheck({ result, players, refresh }: {
  result: DraftRequirements;
  players: number;
  refresh?: () => void;
}) {
  const rows = [
    { label: '主卡', required: result.requiredMain, available: result.availableMain, missing: result.missingMain },
    { label: '额外卡', required: result.requiredExtra, available: result.availableExtra, missing: result.missingExtra },
  ];
  return (
    <div className="text-xs leading-5" role="group" aria-label="发牌预检">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
        <b className="text-sm text-slate-100">发牌预检 · {players} 人</b>
        {refresh && <button type="button" className="text-sky-300 hover:underline" onClick={refresh}>刷新卡池</button>}
      </div>
      <div aria-live="polite" className="space-y-1 tabular-nums">
        {rows.map(row => (
          <div key={row.label} className="flex flex-wrap items-center justify-between gap-1 text-slate-300">
            <span>{row.label} · 需 {row.required} 张，现有 {row.available} 张</span>
            {row.missing ? <b className="text-rose-300">缺 {row.missing} 张</b> : <span className="text-emerald-300">充足</span>}
          </div>
        ))}
        {result.unavailable > 0 && <p className="text-rose-300">有 {result.unavailable} 张卡失效，请先修复卡池。</p>}
        {!result.availableMain && !result.availableExtra && !result.unavailable && <p className="text-rose-300">卡池为空，请添加卡牌或更换卡池。</p>}
      </div>
    </div>
  );
}
