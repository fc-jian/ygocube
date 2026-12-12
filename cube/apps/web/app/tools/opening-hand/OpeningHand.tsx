'use client';

import { useState } from 'react';
import { MAX_DECK_SIZE, openingHand } from '@/lib/openingHand';
import ui from '@/components/portal/portal.module.css';
import styles from './hand.module.css';

const defaults = { deck: '40', targets: '3', draw: '5', minimum: '1' };

function percent(value: number) {
  if (value > 0 && value < .0001) return '< 0.01%';
  if (value < 1 && value > .9999) return '> 99.99%';
  return (value * 100).toFixed(2) + '%';
}

export function OpeningHand() {
  const [values, set] = useState(defaults);
  const { deck, targets, draw, minimum } = values;
  const fields = [
    ['deck', '主卡组张数', 1, MAX_DECK_SIZE],
    ['targets', '目标卡总数', 0, Number(deck)],
    ['draw', '抽取张数', 1, Number(deck)],
    ['minimum', '至少命中几张', 1, Number(draw)],
  ] as const;
  const invalid = fields.find(([key, , min, max]) => {
    const value = Number(values[key]);
    return values[key] === '' || !Number.isInteger(value) || value < min || value > max;
  });
  const result = !invalid && openingHand(Number(deck), Number(targets), Number(draw), Number(minimum));
  return (
    <div className={styles.grid}>
      <section className={ui.panel}>
        <div className={styles.heading}>
          <h2>抽牌设置</h2>
          <button className={ui.link} type="button" onClick={() => set(defaults)}>重置</button>
        </div>
        <div className={styles.fields}>
          {fields.map(([key, label, min, max]) => (
            <label key={key} className={ui.field}>
              {label}
              <input type="number" inputMode="numeric" required min={min} max={max} value={values[key]}
                aria-invalid={key === invalid?.[0]} aria-describedby={key === invalid?.[0] ? 'hand-error' : undefined}
                onChange={event => set({ ...values, [key]: event.target.value })} />
            </label>
          ))}
        </div>
        <div className={styles.presets}>
          {['5', '6'].map(count => (
            <button key={count} type="button" aria-pressed={draw === count} disabled={Number(deck) < Number(count)}
              onClick={() => set({ ...values, draw: count })}>抽 {count} 张</button>
          ))}
        </div>
        {invalid && <p id="hand-error" role="alert" className={ui.error}>
          {invalid[1]}请填写 {invalid[2]} 到 {invalid[3]} 之间的整数。
        </p>}
      </section>
      <section className={ui.panel + ' ' + styles.result} aria-label="计算结果">
        <div role="status" aria-atomic="true">
          {result ? (
            <>
              <h2>至少抽到 {Number(minimum)} 张目标卡</h2>
              <strong>{percent(result.probability)}</strong>
              <p className={ui.hint}>每次抽取 {Number(draw)} 张，平均命中 {result.expected.toFixed(2)} 张。</p>
            </>
          ) : <p className={ui.hint}>请检查抽牌设置，填好后自动计算。</p>}
        </div>
        {result && (
          <div className={styles.chart}>
            <h3>命中张数分布</h3>
            <ol>
              {result.distribution.map((value, hits) => (
                <li key={hits} data-hit={hits >= Number(minimum)}>
                  <span>{hits} 张</span>
                  <span className={styles.track} aria-hidden="true"><i style={{ width: value * 100 + '%' }} /></span>
                  <span>{percent(value)}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>
    </div>
  );
}
