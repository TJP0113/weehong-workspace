/* 补旧资料的搜索关键字（words）：顾客、零件、验车顾客名单、验车、工作表。
   新写入的资料前端会自己存；这里把和现在算法不同的补上，做完在 KV 记一笔，之后不再跑。
   src/lib/searchWords.ts 的产生方式改了，就把 FLAG 的版本号加一，下一次排程会重算全部。 */
import type { Env } from './env';
import { listAll, upsertMany } from './firestore';
import { fleetWords, inspWords, searchWords, wsWords } from '../../src/lib/searchWords';

const FLAG = 'searchWords:v2';
const SRC: Record<string, (d: any) => string[]> = {
  customers: (d) => searchWords(d.name, d.code),
  parts: (d) => searchWords(d.name, d.code),
  inspFleet: (d) => fleetWords(d),
  inspections: (d) => inspWords(d),
  worksheets: (d) => wsWords(d),
};
const same = (a: unknown, b: string[]) => Array.isArray(a) && a.length === b.length && a.every((x, i) => x === b[i]);

export async function backfillSearchWords(env: Env) {
  if (await env.KV.get(FLAG)) return;
  const counts: Record<string, number> = {};
  for (const [col, make] of Object.entries(SRC)) {
    const docs = await listAll(env, col);
    const writes = docs.map((d) => ({ d, words: make(d) })).filter(({ d, words }) => !same(d.words, words)).map(({ d, words }) => ({ path: `${col}/${d.id}`, data: { words } }));
    await upsertMany(env, writes);
    counts[col] = writes.length;
  }
  await env.KV.put(FLAG, JSON.stringify({ at: new Date().toISOString(), counts }));
}
