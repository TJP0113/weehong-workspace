import { Fragment, useEffect, useRef, useState } from 'react';

// A4 去掉上下 14mm 边距后，每页可用高度
const PAGE_MM = 269;
const PX_PER_MM = 96 / 25.4;

/** 按 A4 量出内容要几页，把整张撑到最后一页的底部，签名和备注栏就会贴在最后一页最下面 */
function fitPages(el: HTMLElement) {
  el.classList.add('measuring');
  const box = el.querySelector<HTMLElement>('.jsp-box-all');
  const end = el.querySelector<HTMLElement>('.jsp-end');
  const h = (box?.offsetHeight || 0) + (end?.offsetHeight || 0) + 6;
  el.classList.remove('measuring');
  const page = PAGE_MM * PX_PER_MM;
  let pages = Math.max(1, Math.ceil(h / page));
  // 行不会被切开，换页处会空出一点；留余量免得签名栏被挤到新的一页
  if (pages > 1 && h + 40 * (pages - 1) > pages * page) pages += 1;
  el.style.setProperty('--jsp-h', `${pages * PAGE_MM - 3}mm`);
}
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { loadDict, tr } from '../lib/autoTranslate';
import { useApp } from '../lib/app';
import { useCollection, useDoc } from '../lib/store';
import { locationLabel, needsSite, wsTypeLabel, wsTypesOf, type Part, type Worksheet, type WsEntry, type WsLog, type WsPart, type Staff } from '../lib/types';
import { fmtDate, today } from '../lib/utils';

/** 打印的工作表固定中英并列，不跟着画面语言：车牌 → 车牌 No. plate；没有英文的照原文 */
const bi = (s: string) => { const e = tr(s, 'en'); return e && e !== s ? `${s} ${e}` : s; };

