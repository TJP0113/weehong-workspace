/* 验车顾客名单：从 Excel / CSV 导入车牌和验车到期日，到期前 3 个礼拜（21 天）提醒用 WhatsApp 通知顾客。 */
import { renewOnly, stageOf } from './inspection';
import { fleetWords } from './searchWords';
import type { Inspection } from './types';
import { store } from './store';
import { daysBetween, now, today } from './utils';

export interface FleetCar {
  id: string; // plate without spaces, upper case
  plate: string;
  customer: string;
  customerCode?: string;
  phone?: string;
  model?: string;
  expiry: string;
  notified?: { at: string; by: string; kind: string }[];
  /** 旧名单的联络 / 备注，例如 WELLY OWN BOOKING、BANNED、BOOKED */
  note?: string;
  importedAt?: string;
  updatedAt?: string;
  words?: string[];
  /** 这个到期日的验车取消了：到期日没改之前不再出现在「待通知」 */
  cancelledFor?: string;
  /** 第一次加进名单：怎么加的、谁、什么时候（之后不会再改） */
  added?: FleetMark;
  /** 最近一次写入 */
  changed?: FleetMark;
}
export interface FleetMark { via: string; by: string; at: string }

/** 写入顾客名单都经过这里：新车记下加入方式（added），每次都记最后更新（changed）。
 *  known：呼叫的地方已经读过旧资料就传进来（null = 确定没有），省一次读取 */
export async function saveFleet(id: string, data: Partial<FleetCar>, via: string, by: string, known?: FleetCar | null) {
  const old = known !== undefined ? known : await store.get<FleetCar>(`inspFleet/${id}`).catch(() => null);
  const mark: FleetMark = { via, by, at: now() };
  const words = fleetWords({ plate: data.plate ?? old?.plate, customer: data.customer ?? old?.customer, phone: data.phone ?? old?.phone });
  await store.set(`inspFleet/${id}`, { ...data, words, changed: mark, ...(old || data.added ? {} : { added: mark }) }, true);
}
export interface ParsedCar { row: number; plate: string; customer: string; phone: string; model: string; expiry: string; contact?: string; remark?: string; note?: string; notified?: { at: string; by: string; kind: string }[]; sheet?: string }

/** WhatsApp button shows from this many days before the 验车到期日. */
/** 到期前几天通知顾客预约验车日期、把车送来保养（3 个礼拜） */
export const NOTIFY_DAYS = 21;
export const plateKey = (p: string) => (p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const HEAD: Record<'plate' | 'expiry' | 'customer' | 'phone' | 'model' | 'contact' | 'remark', RegExp> = {
  plate: /车牌|plate|no\.?\s*pendaftaran|no\.?\s*plat|vehicle\s*no|reg(istration)?\s*no/i,
  expiry: /到期|有效期|expir|due|tamat|puspakom|inspection\s*date/i,
  customer: /顾客|客户|公司|customer|company|syarikat|nama/i,
  phone: /电话|手机|whatsapp|phone|tel|mobile|h\/?p/i,
  model: /车型|型号|model|jenis|make/i,
  contact: /^contact|联络|联系/i,
  remark: /remark|备注|catatan/i,
};
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n: number) => String(n).padStart(2, '0');
function ymd(y: number, m: number, d: number) {
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || y < 2000 || y > 2100) return '';
  return `${y}-${pad(m)}-${pad(d)}`;
}
/** Accepts Excel dates, 2026-12-15, 15/12/2026 (Malaysian day-first), 15-12-26 and 15 Dec 2026. */
export function parseDate(v: unknown): string {
  if (v instanceof Date && !isNaN(v.getTime())) return ymd(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 864e5)); return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); }
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) return ymd(+m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,})[\s-]+(\d{2,4})$/);
  if (m) { const mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()); if (mo >= 0) return ymd(+m[3], mo + 1, +m[1]); }
  return '';
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** Reads the first sheet of an .xlsx file, or a .csv file. */
export async function readSheet(file: File): Promise<unknown[][]> {
  if (/\.csv$/i.test(file.name) || file.type === 'text/csv') return parseCsv((await file.text()).replace(/^﻿/, ''));
  if (/\.xls$/i.test(file.name)) throw new Error('这是旧的 .xls 格式，请在 Excel 另存为 .xlsx 或 .csv 再上传');
  return readXlsx(await file.arrayBuffer());
}

