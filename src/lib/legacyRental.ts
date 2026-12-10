/* 一次性导入公司原本的租赁 Excel（RENTAL MACHINERY）。
   - 「WEE HONG」工作表：自己的机械清单（机号、型号、系列号、所在地）。
   - 「ALL」工作表：每一行一份租约。「RETURN」那一行以下是已经收回的，不导入。
   表里的写法：换机用 ➤ 连起来（最后一个是现在的机械），一行两台以上用 & 或 //，备注写在括号里。
   Excel 把一部分日期的日和月对调了（存成日期格的都是「月/日」被当成「日/月」），这里调回来。 */
import type { RentRate } from './types';

export interface LegacyMachine {
  code: string;
  name: string;
  kind: string;
  serial: string;
  provider: 'own' | 'supplier';
  supplierName: string;
  status: 'rented' | 'idle';
  location: string;
  client: string;
  rentStart: string;
  rentEnd: string;
  rate: RentRate | '';
  invoiceNo: string;
  /** 之前换过的机号（旧 ➤ 新） */
  swappedFrom: string[];
  /** 来自哪一行，给人核对 */
  row?: number;
  sheet: 'WEE HONG' | 'ALL';
}
export interface LegacyIssue { sheet: string; row: number; unit: string; client: string; why: string }
export interface LegacyResult { machines: LegacyMachine[]; issues: LegacyIssue[]; rentals: number; fleet: number; skippedReturned: number }

const text = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const ARROW = /\s*(?:➤|➡|→|>>|>)\s*/;

/** 机号统一写法：大写、去掉括号备注、WHC400A → WH C400A、C0400A / CO400A → C400A */
export function normCode(s: string) {
  let c = text(s).toUpperCase()
    .replace(/\{[^}]*\}|\([^)]*\)|（[^）]*）|\[[^\]]*\]/g, ' ')
    .replace(/RENTAL ONE MONTH ONLY/g, ' ')
    .replace(/\s+/g, ' ').trim();
  c = c.replace(/^WH(?=[A-Z])/, 'WH ').replace(/\bC[0O](\d{3}A)\b/, 'C$1');
  return c;
}
const lastSeg = (s: string) => text(s).split(ARROW).map((x) => x.trim()).filter(Boolean).pop() || '';
const allSegs = (s: string) => text(s).split(ARROW).map((x) => x.trim()).filter(Boolean);
const cleanSerial = (s: string) => { const v = lastSeg(s).replace(/\.0$/, '').trim(); return v === '-' ? '' : v; };

/** 看起来是机号（有数字，不是「BOBCAT S130」「FORKLIFT (5TON)」这种型号名） */
const looksLikeCode = (c: string) => /\d/.test(c) && !/^(BOBCAT|FORKLIFT|TOWER|AIR|CHANGEOVER|CHANGOVER)\b/.test(c);
/** 一格里有两台以上 */
const isMulti = (raw: string) => /&|\/\/|,|，|\bX\s?\d|\d\s?UNIT|台|架/i.test(raw.replace(/P\s?&\s?N/gi, 'PN'));

