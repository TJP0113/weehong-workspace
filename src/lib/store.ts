import {
  addDoc, collection, deleteDoc, doc, getCountFromServer, getDoc, limit as fbLimit, onSnapshot, orderBy as fbOrderBy, query,
  runTransaction, setDoc, updateDoc, where as fbWhere, type QueryConstraint,
} from 'firebase/firestore';
import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { app, DEMO, db } from './firebase';
import { demoSeed } from './demo';

export type Op = '==' | '!=' | 'in' | '>=' | '<=' | '<' | '>' | 'array-contains';
export type Where = [string, Op, any];
export interface Q { where?: Where[]; orderBy?: [string, 'asc' | 'desc']; limit?: number }
export type Row<T> = T & { id: string };

export interface Store {
  watch<T>(path: string, q: Q | undefined, cb: (rows: Row<T>[]) => void, onError?: (e: unknown) => void): () => void;
  watchDoc<T>(path: string, cb: (d: Row<T> | null) => void, onError?: (e: unknown) => void): () => void;
  get<T>(path: string): Promise<Row<T> | null>;
  add(path: string, data: any): Promise<string>;
  set(path: string, data: any, merge?: boolean): Promise<void>;
  update(path: string, data: any): Promise<void>;
  remove(path: string): Promise<void>;
  nextNumber(counter: string): Promise<number>;
  upload(path: string, file: Blob): Promise<string>;
  /** 删掉储存的档案（照片）；档案已经不在也当成功 */
  removeFile(path: string): Promise<void>;
  /** Number of matching documents without reading them (Firestore bills 1 read per 1000 counted). */
  count(path: string, q?: Q): Promise<number>;
}

/* Read meter: documents delivered by the server, the way Firestore bills them (a listener's first
   snapshot reads every matching doc; later snapshots only the changed ones; cache hits are free).
   window.__reads shows it in the browser console, so heavy pages can be spotted. */
export const reads = { total: 0, byPath: {} as Record<string, number> };
const meter = (path: string, n: number) => {
  if (!n) return;
  reads.total += n;
  const k = path.split('/').filter((_, i) => i % 2 === 0).join('/'); // worksheets/x/parts -> worksheets/parts
  reads.byPath[k] = (reads.byPath[k] || 0) + n;
};
if (typeof window !== 'undefined') (window as any).__reads = reads;

const clean = (o: any) => JSON.parse(JSON.stringify(o, (_k, v) => (v === undefined ? null : v)));

