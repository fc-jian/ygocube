import type { Metadata } from 'next';
import ui from '@/components/portal/portal.module.css';
import { OpeningHand } from './OpeningHand';
import styles from './hand.module.css';

export const metadata: Metadata = {
  title: '起手概率计算器',
  description: '根据卡组张数、目标卡数量和起手张数，计算上手概率和张数分布。',
};

export default function OpeningHandPage() {
  return (
    <main className={ui.subpage}>
      <div className={styles.content}>
        <a href="/tools" className={ui.link + ' w-fit'}>← 返回实用工具</a>
        <h1 className="mb-2 mt-5">起手概率计算器</h1>
        <p className={ui.hint}>多种卡都能启动时，把它们在主卡组里的张数相加，每张实体卡只计一次。</p>
        <OpeningHand />
        <p className={ui.hint}>按充分洗牌后不放回抽取计算，未计入检索、换牌或额外抽卡效果。所有计算在本机完成。</p>
      </div>
    </main>
  );
}
