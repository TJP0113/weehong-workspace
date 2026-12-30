/* 页面上的表单（不是弹窗）有还没保存的内容时：点别的页面、按返回或关掉网页前先问一次。
   保存成功后把 dirty 变回 false；如果保存后要用 replace 换页，先 await leaveOverlays()。 */
import { useEffect, useRef } from 'react';
import { useUi } from '../components/ui';
import { addLayer, leaveOverlays } from './overlays';

export const DISCARD = { title: '放弃刚才填的内容？', body: '这些内容还没有保存，离开后不会保留。', ok: '放弃', cancel: '继续填写', danger: true } as const;

export function useUnsaved(dirty: boolean) {
  const { confirm } = useUi();
  const asking = useRef(false);
  useEffect(() => {
    if (!dirty) return;
    let live = true;
    const ask = async (go: () => void) => {
      if (asking.current) return;
      asking.current = true;
      const ok = await confirm(DISCARD);
      asking.current = false;
      if (!ok) return;
      live = false;
      await leaveOverlays();
      go();
    };
    const off = addLayer({ back: () => { void ask(() => window.history.back()); return false; } });
    const click = (e: MouseEvent) => {
      if (!live || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.origin !== window.location.origin || a.pathname === window.location.pathname) return;
      e.preventDefault(); e.stopPropagation();
      void ask(() => a.click());
    };
    const close = (e: BeforeUnloadEvent) => { if (live) { e.preventDefault(); e.returnValue = ''; } };
    document.addEventListener('click', click, true);
    window.addEventListener('beforeunload', close);
    return () => { off(); document.removeEventListener('click', click, true); window.removeEventListener('beforeunload', close); };
  }, [dirty, confirm]);
}
