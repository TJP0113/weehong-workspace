/* 维护模式开启时，管理员以外的员工只看到这一页。开关是即时的：维护一结束，这页自己回到系统 */
import { useEffect } from 'react';
import { useApp } from '../lib/app';
import { whenLabel } from '../lib/maintenance';

export default function MaintenancePage() {
  const { maintenance: m, staff, signOut } = useApp();
  // 右边滚动条的位置也换成深色
  useEffect(() => { document.documentElement.classList.add('maint'); return () => document.documentElement.classList.remove('maint'); }, []);
  return (
    <div className="maintwrap">
      <section className="maintcard" aria-labelledby="mt-h">
        <img className="maintlogo" src="/logo-white.png" alt="WEE HONG" />
        <div className="maintgear" aria-hidden="true"><i /></div>
        <h1 id="mt-h">系统维护中</h1>
        <p className="maintmsg">{m.message?.trim() || '系统正在更新，暂时不能使用。'}</p>
        {m.until && <p className="maintuntil">预计恢复：<b>{whenLabel(m.until)}</b></p>}
        <p className="mainthint">维护结束后，这一页会自动回到系统，不用重新整理。现在不能查看或修改任何资料。</p>
        <div className="maintfoot">
          <span className="notranslate">{staff?.name}</span>
          <button className="btn ghost sm" type="button" onClick={() => signOut()}>退出登录</button>
        </div>
      </section>
    </div>
  );
}
