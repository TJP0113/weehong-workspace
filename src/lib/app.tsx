import { createUserWithEmailAndPassword, GoogleAuthProvider, onAuthStateChanged, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signOut as fbSignOut, type User } from 'firebase/auth';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DEFAULT_FIELDS, DEFAULT_GENERAL, DEFAULT_PERMISSIONS, DEFAULT_POSITIONS, DEFAULT_STATUSES } from './defaults';
import { DEMO, auth } from './firebase';
import { setNotifyTemplates } from './notify';
import { DEFAULT_UOMS } from './partTemplates';
import { retryReads, store, useDoc, useReadErrors } from './store';
import type { FieldDef, GeneralSettings, Maintenance, Perm, Permissions, PositionGroup, Role, Staff, StatusDef } from './types';
import { now } from './utils';

// Firestore 不能直接存「阵列里的阵列」，所以每个项目存成 { specs: [{ o: [...] }] }
function specsFromDoc(d: any): Record<string, string[][]> {
  const out: Record<string, string[][]> = {};
  for (const [k, v] of Object.entries(d?.items || {})) out[k] = ((v as any)?.specs || []).map((g: any) => (Array.isArray(g) ? g : g?.o || []));
  return out;
}

interface AppCtx {
  ready: boolean;
  /** verified: email 已验证（Google 账号一定是；email + 密码要点过验证信） */
  authUser: { email: string; name: string; verified: boolean } | null;
  staff: Staff | null; // null = signed in but not on the staff list
  role: Role | null;
  can: (p: Perm) => boolean;
  fields: FieldDef[];
  statuses: StatusDef[];
  positions: PositionGroup[];
  permissions: Permissions;
  general: GeneralSettings;
  /** 常用单位（UOM），仓库可自己增减 */
  uoms: string[];
  /** 仓库改过的默认清单规格（settings/partSpecs） */
  partSpecs: Record<string, string[][]>;
  /** 维护模式；没开就是 { on: false } */
  maintenance: Maintenance;
  signIn: (demoEmail?: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** email + 密码登录 */
  signInPassword: (email: string, password: string) => Promise<void>;
  /** 第一次用 email 登录：设定密码并寄验证信；这个 email 已经有账号（例如用过 Google 登录）就改寄「设定密码」的信。回传要给用户看的说明 */
  setupPassword: (email: string, password: string) => Promise<string>;
  /** 忘记密码：寄重设密码的信 */
  resetPassword: (email: string) => Promise<void>;
  /** 再寄一次验证信 */
  resendVerify: () => Promise<void>;
  /** 点完验证信回来：重新读取账号状态 */
  recheckVerify: () => Promise<boolean>;
}
const Ctx = createContext<AppCtx>(null as any);
export const useApp = () => useContext(Ctx);

const DEMO_KEY = 'weehong-demo-user';

/** Saved status lists from before a system status existed (e.g. 等待顾客确认) get it inserted after its predecessor. */
function withSystemStatuses(list: StatusDef[]) {
  const out = [...list];
  DEFAULT_STATUSES.forEach((d, i) => {
    if (out.some((s) => s.key === d.key)) return;
    const prev = i > 0 ? out.findIndex((s) => s.key === DEFAULT_STATUSES[i - 1].key) : -1;
    out.splice(prev + 1, 0, d);
  });
  return out;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [authUser, setAuthUser] = useState<{ email: string; name: string; verified: boolean } | null>(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    if (DEMO) {
      const e = sessionStorage.getItem(DEMO_KEY);
      setAuthUser(e ? { email: e, name: e, verified: true } : null);
      setAuthReady(true);
      return;
    }
    return onAuthStateChanged(auth!, (u: User | null) => {
      setAuthUser(u?.email ? { email: u.email.toLowerCase(), name: u.displayName || u.email, verified: u.emailVerified } : null);
      setAuthReady(true);
    });
  }, []);

  // email 还没验证：数据库一律不让读，先不读，免得一堆「没有权限」
  const okUser = authUser?.verified ? authUser : null;
  const staffDoc = useDoc<Staff>(okUser ? `users/${okUser.email}` : null);
  const sFields = useDoc<{ list: FieldDef[] }>(okUser ? 'settings/fields' : null);
  const sStatuses = useDoc<{ list: StatusDef[] }>(okUser ? 'settings/statuses' : null);
  const sPositions = useDoc<{ list: PositionGroup[] }>(okUser ? 'settings/positions' : null);
  const sPerms = useDoc<Permissions>(okUser ? 'settings/permissions' : null);
  const sGeneral = useDoc<GeneralSettings>(okUser ? 'settings/general' : null);
  const sMaint = useDoc<Maintenance>(okUser ? 'settings/maintenance' : null);
  const sUoms = useDoc<{ list: string[] }>(okUser ? 'settings/uoms' : null);
  const sSpecs = useDoc<{ items?: Record<string, { specs: string[][] } | string[][]> }>(okUser ? 'settings/partSpecs' : null);
  // 维护开关读不到（例如规则还没部署）就当作没开，不能让系统卡在载入
  const readErrs = useReadErrors();
  const maintFailed = readErrs.some((e) => e.path === 'settings/maintenance');
  // 权限设定还没读到前不显示页面：不然会先用默认权限（例如文员没有「新建工作表」），慢的手机上按钮会时有时无
  const permsFailed = readErrs.some((e) => e.path === 'settings/permissions');
  const maintOn = !!sMaint?.on;
  // 维护结束：刚才被拒绝的读取全部重试
  useEffect(() => { if (!maintOn) retryReads(); }, [maintOn]);

