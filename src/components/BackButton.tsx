/* Top-left back arrow: goes back to the page you came from (board, 我的工作, search, a notice…).
   Only when there is no earlier page in this tab — a link opened from a notification or typed in —
   does it go to `fallback`. */
import { type MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from './Icon';

export function BackButton({ fallback, label = '返回' }: { fallback: string; label?: string }) {
  const nav = useNavigate();
  const go = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // new tab / window: follow the link
    e.preventDefault();
    // react-router numbers its own history entries; idx 0 is the first page of the system in this tab
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) nav(-1); else nav(fallback, { replace: true });
  };
  return <a className="iconbtn" href={fallback} onClick={go} aria-label={label}><Icon name="left" /></a>;
}
