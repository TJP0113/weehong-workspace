/* 验车收费单：开单后把收费资料打印 / 存成 PDF 的简单单据（不放公司名）。
   用隐藏的 iframe 打印，不会被浏览器挡下弹出视窗；文字跟着现在的语言。 */
import { tr as t } from './autoTranslate';
import type { Inspection } from './types';
import { fmtDate } from './utils';

const ITEMS: [string, string][] = [['inspectionFee', '验车费'], ['insurance', '保险'], ['receipt2', '第二张收据'], ['roadtax', '路税'], ['serviceCharge', '服务费'], ['driver', '司机'], ['other', '其他费用']];
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const rm = (n: number) => `RM ${n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function lines(i: Inspection) {
  const b = i.billing!;
  const lastTest = i.history?.length ? i.history[i.history.length - 1].date : i.date;
  const info = ([['车牌', i.plate], ['顾客公司', i.customer], ['车型', i.model], ['验车日期', lastTest ? fmtDate(lastTest) : ''],
    ['开单号码', i.invoiceNo], ['收费日期', fmtDate((i.invoicedAt || b.at).slice(0, 10))]] as [string, string | undefined][]).filter(([, v]) => v) as [string, string][];
  const items = ITEMS.map(([k, l]) => [k, l, (b as any)[k]] as const).filter(([, , n]) => typeof n === 'number')
    .map(([k, l, n]) => [t(l) + (k === 'other' && b.otherNote ? ` (${b.otherNote})` : ''), rm(n)] as [string, string]);
  return { info: info.map(([k, v]) => [t(k), v] as [string, string]), items, total: rm(b.total || 0), by: b.by };
}

/** 分享用的文字版（WhatsApp 讯息） */
export function billSlipText(i: Inspection) {
  const L = lines(i);
  return [`*${t('收费单')}*`, ...L.info.map(([k, v]) => `${k}: ${v}`), '', ...L.items.map(([k, v]) => `${k}  ${v}`), `*${t('合计')}  ${L.total}*`].join('\n');
}

/** 分享用的图片版：手机直接传给顾客，打开就看到 */
export async function billSlipPng(i: Inspection): Promise<File | null> {
  const L = lines(i);
  const W = 1080, P = 72, S = 2;
  const font = (w: number, px: number) => `${w} ${px}px -apple-system, "Segoe UI", Roboto, "Noto Sans SC", "PingFang SC", sans-serif`;
  const H = P + 70 + Math.ceil(L.info.length / 2) * 96 + 70 + L.items.length * 76 + 110 + 80 + P;
  const c = document.createElement('canvas'); c.width = W * S; c.height = H * S;
  const g = c.getContext('2d'); if (!g) return null;
  g.scale(S, S); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.textBaseline = 'alphabetic';
  let y = P + 40;
  g.fillStyle = '#111'; g.font = font(700, 44); g.fillText(t('收费单'), P, y); y += 60;
  const colW = (W - P * 2 - 40) / 2;
  L.info.forEach(([k, v], n) => {
    const x = P + (n % 2) * (colW + 40), yy = y + Math.floor(n / 2) * 96;
    g.fillStyle = '#666'; g.font = font(400, 24); g.fillText(k, x, yy + 28);
    g.fillStyle = '#111'; g.font = font(600, 32); g.fillText(v, x, yy + 70, colW);
  });
  y += Math.ceil(L.info.length / 2) * 96 + 30;
  g.fillStyle = '#666'; g.font = font(400, 24); g.fillText(t('项目'), P, y); g.textAlign = 'right'; g.fillText(t('金额'), W - P, y); g.textAlign = 'left';
  y += 16; g.fillStyle = '#111'; g.fillRect(P, y, W - P * 2, 2); y += 24;
  L.items.forEach(([k, v]) => {
    g.fillStyle = '#111'; g.font = font(400, 32); g.fillText(k, P, y + 30, W - P * 2 - 260);
    g.textAlign = 'right'; g.fillText(v, W - P, y + 30); g.textAlign = 'left';
    y += 76; g.fillStyle = '#ddd'; g.fillRect(P, y - 22, W - P * 2, 1);
  });
  g.fillStyle = '#111'; g.fillRect(P, y - 22, W - P * 2, 4);
  g.font = font(700, 38); g.fillText(t('合计'), P, y + 44); g.textAlign = 'right'; g.fillText(L.total, W - P, y + 44); g.textAlign = 'left';
  y += 130; g.fillStyle = '#666'; g.font = font(400, 24); g.fillText(`${t('经手人')}: ${L.by}`, P, y);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  return blob ? new File([blob], `${t('收费单')}-${(i.plate || '').replace(/\s+/g, '')}.png`, { type: 'image/png' }) : null;
}

export function billSlipHtml(i: Inspection) {
  const b = i.billing!;
  const lastTest = i.history?.length ? i.history[i.history.length - 1].date : i.date;
  const rows = ITEMS.map(([k, l]) => [k, l, (b as any)[k]] as const).filter(([, , n]) => typeof n === 'number')
    .map(([k, l, n]) => `<tr><td>${esc(t(l))}${k === 'other' && b.otherNote ? ` <span class="note">(${esc(b.otherNote)})</span>` : ''}</td><td class="amt">${rm(n)}</td></tr>`).join('');
  const info = [
    ['车牌', i.plate], ['顾客公司', i.customer], ['车型', i.model], ['验车日期', lastTest ? fmtDate(lastTest) : ''],
    ['开单号码', i.invoiceNo], ['收费日期', fmtDate((i.invoicedAt || b.at).slice(0, 10))],
  ].filter(([, v]) => v).map(([k, v]) => `<div><dt>${esc(t(k!))}</dt><dd>${esc(v)}</dd></div>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(t('收费单'))} ${esc(i.plate)}</title><style>
    @page { size: A5; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font: 13px/1.5 -apple-system, "Segoe UI", Roboto, "Noto Sans SC", "PingFang SC", sans-serif; color: #111; margin: 0; }
    h1 { font-size: 20px; margin: 0 0 14px; letter-spacing: 0.02em; }
    dl { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 20px; margin: 0 0 18px; }
    dt { font-size: 11px; color: #666; } dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
    table { width: 100%; border-collapse: collapse; }
    th { text-align: left; font-size: 11px; color: #666; font-weight: 500; border-bottom: 1px solid #111; padding: 6px 0; }
    td { padding: 8px 0; border-bottom: 1px solid #ddd; vertical-align: top; }
    .amt { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .note { color: #666; }
    tfoot td { border-bottom: 0; border-top: 2px solid #111; font-weight: 700; font-size: 15px; padding-top: 10px; }
    .by { margin-top: 28px; font-size: 11px; color: #666; }
  </style></head><body>
    <h1>${esc(t('收费单'))}</h1>
    <dl>${info}</dl>
    <table><thead><tr><th>${esc(t('项目'))}</th><th class="amt">${esc(t('金额'))}</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="2">—</td></tr>`}</tbody>
      <tfoot><tr><td>${esc(t('合计'))}</td><td class="amt">${rm(b.total || 0)}</td></tr></tfoot></table>
    <p class="by">${esc(t('经手人'))}: ${esc(b.by)}</p>
  </body></html>`;
}

export function printBillSlip(i: Inspection) {
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(f);
  const doc = f.contentWindow!.document;
  doc.open(); doc.write(billSlipHtml(i)); doc.close();
  const go = () => { f.contentWindow!.focus(); f.contentWindow!.print(); setTimeout(() => f.remove(), 60_000); };
  setTimeout(go, 250);
}
