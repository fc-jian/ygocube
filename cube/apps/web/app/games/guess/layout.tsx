import type { Metadata } from 'next';
import './guess.css';

export const metadata: Metadata = {
  title: '猜卡挑战',
  description: '根据线索猜出卡片，支持单人和多人房间。',
};

export default function GuessLayout({ children }: { children: React.ReactNode }) {
  return children;
}
