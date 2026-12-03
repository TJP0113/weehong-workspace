/* Shown under the top bar when the server refuses a read, so a page never sits on "loading" without
   saying why. One line per kind of problem, a retry button, and for admins the collections involved
   and the Firebase link that creates a missing index. */
import { useEffect } from 'react';
import { useApp } from '../lib/app';
import { retryReads, useReadErrors, type ReadError } from '../lib/store';
import { Icon } from './Icon';

const COL: Record<string, string> = {
  worksheets: '工作表', inspections: '验车', inspFleet: '验车顾客名单', customers: '顾客', rentalOrders: '租赁订单',
  machines: '机械', parts: '零件', notifications: '通知', trips: '运输', users: '人员', settings: '设定', counters: '编号',
};
const colName = (path: string) => COL[path.split('/')[path.split('/').length % 2 === 0 ? path.split('/').length - 2 : path.split('/').length - 1]] || COL[path.split('/')[0]] || path.split('/')[0];

function explain(code: string) {
  switch (code) {
    case 'permission-denied': return { title: '没有权限读取这部分资料', fix: '请管理员在「设置 · 人员与角色」检查你的角色，或确认数据库规则已经部署。' };
    case 'failed-precondition': return { title: '数据库还缺少索引，这部分资料暂时读不到', fix: '请管理员部署 firestore.indexes.json（索引建好要几分钟），然后按重试。' };
    case 'unavailable': case 'deadline-exceeded': return { title: '连不上服务器', fix: '请检查网络，恢复后按重试。' };
    case 'resource-exhausted': return { title: '数据库今天的读取量已经用完', fix: '请管理员检查 Firebase 的方案和用量。' };
    case 'unauthenticated': return { title: '登录已过期', fix: '请重新登录。' };
    default: return { title: '部分资料读取失败', fix: '请按重试；一直失败请告诉管理员。' };
  }
}

export function ReadErrorBar() {
  const errors = useReadErrors();
  const { role } = useApp();
  // the network coming back is the most common fix: retry by itself
  useEffect(() => {
    if (!errors.length) return;
    const on = () => retryReads();
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, [errors.length]);
  if (!errors.length) return null;
  const byCode = new Map<string, ReadError[]>();
  errors.forEach((e) => byCode.set(e.code, [...(byCode.get(e.code) || []), e]));
  const admin = role === 'admin';
  return (
    <div className="readerr" role="alert">
      <span className="readerr-icon" aria-hidden="true"><Icon name="warn" size={18} /></span>
      <div className="col" style={{ gap: 6, flex: 1, minWidth: 0 }}>
        {[...byCode.entries()].map(([code, list]) => {
          const x = explain(code);
          const cols = [...new Set(list.map((e) => colName(e.path)))];
          const links = [...new Set(list.map((e) => e.indexUrl).filter(Boolean))] as string[];
          return (
            <div key={code} className="col" style={{ gap: 2 }}>
              <b>{x.title}（{cols.join('、')}）</b>
              <span className="small">{x.fix}</span>
              {admin && links.map((u, i) => <a key={u} className="small" href={u} target="_blank" rel="noreferrer">在 Firebase 建立缺少的索引{links.length > 1 ? ` ${i + 1}` : ''}</a>)}
              {admin && <span className="small faint notranslate">{code} · {[...new Set(list.map((e) => e.path))].join(', ')}</span>}
            </div>
          );
        })}
      </div>
      <button className="btn sm" type="button" onClick={retryReads}><Icon name="sync" />重试</button>
    </div>
  );
}
