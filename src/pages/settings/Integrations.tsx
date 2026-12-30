import { roleLabel } from '../../lib/types';
import { useState } from 'react';
import { Icon } from '../../components/Icon';
import { Banner, Pill, Switch, useUi } from '../../components/ui';
import { useApp } from '../../lib/app';
import { friendlyError } from '../../lib/friendlyError';
import { API_URL, DEMO, VAPID_KEY } from '../../lib/firebase';
import { callApi } from '../../lib/notify';
import { store, useDoc } from '../../lib/store';
import { fmtTime } from '../../lib/utils';
import { NOTIFY_KINDS } from '../../lib/prefs';

interface PushPerson { id: string; name: string; role: string; devices: number; last: string; ios: boolean; off: string[] }
interface PushStatus { people: PushPerson[]; last: { at: string; notes: number; sent: number; noDevice: string[]; errors: string[] } | null; beat: string | null; waiting: number }

interface Integ {
  autocount?: { configured?: boolean; lastRun?: string; lastSuccess?: string; lastError?: string; counts?: Record<string, number> };
  google?: { connected?: boolean; email?: string; folderUrl?: string; calendarUrl?: string; lastSync?: string; lastError?: string };
  options?: { drivePdf?: boolean; drivePhotos?: boolean; calMaint?: boolean; calRentEnd?: boolean; calInspection?: boolean; calTrips?: boolean };
}

