/* 验车收费单：开单后把收费资料打印 / 存成 PDF 的简单单据（不放公司名）。
   用隐藏的 iframe 打印，不会被浏览器挡下弹出视窗；文字跟着现在的语言。 */
import { tr as t } from './autoTranslate';
import type { Inspection } from './types';
import { fmtDate } from './utils';

const ITEMS: [string, string][] = [['inspectionFee', '验车费'], ['receipt2', '第二张收据'], ['roadtax', '路税'], ['serviceCharge', '服务费'], ['driver', '司机'], ['other', '其他费用']];
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const rm = (n: number) => `RM ${n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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
