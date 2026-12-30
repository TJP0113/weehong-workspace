import { syncAutoCount } from './autocount';
import { backupCollections, backupPage, backupWrite } from './backup';
import { syncCalendar } from './calendar';
import { archiveClosed, deleteWsPhoto, purgeArchived } from './drive';
import { nowIso, type Env } from './env';
import { getDoc, patchDoc } from './firestore';
import { authUrl, exchangeCode, verifyIdToken } from './google';
import { dailyReminders, pushStatus, sendPending, testPush } from './push';
import { backfillSearchWords } from './searchIndex';
import { trustPing, trustPoll, trustSend } from './trustinsure';

const json = (env: Env, data: any, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...cors(env) } });
const cors = (env: Env) => ({ 'access-control-allow-origin': env.APP_URL, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, GET, OPTIONS' });

async function staffOf(env: Env, token: string | null, roles?: string[]) {
  if (!token) throw Object.assign(new Error('请先登录'), { status: 401 });
  const email = await verifyIdToken(env, token);
  const u: any = await getDoc(env, `users/${email}`);
  if (!u || !u.active) throw Object.assign(new Error('不在人员名单'), { status: 403 });
  if (roles && !roles.includes(u.role)) throw Object.assign(new Error('你的角色没有这个权限'), { status: 403 });
  if (u.role !== 'admin') {
    const m: any = await getDoc(env, 'settings/maintenance').catch(() => null);
    if (m?.on) throw Object.assign(new Error('系统维护中，请稍后再试'), { status: 503 });
  }
  return u;
}

async function googleStep(env: Env, name: string, fn: () => Promise<any>) {
  try { return await fn(); } catch (e: any) {
    console.error(name, e);
    await patchDoc(env, 'settings/integrations', { 'google.lastError': `${name}：${String(e.message || e).slice(0, 180)}` }).catch(() => {});
  }
}

/** 允许的网页网址：APP_URL（正式网址）加上 EXTRA_ORIGINS（用逗号分开，例如换网域期间的旧网址） */
function allowedOrigin(env: Env, origin: string | null) {
  const list = [env.APP_URL, ...(env.EXTRA_ORIGINS || '').split(',')].map((x) => x.trim().replace(/\/$/, '')).filter(Boolean);
  return origin && list.includes(origin) ? origin : env.APP_URL;
}

/** 授权完回到哪一页：只准回本系统的网址，其他一律回首页 */
function safeReturn(env: Env, back: unknown) {
  try {
    const u = new URL(String(back || ''));
    return allowedOrigin(env, u.origin) === u.origin ? u.href : env.APP_URL;
  } catch { return env.APP_URL; }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const res = await handle(req, env);
    // 用登录凭证（Bearer）验证身份，不用 cookie；这里只决定哪些网址的网页可以呼叫后端
    const h = new Headers(res.headers);
    h.set('access-control-allow-origin', allowedOrigin(env, req.headers.get('origin')));
    h.set('vary', 'Origin');
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    return scheduledJobs(event, env, ctx);
  },
};

async function handle(req: Request, env: Env): Promise<Response> {
  {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(env) });
    const bearer = req.headers.get('authorization')?.replace(/^Bearer /, '') || null;
    try {
      if (url.pathname === '/') return json(env, { ok: true, service: 'weehong-api', time: nowIso() });

      if (url.pathname === '/api/autocount/sync' && req.method === 'POST') {
        await staffOf(env, bearer, ['admin', 'warehouse']);
        return json(env, await syncAutoCount(env));
      }
      // TrustInsure：刚登记的单马上送（送不到的，排程每 5 分钟会再送）
      if (url.pathname === '/api/trustinsure/send' && req.method === 'POST') {
        await staffOf(env, bearer);
        const b: any = await req.json().catch(() => ({}));
        if (!/^[\w-]{1,128}$/.test(String(b.id || ''))) return json(env, { error: '资料不对' }, 400);
        return json(env, await trustSend(env, String(b.id)));
      }
      if (url.pathname === '/api/trustinsure/ping' && req.method === 'POST') {
        await staffOf(env, bearer, ['admin']);
        return json(env, await trustPing(env));
      }
      if (url.pathname === '/api/google/sync' && req.method === 'POST') {
        await staffOf(env, bearer, ['admin']);
        const events = await syncCalendar(env);
        const archived = await archiveClosed(env);
        return json(env, { events, archived });
      }
      if (url.pathname === '/api/ws/photo/delete' && req.method === 'POST') {
        const u = await staffOf(env, bearer);
        const b: any = await req.json().catch(() => ({}));
        return json(env, await deleteWsPhoto(env, u, String(b.wsId || ''), String(b.path || '')));
      }
      if (url.pathname === '/api/push/status' && req.method === 'POST') {
        await staffOf(env, bearer, ['admin']);
        return json(env, await pushStatus(env));
      }
      // 备份与还原：只有管理员
      if (url.pathname === '/api/backup/collections' && req.method === 'POST') {
        await staffOf(env, bearer, ['admin']);
        return json(env, await backupCollections(env));
      }
      if (url.pathname === '/api/backup/page' && req.method === 'POST') {
        await staffOf(env, bearer, ['admin']);
        const b: any = await req.json().catch(() => ({}));
        const r = await backupPage(env, String(b.id || ''), !!b.group, String(b.after || ''));
        return new Response(r.body, { headers: { 'content-type': 'application/json', ...cors(env) } });
      }
      if (url.pathname === '/api/backup/write' && req.method === 'POST') {
        const u = await staffOf(env, bearer, ['admin']);
        const b: any = await req.json().catch(() => ({}));
        return json(env, await backupWrite(env, u.id, b));
      }
      if (url.pathname === '/api/push/test' && req.method === 'POST') {
        const u = await staffOf(env, bearer);
        return json(env, { sent: await testPush(env, u.id) });
      }

      // Connect a company Google account for Drive + Calendar (admin only)
      // 网页带登录凭证（Bearer）来问，这里给回 Google 的授权网址；凭证不会出现在网址里
      if (url.pathname === '/api/google/connect' && req.method === 'POST') {
        await staffOf(env, bearer, ['admin']);
        if (!env.GOOGLE_CLIENT_ID) return json(env, { error: '还没有设定 GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET' }, 500);
        const b: any = await req.json().catch(() => ({}));
        const state = crypto.randomUUID();
        await env.KV.put(`oauth_state:${state}`, safeReturn(env, b.back), { expirationTtl: 600 });
        return json(env, { url: authUrl(env, `${url.origin}/google/callback`, state) });
      }
      if (url.pathname === '/google/callback') {
        const state = url.searchParams.get('state') || '';
        const back = await env.KV.get(`oauth_state:${state}`);
        if (!back) return new Response('授权已过期，请回到系统重新按“连接 Google 账号”', { status: 400 });
        await env.KV.delete(`oauth_state:${state}`); // 只能用一次
        const tok = await exchangeCode(env, url.searchParams.get('code') || '', `${url.origin}/google/callback`);
        if (!tok.refresh_token) return new Response('Google 没有给出长期授权，请到 Google 账号的“第三方应用”移除本系统后再连接一次', { status: 400 });
        await env.KV.put('google_refresh_token', tok.refresh_token);
        const email = tok.id_token ? JSON.parse(atob(tok.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email : '';
        await patchDoc(env, 'settings/integrations', { 'google.connected': true, 'google.email': email, 'google.lastError': '' });
        await googleStep(env, '日历同步', () => syncCalendar(env));
        return Response.redirect(back, 302);
      }
      return json(env, { error: 'not found' }, 404);
    } catch (e: any) {
      return json(env, { error: e.message || String(e) }, e.status || 500);
    }
  }
}

async function scheduledJobs(event: ScheduledController, env: Env, ctx: ExecutionContext) {
  {
    if (event.cron === '* * * * *') {
      // 每小时记一次「排程有在跑」，KV 每天写入有上限，所以不每分钟写
      if (new Date(event.scheduledTime).getUTCMinutes() === 0) ctx.waitUntil(env.KV.put('push:beat', nowIso()).catch(() => undefined));
      ctx.waitUntil((async () => {
        // TrustInsure 每 5 分钟：先送还没送的，再问进度（收回来的结果，下一分钟就会弹通知）
        if (new Date(event.scheduledTime).getUTCMinutes() % 5 === 0) {
          await trustSend(env).catch((e) => console.error('trustinsure send', e));
          await trustPoll(env).catch((e) => console.error('trustinsure poll', e));
        }
      })());
      ctx.waitUntil(sendPending(env).catch((e) => console.error('push', e)));
    } else if (event.cron === '*/15 * * * *') {
      ctx.waitUntil((async () => {
        await syncAutoCount(env).catch((e) => console.error('autocount', e));
        await backfillSearchWords(env).catch((e) => console.error('search words', e));
        // the calendar reads every machine, so it runs once an hour (on the hour's first 15-minute tick)
        if (new Date(event.scheduledTime).getUTCMinutes() < 15) await googleStep(env, '日历同步', () => syncCalendar(env));
        await googleStep(env, 'Drive 存档', () => archiveClosed(env));
      })());
    } else if (event.cron === '0 0 * * *') {
      ctx.waitUntil((async () => {
        await dailyReminders(env).then(() => sendPending(env)).catch((e) => console.error('daily', e));
        await purgeArchived(env).catch((e) => console.error('purge', e));
      })());
    }
  }
}