export default function Integrations() {
  const { can } = useApp();
  const { toast } = useUi();
  const d = useDoc<Integ>('settings/integrations');
  const [busy, setBusy] = useState('');
  const [ps, setPs] = useState<PushStatus | null>(null);
  const [ti, setTi] = useState<{ configured: boolean; ok?: boolean; error?: string } | null>(null);
  const pingTi = async () => {
    setBusy('ti');
    try { setTi(await callApi('/api/trustinsure/ping')); } catch (e: any) { toast(e.message); }
    setBusy('');
  };
  const check = async () => {
    setBusy('pcheck');
    try { setPs(await callApi('/api/push/status')); } catch (e) { toast(friendlyError(e, '没有成功，请再试一次'), undefined, 'error'); }
    setBusy('');
  };
  const edit = can('settings.edit');
  const pushReady = !DEMO && !!API_URL && !!VAPID_KEY;
  const ac = d?.autocount;
  const g = d?.google;
  const o = { drivePdf: true, drivePhotos: true, calMaint: true, calRentEnd: true, calInspection: true, calTrips: true, ...(d?.options || {}) };
  const setOpt = async (k: keyof typeof o, v: boolean) => {
    try { await store.set('settings/integrations', { options: { ...o, [k]: v } }, true); toast('已保存'); } catch (e) { toast(friendlyError(e), undefined, 'error'); }
  };
  // 后端先确认是管理员，再给回 Google 的授权网址；登录凭证不放进网址
  const connectGoogle = async () => {
    setBusy('google');
    try { window.location.href = (await callApi('/api/google/connect', { back: window.location.href })).url; } catch (e) { toast(friendlyError(e, '没有成功，请再试一次'), undefined, 'error'); setBusy(''); }
  };
  const run = async (key: string, path: string, ok: string) => {
    setBusy(key);
    try { await callApi(path); toast(ok); } catch (e) { toast(friendlyError(e, '没有成功，请再试一次'), undefined, 'error'); }
    setBusy('');
  };
  const card = (title: string, sub: string, icon: string, status: React.ReactNode, children: React.ReactNode) => (
    <section className="card intcard">
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px 14px', flexWrap: 'wrap' }}>
        <span style={{ width: 44, height: 44, borderRadius: 12, background: 'var(--card)', display: 'grid', placeItems: 'center', flex: 'none' }}><Icon name={icon} size={20} /></span>
        <div className="col" style={{ gap: 3, flex: '1 1 160px', minWidth: 0 }}><h2 style={{ fontSize: '1.05rem' }}>{title}</h2><span className="k">{sub}</span></div>
        {status}
      </div>
      {/* 资料行和开关排两栏；说明和按钮占整行（.intgrid 的规则） */}
      <div className="intgrid">{children}</div>
    </section>
  );
  const row = (k: string, v: React.ReactNode) => <div className="sub" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', padding: '10px 14px' }}><span className="k">{k}</span><span style={{ fontWeight: 600, textAlign: 'right' }}>{v}</span></div>;
  const sw = (k: keyof typeof o, l: string) => <div className="sub" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', padding: '8px 14px' }}><span>{l}</span><Switch on={o[k]} label={l} onChange={(v) => edit && setOpt(k, v)} /></div>;
  return (
    <>
      {DEMO && <Banner tone="blue" title="示范模式">示范版不会真的连接，正式系统才能使用这里的功能。</Banner>}
      {!DEMO && !API_URL && <Banner tone="amber" title="系统连接还没设好">同步、推送和 Google 连接暂时不能用，请联络负责系统的人完成设定。</Banner>}
      <div className="col" style={{ gap: 20 }}>
        {card('员工登录', '只有人员名单里的员工可以登录', 'user', <Pill tone="green">已启用</Pill>, <>
          {row('登录方式', 'Google 账号，或 email + 密码')}
          {row('谁可以登录', '人员名单中的账号')}
          <span className="small muted">要加人或停用，到「人员与权限」。用 email + 密码的员工，第一次要按「第一次使用」设定密码并验证 email。</span>
        </>)}
        {card('Google Drive', '结案时保存工作表 PDF 和维修照片', 'folder', <Pill tone={g?.connected ? 'green' : 'grey'}>{g?.connected ? '已连接' : '未连接'}</Pill>, <>
          {g?.connected && row('Google 账号', g.email)}
          {row('保存位置', '维修工作表系统 / 年 / 月')}
          {sw('drivePdf', '结案时保存工作表 PDF')}
          {sw('drivePhotos', '维修照片复制到 Drive')}
          <span className="small muted">复制到 Drive 满 3 个月后，系统里的那份会自动删掉，只留 Drive。</span>
          {g?.lastError && <span className="small" style={{ color: 'var(--red-ink)', overflowWrap: 'anywhere' }}>上次出错：{g.lastError}</span>}
          <div className="chips">
            {edit && !DEMO && <button className="btn sm" type="button" disabled={busy === 'google'} onClick={connectGoogle}>{g?.connected ? '重新连接 Google' : '连接 Google 账号'}</button>}
            {g?.folderUrl && <a className="btn ghost sm" href={g.folderUrl} target="_blank" rel="noreferrer">打开文件夹</a>}
          </div>
        </>)}
        {card('Google 日历', '保养、租期、验车、运输自动排进日历', 'cal', <Pill tone={g?.connected ? 'green' : 'grey'}>{g?.connected ? '已连接' : '未连接'}</Pill>, <>
          {row('日历', '机械保养与租期')}
          {sw('calMaint', '每月保养日')}
          {sw('calRentEnd', '租期结束日')}
          {sw('calInspection', '验车日期')}
          {sw('calTrips', '交通运输行程')}
          {g?.lastSync && row('最近同步', fmtTime(g.lastSync))}
          <div className="chips">
            {g?.connected && <button className="btn ghost sm" type="button" disabled={busy === 'cal'} onClick={() => run('cal', '/api/google/sync', '已同步到 Google 日历')}><Icon name="sync" />立即同步</button>}
            {g?.calendarUrl && <a className="btn ghost sm" href={g.calendarUrl} target="_blank" rel="noreferrer">在 Google 日历中打开</a>}
          </div>
          <span className="small muted">连接 Google 账号后会自动建立日历，可在 Google 日历里再共享给员工。</span>
        </>)}
        {card('AutoCount', '同步机械、顾客资料（零件在本系统管理）', 'sync', <Pill tone={!ac?.configured ? 'grey' : ac.lastError && (!ac.lastSuccess || ac.lastRun! > ac.lastSuccess) ? 'amber' : 'green'}>{!ac?.configured ? '未设定' : ac.lastError && (!ac.lastSuccess || ac.lastRun! > ac.lastSuccess) ? '同步失败' : '已连接'}</Pill>, <>
          {row('连接方式', '自动同步')}
          {row('同步频率', '每 15 分钟')}
          {row('最近成功同步', ac?.lastSuccess ? fmtTime(ac.lastSuccess) : '—')}
          {ac?.counts && row('上次同步', `机械 ${ac.counts.machines ?? 0} · 顾客 ${ac.counts.customers ?? 0}（只同步编号、名字、电话）`)}
          {ac?.lastError && <span className="small" style={{ color: 'var(--amber-ink)', overflowWrap: 'anywhere' }}>上次出错：{ac.lastError}</span>}
          <div className="chips"><button className="btn ghost sm" type="button" disabled={busy === 'ac'} onClick={() => run('ac', '/api/autocount/sync', '同步完成')}><Icon name="sync" />立即同步</button></div>
          <span className="small muted">AutoCount 的密钥只放在服务器，不会出现在网页上。</span>
        </>)}
        {card('TrustInsure', '有保险要更新的单自动送过去，办好自动收回', 'sync', <Pill tone={!ti || !ti.configured ? 'grey' : ti.ok ? 'green' : 'red'}>{!ti ? '还没测试' : !ti.configured ? '未设定' : ti.ok ? '已连接' : '连接失败'}</Pill>, <>
          {row('送过去', '只办保险，或保险 + 路税')}
          {row('收回来', '新到期日、保单和路税文件')}
          {row('查进度', '每 5 分钟')}
          {ti && !ti.configured && <span className="small" role="status" style={{ color: 'var(--amber-ink)' }}>请在 Cloudflare 的 weehong-api 加入两个机密变量：TRUSTINSURE_URL（TrustInsure 的网址）和 TRUSTINSURE_SECRET（和 TrustInsure 的 WEEHONG_SECRET 一样）。</span>}
          {ti?.error && <span className="small" role="alert" style={{ color: 'var(--red-ink)', overflowWrap: 'anywhere' }}>{ti.error}</span>}
          {can('users.edit') && <div className="chips"><button className="btn ghost sm" type="button" disabled={busy === 'ti'} onClick={pingTi}><Icon name="check" />测试连接</button></div>}
          <span className="small muted">只办路税的单不会送过去。</span>
        </>)}
        {card('弹窗通知', '手机和电脑的推送通知', 'bell', <Pill tone={pushReady ? 'green' : 'amber'}>{pushReady ? '已启用' : '还没设好'}</Pill>, <>
          {row('推送服务', '系统自带')}
          {row('发送频率', '每分钟检查一次')}
          <span className="small muted">每个人在“显示与语言”页按“开启弹窗通知”，就会在那台设备收到通知。</span>
          <div className="chips">
            <button className="btn ghost sm" type="button" disabled={busy === 'push'} onClick={() => run('push', '/api/push/test', '已发送测试通知，几秒内会弹出')}>发送测试通知给自己</button>
            {can('users.edit') && <button className="btn ghost sm" type="button" disabled={busy === 'pcheck'} onClick={check}><Icon name="check" />检查每个人的通知</button>}
          </div>
          {ps && (
            <div className="col" style={{ gap: 10 }}>
              {row('自动发送', ps.last ? `最近一次 ${fmtTime(ps.last.at)}：${ps.last.notes} 条通知，弹出 ${ps.last.sent} 次` : '还没有记录')}
              {row('排程', ps.beat ? `正常（${fmtTime(ps.beat)} 还在跑）` : '还没有记录（更新后一小时内会出现）')}
              {ps.waiting > 0 && <span className="small" style={{ color: 'var(--amber-ink)' }}>有 {ps.waiting} 条通知还没发出，排程可能没有在跑</span>}
              {!!ps.last?.errors.length && <span className="small" style={{ color: 'var(--amber-ink)', overflowWrap: 'anywhere' }}>发送出错：{ps.last.errors.join('；')}</span>}
              {!!ps.last?.noDevice.length && (
                <div className="col" style={{ gap: 4 }}>
                  <span className="small" style={{ color: 'var(--amber-ink)' }}>上次有通知没弹出，因为收件人没有在任何设备开启通知：</span>
                  {ps.last.noDevice.map((x, i) => <span key={i} className="small muted">· {x}</span>)}
                </div>
              )}
              <div className="pushpeople">
                {ps.people.sort((a, b) => a.devices - b.devices).map((u) => (
                  <div key={u.id} className="pprow">
                    <b>{u.name}</b><span className="small muted">{roleLabel(u.role)}</span>
                    <span style={{ marginLeft: 'auto' }}>{u.devices
                      ? <Pill tone="green">{u.devices} 台设备已开启</Pill>
                      : <Pill tone="amber">没有开启</Pill>}</span>
                    {u.off.length > 0 && <span className="small muted" style={{ flexBasis: '100%' }}>自己关掉了：{u.off.map((k) => NOTIFY_KINDS.find((n) => n.key === k)?.label || k).join('、')}</span>}
                  </div>
                ))}
              </div>
              <span className="small muted">「没有开启」的人收不到弹窗，只会在系统的通知列表看到。请他们在自己的手机打开系统 → 头像 → 显示与语言 → 开启弹窗通知。iPhone 要先「加到主画面」，从主画面打开系统再开启。</span>
            </div>
          )}
        </>)}
      </div>
    </>
  );
}
