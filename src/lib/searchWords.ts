/* 搜索用的关键字：Firestore 只能比对「开头」，所以每笔资料另存一份 words 阵列，
   里面是每个词的「任何一段」（2–5 个字母 / 数字；中文 1–4 个字），用 array-contains 查，
   打名字或车牌里的任何一段都找得到（PRISE → ENTERPRISE、6889 → JWA 6889、货运 → 顺通货运）。
   前端写入时存；Worker 补旧资料（worker/src/searchIndex.ts）。改了产生方式要把那边的版本号加一。 */

const MIN = 2;
const MAX = 5;
const HAN_MAX = 4;

function addPieces(out: Set<string>, w: string, min: number, max: number) {
  for (let i = 0; i + min <= w.length; i++) for (let n = min; n <= max && i + n <= w.length; n++) out.add(w.slice(i, i + n));
}

export function searchWords(...texts: (string | undefined)[]): string[] {
  const out = new Set<string>();
  for (const raw of texts) {
    const s = (raw || '').toUpperCase();
    for (const w of s.match(/[A-Z0-9]+/g) || []) addPieces(out, w.slice(0, 30), MIN, MAX);
    for (const h of s.match(/[\u3400-\u9fff]+/g) || []) addPieces(out, h.slice(0, 30), 1, HAN_MAX);
    // 车牌连在一起：JWA 6889 / T/BG 1702 → JWA6889 / TBG1702（打的时候不加空格也找得到）
    const compact = s.replace(/[^A-Z0-9]/g, '');
    if (compact.length <= 12 && /[A-Z]/.test(compact) && /\d/.test(compact)) addPieces(out, compact, MIN, MAX);
  }
  return [...out];
}

/** 打的字拿哪一段去查（之后前端再用整句过滤）；只有 1 个英文字母 / 数字就不查 */
export function searchToken(q: string): string {
  const s = q.trim().toUpperCase();
  const han = (s.match(/[\u3400-\u9fff]+/g) || []).sort((a, b) => b.length - a.length)[0];
  if (han) return han.slice(0, HAN_MAX);
  const compact = s.replace(/[^A-Z0-9]/g, '');
  // 车牌 JWA 6889 / JWA6889 / T/BG 1702：整串当一个
  if (/^[A-Z/]{1,5}[\s-]*\d{1,5}[A-Z]?$/.test(s) && compact.length >= MIN) return compact.slice(0, MAX);
  const w = (s.match(/[A-Z0-9]+/g) || []).sort((a, b) => b.length - a.length)[0] || '';
  return w.length >= MIN ? w.slice(0, MAX) : '';
}

const digits = (p?: string) => (p || '').replace(/\D/g, '');
/** 验车顾客名单：车牌、顾客、电话（纯数字，0123384512 找得到 012-338 4512） */
export const fleetWords = (c: { plate?: string; customer?: string; phone?: string }) => searchWords(c.plate, c.customer, digits(c.phone));
/** 验车服务：同上 */
export const inspWords = fleetWords;
/** 工作表：编号、车牌、顾客、车型、机身号码 */
export const wsWords = (w: { no?: string; plate?: string; customer?: string; model?: string; serial?: string }) => searchWords(w.no, w.plate, w.customer, w.model, w.serial);
