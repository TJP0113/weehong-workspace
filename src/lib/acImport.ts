/* 从 AutoCount 导出的 Excel / CSV 导入机械和顾客（不用订阅 AOTG）。
   AutoCount 电脑版：Stock › Stock Item Listing、Sales › Debtor Listing 导出成 Excel 即可。
   表头名称各版本不同，所以先自动猜哪一栏是什么，员工可以再改。 */
export type ImportKind = 'machines' | 'customers';
export interface ColDef { k: string; l: string; need?: boolean; re: RegExp }

export const COLS: Record<ImportKind, ColDef[]> = {
  machines: [
    { k: 'code', l: '物料编号 Item Code', need: true, re: /^(item\s*)?code$|item\s*code|物料编号|编号|货号|kod/i },
    { k: 'name', l: '名称 Description', need: true, re: /^desc|description|名称|品名|nama|item\s*name/i },
    { k: 'group', l: '物料组 Item Group', re: /item\s*group|^group|物料组|组别|kumpulan/i },
    { k: 'type', l: '类型 Item Type / Category', re: /item\s*type|category|类型|类别|jenis/i },
    { k: 'serial', l: '系列号 Serial / Remark', re: /serial|序号|系列|remark|further/i },
    { k: 'supplier', l: '供应商 Supplier', re: /supplier|creditor|供应商|pembekal/i },
  ],
  customers: [
    { k: 'code', l: '顾客编号 Debtor Code / Acc No', need: true, re: /acc(ount)?\.?\s*no|debtor\s*code|^code$|顾客编号|客户编号|编号|kod/i },
    { k: 'name', l: '公司名称 Company Name', need: true, re: /company\s*name|^name$|公司|名称|顾客|客户|nama/i },
    { k: 'phone', l: '电话 Phone', re: /mobile|phone|tel|电话|手机|h\/?p/i },
    { k: 'active', l: '是否有效 Active', re: /^active|is\s*active|有效|status/i },
  ],
};

const text = (v: unknown) => String(v ?? '').trim();

/** 找表头：前 15 行里，能对上最多「必填栏」的那一行 */
export function guessHeader(rows: unknown[][], kind: ImportKind) {
  let best = { row: -1, score: -1, map: {} as Record<string, number> };
  for (let r = 0; r < Math.min(15, rows.length); r++) {
    const map: Record<string, number> = {};
    (rows[r] || []).forEach((v, c) => {
      const t = text(v);
      if (!t) return;
      const hit = COLS[kind].find((d) => map[d.k] === undefined && d.re.test(t));
      if (hit) map[hit.k] = c;
    });
    // WhatsApp 要手机号码：有 Mobile / HP 栏就优先用它
    if (kind === 'customers') { const mob = (rows[r] || []).findIndex((v) => /mobile|h\/?p|手机/i.test(text(v))); if (mob >= 0) map.phone = mob; }
    const score = COLS[kind].filter((d) => d.need && map[d.k] !== undefined).length * 10 + Object.keys(map).length;
    if (score > best.score) best = { row: r, score, map };
  }
  return best.score >= 10 ? best : { row: 0, score: 0, map: {} as Record<string, number> };
}

export const safeId = (s: string) => s.trim().replace(/[\/\s]+/g, '-');
/** 机械的文件编号就是机号本身（系统各处用 machines/{机号}），只把不能用的「/」换掉，和 AutoCount 同步一样 */
export const machineId = (code: string) => code.trim().replace(/\//g, '_');
export const isInactive = (v: unknown) => /^(f|false|n|no|0|inactive|否|无效)$/i.test(text(v));

export interface Parsed { code: string; name: string; group: string; type: string; serial: string; supplier: string; phone: string; active: boolean }
export function parseRows(rows: unknown[][], head: number, map: Record<string, number>): Parsed[] {
  const get = (row: unknown[], k: string) => (map[k] === undefined ? '' : text(row[map[k]]));
  const seen = new Map<string, Parsed>();
  for (let r = head + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const code = get(row, 'code').toUpperCase();
    const name = get(row, 'name');
    if (!code || !name) continue;
    seen.set(code, { code, name, group: get(row, 'group').toUpperCase(), type: get(row, 'type'), serial: get(row, 'serial'), supplier: get(row, 'supplier'), phone: get(row, 'phone'), active: !isInactive(get(row, 'active')) });
  }
  return [...seen.values()];
}

/** 物料组名称像是机械 / 出租的，就预先勾选 */
export const looksLikeMachine = (g: string) => /machine|machinery|rent|rental|equip|机械|租|mesin|sewa|jentera/i.test(g);