function dateOf(v: unknown): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    // 存成日期格的：Excel 读成「年-月-日」，其实是「年-日-月」，对调回来
    const d = new Date(Math.round((v - 25569) * 864e5));
    const y = d.getUTCFullYear(), a = d.getUTCMonth() + 1, b = d.getUTCDate();
    return b <= 12 ? `${y}-${pad(b)}-${pad(a)}` : `${y}-${pad(a)}-${pad(b)}`;
  }
  const s = text(v);
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  return '';
}
const rateOf = (v: unknown): RentRate | '' => {
  const s = text(v).toUpperCase();
  return s.startsWith('MONTH') ? 'month' : s.startsWith('WEEK') ? 'week' : s.startsWith('DAI') || s.startsWith('DAY') ? 'day' : s.startsWith('YEAR') ? 'year' : '';
};
/** 种类：用系统里的中文名称 */
export function kindOf(type: string, group = '') {
  const s = `${type} ${group}`.toUpperCase();
  if (/CHANGEOVER|CHANGOVER|\bCOS\b|4POLE/.test(s)) return '转换开关';
  if (/FORKLIFT|\bFD\d/.test(s)) return '叉车';
  if (/TOWER LIGHT|LIGHT|照明/.test(s)) return '照明塔';
  if (/COMPRESSOR/.test(s)) return '空压机';
  if (/EXCAVATOR|\bEX\d/.test(s)) return '挖掘机';
  if (/BOBCAT|SKID|\bS\d{3}\b|226B|SL2054|\b763\b|\b863\b|\b543\b/.test(s)) return '滑移装载机';
  if (/KVA|GENERATOR|GENSET|\bG\d|CHDG|MGC|DCA|NES|SDG/.test(s)) return '发电机';
  return '机械';
}
const SUPPLIER_OWN = /^(WH|WEE ?HONG)$/i;
const supplierOf = (raw: string, code: string) => {
  const last = text(raw).split(/\s*(?:➤|➡|→|>>|>|\bTO\b)\s*/i).map((x) => x.trim()).filter(Boolean).pop() || '';
  if (code.startsWith('WH ') || SUPPLIER_OWN.test(last) || !last) return { provider: 'own' as const, supplierName: '' };
  return { provider: 'supplier' as const, supplierName: last };
};

