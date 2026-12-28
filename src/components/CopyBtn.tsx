/* 资料旁边的小复制按钮：员工在 AutoCount 开户口、开单时直接贴上，名字和系统完全一样 */
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { useUi } from './ui';

export async function copyText(t: string) {
  try { await navigator.clipboard.writeText(t); return true; } catch { /* 旧浏览器或没有权限，改用下面的方法 */ }
  const ta = document.createElement('textarea');
  ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  return ok;
}

export function CopyBtn({ text, what = '' }: { text?: string | null; what?: string }) {
  const { toast } = useUi();
  const [done, setDone] = useState(false);
  const t = useRef<number>();
  useEffect(() => () => window.clearTimeout(t.current), []);
  const v = (text || '').trim();
  if (!v || v === '—') return null;
  const go = async (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (await copyText(v)) {
      setDone(true); window.clearTimeout(t.current); t.current = window.setTimeout(() => setDone(false), 1600);
      toast(`已复制${what ? `${what}：` : ''}${v}`);
    } else toast('复制失败，请长按文字自己复制', undefined, 'error');
  };
  return (
    <button type="button" className={`copybtn ${done ? 'done' : ''}`} onClick={go} aria-label={`复制${what}${what ? '：' : ''}${v}`} title={`复制${what}`}>
      <Icon name={done ? 'check' : 'copy'} size={14} stroke={done ? 2.8 : 2} />
    </button>
  );
}
