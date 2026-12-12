import type { ReactNode } from 'react';
import { Portal } from '@/components/portal/Portal';

export default function ToolsLayout({ children }: { children: ReactNode }) {
  return <Portal active="tools">{children}</Portal>;
}
