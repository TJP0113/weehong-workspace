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

const ITEMS = [
  ['fields', '工作表字段'], ['positions', '零件位置区分'], ['statuses', '工作状态'], ['users', '人员与角色'],
  ['general', '公司与车辆'], ['display', '显示与语言'], ['integrations', '连接与整合'], ['maintenance', '网站维护'],
];

export default function Settings() {
  const { can, role } = useApp();
  const admin = can('settings.edit') || can('users.edit');
  const navRef = useRef<HTMLElement>(null);
  useEdgeFade(navRef, useLocation().pathname, '.on');
  return (
    <>
      <PageHero label="设置" photo={false} title={<>系统<br />设置</>} sub="字段、零件位置、工作状态、人员权限、公司资料、显示与连接" />
      <div className="row">
        <nav aria-label="设置分类" ref={navRef} className="card setnav" style={{ flex: '1 1 200px', maxWidth: '100%', padding: 8, gap: 2, borderRadius: 20 }}>
          {ITEMS.filter(([k]) => (k === 'maintenance' ? role === 'admin' : admin || k === 'display')).map(([k, l]) => (
            <NavLink key={k} to={`/settings/${k}`} className={({ isActive }) => `nav ${isActive ? 'on' : ''}`} style={{ minHeight: 44, padding: '0 12px' }}>{l}</NavLink>
          ))}
        </nav>
        <div className="col" style={{ flex: '999 1 640px', gap: 20 }}>
          <Routes>
            <Route index element={<Navigate to={admin ? 'fields' : 'display'} replace />} />
            <Route path="fields" element={<Fields />} />
            <Route path="positions" element={<Positions />} />
            <Route path="statuses" element={<Statuses />} />
            <Route path="users" element={<Users />} />
            <Route path="general" element={<General />} />
            <Route path="display" element={<Display />} />
            <Route path="integrations" element={<Integrations />} />
            <Route path="maintenance" element={<MaintenanceSettings />} />
            <Route path="*" element={<Navigate to={admin ? 'fields' : 'display'} replace />} />
          </Routes>
        </div>
      </div>
    </>
  );
}

export function ReadOnlyNote() {
  return <p className="small muted" style={{ margin: 0 }}>只有管理员可以修改这里的设置。</p>;
}
