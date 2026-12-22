/* 搜索用的关键字：Firestore 只能比对「开头」，名字中间的字（OIL FILTER 的 FILTER、顺通货运的货运）、
   只打车牌号码（1182）都找不到。所以存一份 words 阵列，用 array-contains 查。
   前端和 Worker（补旧资料）共用。 */

const MAXW = 12;
/** 每个英文 / 数字词的开头（2 个字以上）；中文每两个字一组 */
export function searchWords(...texts: (string | undefined)[]): string[] {
  const out = new Set<string>();
  for (const raw of texts) {
    const s = (raw || '').toUpperCase();
    for (const w of s.match(/[A-Z0-9]+/g) || []) {
      for (let n = 2; n <= Math.min(w.length, MAXW); n++) out.add(w.slice(0, n));
      // 车牌号码：JWA6889 → 6889（字母后面的数字也能单独搜）
      const d = w.match(/\d{2,}/g);
      d?.forEach((x) => { for (let n = 2; n <= Math.min(x.length, MAXW); n++) out.add(x.slice(0, n)); });
    }
    for (const h of s.match(/[\u3400-\u9fff]+/g) || []) {
      for (let i = 0; i + 1 < h.length; i++) out.add(h.slice(i, i + 2));
    }
    // 车牌连在一起：JWA 6889 → JWA6889
    const compact = s.replace(/[^A-Z0-9]/g, '');
    if (compact.length >= 2 && /[A-Z]/.test(compact) && /\d/.test(compact)) for (let n = 2; n <= Math.min(compact.length, MAXW); n++) out.add(compact.slice(0, n));
  }
  return [...out];
}

/** 打的字拿哪一个关键字去查（之后再用整句在前端过滤）；太短就不查 */
export function searchToken(q: string): string {
  const s = q.trim().toUpperCase();
  const han = s.match(/[\u3400-\u9fff]{2,}/);
  if (han) return han[0].slice(0, 2);
  const compact = s.replace(/[^A-Z0-9]/g, '');
  // 车牌 JWA 6889 / JWA6889：整串当一个
  if (/^[A-Z]{1,4}[\s/-]*\d{1,5}[A-Z]?$/.test(s.replace(/\s+/g, ' ')) && compact.length >= 2) return compact.slice(0, MAXW);
  const w = (s.match(/[A-Z0-9]+/g) || []).sort((a, b) => b.length - a.length)[0] || '';
  return w.length >= 2 ? w.slice(0, MAXW) : '';
}

/** 验车顾客名单：车牌、顾客，加上电话的纯数字（0123384512 找得到 012-338 4512） */
export const fleetWords = (c: { plate?: string; customer?: string; phone?: string }) => searchWords(c.plate, c.customer, (c.phone || '').replace(/\D/g, ''));