/* ---------------- Firestore ---------------- */
const firestoreStore: Store = {
  watch(path, q, cb, onError) {
    const cons: QueryConstraint[] = [];
    q?.where?.forEach(([f, op, v]) => cons.push(fbWhere(f, op as any, v)));
    if (q?.orderBy) cons.push(fbOrderBy(q.orderBy[0], q.orderBy[1]));
    if (q?.limit) cons.push(fbLimit(q.limit));
    return onSnapshot(query(collection(db!, path), ...cons), (s) => {
      if (!s.metadata.fromCache) meter(path, Math.max(1, s.docChanges().length));
      cb(s.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    }, (e) => { console.error(path, e); onError?.(e); });
  },
  watchDoc(path, cb, onError) {
    // 手机暂存里的「不存在」可能是旧的（例如员工在被加进名单前试过登录）：等伺服器确认才当作不存在，
    // 不然会一直显示「还没有权限」。要收到「伺服器确认」这种只有 metadata 的变化，得开 includeMetadataChanges。
    // 人员名单一定等伺服器；其他资料（例如还没建立的设定）最多等 4 秒，断网时才不会卡在载入
    let last = '';
    let wait: ReturnType<typeof setTimeout> | undefined;
    const off = onSnapshot(doc(db!, path), { includeMetadataChanges: true }, (d) => {
      if (!d.exists() && d.metadata.fromCache) {
        if (!wait && !path.startsWith('users/')) wait = setTimeout(() => { if (last === '') { last = 'null'; cb(null); } }, 4000);
        return;
      }
      if (wait) { clearTimeout(wait); wait = undefined; }
      if (!d.metadata.fromCache) meter(path, 1);
      const v = d.exists() ? ({ id: d.id, ...(d.data() as any) }) : null;
      const sig = JSON.stringify(v);
      if (sig === last) return; // 只是 metadata 变了，资料一样就不通知
      last = sig;
      cb(v);
    }, (e) => { console.error(path, e); onError?.(e); });
    return () => { if (wait) clearTimeout(wait); off(); };
  },
  async count(path, q) {
    const cons: QueryConstraint[] = [];
    q?.where?.forEach(([f, op, v]) => cons.push(fbWhere(f, op as any, v)));
    const n = (await getCountFromServer(query(collection(db!, path), ...cons))).data().count;
    meter(path, Math.max(1, Math.ceil(n / 1000)));
    return n;
  },
  async get(path) {
    const d = await getDoc(doc(db!, path));
    meter(path, 1);
    return d.exists() ? ({ id: d.id, ...(d.data() as any) }) : null;
  },
  async add(path, data) {
    return (await addDoc(collection(db!, path), clean(data))).id;
  },
  set: (path, data, merge = false) => setDoc(doc(db!, path), clean(data), { merge }),
  update: (path, data) => updateDoc(doc(db!, path), clean(data)),
  remove: (path) => deleteDoc(doc(db!, path)),
  async nextNumber(counter) {
    return runTransaction(db!, async (tx) => {
      const r = doc(db!, 'counters', counter);
      const s = await tx.get(r);
      const n = ((s.exists() ? (s.data() as any).n : 0) || 0) + 1;
      tx.set(r, { n });
      return n;
    });
  },
  async upload(path, file) {
    // photo / file storage is loaded the first time someone uploads
    const { getStorage, getDownloadURL, ref, uploadBytes } = await import('firebase/storage');
    const r = ref(getStorage(app!), path);
    await uploadBytes(r, file);
    return getDownloadURL(r);
  },
  async removeFile(path) {
    const { getStorage, ref, deleteObject } = await import('firebase/storage');
    await deleteObject(ref(getStorage(app!), path)).catch((e) => { if (e?.code !== 'storage/object-not-found') throw e; });
  },
};

/* ---------------- Demo (in the browser) ---------------- */
const KEY = 'weehong-demo-v1';
type Docs = Record<string, any>; // full path -> data
let docs: Docs = {};
try {
  const raw = DEMO ? localStorage.getItem(KEY) : null;
  docs = raw ? JSON.parse(raw) : DEMO ? demoSeed() : {};
} catch {
  docs = DEMO ? demoSeed() : {};
}
const listeners = new Set<() => void>();
const persist = () => {
  try { localStorage.setItem(KEY, JSON.stringify(docs)); } catch { /* storage full or blocked */ }
  listeners.forEach((l) => l());
};
const parentOf = (p: string) => p.split('/').slice(0, -1).join('/');
const idOf = (p: string) => p.split('/').pop()!;
const getField = (o: any, f: string) => f.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const match = (v: any, op: Op, x: any) => {
  switch (op) {
    case '==': return v === x;
    case '!=': return v !== x;
    case 'in': return (x as any[]).includes(v);
    case '>=': return v >= x;
    case '<=': return v <= x;
    case '<': return v < x;
    case '>': return v > x;
    case 'array-contains': return Array.isArray(v) && v.includes(x);
  }
};
const runQuery = (path: string, q?: Q) => {
  let rows = Object.entries(docs).filter(([p]) => parentOf(p) === path).map(([p, d]) => ({ id: idOf(p), ...d }));
  q?.where?.forEach(([f, op, x]) => { rows = rows.filter((r) => match(getField(r, f), op, x)); });
  if (q?.orderBy) {
    const [f, dir] = q.orderBy;
    rows.sort((a, b) => ((getField(a, f) ?? '') > (getField(b, f) ?? '') ? 1 : -1) * (dir === 'desc' ? -1 : 1));
  }
  if (q?.limit) rows = rows.slice(0, q.limit);
  return rows;
};
const rid = () => Math.random().toString(36).slice(2, 12);
/** Demo only: make reads of one collection fail, to try the error message (localStorage weehong-demo-fail = "worksheets:failed-precondition"). */
const demoFail = (path: string) => {
  try {
    const v = localStorage.getItem('weehong-demo-fail');
    if (!v) return null;
    const [col, code] = v.split(':');
    return path.split('/')[0] === col ? Object.assign(new Error(code === 'failed-precondition' ? 'The query requires an index. You can create it here: https://console.firebase.google.com/demo' : 'Missing or insufficient permissions.'), { code }) : null;
  } catch { return null; }
};
const demoStore: Store = {
  watch(path, q, cb, onError) {
    const bad = demoFail(path);
    if (bad) { setTimeout(() => onError?.(bad), 0); return () => {}; }
    let seen = new Map<string, string>();
    const fire = () => {
      const rows = runQuery(path, q) as any[];
      // bill like Firestore: first answer = all docs, later answers = docs that changed
      const now = new Map(rows.map((r) => [r.id, JSON.stringify(r)]));
      let n = 0;
      now.forEach((v, k) => { if (seen.get(k) !== v) n++; });
      seen.forEach((_, k) => { if (!now.has(k)) n++; });
      if (n || !seen.size) meter(path, Math.max(n, seen.size ? 0 : 1));
      seen = now;
      cb(rows);
    };
    listeners.add(fire);
    fire();
    return () => listeners.delete(fire);
  },
  watchDoc(path, cb, onError) {
    const bad = demoFail(path);
    if (bad) { setTimeout(() => onError?.(bad), 0); return () => {}; }
    let last: string | undefined;
    const fire = () => {
      const v = JSON.stringify(docs[path] ?? null);
      if (v !== last) { meter(path, 1); last = v; }
      cb(docs[path] ? ({ id: idOf(path), ...docs[path] }) : null);
    };
    listeners.add(fire);
    fire();
    return () => listeners.delete(fire);
  },
  async get(path) { meter(path, 1); return docs[path] ? ({ id: idOf(path), ...docs[path] }) : null; },
  async count(path, q) { const bad = demoFail(path); if (bad) throw bad; const n = runQuery(path, { where: q?.where }).length; meter(path, Math.max(1, Math.ceil(n / 1000))); return n; },
  async add(path, data) { const id = rid(); docs[`${path}/${id}`] = clean(data); persist(); return id; },
  async set(path, data, merge = false) { docs[path] = merge ? { ...(docs[path] || {}), ...clean(data) } : clean(data); persist(); },
  async update(path, data) {
    const cur = { ...(docs[path] || {}) };
    Object.entries(clean(data)).forEach(([k, v]) => {
      if (k.includes('.')) {
        const ks = k.split('.');
        let o = cur;
        ks.slice(0, -1).forEach((kk) => { o[kk] = { ...(o[kk] || {}) }; o = o[kk]; });
        o[ks[ks.length - 1]] = v;
      } else cur[k] = v;
    });
    docs[path] = cur;
    persist();
  },
  async remove(path) { delete docs[path]; persist(); },
  async nextNumber(counter) { const p = `counters/${counter}`; const n = ((docs[p]?.n as number) || 0) + 1; docs[p] = { n }; persist(); return n; },
  async removeFile() {},
  async upload(_path, file) {
    return new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(file); });
  },
};

