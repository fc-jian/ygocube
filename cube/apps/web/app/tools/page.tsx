import type { Metadata } from 'next';
import { Icon } from '@/components/portal/Portal';
import ui from '@/components/portal/portal.module.css';
import styles from './tools.module.css';

export const metadata: Metadata = { title: '实用工具' };

const tools = [
  {
    name: '小世界计算器',
    description: '输入主卡组和手牌，查找「小世界现象」可用的中间怪兽和检索目标。',
    href: '/tools/small-world',
    icon: 'calculator',
  },
  {
    name: '起手概率计算器',
    description: '查看起手抽到关键卡的概率和张数分布，比较抽 5 张与 6 张的差别。',
    href: '/tools/opening-hand',
    icon: 'chart',
  },
] as const;

export default function ToolsPage() {
  return (
    <main className={ui.subpage}>
      <div className={styles.content}>
        <h1>实用工具</h1>
        <ul className={styles.tools}>
          {tools.map(tool => (
            <li key={tool.href}>
              <a className={styles.tool} href={tool.href}>
                <span className={styles.icon}><Icon name={tool.icon} size={28} /></span>
                <div>
                  <h2>{tool.name}</h2>
                  <p className={ui.hint}>{tool.description}</p>
                </div>
                <Icon name="arrow" />
              </a>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
