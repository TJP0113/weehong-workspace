/* A customer's name that opens the customer page (repair history, vehicles, inspections, rentals). */
import { Link } from 'react-router-dom';

export const customerHref = (name: string) => `/customer?n=${encodeURIComponent(name.trim())}`;

export function CustomerLink({ name, className }: { name?: string; className?: string }) {
  const n = (name || '').trim();
  if (!n || n === '本公司') return <>{n || '—'}</>;
  return <Link className={`clink ${className || ''}`} to={customerHref(n)} onClick={(e) => e.stopPropagation()}>{n}</Link>;
}