export const store: Store = DEMO ? demoStore : firestoreStore;
export const resetDemo = () => { docs = demoSeed(); persist(); };
/** Demo only: every document (full path -> data), for 备份 */
export const demoDump = (): Record<string, any> => JSON.parse(JSON.stringify(docs));
/** Demo only: replace every document (还原备份) */
export const demoLoad = (all: Record<string, any>) => { docs = JSON.parse(JSON.stringify(all)); persist(); };

/* ---------------- Shared listeners ----------------
   One listener per distinct query, however many components use it (the nav badges and the page often
   ask the same thing). After the last user leaves, the listener stays open for KEEP_MS so going back
   to a page within a few minutes costs no new reads. */
const KEEP_MS = 5 * 60 * 1000;
type Open = (push: (v: unknown) => void, fail: (e: unknown) => void) => () => void;
interface Shared { value: unknown; has: boolean; subs: Set<(v: any) => void>; off: () => void; open: Open; timer?: ReturnType<typeof setTimeout> }
const shared = new Map<string, Shared>();
function start(key: string, entry: Shared) {
  entry.off = entry.open(
    (v) => { entry.value = v; entry.has = true; clearReadError(key); entry.subs.forEach((f) => f(v)); },
    (e) => addReadError(key, e),
  );
}
function subscribe(key: string, open: Open, cb: (v: any) => void) {
  let e = shared.get(key);
  if (!e) {
    const entry: Shared = { value: undefined, has: false, subs: new Set(), off: () => {}, open };
    shared.set(key, entry);
    start(key, entry);
    e = entry;
  }
  if (e.timer) { clearTimeout(e.timer); e.timer = undefined; }
  e.subs.add(cb);
  if (e.has) cb(e.value);
  const entry = e;
  return () => {
    entry.subs.delete(cb);
    if (entry.subs.size) return;
    entry.timer = setTimeout(() => { if (!entry.subs.size) { entry.off(); shared.delete(key); clearReadError(key); } }, KEEP_MS);
  };
}

