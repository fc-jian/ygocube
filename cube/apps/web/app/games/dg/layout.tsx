import type { Metadata } from 'next';
import '../guess/guess.css';
import './dg.css';

export const metadata: Metadata = {
  title: '你画我猜',
  description: '与好友轮流绘制游戏王卡片，猜出画中的卡名。',
};

export default function DgLayout({ children }: { children: React.ReactNode }) {
  return children;
}
