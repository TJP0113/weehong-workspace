import { addDays, myDate, nowIso, type Env } from './env';
import { addDoc, deleteDoc, getDoc, patchDoc, query } from './firestore';
import { serviceToken } from './google';
import { noteText, notifyI18n, renderNotify, type NotifyI18n, type NotifyTemplates } from '../../src/lib/notifyTemplates';

/** Sends pop-up notifications (phone + computer) for notification docs that haven't been pushed yet. */
export async function sendPending(env: Env) {
  const pending = await query(env, 'notifications', [['pushed', 'EQUAL', false]], 50);
  if (!pending.length) return 0;
  const users = await query(env, 'users', [['active', 'EQUAL', true]]);
  const tokens = await query(env, 'pushTokens');
  const fcm = await serviceToken(env);
  let sent = 0;
  const noDevice: string[] = [];
  const errors: string[] = [];
  for (const n of pending) {
    await patchDoc(env, `notifications/${n.id}`, { pushed: true });
    const to: string = n.to || '';
    const kind = n.kind || 'mine';
    const recipients = (to.endsWith('@role') ? users.filter((u: any) => u.role === to.replace('@role', '')) : users.filter((u: any) => u.id === to))
      .filter((u: any) => !u.notify || u.notify[kind] !== false);
    const mine = tokens.filter((x: any) => recipients.some((u: any) => u.id === x.email));
    // 收件人都没有在任何设备开启通知：只在系统的通知列表里看得到，不会弹出
    if (!mine.length) noDevice.push(`${n.title} → ${to.endsWith('@role') ? to.replace('@role', '') : recipients[0]?.name || to}`);
    for (const t of mine) {
      const link = `${env.APP_URL}${n.href || '/'}`;
      const x = noteText(n as any, t.lang); // 这台设备选的语言
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${fcm}`, 'content-type': 'application/json' },
        body: JSON.stringify({ message: {
          token: t.token,
          notification: { title: x.title, body: x.body },
          data: { title: x.title, body: x.body, href: n.href || '/' },
          webpush: { fcm_options: { link }, notification: { icon: `${env.APP_URL}/icon-192.png`, badge: `${env.APP_URL}/icon-192.png`, tag: n.id, renotify: true }, headers: { Urgency: 'high' } },
        } }),
      });
      if (r.ok) sent++;
      else if (r.status === 404 || r.status === 400) await deleteDoc(env, `pushTokens/${t.id}`); // token no longer valid
      else errors.push(`${r.status} ${(await r.text()).slice(0, 120)}`);
    }
  }
  // 最近一次发送的结果，给「系统整合」页的通知检查用（只在有通知要发时才写）
  await env.KV.put('push:last', JSON.stringify({ at: nowIso(), notes: pending.length, sent, noDevice: noDevice.slice(0, 12), errors: errors.slice(0, 5) })).catch(() => undefined);
  return sent;
}

/** 通知检查：每个在职员工开了几台设备、最近一次自动发送的结果、排程是否在跑 */
export async function pushStatus(env: Env) {
  const users = await query(env, 'users', [['active', 'EQUAL', true]]);
  const tokens = await query(env, 'pushTokens');
  const people = users.map((u: any) => {
    const mine = tokens.filter((t: any) => t.email === u.id);
    const last = mine.map((t: any) => t.at || '').sort().pop() || '';
    const ios = mine.some((t: any) => /iPhone|iPad/.test(t.ua || ''));
    return { id: u.id, name: u.name || u.id, role: u.role, devices: mine.length, last, ios, off: u.notify ? Object.entries(u.notify).filter(([, v]) => v === false).map(([k]) => k) : [] };
  });
  const last = JSON.parse((await env.KV.get('push:last')) || 'null');
  const beat = await env.KV.get('push:beat');
  const waiting = (await query(env, 'notifications', [['pushed', 'EQUAL', false]], 50)).length;
  return { people, last, beat, waiting };
}

export async function testPush(env: Env, email: string) {
  await addDoc(env, 'notifications', { to: email, title: '测试通知', body: '如果你看到这个弹窗，手机或电脑通知已经设定好了', i18n: {
    en: { title: 'Test notification', body: 'If you can see this pop-up, notifications are set up on this phone or computer' },
    ms: { title: 'Notifikasi ujian', body: 'Jika anda nampak notifikasi ini, notifikasi sudah disediakan pada telefon atau komputer ini' },
  }, href: '/', tone: 'green', kind: 'mine', createdAt: nowIso(), readBy: [], pushed: false });
  return sendPending(env);
}

const note = (env: Env, to: string, title: string, body: string, href: string, tone: string, kind: string, i18n?: NotifyI18n) =>
  addDoc(env, 'notifications', { to, title, body, ...(i18n ? { i18n } : {}), href, tone, kind, createdAt: nowIso(), readBy: [], pushed: false });
/** 每日提醒里系统自己产生的字（整份翻译字典太大，后端只放这几个）；后面接的地点保持原文 */
const DAILY: [string, string, string][] = [
  ['今天', 'today', 'hari ini'], ['明天', 'tomorrow', 'esok'], ['3 天后', 'in 3 days', 'dalam 3 hari'],
  ['派人到现场：', 'On site: ', 'Di tapak: '], ['公司内保养', 'In-house service', 'Servis dalaman'],
  ['张工作表待维修', 'job sheets to repair', 'helaian kerja untuk dibaiki'], ['张工作表等你处理', 'job sheets for you to handle', 'helaian kerja untuk anda uruskan'],
  ['张工作表等你检查', 'job sheets for you to check', 'helaian kerja untuk anda semak'], ['张工作表在等零件', 'job sheets waiting for parts', 'helaian kerja menunggu alat ganti'],
];
const trDaily = (v: string, lang: 'en' | 'ms') => {
  const s = v.trim(), d = DAILY.find(([zh]) => s.startsWith(zh));
  if (!d) return v;
  // 地点是系统预设的「公司场地 / 公司维修场」才翻译
  const rest = s.slice(d[0].length).replace('公司维修场', lang === 'en' ? 'Company workshop' : 'Bengkel syarikat').replace('公司场地', lang === 'en' ? 'Company yard' : 'Halaman syarikat');
  return d[lang === 'en' ? 1 : 2] + rest;
};
/** 用「设置 · 通知内容」的范本（和前端同一份 notifyTemplates.ts） */
const noteT = (env: Env, tpl: NotifyTemplates, to: string, key: string, vars: Record<string, any>, href: string, tone: string, kind: string) => {
  const t = renderNotify(key, vars, tpl);
  return note(env, to, t.title, t.body, href, tone, kind, notifyI18n(key, vars, tpl, trDaily));
};

/** 过期几天了：第 1 天提醒，之后每 7 天一次（8、15、22…）；其他日子是 0 */
const overdueNow = (day: string, today: string) => {
  const d = Math.round((Date.parse(today) - Date.parse(day)) / 864e5);
  return d > 0 && (d - 1) % 7 === 0 ? d : 0;
};

/** Every morning (08:00 Malaysia time): due today, rentals ending, daily summary. */
export async function dailyReminders(env: Env) {
  const today = myDate();
  const tpl: NotifyTemplates = ((await getDoc(env, 'settings/general').catch(() => null)) as any)?.notifyTemplates || {};
  const open = await query(env, 'worksheets', [['status', 'NOT_EQUAL', 'closed']]);

  const insp = await query(env, 'inspections', [['date', 'EQUAL', today]]);
  for (const i of insp) await noteT(env, tpl, 'clerk@role', 'due.insp', { 车牌: i.plate, 顾客: i.customer, 验车地点: i.place }, `/inspections/${i.id}`, 'amber', 'due');

  const machines = await query(env, 'machines');
  for (const m of machines) {
    const how = m.status === 'rented' ? `派人到现场：${m.location || ''}` : `公司内保养 · ${m.location || ''}`;
    const maintOver = m.provider === 'own' && m.nextMaintenance ? overdueNow(m.nextMaintenance, today) : 0;
    if (maintOver) await noteT(env, tpl, 'mechanic@role', 'due.maintOver', { 机械代号: m.code, 机械名称: m.name, 天数: maintOver, 保养方式: how }, `/rentals/${m.code}`, 'red', 'due');
    const rentOver = m.status === 'rented' && m.rentEnd ? overdueNow(m.rentEnd, today) : 0;
    if (rentOver) await noteT(env, tpl, 'clerk@role', 'due.rentOver', { 机械代号: m.code, 顾客: m.client, 天数: rentOver }, `/rentals/${m.code}`, 'red', 'due');
    if (m.provider === 'own' && m.nextMaintenance && m.nextMaintenance <= addDays(today, 1) && m.nextMaintenance >= today) {
      await noteT(env, tpl, 'mechanic@role', 'due.maint', { 机械代号: m.code, 机械名称: m.name, 哪天: m.nextMaintenance === today ? '今天' : '明天', 保养方式: how }, `/rentals/${m.code}`, 'amber', 'due');
    }
    if (m.status === 'rented' && m.rentEnd && (m.rentEnd === addDays(today, 3) || m.rentEnd === today)) {
      await noteT(env, tpl, 'clerk@role', 'due.rentEnd', { 机械代号: m.code, 顾客: m.client, 哪天: m.rentEnd === today ? '今天' : ' 3 天后' }, `/rentals/${m.code}`, 'amber', 'due');
    }
  }
  const trips = await query(env, 'trips', [['date', 'EQUAL', today]]);
  for (const t of trips) if (t.driver && ['planned', 'active'].includes(t.status)) await noteT(env, tpl, t.driver, 'due.trip', { 行程号: t.no, 行程标题: t.title, 地点数: (t.stops || []).length }, '/transport', 'blue', 'trip');

  // 维修员各收自己的数量：派给他的，加上还没派工的（和「我的工作 · 要处理」一样算）
  const people = (w: any): string[] => (w.assignees?.length ? w.assignees : w.assignee ? [w.assignee] : []);
  const jobs = open.filter((w: any) => ['pending', 'repairing', 'waiting_parts'].includes(w.status));
  for (const u of await query(env, 'users', [['active', 'EQUAL', true]])) {
    if (u.role !== 'mechanic') continue;
    const n = jobs.filter((w: any) => !people(w).length || people(w).includes(u.id)).length;
    if (n) await noteT(env, tpl, u.id, 'due.digest', { 数量: n, 事项: '张工作表待维修' }, '/', 'blue', 'digest');
  }
  const byRole: Record<string, number> = {
    clerk: open.filter((w: any) => ['repaired', 'clerk'].includes(w.status)).length,
    admin: open.filter((w: any) => w.status === 'review').length,
    warehouse: open.filter((w: any) => w.status === 'waiting_parts').length,
  };
  const label: Record<string, string> = { clerk: '张工作表等你处理', admin: '张工作表等你检查', warehouse: '张工作表在等零件' };
  for (const [r, n] of Object.entries(byRole)) if (n) await noteT(env, tpl, `${r}@role`, 'due.digest', { 数量: n, 事项: label[r] }, '/', 'blue', 'digest');
}
