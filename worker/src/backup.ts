import type { Env } from './env';
import { base, call } from './firestore';
import { serviceToken } from './google';

/* 备份与还原（只有管理员）。网页分批呼叫，每次只读或写一小批，避免单次请求太大：
   - collections：列出要备份的集合（最上层集合 + 已知的子集合名称）
   - page：读一页（原样转给网页，保留 Firestore 的资料型别，还原时一模一样）
   - write：写入 / 删除一批（服务帐号，不受 firestore.rules 限制） */

// 子集合：工作表的维修事项、零件、记录；机械的续租、收回、换机
export const SUB_COLLECTIONS = ['entries', 'parts', 'logs', 'renewals', 'returns', 'swaps'];
// 不备份也不还原：手机推送的登记（每台手机自己会重新登记）
const SKIP = ['pushTokens'];
const PAGE = 300;

const root = (env: Env) => `projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;

export async function backupCollections(env: Env) {
  const ids: string[] = [];
  let pageToken = '';
  do {
    const j: any = await call(env, `${base(env)}:listCollectionIds`, { method: 'POST', body: JSON.stringify({ pageSize: 100, ...(pageToken ? { pageToken } : {}) }) });
    ids.push(...(j?.collectionIds || []));
    pageToken = j?.nextPageToken || '';
  } while (pageToken);
  return { top: ids.filter((x) => !SKIP.includes(x)), sub: SUB_COLLECTIONS, page: PAGE };
}

/** 一页资料；group = 子集合（所有同名子集合一起读）。after = 上一页最后一笔的完整名称 */
export async function backupPage(env: Env, id: string, group: boolean, after: string) {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id) || SKIP.includes(id)) throw Object.assign(new Error('集合名称不对'), { status: 400 });
  if (after && !after.startsWith(`${root(env)}/`)) throw Object.assign(new Error('分页位置不对'), { status: 400 });
  const structuredQuery: any = {
    from: [{ collectionId: id, allDescendants: group }],
    orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
    limit: PAGE,
  };
  if (after) structuredQuery.startAt = { values: [{ referenceValue: after }], before: false };
  // 资料原样转给网页（不在这里解析，省 Worker 的运算时间）
  const token = await serviceToken(env);
  const r = await fetch(`${base(env)}:runQuery`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ structuredQuery }) });
  if (!r.ok) throw new Error(`Firestore ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r;
}

type Raw = { p: string; f: Record<string, any> };
/** 写入 / 删除一批。p 是相对路径（例如 worksheets/abc/parts/x），f 是 Firestore 原始栏位 */
export async function backupWrite(env: Env, me: string, body: { set?: Raw[]; del?: string[] }) {
  const set = Array.isArray(body.set) ? body.set : [];
  const del = Array.isArray(body.del) ? body.del : [];
  if (set.length + del.length > 450) throw Object.assign(new Error('一次最多 450 笔'), { status: 400 });
  const ok = (p: any) => {
    if (typeof p !== 'string') return false;
    const seg = p.split('/');
    // 文件路径一定是「集合/编号」成对；不动推送登记，也不动还原的人自己的帐号（免得把自己锁在外面）
    return seg.length >= 2 && seg.length % 2 === 0 && seg.every((s) => s && s !== '.' && s !== '..')
      && !SKIP.includes(seg[0]) && p !== `users/${me}` && p !== 'settings/maintenance';
  };
  const bad = [...set.map((x) => x?.p), ...del].find((p) => !ok(p));
  if (bad !== undefined) throw Object.assign(new Error(`不能还原这个路径：${String(bad).slice(0, 80)}`), { status: 400 });
  const writes = [
    // 整份文件取代（没有 updateMask），还原后和备份时一模一样
    ...set.map((x) => ({ update: { name: `${root(env)}/${x.p}`, fields: x.f || {} } })),
    ...del.map((p) => ({ delete: `${root(env)}/${p}` })),
  ];
  if (writes.length) await call(env, `${base(env)}:commit`, { method: 'POST', body: JSON.stringify({ writes }) });
  return { written: set.length, deleted: del.length };
}