/** Minimal .xlsx reader: first sheet, cell values only. Text comes back as strings, numbers (and
    Excel dates, which are day numbers) as numbers; parseDate() turns the day numbers into dates. */
async function readXlsx(buf: ArrayBuffer): Promise<unknown[][]> {
  const book = await readXlsxBook(buf, true);
  return Object.values(book)[0] || [];
}

/** Every sheet of an .xlsx, by sheet name, in workbook order (onlyFirst: just the first one). */
export async function readBook(file: File) {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('请上传 Excel（.xlsx）文件');
  return readXlsxBook(await file.arrayBuffer(), false);
}

async function readXlsxBook(buf: ArrayBuffer, onlyFirst: boolean): Promise<Record<string, unknown[][]>> {
  const { unzipSync, strFromU8 } = await import('fflate');
  let zip: Record<string, Uint8Array>;
  try { zip = unzipSync(new Uint8Array(buf)); } catch { throw new Error('读不到这个文件，请确认是 Excel（.xlsx）或 CSV'); }
  const xml = (name: string) => (zip[name] ? new DOMParser().parseFromString(strFromU8(zip[name]), 'application/xml') : null);
  const all = (n: Document | Element, tag: string) => Array.from(n.getElementsByTagNameNS('*', tag));
  const textOf = (n: Element) => all(n, 't').map((t) => t.textContent || '').join('');
  const shared = (() => { const d = xml('xl/sharedStrings.xml'); return d ? all(d, 'si').map(textOf) : []; })();
  const wb = xml('xl/workbook.xml');
  const rels = xml('xl/_rels/workbook.xml.rels');
  const sheets = wb ? all(wb, 'sheet') : [];
  const pathOf = (el: Element) => {
    const rid = el.getAttribute('r:id') || el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const target = rid && rels ? all(rels, 'Relationship').find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target') : null;
    return target ? (target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`) : '';
  };
  const list = (onlyFirst ? sheets.slice(0, 1) : sheets).map((el, i) => ({ name: el.getAttribute('name') || `Sheet${i + 1}`, path: pathOf(el) }));
  if (!list.length) list.push({ name: 'Sheet1', path: Object.keys(zip).find((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)) || '' });
  const colIdx = (ref: string) => { const letters = (ref.match(/^[A-Z]+/) || ['A'])[0]; return [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1; };
  const book: Record<string, unknown[][]> = {};
  for (const { name, path } of list) {
    const sheet = xml(path) || (onlyFirst ? xml(Object.keys(zip).find((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)) || '') : null);
    if (!sheet) continue;
    const out: unknown[][] = [];
    all(sheet, 'row').forEach((row, ri) => {
      const r = Number(row.getAttribute('r') || ri + 1) - 1;
      const cells: unknown[] = [];
      all(row, 'c').forEach((c, ci) => {
        const ref = c.getAttribute('r');
        const i = ref ? colIdx(ref) : ci;
        const t = c.getAttribute('t');
        const v = all(c, 'v')[0]?.textContent ?? '';
        let val: unknown = '';
        if (t === 's') val = shared[Number(v)] ?? '';
        else if (t === 'inlineStr') val = textOf(c);
        else if (t === 'str' || t === 'd') val = v;
        else if (t === 'b' || t === 'e') val = t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : '';
        else val = v === '' ? '' : Number.isNaN(Number(v)) ? v : Number(v);
        cells[i] = val;
      });
      out[r] = Array.from(cells, (x) => x ?? '');
    });
    book[name] = Array.from(out, (x) => x || []);
  }
  if (!Object.keys(book).length) throw new Error('这个 Excel 里找不到工作表');
  return book;
}

export function rowsToCars(rows: unknown[][]) {
  const text = (v: unknown) => (v instanceof Date ? '' : String(v ?? '').trim());
  // header = first of the top 10 rows that has both a plate and an expiry column
  let head = -1;
  const cols: Partial<Record<keyof typeof HEAD, number>> = {};
  for (let r = 0; r < Math.min(10, rows.length) && head < 0; r++) {
    const found: typeof cols = {};
    rows[r].forEach((v, c) => { (Object.keys(HEAD) as (keyof typeof HEAD)[]).forEach((k) => { if (found[k] === undefined && HEAD[k].test(text(v))) found[k] = c; }); });
    if (found.plate !== undefined && found.expiry !== undefined) { head = r; Object.assign(cols, found); }
  }
  if (head < 0) return { cars: [], errors: [{ row: 1, msg: '找不到「车牌」和「到期日」这两栏，请用范本的表头' }], cols };
  const byPlate = new Map<string, ParsedCar>();
  const errors: { row: number; msg: string }[] = [];
  let lastExpiry = '';
  for (let r = head + 1; r < rows.length; r++) {
    const row = rows[r];
    const get = (k: keyof typeof HEAD) => (cols[k] === undefined ? '' : row[cols[k]!]);
    const plate = text(get('plate')).toUpperCase().replace(/\s+/g, ' ');
    if (!plate && !text(get('customer'))) continue; // empty line
    // 旧名单同一天到期的几辆车只在第一行写日期，下面几行空着：沿用上一行的日期
    const raw = get('expiry');
    const expiry = text(raw) === '' && typeof raw !== 'number' ? lastExpiry : parseDate(raw);
    if (expiry) lastExpiry = expiry;
    if (!plate) { errors.push({ row: r + 1, msg: '没有车牌' }); continue; }
    if (!expiry) { errors.push({ row: r + 1, msg: `${plate}：看不懂到期日「${text(get('expiry')) || String(get('expiry') ?? '')}」` }); continue; }
    const contact = text(get('contact')), remark = text(get('remark'));
    const { note, notified } = readContact(contact, remark, expiry);
    byPlate.set(plateKey(plate), { row: r + 1, plate, expiry, customer: text(get('customer')), phone: text(get('phone')), model: text(get('model')), contact, remark, note, notified });
  }
  return { cars: [...byPlate.values()], errors, cols };
}

/** 旧名单的「CONTACT」：WA 07/12 表示那天已经 WhatsApp 通知过（年份取到期日之前最近的那一年）；其他字（REFER SER、WELLY OWN BOOKING、BANNED）和 REMARKS 当作备注。 */
function readContact(contact: string, remark: string, expiry: string) {
  const notified: { at: string; by: string; kind: string }[] = [];
  const rest = contact.replace(/\bWA\s*(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/gi, (_m, d, mo, y) => {
    const ey = Number(expiry.slice(0, 4));
    const years = y ? [Number(y) < 100 ? 2000 + Number(y) : Number(y)] : [ey, ey - 1];
    const at = years.map((yy) => ymd(yy, Number(mo), Number(d))).find((x) => x && x <= expiry);
    if (at) notified.push({ at: `${at}T09:00:00.000Z`, by: '旧名单', kind: 'expiry' });
    return '';
  }).replace(/[⚠️\s]+/gu, ' ').trim();
  const note = [rest, remark].filter(Boolean).join(' · ');
  return { note, notified };
}

/** 整本 Excel（例如每个月一张工作表）：每张有车牌和到期日表头的都读，同一车牌留到期日最晚的那一笔。 */
export function bookToCars(book: Record<string, unknown[][]>) {
  const cars = new Map<string, ParsedCar>();
  const errors: { row: number; msg: string }[] = [];
  let found = 0;
  for (const [name, rows] of Object.entries(book)) {
    const res = rowsToCars(rows);
    if (res.cars.length === 0 && res.errors.length === 1 && res.errors[0].row === 1) continue; // 这张没有表头（不是名单）
    found++;
    res.errors.forEach((e) => errors.push({ row: e.row, msg: `「${name}」${e.msg}` }));
    res.cars.forEach((c) => { const k = plateKey(c.plate); const old = cars.get(k); if (!old || c.expiry >= old.expiry) cars.set(k, { ...c, sheet: name }); });
  }
  if (!found) errors.push({ row: 0, msg: '找不到「车牌」和「到期日」这两栏，请用范本的表头' });
  return { cars: [...cars.values()].sort((a, b) => a.expiry.localeCompare(b.expiry)), errors };
}

export const TEMPLATE_CSV = '﻿车牌,顾客公司,WhatsApp电话,车型,验车到期日\nJQT 1408,宏利建筑工程,016-772 1390,Isuzu NPR,2026-12-15\nJMS 3307,联合运输,019-701 2268,Scania P360,03/01/2027\n';

/** Roster cars due for 验车 within the reminder window that are not already in the inspection flow (只更新保险 / 路税的不算，验车照样提醒). */
export function dueCars(cars: FleetCar[], insp: Inspection[]) {
  const active = new Set(insp.filter((i) => stageOf(i) !== 'done' && !renewOnly(i)).map((i) => plateKey(i.plate)));
  return cars.filter((c) => !active.has(c.id) && c.cancelledFor !== c.expiry && daysBetween(today(), c.expiry) <= NOTIFY_DAYS);
}
