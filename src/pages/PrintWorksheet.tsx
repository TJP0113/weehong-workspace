import { Fragment, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useApp } from '../lib/app';
import { useCollection, useDoc } from '../lib/store';
import { locationLabel, wsTypesLabel, type Part, type Worksheet, type WsEntry, type WsPart } from '../lib/types';
import { fmtDate, today } from '../lib/utils';
// 只有打印页用到的方正字体（号码和大标题），打包在这一页里，不拖慢系统其他页面
import '@fontsource/chakra-petch/latin-700.css';

export default function PrintWorksheet() {
  const { id } = useParams();
  const { general, fields } = useApp();
  const ws = useDoc<Worksheet>(`worksheets/${id}`);
  const parts = useCollection<WsPart>(`worksheets/${id}/parts`);
  const entries = useCollection<WsEntry>(`worksheets/${id}/entries`, { orderBy: ['at', 'asc'] });
  // only the catalogue entries of the parts on this worksheet (for grouping by category)
  const codes = [...new Set((parts || []).map((p) => p.code).filter(Boolean))].sort();
  const cat1 = useCollection<Part>(parts ? (codes.length ? 'parts' : null) : null, { where: [['code', 'in', codes.slice(0, 30)]] });
  const cat2 = useCollection<Part>(codes.length > 30 ? 'parts' : null, { where: [['code', 'in', codes.slice(30, 60)]] });
  const catalog = parts && cat1 && cat2 ? [...cat1, ...cat2] : null;
  const ready = ws && parts && entries && catalog;
  useEffect(() => {
    document.documentElement.dataset.theme = 'light';
    void document.fonts.load("700 20pt 'Chakra Petch'");
  }, []);
  useEffect(() => {
    if (!ready) return;
    let gone = false;
    // 等字体到了才打印，免得号码用了后备字体
    const t = setTimeout(() => { Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]).then(() => { if (!gone) window.print(); }); }, 400);
    return () => { gone = true; clearTimeout(t); };
  }, [ready]);
  if (!ready) return <p style={{ padding: 40 }}>载入中…</p>;
  const groups = new Map<string, WsPart[]>();
  parts.forEach((p) => { const cat = catalog.find((x) => x.code === p.code)?.category || '其他'; groups.set(cat, [...(groups.get(cat) || []), p]); });
  const enabled = fields.filter((f) => f.enabled);
  const dateField = enabled.find((f) => f.role === 'date');
  const info = enabled.filter((f) => f !== dateField);
  const val = (fid: string, unit?: string) => { const v = ws.fields[fid] || ''; return v && unit ? `${v} ${unit}` : v || '—'; };
  const mark = (e: WsEntry) => (e.need === 'yes' ? '✓' : e.need === 'no' ? '✗' : '');

  return (
    <div className="print-page jsp">
      <div className="noprint jsp-bar"><button className="btn" type="button" onClick={() => window.print()}>打印 / 存成 PDF</button></div>

      <header className="jsp-head">
        <div className="jsp-brand">
          <img src="/logo-color.png" alt="WEE HONG" />
          <div>
            <div className="jsp-co">{general.companyName}</div>
            {(general.companyAddress || general.companyPhone) && <div className="jsp-mute">{[general.companyAddress, general.companyPhone].filter(Boolean).join('　')}</div>}
          </div>
        </div>
        <div className="jsp-no">{ws.no}</div>
      </header>

      <div className="jsp-meta">
        <div>
          {dateField && <div>{dateField.label}　<b>{val(dateField.id)}</b></div>}
          <div>开单日期　<b>{fmtDate(ws.createdAt)}</b></div>
        </div>
        <div className="jsp-right">
          <div><b>{wsTypesLabel(ws)}</b></div>
          <div>{locationLabel(ws.location)}</div>
        </div>
      </div>

      <section className="jsp-title">
        <div>
          <h1>Job Sheet</h1>
          <div className="jsp-mute">维修工作表</div>
        </div>
        <dl className="jsp-info">
          {info.map((f) => <Fragment key={f.id}><dt>{f.label}</dt><dd>{val(f.id, f.unit)}</dd></Fragment>)}
        </dl>
      </section>

      <section className="jsp-sec">
        <table className="jsp-tbl">
          <thead><tr><th>维修事项 Work Done</th><th className="c" style={{ width: 92 }}>需要维修</th></tr></thead>
          <tbody>
            {entries.length ? entries.map((e) => (
              <tr key={e.id} className={e.need === 'no' ? 'no' : ''}>
                <td><div className="jsp-item"><span className="jsp-box">{mark(e)}</span><span className="t">{e.text}</span></div></td>
                <td className="c">{e.need === 'yes' ? '需要' : e.need === 'no' ? '不需要' : ''}</td>
              </tr>
            )) : <tr><td colSpan={2}><div className="jsp-item"><span className="jsp-box" /><span className="t">&nbsp;</span></div></td></tr>}
          </tbody>
        </table>
      </section>

      <section className="jsp-sec">
        <table className="jsp-tbl">
          <thead><tr><th>零件 Parts</th><th className="c" style={{ width: 56 }}>Qty</th><th style={{ width: 150 }}>Remarks</th><th className="c" style={{ width: 56 }}>领料</th></tr></thead>
          <tbody>
            {[...groups.entries()].map(([g, list]) => (
              <Fragment key={g}>
                <tr className="cat"><td colSpan={4}>{g}</td></tr>
                {list.map((p) => (
                  <tr key={p.id}>
                    <td>{p.name}{p.position ? <span className="jsp-mute">　{p.position}</span> : null}</td>
                    <td className="c num">{p.qty}</td>
                    <td>{[p.state === 'waiting' ? '待料' : '', p.note].filter(Boolean).join(' · ')}</td>
                    <td className="c"><span className="jsp-box">{p.state === 'issued' ? '✓' : ''}</span></td>
                  </tr>
                ))}
              </Fragment>
            ))}
            {parts.length === 0 && <tr><td colSpan={4} className="jsp-mute">没有零件</td></tr>}
          </tbody>
        </table>
      </section>

      {(ws.remark || ws.location === 'onsite') && (
        <dl className="jsp-notes">
          {ws.remark && <><dt>备注 Remark</dt><dd>{ws.remark}</dd></>}
          {ws.location === 'onsite' && <><dt>出场地点 On-site</dt><dd>{ws.site || '—'}</dd></>}
        </dl>
      )}

      <footer className="jsp-foot">
        <div className="jsp-block">{general.companyName}</div>
        <div className="jsp-signs">
          {[['维修员 Mechanic', ws.assigneeName || ''], ['文员 Clerk', ''], ['检查 Checked by', '']].map(([k, v]) => (
            <div key={k}><span className="line">{v}</span><span>{k}</span></div>
          ))}
        </div>
      </footer>
      <div className="jsp-end"><span>由维修工作表系统产生　{today()}</span><span>{ws.no}</span></div>
    </div>
  );
}
