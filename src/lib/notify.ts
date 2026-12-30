import { API_URL, DEMO, app, auth, firebaseConfig, VAPID_KEY } from './firebase';
import { loadDict, tr } from './autoTranslate';
import { getPrefs, playSound } from './prefs';
import { store } from './store';
import type { Role, Tone } from './types';
import { now } from './utils';
import { notifyI18n, renderNotify, type NotifyI18n, type NotifyTemplates } from './notifyTemplates';

// push notifications are only needed by people who turn them on: the library is fetched then, not on every page load
const messaging = () => import('firebase/messaging');

/** to: an email address, or a role (everyone with that role gets it). */
export async function notify(to: string | { role: Role }, title: string, body: string, href: string, tone: Tone = 'blue', kind = 'mine', i18n?: NotifyI18n) {
  const target = typeof to === 'string' ? to : `${to.role}@role`;
  await store.add('notifications', { to: target, title, body, ...(i18n ? { i18n } : {}), href, tone, kind, createdAt: now(), readBy: [], pushed: false });
}

// 管理员在「设置 · 通知内容」改过的范本（AppProvider 读到 settings/general 后放进来）
let saved: NotifyTemplates = {};
export const setNotifyTemplates = (t?: NotifyTemplates) => { saved = t || {}; };

/** 用范本发通知：key 见 notifyTemplates.ts 的 NOTIFY_DEFS，vars 填 {变数}。 */
export async function notifyT(to: string | { role: Role }, key: string, vars: Record<string, string | number | null | undefined>, href: string, tone: Tone = 'blue', kind = 'mine') {
  // 收件人可能用英文或马来文：先有翻译表才写得出那两种语言（网络慢就不等太久）
  await Promise.race([loadDict().catch(() => undefined), new Promise((r) => { setTimeout(r, 4000); })]);
  const t = renderNotify(key, vars, saved);
  return notify(to, t.title, t.body, href, tone, kind, notifyI18n(key, vars, saved, tr));
}

/** Registers this browser for pop-up notifications (phone and computer). */
export async function enablePush(email: string): Promise<string> {
  if (DEMO) { playSound(); return '示范模式：只播放提示音，不会真的弹出通知'; }
  const { getMessaging, getToken, isSupported } = await messaging();
  if (!(await isSupported())) return '这个浏览器不支持弹窗通知。iPhone 请先把系统“加到主画面”，再从主画面打开。';
  if (!VAPID_KEY) return '弹窗通知还没设好，请联络管理员';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return '你没有允许通知，可在浏览器设置里重新开启';
  const reg = await registerSW();
  const token = await getToken(getMessaging(app!), { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
  await store.set(`pushTokens/${token.slice(-40)}`, { email, token, lang: getPrefs().lang, ua: navigator.userAgent.slice(0, 120), at: now() });
  return '已开启。新的通知会在手机或电脑弹出，并有提示音。';
}

/** 弹窗通知用这台设备选的语言：开系统时记到这台设备的推送资料。只改语言、不改 email，所以这台设备若登记给别人，规则会挡下，不会抢走别人的通知。 */
export async function syncPushLang(email: string) {
  if (DEMO || !VAPID_KEY || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const mark = `${email}|${getPrefs().lang}`;
  try {
    if (localStorage.getItem('weehong-push-lang') === mark) return;
    const { getMessaging, getToken, isSupported } = await messaging();
    if (!(await isSupported())) return;
    const token = await getToken(getMessaging(app!), { vapidKey: VAPID_KEY, serviceWorkerRegistration: await registerSW() });
    await store.update(`pushTokens/${token.slice(-40)}`, { lang: getPrefs().lang });
    localStorage.setItem('weehong-push-lang', mark);
  } catch { /* 这台设备还没登记给这个人：开启弹窗通知时会一起存语言 */ }
}

/** While the system is open, show incoming pushes in-app and play the chosen sound. */
export async function listenForeground(onMsg: (title: string, body: string) => void) {
  if (DEMO || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const { getMessaging, isSupported, onMessage } = await messaging();
  if (!(await isSupported())) return;
  onMessage(getMessaging(app!), (m) => {
    playSound();
    onMsg(m.notification?.title || m.data?.title || '', m.notification?.body || m.data?.body || '');
  });
}

/** Calls the Cloudflare Worker with the signed-in user's ID token. */
export async function callApi(path: string, body?: any) {
  if (DEMO) throw new Error('示范模式没有连接后端');
  if (!API_URL) throw new Error('系统连接还没设好，请联络管理员');
  const token = await auth!.currentUser!.getIdToken();
  const r = await fetch(API_URL + path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (!j.error) console.error(path, r.status);
    throw new Error(j.error || (r.status === 401 ? '登录已过期，请重新登录' : '没有成功，请再试一次'));
  }
  return j;
}
export async function apiRedirect(path: string) {
  const token = await auth!.currentUser!.getIdToken();
  window.location.href = `${API_URL}${path}?token=${encodeURIComponent(token)}&return=${encodeURIComponent(window.location.href)}`;
}

export async function registerSW() {
  if (!('serviceWorker' in navigator)) return undefined as any;
  return navigator.serviceWorker.register(`/firebase-messaging-sw.js?config=${encodeURIComponent(JSON.stringify(DEMO ? {} : firebaseConfig))}`);
}
