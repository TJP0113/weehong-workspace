import { useRef } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useEdgeFade } from '../../components/motion';
import { useApp } from '../../lib/app';
import { PageHero } from '../../components/glass';
import Display from './Display';
import Fields from './Fields';
import General from './General';
import Integrations from './Integrations';
import Positions from './Positions';
import Statuses from './Statuses';
import Users from './Users';
import MaintenanceSettings from './MaintenanceSettings';
import BackupSettings from './BackupSettings';
import { WaTemplatesCard } from './WaTemplatesCard';
import { NotifyTemplatesCard } from './NotifyTemplatesCard';

/* 设置分类分四组：自己的显示设定、公司资料、工作表怎么填、系统连接与维护。
   who：all = 每个人都看得到；admin = 有「修改设置」或「管理人员」权限；owner = 只有管理员角色 */
type Who = 'all' | 'admin' | 'owner';
const GROUPS: { g: string; items: [string, string, Who][] }[] = [
  { g: '我的', items: [['display', '显示与语言', 'all']] },
  { g: '公司', items: [['general', '公司资料', 'admin'], ['users', '人员与权限', 'admin'], ['messages', '讯息范本', 'admin'], ['notify', '通知内容', 'admin']] },
  { g: '工作表', items: [['fields', '字段', 'admin'], ['statuses', '工作状态', 'admin'], ['positions', '零件位置', 'admin']] },
  { g: '系统', items: [['integrations', '连接', 'admin'], ['maintenance', '网站维护', 'owner'], ['backup', '备份与还原', 'owner']] },
];

export default function Settings() {
  const { can, role } = useApp();
  const admin = can('settings.edit') || can('users.edit');
  const navRef = useRef<HTMLElement>(null);
  useEdgeFade(navRef, useLocation().pathname, '.on');
  const allowed = (w: Who) => w === 'all' || (w === 'owner' ? role === 'admin' : admin);
  const groups = GROUPS.map((x) => ({ ...x, items: x.items.filter(([, , w]) => allowed(w)) })).filter((x) => x.items.length);
  const home = admin ? 'general' : 'display';
  return (
    <>
      <PageHero label="设置" photo={false} title="系统设置" />
      <div className="setwrap">
        <nav aria-label="设置分类" ref={navRef} className="card setnav">
          {groups.map((x) => (
            <div key={x.g} className="setgroup" role="group" aria-labelledby={`sg-${x.g}`}>
              <span id={`sg-${x.g}`} className="setglabel">{x.g}</span>
              {x.items.map(([k, l]) => (
                <NavLink key={k} to={`/settings/${k}`} className={({ isActive }) => `nav ${isActive ? 'on' : ''}`}>{l}</NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="setbody">
          <Routes>
            <Route index element={<Navigate to={home} replace />} />
            <Route path="fields" element={<Fields />} />
            <Route path="positions" element={<Positions />} />
            <Route path="statuses" element={<Statuses />} />
            <Route path="users" element={<Users />} />
            <Route path="general" element={<General />} />
            <Route path="messages" element={<WaTemplatesCard />} />
            <Route path="notify" element={<NotifyTemplatesCard />} />
            <Route path="display" element={<Display />} />
            <Route path="integrations" element={<Integrations />} />
            <Route path="maintenance" element={<MaintenanceSettings />} />
            <Route path="backup" element={<BackupSettings />} />
            <Route path="*" element={<Navigate to={home} replace />} />
          </Routes>
        </div>
      </div>
    </>
  );
}

export function ReadOnlyNote() {
  return <p className="small muted" style={{ margin: 0 }}>只有管理员可以修改这里的设置。</p>;
}
