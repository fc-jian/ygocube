import { Portal } from '@/components/portal/Portal';
import ui from '@/components/portal/portal.module.css';

export default function NotFound() {
  return (
    <Portal>
      <main className={ui.subpage}>
        <div className={ui.wrap}>
          <p className={ui.kicker}>404</p>
          <h1 className="mb-5 mt-2">找不到这个页面</h1>
          <a className={ui.link} href="/">返回首页</a>
        </div>
      </main>
    </Portal>
  );
}
