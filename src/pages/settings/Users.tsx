import { useRef, useState } from 'react';
import { useEdgeFade } from '../../components/motion';
import { Icon } from '../../components/Icon';
import { ActButton, ExpandList, Loading, Missing, Pill, useUi } from '../../components/ui';
import { useSort } from '../../lib/useSort';
import { useApp } from '../../lib/app';
import { friendlyError } from '../../lib/friendlyError';
import { useUnsaved } from '../../lib/useUnsaved';
import { DEFAULT_PERMISSIONS } from '../../lib/defaults';
import { DEMO } from '../../lib/firebase';
import { fetchAll } from '../../components/WalkinEdit';
import { store, useCollection } from '../../lib/store';
import { PERM_GROUPS, ROLES, roleLabel, type Perm, type Role, type Staff } from '../../lib/types';
import { fmtTime, initial } from '../../lib/utils';
import { ReadOnlyNote } from './Settings';

const EMAIL = /^\S+@\S+\.\S+$/;

export default function Users() {
  const { can, permissions, staff: me } = useApp();
  const { toast, confirm } = useUi();
  const edit = can('users.edit');
  const users = useCollection<Staff>('users', { orderBy: ['name', 'asc'] });
  const [roleTab, setRoleTab] = useState<'all' | Role>('all');
  const roleSegRef = useRef<HTMLDivElement>(null);
  useEdgeFade(roleSegRef, roleTab);
  const [f, setF] = useState({ name: '', email: '', phone: '', role: 'mechanic' as Role });
  const [editing, setEditing] = useState<Staff | null>(null);
  const [moving, setMoving] = useState('');
  useUnsaved(edit && !!(f.name.trim() || f.email.trim()));
  // hooks before the loading return
  const sorter = useSort<Staff>('staff', [
    { k: 'name', l: '姓名', v: (u) => u.name },
    { k: 'role', l: '角色', v: (u) => ROLES.findIndex((r) => r.key === u.role) },
    { k: 'active', l: '状态', v: (u) => (u.active ? 0 : 1) },
    { k: 'login', l: '最近登录', v: (u) => u.lastLogin, dir: 'desc' },
  ]);
  if (!users) return <Loading />;
  const list = sorter.apply(users.filter((u) => roleTab === 'all' || u.role === roleTab));
  const add = async () => {
    const email = f.email.trim().toLowerCase();
    if (users.some((u) => u.id === email)) { toast('这个账号已经在名单里'); return; }
    await store.set(`users/${email}`, { email, name: f.name.trim(), phone: f.phone.trim(), role: f.role, active: true });
    setF({ name: '', email: '', phone: '', role: 'mechanic' });
    toast(`已加入 ${f.name.trim()}，现在可以用这个 email 登录（Google 或 email + 密码）`);
  };
  const toggleActive = async (u: Staff) => {
    if (u.id === me!.id) { toast('不能停用自己'); return; }
    if (u.active && !(await confirm({ title: `停用 ${u.name}？`, body: '停用后无法登录，但过去的记录会保留。', ok: '停用', danger: true }))) return;
    await store.update(`users/${u.id}`, { active: !u.active });
    toast(u.active ? `已停用 ${u.name}` : `已启用 ${u.name}`, () => store.update(`users/${u.id}`, { active: u.active }));
  };
  // 改人员资料；email 改了就搬到新的人员文件（文件编号就是 email），派工也一起转过去
  const saveEdit = async (u: Staff) => {
    const e = editing!;
    const to = (e.email ?? u.id).trim().toLowerCase();
    const base = { name: e.name.trim(), phone: e.phone || '', role: e.role };
    if (to === u.id) { await store.update(`users/${u.id}`, base); setEditing(null); toast('已保存'); return; }
    if (!EMAIL.test(to)) { toast('email 格式不对'); return; }
    if (users.some((x) => x.id === to)) { toast(`${to} 已经在名单里`); return; }
    if (!(await confirm({ title: `把 ${u.name} 的 email 改成 ${to}？`, body: `之后 ${u.id} 不能再登录，要用 ${to} 登录。派给他的工作表和行程会一起转到新的 email。`, ok: '改 email' }))) return;
    try {
      setMoving('正在转移…');
      const { id: _old, ...rest } = u as any;
      await store.set(`users/${to}`, { ...rest, ...base, email: to, lastLogin: null });
      const [ws1, ws2, trips] = await Promise.all([
        fetchAll<any>('worksheets', { where: [['assignees', 'array-contains', u.id]] }),
        fetchAll<any>('worksheets', { where: [['assignee', '==', u.id]] }),
        fetchAll<any>('trips', { where: [['driver', '==', u.id]] }),
      ]);
      for (const w of [...new Map([...ws1, ...ws2].map((w) => [w.id, w])).values()]) {
        await store.update(`worksheets/${w.id}`, { assignees: (w.assignees || []).map((x: string) => (x === u.id ? to : x)), ...(w.assignee === u.id ? { assignee: to } : {}) });
      }
      for (const t of trips) await store.update(`trips/${t.id}`, { driver: to });
      await store.remove(`users/${u.id}`);
      setEditing(null);
      toast(`已改为 ${to}`);
    } catch (x) { toast(friendlyError(x, 'email 没有改成功，请再试一次'), undefined, 'error'); }
    setMoving('');
  };
  const togglePerm = async (p: Perm, r: Role) => {
    const cur = permissions[p] || DEFAULT_PERMISSIONS[p];
    const next = cur.includes(r) ? cur.filter((x) => x !== r) : [...cur, r];
    if ((p === 'users.edit' || p === 'settings.edit') && r === 'admin' && !next.includes('admin')) { toast('管理员必须保留这项权限'); return; }
    await store.set('settings/permissions', { ...permissions, [p]: next });
    toast('已保存权限', () => store.set('settings/permissions', { ...permissions, [p]: cur }));
  };
  return (
    <div className="col" style={{ gap: 20 }}>
    <div className="row">
      <div className="col" style={{ flex: '999 1 560px', gap: 20 }}>
        <section className="card tight">
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, padding: '12px 12px 14px' }}>
            <div className="col" style={{ gap: 6 }}><h2>人员名单</h2><p className="small muted" style={{ margin: 0 }}>{users.filter((u) => u.active).length} 人使用中 · {users.filter((u) => !u.active).length} 人已停用。停用后无法登录，但过去的记录会保留。</p></div>
            <div className="seg" role="tablist" ref={roleSegRef}>{([['all', '全部'], ...ROLES.map((r) => [r.key, r.label])] as [string, string][]).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={roleTab === k} className={roleTab === k ? 'on' : ''} onClick={() => setRoleTab(k as any)}>{l}</button>)}</div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 12px 10px' }}>{sorter.pill}</div>
          <ExpandList rows={list} cols="minmax(0,1.6fr) minmax(0,1fr) minmax(0,0.7fr)" head={['姓名', '角色', '状态']} sortKeys={['name', 'role', 'active']} sort={sorter.sort} onSort={sorter.choose}
            sheet={(u) => ({ label: `员工 ${u.name}`, title: u.name, sub: `${roleLabel(u.role)}${u.email ? ` · ${u.email}` : ''}`, chips: <span className={`dchip ${u.active ? '' : 'red'}`}>{u.active ? '使用中' : '已停用'}</span> })}
            summary={(u) => <>
              <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, opacity: u.active ? 1 : 0.55 }}><span className="avatar notranslate sm">{initial(u.name)}</span><b className="ell">{u.name}</b></span>
              <span><span className="tag">{roleLabel(u.role)}</span></span>
              <span><Pill tone={u.active ? 'green' : 'grey'}>{u.active ? '使用中' : '已停用'}</Pill></span>
            </>}
            detail={(u) => editing?.id === u.id ? (
              <div className="grid2">
                <div className="field"><label htmlFor="eu-n">姓名</label><input id="eu-n" className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
                <div className="field" style={{ gridColumn: '1 / -1' }}><label htmlFor="eu-e">登录 email</label><input id="eu-e" className="input" type="email" inputMode="email" autoCapitalize="none" value={editing.email ?? u.id} disabled={u.id === me!.id} onChange={(e) => setEditing({ ...editing, email: e.target.value })} />
                  <span className="small muted">{u.id === me!.id ? '不能改自己的 email（改了会马上登出、进不来）。请另一位管理员帮你改。' : '打错了可以在这里改。改了之后，他要用新的 email 登录；派给他的工作表会一起转过去。'}</span></div>
                <div className="field"><label htmlFor="eu-p">电话</label><input id="eu-p" className="input" value={editing.phone || ''} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} /></div>
                <div className="field" style={{ gridColumn: '1 / -1' }}><span className="lbl">角色</span><div className="chips">{ROLES.map((r) => <button key={r.key} type="button" className={`choice ${editing.role === r.key ? 'on' : ''}`} aria-pressed={editing.role === r.key} onClick={() => setEditing({ ...editing, role: r.key })}>{r.label}</button>)}</div></div>
                <div className="chips"><button className="btn ghost sm" type="button" onClick={() => setEditing(null)}>取消</button><ActButton className="btn sm" busyText={moving || '保存中…'} disabled={!editing.name.trim()} onClick={() => saveEdit(u)}>保存</ActButton></div>
              </div>
            ) : <>
              <dl className="dgrid"><div><dt>登录 email</dt><dd style={{ wordBreak: 'break-all' }}>{u.email || u.id}</dd></div><div><dt>电话</dt><dd>{u.phone || '—'}</dd></div><div><dt>最近登录</dt><dd>{u.lastLogin ? fmtTime(u.lastLogin) : '还没登录'}</dd></div></dl>
              {edit && <div className="chips"><button className="btn ghost sm" type="button" onClick={() => setEditing(u)}><Icon name="edit" />编辑</button><ActButton className="btn ghost sm" busyText={null} onClick={() => toggleActive(u)}>{u.active ? '停用' : '启用'}</ActButton></div>}
            </>}
          />
        </section>
      </div>
      {edit ? (
        <section className="card aside" style={{ border: '1px solid var(--line)' }}>
          <h2>新增人员</h2>
          <div className="field"><label htmlFor="u-n">姓名 *</label><input id="u-n" className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="例如：吴志强" /></div>
          <div className="field"><label htmlFor="u-e">登录 email *</label><input id="u-e" className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="name@gmail.com 或公司 Google 邮箱" /></div>
          <div className="field"><label htmlFor="u-p">电话（选填）</label><input id="u-p" className="input" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
          <div className="field"><span className="lbl">角色</span><div className="grid2" style={{ gap: 8 }}>{ROLES.map((r) => <button key={r.key} type="button" role="radio" aria-checked={f.role === r.key} className={`choice ${f.role === r.key ? 'on' : ''}`} onClick={() => setF({ ...f, role: r.key })}>{r.label}</button>)}</div></div>
          <p className="small muted" style={{ margin: 0, lineHeight: 1.6 }}>{DEMO ? '示范模式：新加的人员不能真的登录。' : '加入后，可以用 Google 账号登录，或用 email 自己设定密码。'}</p>
          {!!f.email.trim() && !EMAIL.test(f.email.trim()) && <span className="small" role="alert" style={{ color: 'var(--red-ink)' }}>email 格式不对，例如 ali@gmail.com</span>}
          {(f.name.trim() || f.email.trim()) && (!f.name.trim() || !f.email.trim()) ? <Missing list={[!f.name.trim() ? '姓名' : '登录 email']} /> : null}
          <ActButton className="btn" disabled={!f.name.trim() || !EMAIL.test(f.email.trim())} onClick={add}>加入人员名单</ActButton>
        </section>
      ) : <ReadOnlyNote />}
    </div>
    {/* 角色权限占整行（表格比较宽） */}
    <section className="card tight">
      <div className="col" style={{ gap: 6, padding: '12px 12px 14px' }}><h2>角色权限</h2><p className="small muted" style={{ margin: 0 }}>每个角色可以做什么。改动对该角色的所有人员生效。</p></div>
      {PERM_GROUPS.map((g) => (
        <div key={g.group}>
          <div style={{ padding: '14px 14px 6px', fontSize: '0.87rem', fontWeight: 600, color: 'var(--blue-ink)' }}>{g.group}</div>
          <div className="lhead permrow" style={{ gridTemplateColumns: `minmax(0,2fr) repeat(4, 72px)` }}><span /> {ROLES.map((r) => <span key={r.key} style={{ textAlign: 'center' }}>{r.label}</span>)}</div>
          {g.items.map((it) => (
            <div key={it.key} className="lrow permrow" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,2fr) repeat(4, 72px)', gap: 12, alignItems: 'center', padding: '6px 14px' }}>
              <span>{it.label}</span>
              {ROLES.map((r) => { const on = (permissions[it.key] || []).includes(r.key); return <button key={r.key} type="button" role="checkbox" aria-checked={on} aria-label={`${r.label}：${it.label}`} disabled={!edit} onClick={() => togglePerm(it.key, r.key)} className={`check ${on ? 'on' : ''}`} style={{ width: 44, height: 44, borderRadius: 12, justifySelf: 'center', cursor: edit ? 'pointer' : 'default' }}>{on && <Icon name="check" size={14} stroke={3} />}</button>; })}
            </div>
          ))}
        </div>
      ))}
    </section>
    </div>
  );
}
