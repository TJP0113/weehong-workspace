/* 列表导出：Excel（.xlsx）或 PDF：电脑开打印画面，选「存成 PDF」；
   手机直接做成 PDF 文件再保存 / 分享（iPhone 主画面的 App 按打印没有反应）。
   导出的就是画面上目前的名单（分页 + 搜索之后），表头跟着介面语言。 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { useUi } from './ui';
import { downloadXlsx } from '../lib/xlsxWrite';
import { tr } from '../lib/autoTranslate';
import { fmtDate, fmtTime, today } from '../lib/utils';
import { useApp } from '../lib/app';
import { friendlyError } from '../lib/friendlyError';
import { shareFile } from '../lib/share';

/** 手机和平板 */
const isTouch = () => window.matchMedia('(pointer: coarse)').matches;

export interface ExportCol<T> { l: string; v: (row: T) => string | number | undefined | null; wide?: boolean }

/** hint / empty：导出的不是画面上全部时，说明导出哪些、没有资料时怎么说 */
export function ExportList<T>({ title, file, cols, rows, hint, empty = '名单是空的，没有可以导出的' }: { title: string; file: string; cols: ExportCol<T>[]; rows: T[]; hint?: string; empty?: string }) {
  const { toast, confirm } = useUi();
  const { general } = useApp();
  const [printing, setPrinting] = useState(false);
  const [making, setMaking] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  const close = () => menu.current?.removeAttribute('open');
  const name = `${file}-${today()}`;

  const excel = async () => {
    close();
    if (!rows.length) { toast(empty, undefined, 'info'); return; }
    try {
      await downloadXlsx(name, tr(title), cols.map((c) => tr(c.l)), rows.map((r) => cols.map((c) => c.v(r) ?? '')));
      toast(`已导出 ${rows.length} 笔`);
    } catch (e) { toast(friendlyError(e, '没有导出成功，请再试一次'), undefined, 'error'); }
  };
  const pdf = () => { close(); if (!rows.length) { toast(empty, undefined, 'info'); return; } if (isTouch()) phonePdf(); else setPrinting(true); };
  const phonePdf = async () => {
    if (making) return;
    setMaking(true); toast('正在做 PDF…', undefined, 'info');
    try {
      const { listPdf } = await import('../lib/pdfList');
      const f = await listPdf({
        file: name, company: general.companyName || 'WEE HONG', title: tr(title), meta: `${fmtDate(today())} ${new Date().toTimeString().slice(0, 5)} · ${tr(`共 ${rows.length} 笔`)}`,
        head: cols.map((c) => tr(c.l)), wide: cols.map((c) => !!c.wide), rows: rows.map((r) => cols.map((c) => tr(String(c.v(r) ?? '')))),
      });
      let res = await shareFile(f);
      if (res === 'again') {
        if (!(await confirm({ title: 'PDF 做好了', body: '可以存到手机，或直接传给别人。', ok: '保存 / 分享' }))) return;
        res = await shareFile(f);
      }
      if (res === 'saved') toast(`已导出 ${rows.length} 笔`);
      else if (res === 'again') toast('没有导出成功，请再试一次', undefined, 'error');
    } catch (e) { toast(friendlyError(e, '没有导出成功，请再试一次'), undefined, 'error'); } finally { setMaking(false); }
  };

  useEffect(() => {
    if (!printing) return;
    // A4 横向只在导出名单时加上；写在 styles.css 会盖掉 Job Sheet 的 A4 直向，让一张工作表印成两页
    const page = document.createElement('style');
    page.textContent = '@page { size: A4 landscape; margin: 12mm; }';
    document.head.appendChild(page);
    document.body.classList.add('printing-list');
    const done = () => { document.body.classList.remove('printing-list'); page.remove(); setPrinting(false); };
    window.addEventListener('afterprint', done, { once: true });
    // 等打印内容画好再开打印画面
    const t = setTimeout(() => window.print(), 250);
    return () => { clearTimeout(t); window.removeEventListener('afterprint', done); document.body.classList.remove('printing-list'); page.remove(); };
  }, [printing]);

  return (
    <>
      <details className="exportmenu" ref={menu}>
        <summary className="dbtn" aria-label="导出名单"><Icon name="download" />导出</summary>
        <div className="menu" role="menu">
          <button className="btn ghost sm" type="button" role="menuitem" onClick={excel}><Icon name="sheet" />Excel（.xlsx）</button>
          <button className="btn ghost sm" type="button" role="menuitem" onClick={pdf} disabled={making}><Icon name={isTouch() ? 'share' : 'print'} />{isTouch() ? 'PDF（保存 / 分享）' : 'PDF（打印 / 存成 PDF）'}</button>
          <span className="small muted">{hint || <>导出画面上目前的 {rows.length} 笔</>}</span>
        </div>
      </details>
      {printing && createPortal(
        <div className="printlist">
          <header>
            <div><b>{general.companyName || 'WEE HONG'}</b><h1>{title}</h1></div>
            <span>{fmtTime(new Date().toISOString())} · 共 {rows.length} 笔</span>
          </header>
          <table>
            <thead><tr><th>#</th>{cols.map((c) => <th key={c.l}>{c.l}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}><td>{i + 1}</td>{cols.map((c) => <td key={c.l} className={c.wide ? 'wide' : ''}>{c.v(r) ?? ''}</td>)}</tr>)}</tbody>
          </table>
        </div>, document.body)}
    </>
  );
}
