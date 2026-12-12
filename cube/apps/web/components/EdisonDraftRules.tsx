export const edisonText = {
  title: 'Edison 三轮轮抽',
  seats: '2–9 人，开局随机排座，三轮座位固定。',
  outer: '第一、三轮顺时针，每包 20 张主卡，每手选 1 张。',
  middle: '第二轮逆时针，每包 20 张主卡加 15 张额外卡。超过 5 人时额外卡按人数平均分包，每包最多 15 张，余数留在池外。',
  pick: '每手选 1 张主卡和 1 张额外卡，额外卡选完后继续单选主卡。',
  deck: '构筑只使用亲自抓到的份数，三区合计同名最多 3 张。',
  main: '主卡', extra: '额外卡', choose: '待选', confirm: '确认两张并传包',
  clockwise: '顺时针', counterclockwise: '逆时针',
} as const;

export function EdisonDraftRules() {
  const text = edisonText;
  return (
    <section className="col-span-full w-full rounded border border-sky-300/25 bg-sky-950/45 px-3 py-2 text-sm">
      <h3 className="font-semibold text-sky-200">{text.title}</h3>
      <p className="mt-1">{text.seats} {text.outer}</p>
      <p>{text.middle} {text.pick}</p>
      <p className="text-slate-300">{text.deck}</p>
    </section>
  );
}
