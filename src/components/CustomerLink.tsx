/* A customer's name that opens the customer page (repair history, vehicles, inspections, rentals). */
import { Link } from 'react-router-dom';

/** 旧工作表里的顾客名可能多了空格（手打的时候），把原样也带过去，顾客页才找得到那几张工作表 */
export const customerHref = (name: string) => {
  const n = name.trim();
  return `/customer?n=${encodeURIComponent(n)}${name !== n ? `&raw=${encodeURIComponent(name)}` : ''}`;
};

export function CustomerLink({ name, className }: { name?: string; className?: string }) {
  const n = (name || '').trim();
  if (!n || n === '本公司') return <>{n || '—'}</>;
  return <Link className={`clink ${className || ''}`} to={customerHref(name || n)} onClick={(e) => e.stopPropagation()}>{n}</Link>;
}