export function parseLegacy(sheets: Record<string, unknown[][]>): LegacyResult {
  const issues: LegacyIssue[] = [];
  const machines = new Map<string, LegacyMachine>();
  const bySerial = new Map<string, string>();

  // 1) 自己的机械清单
  const fleetName = Object.keys(sheets).find((n) => /wee ?hong/i.test(n));
  let fleet = 0;
  if (fleetName) {
    const rows = sheets[fleetName];
    const head = rows.findIndex((r) => r.some((v) => /unit\s*no/i.test(text(v))));
    const col = (re: RegExp) => (rows[head] || []).findIndex((v) => re.test(text(v)));
    const cModel = col(/model/i), cSerial = col(/serial/i), cUnit = col(/unit\s*no/i), cSite = col(/^site/i);
    let group = '';
    for (let r = head + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const model = text(row[cModel]), unit = normCode(text(row[cUnit])), site = text(row[cSite]);
      if (!model && !unit) continue;
      if (!unit && !site && !text(row[0])) { group = model; continue; } // 分组标题，例如 GENERATOR SET
      if (!unit) { issues.push({ sheet: fleetName, row: r + 1, unit: model, client: site, why: '没有机号，没有导入（可在系统里用「新增机械」补上）' }); continue; }
      if (/SOLD/i.test(site)) { issues.push({ sheet: fleetName, row: r + 1, unit, client: site, why: '已卖掉，没有导入' }); continue; }
      const serial = cleanSerial(text(row[cSerial]));
      const loc = /^STOCK$/i.test(site) ? '公司场地' : site.replace(/^STOCK\s*>\s*/i, '');
      machines.set(unit, { code: unit, name: group && (/^[A-Z]?\d/.test(model) || model.length <= 5) ? `${group} ${model}` : model, kind: kindOf(model, group), serial: /RECHARGE/i.test(serial) ? '' : serial, provider: 'own', supplierName: '', status: 'idle', location: loc, client: '', rentStart: '', rentEnd: '', rate: '', invoiceNo: '', swappedFrom: [], row: r + 1, sheet: 'WEE HONG' });
      if (serial) bySerial.set(serial.toUpperCase(), unit);
      fleet++;
    }
  }

  // 2) 租约（ALL）：RETURN 以上
  const allName = Object.keys(sheets).find((n) => /^all$/i.test(n.trim()));
  let rentals = 0, skippedReturned = 0;
  const rentedRow = new Map<string, number>();
  if (allName) {
    const rows = sheets[allName];
    const head = rows.findIndex((r) => r.some((v) => /^start$/i.test(text(v))));
    const col = (re: RegExp) => (rows[head] || []).findIndex((v) => re.test(text(v)));
    const c = { start: col(/^start/i), end: col(/^end/i), rate: col(/^rate/i), company: col(/company/i), site: col(/site/i), unit: col(/unit/i), type: col(/machine\s*type/i), serial: col(/serial/i), ref: col(/ref/i), supplier: col(/supplier/i) };
    let returned = false;
    for (let r = head + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      if (row.some((v) => /^return$/i.test(text(v)))) { returned = true; continue; }
      const company = text(row[c.company]);
      if (!company && !text(row[c.unit])) continue;
      if (returned) { skippedReturned++; continue; }
      const rawUnit = text(row[c.unit]);
      const type = text(row[c.type]);
      const issue = (why: string) => issues.push({ sheet: allName, row: r + 1, unit: rawUnit || type, client: company, why });
      if (isMulti(rawUnit) || (isMulti(text(row[c.serial])) && !ARROW.test(text(row[c.serial])))) { issue('一行有两台以上，请在系统里逐台登记'); continue; }
      let code = normCode(lastSeg(rawUnit));
      const serial = cleanSerial(text(row[c.serial]));
      if (!looksLikeCode(code)) {
        const hit = serial && bySerial.get(serial.toUpperCase());
        if (!hit) { issue(`找不到机号${serial ? `（系列号 ${serial} 不在 WEE HONG 清单里）` : ''}`); continue; }
        code = hit;
      }
      const start = dateOf(row[c.start]), end = dateOf(row[c.end]);
      if (!start || !end) { issue('看不懂开始或结束日期'); continue; }
      if (rentedRow.has(code)) {
        // 同一台出现在两行：留开始日期比较晚的那一行
        const prev = machines.get(code)!;
        if (prev.rentStart >= start) { issue(`${code} 在第 ${rentedRow.get(code)} 行也有，以那一行为准`); continue; }
        issues.push({ sheet: allName, row: rentedRow.get(code)!, unit: code, client: prev.client, why: `${code} 在第 ${r + 1} 行也有，以那一行为准` });
      }
      const old = machines.get(code);
      const sup = supplierOf(text(row[c.supplier]), code);
      const from = allSegs(rawUnit).slice(0, -1).map(normCode).filter((x) => x && x !== code && looksLikeCode(x));
      const typeName = lastSeg(type).replace(/\([^)]*(?:exchanged|[^\x00-\x7F])[^)]*\)|（[^）]*）|\([^)]*）/gi, '').replace(/\s+/g, ' ').trim();
      machines.set(code, {
        code,
        name: old?.name || typeName || code,
        kind: old?.kind || kindOf(type, code),
        serial: serial || old?.serial || '',
        provider: old ? old.provider : sup.provider,
        supplierName: old ? old.supplierName : sup.supplierName,
        status: 'rented',
        location: text(row[c.site]).replace(/\s*(?:➤|➡)\s*/g, ' → '),
        client: company,
        rentStart: start,
        rentEnd: end,
        rate: rateOf(row[c.rate]) || 'month',
        invoiceNo: text(row[c.ref]).replace(/^REFER\s*/i, ''),
        swappedFrom: from,
        row: r + 1,
        sheet: 'ALL',
      });
      rentedRow.set(code, r + 1);
      rentals++;
    }
  }
  // 清单上写在工地、但租约里没有的：先当作在闲置，提醒核对
  machines.forEach((m) => {
    if (m.sheet === 'WEE HONG' && m.location !== '公司场地' && !/WORKSHOP/i.test(m.location)) {
      issues.push({ sheet: 'WEE HONG', row: m.row || 0, unit: m.code, client: m.location, why: '清单写在这个地点，但租约里没有，先当作「在闲置」' });
      m.location = '公司场地';
    }
  });
  return { machines: [...machines.values()].sort((a, b) => a.code.localeCompare(b.code)), issues, rentals, fleet, skippedReturned };
}
