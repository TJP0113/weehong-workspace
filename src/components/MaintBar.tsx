/* 管理员在维护模式中仍可使用系统，顶部提醒他维护还开着 */
import { Link } from 'react-router-dom';
import { useApp } from '../lib/app';
import { Icon } from './Icon';

export function MaintBar() {
  const { maintenance, role } = useApp();
  if (!maintenance.on || role !== 'admin') return null;
  return (
    <div className="maintbar" role="status">
      <span className="maintbar-icon" aria-hidden="true"><Icon name="lock" size={17} /></span>
      <span style={{ flex: 1, minWidth: 0 }}><b>维护模式开启中</b><span className="small"> · 其他员工现在只看到维护页面</span></span>
      <Link className="btn sm" to="/settings/maintenance">结束维护</Link>
    </div>
  );
}
