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

  const plist = [...groups.entries()];
  const PartsHead = () => <div className="jsp-ph"><span>零件 Parts</span><span className="c">Qty</span><span>Remarks</span></div>;

  return (
    <div className="print-page jsp">
      <div className="noprint jsp-bar"><button className="btn" type="button" onClick={() => window.print()}>打印 / 存成 PDF</button></div>

      <header className="jsp-head">
        <div className="jsp-brand">
          <img src="/logo-color.png" alt="" />
          <span className="jsp-tag">{general.companyName}</span>
        </div>
        <div className="jsp-mute jsp-right">{[general.companyAddress, general.companyPhone].filter(Boolean).join('　') || 'Job Sheet 维修工作表'}</div>
      </header>

      <section className="jsp-meta">
        <dl className="jsp-kv">
          {dateField && <><dt>{dateField.label}</dt><dd>{val(dateField.id)}</dd></>}
          <dt>开单日期</dt><dd>{fmtDate(ws.createdAt)}</dd>
          <dt>类型</dt><dd>{wsTypesLabel(ws)}</dd>
          <dt>维修地点</dt><dd>{locationLabel(ws.location)}{ws.location === 'onsite' && ws.site ? ` · ${ws.site}` : ''}</dd>
        </dl>
        <dl className="jsp-kv">
          {info.map((f) => <Fragment key={f.id}><dt>{f.label}</dt><dd>{val(f.id, f.unit)}</dd></Fragment>)}
        </dl>
      </section>

      <section className="jsp-sec">
        <div className="jsp-wh"><span>维修事项 Work Done</span><span>需要维修</span></div>
        {entries.length ? entries.map((e) => (
          <div key={e.id} className={`jsp-wr ${e.need === 'no' ? 'no' : ''}`}>
            <span className="jsp-box">{mark(e)}</span>
            <span className="t">{e.text}</span>
            <span className="n">{e.need === 'yes' ? '需要' : e.need === 'no' ? '不需要' : ''}</span>
          </div>
        )) : <div className="jsp-wr"><span className="jsp-box" /><span className="t">&nbsp;</span><span /></div>}
      </section>

      <section className="jsp-sec jsp-parts">
        <div className="jsp-pgrid jsp-phead"><PartsHead /><PartsHead /></div>
        {plist.map(([g, list]) => (
          <Fragment key={g}>
            <div className="jsp-cat">{g}</div>
            <div className="jsp-pgrid">
              {list.map((p) => (
                <div key={p.id} className="jsp-pr">
                  <span className="nm">{p.name}{p.position ? <span className="jsp-mute">　{p.position}</span> : null}</span>
                  <span className="c num">{p.qty}</span>
                  <span className="rm">{[p.state === 'waiting' ? '待料' : '', p.note].filter(Boolean).join(' · ')}</span>
                </div>
              ))}
            </div>
          </Fragment>
        ))}
        {parts.length === 0 && <div className="jsp-pr jsp-mute">没有零件</div>}
      </section>

      {ws.remark && <dl className="jsp-notes"><dt>备注 Remark</dt><dd>{ws.remark}</dd></dl>}

      <footer className="jsp-foot">
        <div className="jsp-signs">
          {[['维修员 Mechanic', ws.assigneeName || ''], ['文员 Clerk', ''], ['检查 Checked by', '']].map(([k, v]) => (
            <div key={k}><span className="line">{v}</span><span>{k}</span></div>
          ))}
        </div>
        <div className="jsp-end"><span>由维修工作表系统产生　{today()}</span></div>
        <div className="jsp-big"><span>Job Sheet</span><span className="num">{ws.no}</span></div>
      </footer>
    </div>
  );
}