  const staff = staffDoc && staffDoc.active ? (staffDoc as Staff) : null;

  useEffect(() => {
    if (staff && !DEMO) store.update(`users/${staff.id}`, { lastLogin: now() }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staff?.id]);

  // First login of an admin on a new Firebase project: write the default settings.
  useEffect(() => {
    if (staff?.role !== 'admin') return;
    const missing: [unknown, string, any][] = [
      [sFields, 'settings/fields', { list: DEFAULT_FIELDS }],
      [sStatuses, 'settings/statuses', { list: DEFAULT_STATUSES }],
      [sPositions, 'settings/positions', { list: DEFAULT_POSITIONS }],
      [sPerms, 'settings/permissions', DEFAULT_PERMISSIONS],
      [sGeneral, 'settings/general', DEFAULT_GENERAL],
    ];
    missing.forEach(([v, path, data]) => { if (v === null) store.set(path, data).catch(() => {}); });
  }, [staff?.role, sFields, sStatuses, sPositions, sPerms, sGeneral]);
  useEffect(() => { setNotifyTemplates(sGeneral?.notifyTemplates); }, [sGeneral]);

  const value = useMemo<AppCtx>(() => {
    const permissions = { ...DEFAULT_PERMISSIONS, ...(sPerms || {}) } as Permissions;
    const role = staff?.role ?? null;
    return {
      ready: authReady && (!okUser || (staffDoc !== undefined && (sMaint !== undefined || maintFailed) && (!staffDoc || sPerms !== undefined || permsFailed))),
      authUser,
      staff,
      role,
      can: (p) => !!role && (permissions[p] || []).includes(role),
      fields: sFields?.list?.length ? sFields.list : DEFAULT_FIELDS,
      statuses: withSystemStatuses(sStatuses?.list?.length ? sStatuses.list : DEFAULT_STATUSES),
      positions: sPositions?.list ?? DEFAULT_POSITIONS,
      permissions,
      general: { ...DEFAULT_GENERAL, ...(sGeneral || {}) },
      maintenance: { on: false, ...(sMaint || {}) },
      uoms: sUoms?.list?.length ? sUoms.list : DEFAULT_UOMS,
      partSpecs: specsFromDoc(sSpecs),
      async signIn(demoEmail) {
        if (DEMO) {
          sessionStorage.setItem(DEMO_KEY, demoEmail!);
          setAuthUser({ email: demoEmail!, name: demoEmail!, verified: true });
          return;
        }
        const p = new GoogleAuthProvider();
        p.setCustomParameters({ prompt: 'select_account' });
        await signInWithPopup(auth!, p);
      },
      async signInPassword(email, password) {
        await signInWithEmailAndPassword(auth!, email.trim(), password);
      },
      async setupPassword(email, password) {
        const e = email.trim();
        try {
          const cred = await createUserWithEmailAndPassword(auth!, e, password);
          await sendEmailVerification(cred.user, { url: window.location.origin });
          return `已寄验证信到 ${e}，请打开邮箱点信里的链接，再回来按「我已经验证了」。`;
        } catch (x: any) {
          if (x?.code !== 'auth/email-already-in-use') throw x;
          await sendPasswordResetEmail(auth!, e, { url: window.location.origin });
          return `${e} 已经有账号（可能用过 Google 登录）。已寄「设定密码」的信，点信里的链接设定密码后，就能用 email + 密码登录。`;
        }
      },
      async resetPassword(email) {
        await sendPasswordResetEmail(auth!, email.trim(), { url: window.location.origin });
      },
      async resendVerify() {
        if (auth?.currentUser) await sendEmailVerification(auth.currentUser, { url: window.location.origin });
      },
      async recheckVerify() {
        const u = auth?.currentUser;
        if (!u) return false;
        await u.reload();
        if (!u.emailVerified) return false;
        await u.getIdToken(true); // 新的登录凭证才带着「已验证」，数据库规则才会放行
        setAuthUser({ email: u.email!.toLowerCase(), name: u.displayName || u.email!, verified: true });
        retryReads();
        return true;
      },
      async signOut() {
        if (DEMO) { sessionStorage.removeItem(DEMO_KEY); setAuthUser(null); return; }
        await fbSignOut(auth!);
      },
    };
  }, [authReady, authUser, staff, staffDoc, sFields, sStatuses, sPositions, sPerms, sGeneral, sMaint, sUoms, sSpecs, maintFailed]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