export default function PrintWorksheet() {
  const { id } = useParams();
  const nav = useNavigate();
  // 从工作表点进来就退回去；直接打开这个网址（没有上一页）就回到那张工作表
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const back = () => { if ((window.history.state as { idx?: number } | null)?.idx) nav(-1); else nav(`/worksheets/${id}`, { replace: true }); };
  const { general, fields } = useApp();
  const ws = useDoc<Worksheet>(`worksheets/${id}`);
  const parts = useCollection<WsPart>(`worksheets/${id}/parts`);
  const entries = useCollection<WsEntry>(`worksheets/${id}/entries`, { orderBy: ['at', 'asc'] });
  // 维修员签名栏：写最后一个动过这张工作表的维修员（改状态、写 / 改维修事项、打勾打叉），没有就用派工的人
  const logs = useCollection<WsLog>(`worksheets/${id}/logs`);
  const mechanics = useCollection<Staff>('users', { where: [['role', '==', 'mechanic']] });
  const lastMech = (() => {
    const ids = new Set((mechanics || []).map((m) => m.id));
    const names = new Set((mechanics || []).map((m) => m.name));
    const hits: [string, string][] = [];
    (logs || []).forEach((l) => { if (ids.has(l.by)) hits.push([l.at, l.byName]); });
    (entries || []).forEach((e) => {
      if (e.role === 'mechanic') hits.push([e.editedAt || e.at, e.byName]);
      if (e.needBy && e.needAt && names.has(e.needBy)) hits.push([e.needAt, e.needBy]);
    });
    return hits.sort((a, b) => (a[0] < b[0] ? 1 : -1))[0]?.[1] || '';
  })();
  // only the catalogue entries of the parts on this worksheet (for grouping by category)
  const codes = [...new Set((parts || []).map((p) => p.code).filter(Boolean))].sort();
  const cat1 = useCollection<Part>(parts ? (codes.length ? 'parts' : null) : null, { where: [['code', 'in', codes.slice(0, 30)]] });
  const cat2 = useCollection<Part>(codes.length > 30 ? 'parts' : null, { where: [['code', 'in', codes.slice(30, 60)]] });
  const catalog = parts && cat1 && cat2 ? [...cat1, ...cat2] : null;
  const [dict, setDict] = useState(false);
  useEffect(() => { loadDict().catch(() => undefined).then(() => setDict(true)); }, []);
  const ready = ws && parts && entries && catalog && dict;
  const root = useRef<HTMLDivElement>(null);
  // 手机也看 A4 版面：整张按屏幕宽度缩小（两指可以放大看细节），和打出来的一模一样
  const A4_PX = 210 * PX_PER_MM;
  const calc = () => Math.min(1, (document.documentElement.clientWidth - 16) / A4_PX);
  const [scale, setScale] = useState(calc);
  useEffect(() => { const on = () => setScale(calc()); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // 打印页用白纸样式；离开时换回原来的主题（现在打印页在同一个分页打开，不还原的话回到系统会变成浅色）
    const prev = document.documentElement.dataset.theme;
    document.documentElement.dataset.theme = 'light';
    const fit = () => { if (root.current) fitPages(root.current); };
    // 只有打印预览可以两指放大（A4 缩到手机宽度后字很小）；离开就还原，其他页面照旧不能放大
    const vp = document.querySelector<HTMLMetaElement>('meta[name=viewport]');
    const vpWas = vp?.content || '';
    if (vp) vp.content = 'width=device-width, initial-scale=1, maximum-scale=5, viewport-fit=cover';
    window.addEventListener('beforeprint', fit);
    return () => {
      window.removeEventListener('beforeprint', fit);
      if (vp) vp.content = vpWas;
      if (prev) document.documentElement.dataset.theme = prev; else delete document.documentElement.dataset.theme;
    };
  }, []);
  // 打开时先预览，不直接跳出打印机；员工看过再按「打印 / 存成 PDF」
  useEffect(() => {
    if (!ready) return;
    let gone = false;
    const t = setTimeout(() => { Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]).then(() => { if (!gone && root.current) fitPages(root.current); }); }, 300);
    return () => { gone = true; clearTimeout(t); };
  }, [ready]);
  if (ws === null) return (
    <section className="card pagenote" style={{ margin: '40px auto' }} aria-labelledby="np-h">
      <h1 id="np-h">找不到这张工作表</h1>
      <p className="muted">可能已经被删除，或网址打错了。</p>
      <div className="pagenote-acts"><Link className="btn" to="/worksheets" replace>回到工作表</Link></div>
    </section>
  );
  if (!ready) return <p style={{ padding: 40 }}>载入中…</p>;
  const groups = new Map<string, WsPart[]>();
  parts.forEach((p) => { const cat = p.category || catalog.find((x) => x.code === p.code)?.category || '其他'; groups.set(cat, [...(groups.get(cat) || []), p]); });
  const enabled = fields.filter((f) => f.enabled);
  const dateField = enabled.find((f) => f.role === 'date');
  const custField = enabled.find((f) => f.role === 'customer');
  const info = enabled.filter((f) => f !== dateField && f !== custField);
  const val = (fid: string, unit?: string) => { const f = fields.find((x) => x.id === fid); const raw = ws.fields[fid] || ''; const v = f?.type === 'date' && raw ? fmtDate(raw) : raw; return v && unit ? `${v} ${unit}` : v || '—'; };
  const mark = (e: WsEntry) => (e.need === 'yes' ? '✓' : e.need === 'no' ? '✗' : '');

  const plist = [...groups.entries()];
  const PartsHead = () => <div className="jsp-ph"><span>零件 PARTS</span><span className="c">数量 QTY</span><span>单位 UOM</span><span>备注 REMARKS</span></div>;
  const KV = ({ k, v }: { k: string; v: string }) => <div className="jsp-kv"><span>{k}</span><b>{v}</b></div>;

  return (
    <div className={`jsp-view ${scale < 1 ? 'scaled' : ''}`} style={{ ['--pz' as string]: scale }}>
    <div className="noprint jsp-bar"><button className="btn ghost jsp-back" type="button" onClick={back}><Icon name="left" />返回工作表</button><span className="jsp-prev">打印预览 · 确认内容没问题再打印</span><button className="btn" type="button" onClick={() => { if (root.current) fitPages(root.current); window.print(); }}>打印 / 存成 PDF</button></div>
    <div className="print-page jsp notranslate" translate="no" ref={root}>
      {/* 机械蓝图底纹：白纸上 10% 深色线条，打印时每页都有 */}
      <img className="jsp-bg" src="/jobsheet-bg.webp" alt="" aria-hidden="true" />

      <div className="jsp-box-all">
        <header className="jsp-top">
          <div className="jsp-brand"><b>{general.companyName}</b></div>
          <div className="jsp-cell"><span className="jsp-mute">{bi(dateField ? dateField.label : '开单日期')}</span><b>{dateField ? val(dateField.id) : fmtDate(ws.createdAt)}</b></div>
          <div className="jsp-cell"><span className="jsp-mute">No.</span><b className="num">{ws.no}</b></div>
          <div className="jsp-title">JOB SHEET</div>
        </header>

        <div className="jsp-two">
          <section>
            <div className="jsp-band">顾客 CUSTOMER</div>
            <div className="jsp-pad">
              {custField && <KV k={bi(custField.label)} v={val(custField.id)} />}
              <KV k={bi('开单日期')} v={fmtDate(ws.createdAt)} />
              <KV k={bi('类型')} v={wsTypesOf(ws).map((k) => bi(wsTypeLabel(k))).join(' + ')} />
              <KV k={bi('维修地点')} v={`${bi(locationLabel(ws.location))}${needsSite(ws.location) && ws.site ? ` · ${ws.site}` : ''}`} />
            </div>
          </section>
          <section>
            <div className="jsp-band">车辆 VEHICLE</div>
            <div className="jsp-pad">
              {info.map((f) => <KV key={f.id} k={bi(f.label)} v={val(f.id, f.unit ? bi(f.unit) : '')} />)}
            </div>
          </section>
        </div>

        <section>
          <div className="jsp-band jsp-wh"><span>维修事项 WORK DONE</span><span>要修 REPAIR</span></div>
          <div className="jsp-pad0">
            {entries.length ? entries.map((e) => (
              <div key={e.id} className={`jsp-wr ${e.need === 'no' ? 'no' : ''}`}>
                <span className="jsp-chk">{mark(e)}</span>
                <span className="t">{e.text}</span>
                <span className="n notranslate">{e.need === 'yes' ? 'YES' : e.need === 'no' ? 'NO' : ''}</span>
              </div>
            )) : <div className="jsp-wr"><span className="jsp-chk" /><span className="t">&nbsp;</span><span /></div>}
          </div>
        </section>

        <section className="jsp-parts">
          <div className="jsp-band jsp-phead"><PartsHead /></div>
          <div className="jsp-pad0">
            {plist.map(([g, list]) => (
              <Fragment key={g}>
                <div className="jsp-cat">{bi(g)}</div>
                <div>
                  {list.map((p) => (
                    <div key={p.id} className="jsp-pr">
                      <span className="nm">{p.name}{p.position ? <span className="jsp-mute">　{bi(p.position)}</span> : null}</span>
                      <span className="c num">{p.qty}</span>
                      <span className="u notranslate">{bi(p.unit || '').toUpperCase()}</span>
                      <span className="rm">{[p.state === 'waiting' ? bi('待料') : p.state === 'ready' ? bi('待领取') : '', p.note].filter(Boolean).join(' · ')}</span>
                    </div>
                  ))}
                </div>
              </Fragment>
            ))}
            {parts.length === 0 && <div className="jsp-pr jsp-mute">没有零件 No parts</div>}
          </div>
        </section>

        <footer className="jsp-two jsp-foot jsp-73">
          <section>
            <div className="jsp-band">签名 SIGNATURES</div>
            <div className="jsp-pad jsp-signs">
              {[['维修员 Mechanic', lastMech || ws.assigneeName || ''], ['文员 Clerk', ws.remark ? ws.remarkBy || '' : ''], ['检查 Checked by', '']].map(([k, v]) => (
                <div key={k}><span className="line">{v}</span><span>{k}</span></div>
              ))}
            </div>
          </section>
          <section>
            <div className="jsp-band">DO 号码 DO NO.</div>
            <div className="jsp-pad jsp-remark">{ws.remark || ''}</div>
          </section>
        </footer>
      </div>
      <div className="jsp-end"><span>由维修工作表系统产生 Generated by the job sheet system　{fmtDate(today())}</span><span>{ws.no}</span></div>
    </div>
    </div>
  );
}
