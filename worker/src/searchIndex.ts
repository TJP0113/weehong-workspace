/* 一次性补旧资料的搜索关键字（words）：顾客、零件、验车顾客名单。
   新写入的资料前端会自己存；这里只补还没有的，做完在 KV 记一笔，之后不再跑。 */
import type { Env } from './env';
import { listAll, upsertMany } from './firestore';
import { fleetWords, searchWords } from '../../src/lib/searchWords';

const FLAG = 'searchWords:v1';
const SRC: Record<string, (d: any) => string[]> = {
  customers: (d) => searchWords(d.name, d.code),
  parts: (d) => searchWords(d.name, d.code),
  inspFleet: (d) => fleetWords(d),
};

export async function backfillSearchWords(env: Env) {
  if (await env.KV.get(FLAG)) return;
  const counts: Record<string, number> = {};
  for (const [col, make] of Object.entries(SRC)) {
    const docs = await listAll(env, col);
    const writes = docs.filter((d) => !Array.isArray(d.words)).map((d) => ({ path: `${col}/${d.id}`, data: { words: make(d) } }));
    await upsertMany(env, writes);
    counts[col] = writes.length;
  }
  await env.KV.put(FLAG, JSON.stringify({ at: new Date().toISOString(), counts }));
}