/* ---------------- Read errors ----------------
   A listener that the server refuses (no permission, an index not deployed yet, quota) would otherwise leave
   the page on "loading" for ever. Failed reads are collected here; the layout shows them with a retry button. */
export interface ReadError { key: string; path: string; code: string; message: string; indexUrl?: string }
const readErrors = new Map<string, ReadError>();
const errorSubs = new Set<() => void>();
let errorList: ReadError[] = [];
const emitErrors = () => { errorList = [...readErrors.values()]; errorSubs.forEach((f) => f()); };
function addReadError(key: string, e: unknown) {
  const err = e as { code?: string; message?: string };
  const message = String(err?.message || e);
  const code = String(err?.code || '').replace(/^firestore\//, '') || 'unknown';
  const indexUrl = message.match(/https:\/\/console\.firebase\.google\.com\S*/)?.[0];
  readErrors.set(key, { key, path: key.replace(/^(doc|count)\|/, '').split('|')[0], code, message, indexUrl });
  emitErrors();
}
function clearReadError(key: string) { if (readErrors.delete(key)) emitErrors(); }
/** Failed reads right now (empty when everything loads). */
export function useReadErrors(): ReadError[] {
  return useSyncExternalStore((f) => { errorSubs.add(f); return () => { errorSubs.delete(f); }; }, () => errorList);
}
/** Try every failed read again (after an index is deployed, permissions fixed, or the network is back). */
export function retryReads() {
  const keys = [...readErrors.keys()];
  readErrors.clear();
  emitErrors();
  keys.forEach((k) => {
    if (k.startsWith('count|')) { counts.delete(k.slice(6)); countEpoch++; return; }
    const e = shared.get(k);
    if (e) { e.off(); start(k, e); }
  });
  countSubs.forEach((f) => f());
}
/** 强制重读某些资料（读取没失败、但结果可能是旧的时候用）。 */
export function restartReads(match: (key: string) => boolean) {
  for (const [k, e] of shared) if (match(k)) { e.off(); e.has = false; start(k, e); }
}
let countEpoch = 0;
const countSubs = new Set<() => void>();
const qKey = (path: string, q?: Q) => `${path}|${JSON.stringify(q || {})}`;
/** store.watch, shared and kept alive. Use this instead of store.watch in components. */
export const watchShared = <T,>(path: string, q: Q | undefined, cb: (rows: Row<T>[]) => void) => subscribe(qKey(path, q), (push, fail) => store.watch<T>(path, q, push, fail), cb);
const peek = (key: string) => { const e = shared.get(key); return e?.has ? e.value : undefined; };

/* ---------------- React hooks ---------------- */
/* Rows are kept with the query they answer, so a changed query never shows the old answer; a query
   that is still open (or kept alive) answers on the first frame, so pages don't flash empty. */
export function useCollection<T>(path: string | null, q?: Q): Row<T>[] | null {
  const key = path ? qKey(path, q) : '';
  const [st, setSt] = useState<{ k: string; rows: Row<T>[] | null }>(() => ({ k: key, rows: path ? ((peek(key) as Row<T>[]) ?? null) : [] }));
  // subscribe before paint: the demo store answers synchronously, so the first frame already has data
  useLayoutEffect(() => {
    if (!path) { setSt({ k: key, rows: [] }); return; }
    setSt({ k: key, rows: (peek(key) as Row<T>[]) ?? null });
    return subscribe(key, (push, fail) => store.watch<T>(path, q, push, fail), (r) => setSt({ k: key, rows: r }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (st.k !== key) return path ? ((peek(key) as Row<T>[]) ?? null) : [];
  return st.rows;
}

export function useDoc<T>(path: string | null): Row<T> | null | undefined {
  const key = path ? `doc|${path}` : '';
  const [st, setSt] = useState<{ k: string; d: Row<T> | null | undefined }>(() => ({ k: key, d: path ? (peek(key) as Row<T> | null | undefined) : null }));
  useLayoutEffect(() => {
    if (!path) { setSt({ k: key, d: null }); return; }
    setSt({ k: key, d: peek(key) as Row<T> | null | undefined });
    return subscribe(key, (push, fail) => store.watchDoc<T>(path, push, fail), (d) => setSt({ k: key, d }));
  }, [key]);
  if (st.k !== key) return path ? (peek(key) as Row<T> | null | undefined) : null;
  return st.d;
}

/** Document count, refreshed at most once a minute per query (counts are cheap but not live). */
const counts = new Map<string, { n: number; at: number }>();
export function useCount(path: string | null, q?: Q, refresh: unknown = 0): number | null {
  const key = path ? qKey(path, q) : '';
  const [n, setN] = useState<number | null>(() => counts.get(key)?.n ?? null);
  // a retry after a failed count asks again
  const epoch = useSyncExternalStore((f) => { countSubs.add(f); return () => { countSubs.delete(f); }; }, () => countEpoch);
  useLayoutEffect(() => {
    if (!path) { setN(0); return; }
    const c = counts.get(key);
    setN(c?.n ?? null);
    if (c && Date.now() - c.at < 60_000 && !refresh) return;
    let live = true;
    store.count(path, q).then((v) => { counts.set(key, { n: v, at: Date.now() }); clearReadError(`count|${key}`); if (live) setN(v); }).catch((e) => addReadError(`count|${key}`, e));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, refresh, epoch]);
  return n;
}

/** Firestore prefix search on a lower-case field: matches values starting with `text`. */
export const prefix = (field: string, text: string): Where[] => {
  const t = text.trim().toLowerCase();
  return [[field, '>=', t], [field, '<=', `${t}\uf8ff`]];
};

/** 一次读完（不持续监听）：要拿到全部相关文件时用（改名、删除） */
export function fetchAll<T>(path: string, q: Q = {}): Promise<(T & { id: string })[]> {
  return new Promise((resolve, reject) => {
    let off: (() => void) | undefined;
    let done = false;
    off = store.watch<T>(path, q, (rows) => { if (done) return; done = true; resolve(rows as any); setTimeout(() => off?.(), 0); }, (e) => { if (!done) { done = true; reject(e); } });
  });
}
