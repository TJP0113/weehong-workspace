import { useEffect, useMemo, useState } from 'react';
import { urgentFirst, waitingCheck } from '../lib/actions';
import { Link, useLocation } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { WsSheet } from '../components/WsSheet';
import { useWsSort, WsRows } from '../components/WsRows';
import { useSort } from '../lib/useSort';
import { Dot, Rows } from '../components/Rows';
import { Sheet } from '../components/Sheet';
import { useMyNotifications, useOpenWorksheets } from '../components/Layout';
import { Empty, Loading, Pill, useUi } from '../components/ui';
import { NoMatch, PAGE_SIZE, Pager, useIsPhone } from '../components/glass';
import { useListFilter } from '../lib/useListFilter';
import { useTodos, type Todo } from '../lib/todos';
import { friendlyError } from '../lib/friendlyError';
import { myMonth, qMonthClosed } from '../lib/queries';
import { useBackState } from '../lib/useBackState';
import { useApp } from '../lib/app';
import { enablePush } from '../lib/notify';
import { noteText } from '../lib/notifyTemplates';
import { getPrefs } from '../lib/prefs';
import { store, useCollection, useCount } from '../lib/store';
import { assigneesOf, isAssignedTo, wsTypeLabel, wsTypesOf, type AppNotification, type Inspection, type Machine, type Part, type RentalOrder, type Tone, type Trip, type Worksheet } from '../lib/types';
import { daysBetween, daysSince, fmtMD, fmtTime, fmtWeekday, statusOf, today, inShopDays } from '../lib/utils';

export default function Home() {
  const { staff, role, statuses, general, fields, can } = useApp();
  const { toast } = useUi();
  const open = useOpenWorksheets();
  const { rows: notes, unread } = useMyNotifications();
  const [pushMsg, setPushMsg] = useState('');
  // charts: this week's closed worksheets, and a count per month (counting is ~1 read, not 1 per worksheet)
  const t00 = today();
  const mondayD = (() => { const d = new Date(t00); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toISOString().slice(0, 10); })();
  const closedWs = useCollection<Worksheet>('worksheets', { where: [['status', '==', 'closed'], ['statusSince', '>=', mondayD]] });
  const monthStarts = Array.from({ length: 12 }, (_, i) => { const d = new Date(myMonth() + '-01'); d.setMonth(d.getMonth() - 11 + i); return d.toISOString().slice(0, 7); }); // 最后一个是本月
  const monthCounts = monthStarts.map((m) => useCount('worksheets', qMonthClosed(m))); // eslint-disable-line react-hooks/rules-of-hooks
  const [scope, setScope] = useState<'all' | 'mine' | 'parts'>('all');
  const [tab, setTab] = useBackState<'todo' | 'ws' | 'notes' | null>('home.tab', null);
  const [page, setPage] = useBackState('home.page', 0);
  const phone = useIsPhone();
  const wsSort = useWsSort('home-ws');
  const todoSort = useSort<Todo & { id: string }>('home-todo', [
    { k: 'tag', l: '类别', v: (t) => t.tag },
    { k: 'title', l: '事项', v: (t) => t.title },
    { k: 'urgent', l: '紧急程度', v: (t) => ({ red: 0, amber: 1, blue: 2, green: 3, grey: 4 } as Record<string, number>)[t.tone] ?? 5 },
  ]);
  const noteSort = useSort<AppNotification>('home-notes', [
    { k: 'time', l: '时间', v: (n) => n.createdAt, dir: 'desc' },
    { k: 'title', l: '通知', v: (n) => noteText(n, getPrefs().lang).title },
    { k: 'unread', l: '未读在前', v: (n) => ((n.readBy || []).includes(staff?.id || '') ? 1 : 0) },
  ]);
  const [selId, setSelId] = useState<string | null>(null);
  const [selTodo, setSelTodo] = useState<Todo | null>(null);
  const [selNote, setSelNote] = useState<string | null>(null);

  // 右上角铃铛：切到「通知」并捲到列表。每按一次都是新的一格浏览记录；从别页返回的（已经记住分页）就不要再切
  const loc = useLocation();
  useEffect(() => {
    if (loc.hash !== '#notifications' || (window.history.state?.ui || {})['home.tab'] !== undefined) return;
    setTab('notes');
    const t = setTimeout(() => document.getElementById('worklist')?.scrollIntoView({ behavior: 'smooth' }), 50);
    return () => clearTimeout(t);
  }, [loc.key, loc.hash, setTab]);

  const data = useTodos();

  const markAll = async () => {
    await Promise.all(unread.map((n) => store.update(`notifications/${n.id}`, { readBy: [...(n.readBy || []), staff!.id] })));
    toast('已全部标为已读');
  };
  const hour = new Date().getHours();
  const hello = hour < 12 ? '早安' : hour < 18 ? '午安' : '晚安';
  const t0 = today();
  const ws = open || [];
  const isMine = (w: Worksheet) => isAssignedTo(w, staff!.id) || statusOf(statuses, w.status).owner === role;
  const scoped = ws.filter((w) => (scope === 'mine' ? isMine(w) : scope === 'parts' ? (w.waitingParts || 0) > 0 : true));
  const cnt = (k: string) => scoped.filter((w) => w.status === k).length;
  const short = ws.filter((w) => (w.waitingParts || 0) > 0);

  // closed per weekday this week (Mon..Sat) and per month (last 12)
  const monday = (() => { const d = new Date(t0); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return d.toISOString().slice(0, 10); })();
  const week = Array.from({ length: 6 }, (_, i) => { const d = new Date(monday); d.setDate(d.getDate() + i); const k = d.toISOString().slice(0, 10); return (closedWs || []).filter((w) => w.statusSince?.slice(0, 10) === k).length; });
  const months = monthCounts.map((n) => n || 0);
  // 小柱状图的提示：第 i 根是几月（第 11 根是本月）
  const monthLabel = (i: number) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (11 - i)); return `${d.getMonth() + 1} 月`; };
  const thisMonth = months[11];
  const lastMonth = months[10];
  const peak = Math.max(1, ...week);
  const pk = week.indexOf(Math.max(...week));
  const pts = week.map((n, i) => [i * 64, 100 - (n / peak) * 70] as const);
  const path = pts.map(([x, y], i) => (i === 0 ? `M${x} ${y}` : `C${pts[i - 1][0] + 32} ${pts[i - 1][1]} ${x - 32} ${y} ${x} ${y}`)).join(' ');

  // dark section
  const todos = data?.todos || [];
  const curTab = tab ?? 'ws';
  const people = [...new Set(ws.flatMap((w) => (w.assigneeName || '').split('、')).filter(Boolean))];
  const types = [...new Set(ws.flatMap((w) => wsTypesOf(w)))];
  // 筛选：手机按「筛选」打开面板，电脑用上方的下拉；两边是同一份条件
  const wsF = useListFilter<Worksheet>('home-ws', wsSort, [
    { k: 'status', l: '状态', opts: statuses.filter((x) => x.key !== 'closed').map((x) => ({ v: x.key, l: x.label })), test: (w, v) => w.status === v },
    { k: 'type', l: '类型', opts: types.map((t) => ({ v: t, l: wsTypeLabel(t) })), test: (w, v) => wsTypesOf(w).includes(v as any) },
    { k: 'who', l: '维修员', opts: people.map((p) => ({ v: p, l: p })), test: (w, v) => (w.assigneeName || '').split('、').includes(v) },
  ], () => setPage(0));
  const todoF = useListFilter<Todo & { id: string }>('home-todo', todoSort, []);
  const noteF = useListFilter<AppNotification>('home-notes', noteSort, []);
  const pickF = (k: string) => ({ value: wsF.sel[k]?.length === 1 ? wsF.sel[k][0] : '', onChange: (e: { target: { value: string } }) => wsF.setGroup(k, e.target.value ? [e.target.value] : []) });
  const byAge = [...scoped].sort((a, b) => (a.statusSince > b.statusSince ? 1 : -1));
  const list = wsF.filter(byAge);
  const PER = PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(list.length / PER));
  const pg = Math.min(page, pages - 1);
  const sortedWs = wsSort.apply(urgentFirst(list));
  const shown = sortedWs.slice(pg * PER, pg * PER + PER);
  const todoRows = todos.map((t, i) => ({ ...t, id: `${i}|${t.title}` }));

  return (
    <>
      <section className="hero home-hero homehero nophoto" aria-label="今天">
        <div className="hero-col">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            <span className="datechip">{fmtMD(t0)} · {fmtWeekday(t0)}</span>
            <span className="k">{hello}，{staff!.name} · {data?.summary ?? '载入中'}</span>
          </div>
          <h1 data-i18n-join="">今日<br />工作</h1>
          {(role === 'admin' || role === 'warehouse') && <Link className="btn" style={{ alignSelf: 'flex-start' }} to="/worksheets/new"><Icon name="plus" />新建工作表</Link>}
          {/* 本周还没有结案就不显示这张卡片，免得一大块空白 */}
          {Math.max(...week) > 0 && <section className="card hide-sm" aria-label="本周结案趋势" style={{ maxWidth: 380 }}>
            <h2>本周结案趋势</h2>
            {<svg viewBox="-6 -4 332 114" width="100%" role="img" aria-label={`本周每天结案：${week.map((n, i) => `星期${'一二三四五六'[i]} ${n} 张`).join('，')}`}>
              <defs><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2.4" height="7" fill="rgba(11,26,48,0.4)" /></pattern></defs>
              <path d={`${path} L320 110 L0 110Z`} fill="url(#hatch)" />
              <path d={path} fill="none" stroke="#0B1A30" strokeWidth="2" />
              <line x1={pts[pk][0]} y1={pts[pk][1]} x2={pts[pk][0]} y2="110" stroke="#0B1A30" strokeDasharray="3 3" />
              <rect x={Math.min(Math.max(pts[pk][0] - 24, 0), 272)} y={Math.max(pts[pk][1] - 30, -4)} width="48" height="22" rx="11" fill="#D2F45C" />
              <text x={Math.min(Math.max(pts[pk][0], 24), 296)} y={Math.max(pts[pk][1] - 15, 11)} textAnchor="middle" fontSize="12" fontWeight="700" fill="#0B1A30">{week[pk]} 张</text>
              <circle cx={pts[pk][0]} cy={pts[pk][1]} r="5" fill="#D2F45C" stroke="#0B1A30" strokeWidth="2" />
              {/* 每一天一个比点大的感应区，鼠标移上去显示那天的数量 */}
              {pts.map(([x], i) => <rect key={i} x={x - 26} y="-4" width="52" height="118" fill="transparent"><title>{`星期${'一二三四五六'[i]}：${week[i]} 张`}</title></rect>)}
            </svg>}
            <div className="k" style={{ display: 'flex', justifyContent: 'space-between' }}>{['一', '二', '三', '四', '五', '六'].map((d, i) => <span key={d} style={i === pk ? { color: 'var(--ink)', fontWeight: 700 } : undefined}>{d}</span>)}</div>
          </section>}
        </div>

        <div className="hero-col right">
          <section className="card" aria-label="进行中的工作表">
            <h2>进行中的工作表</h2>
            <div className="bignums">
              <div><b className="num">{cnt('pending')}</b><span>待维修</span></div>
              <div><b className="num">{cnt('repairing')}</b><span>维修中</span></div>
              <div className={cnt('waiting_parts') ? 'amber' : ''}><b className="num">{cnt('waiting_parts')}</b><span>等待零件</span></div>
              <div><b className="num">{scoped.filter((w) => ['repaired', 'clerk', 'review'].includes(w.status)).length}</b><span>文员 / 检查</span></div>
            </div>
            <div className="seg" role="tablist" aria-label="范围">
              {([['all', '全部'], ['mine', '我负责'], ['parts', '有待料']] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={scope === k} className={scope === k ? 'on' : ''} style={{ flex: 1 }} onClick={() => { setScope(k); setPage(0); setTab('ws'); }}>{l}</button>)}
            </div>
          </section>
          <div className="duo hide-sm">
            <section className="card" aria-label="有零件待料">
              <h2>有零件待料</h2>
              <b className="bigone num">{short.length}<small style={{ color: short.length ? 'var(--amber-ink)' : undefined }}> 张</small></b>
              <div className="meter"><i style={{ width: `${ws.length ? (short.length / ws.length) * 100 : 0}%` }} /></div>
              <div className="k" style={{ display: 'flex', justifyContent: 'space-between' }}><span>{short.reduce((a, w) => a + (w.waitingParts || 0), 0)} 项零件</span><span>共 {ws.length} 张</span></div>
            </section>
            <section className="card" aria-label="本月结案">
              <h2>本月结案</h2>
              <b className="bigone num">{thisMonth}{lastMonth > 0 && <small style={{ color: thisMonth >= lastMonth ? 'var(--green-ink)' : 'var(--red-ink)' }}> {thisMonth >= lastMonth ? '+' : ''}{Math.round(((thisMonth - lastMonth) / lastMonth) * 100)}%</small>}</b>
              {Math.max(...months) === 0 ? <span className="k">还没有结案记录</span> : <div className="spark" role="img" aria-label={`过去 12 个月每月结案：${months.map((n, i) => `${monthLabel(i)} ${n} 张`).join('，')}`}>
                {months.map((n, i) => {
                  const top = Math.max(...months);
                  // 只在最高那个月和本月直接标数字，其他月份鼠标移上去看
                  const lab = i === 11 || (n === top && n > 0);
                  return <i key={i} title={`${monthLabel(i)}：${n} 张`} style={{ height: `${Math.max(8, (n / Math.max(1, top)) * 100)}%`, background: i === 11 ? '#0B1A30' : undefined }}>{lab && <b>{n}</b>}</i>;
                })}
              </div>}
            </section>
          </div>
        </div>
      </section>

      <section className="darkzone" id="worklist" aria-label="工作列表">
        <div className="dzbar">
          <div className="dseg" role="tablist">
            <button type="button" role="tab" aria-selected={curTab === 'todo'} className={curTab === 'todo' ? 'on' : ''} onClick={() => setTab('todo')}>要处理 <span className="num">{todos.length}</span></button>
            <button type="button" role="tab" aria-selected={curTab === 'ws'} className={curTab === 'ws' ? 'on' : ''} onClick={() => setTab('ws')}>工作表 <span className="num">{list.length}</span></button>
            <button type="button" role="tab" aria-selected={curTab === 'notes'} className={curTab === 'notes' ? 'on' : ''} onClick={() => setTab('notes')}>通知{unread.length ? <span className="num red">{unread.length}</span> : null}</button>
          </div>
          {phone && (curTab === 'ws' ? wsF.button(open ? byAge : null) : curTab === 'todo' ? todoF.button(data ? todoRows : null) : noteF.button(notes || null))}
          {curTab === 'ws' && !phone && <>
            <label className="fpill"><span className="sr">类型</span><select {...pickF('type')}><option value="">全部类型</option>{types.map((t) => <option key={t} value={t}>{wsTypeLabel(t)}</option>)}</select><Icon name="chev" size={14} /></label>
            <label className="fpill"><span className="sr">维修员</span><select {...pickF('who')}><option value="">维修员：全部</option>{people.map((p) => <option key={p} value={p}>{p}</option>)}</select><Icon name="chev" size={14} /></label>
            <label className="fpill"><span className="sr">状态</span><select {...pickF('status')}><option value="">状态：进行中</option>{statuses.filter((x) => x.key !== 'closed').map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select><Icon name="chev" size={14} /></label>
          </>}
          {!phone && (curTab === 'ws' ? wsSort.pill : curTab === 'todo' ? todoSort.pill : noteSort.pill)}
          {curTab === 'notes' && unread.length > 0 && <button className="fpill" type="button" onClick={markAll}>全部标为已读</button>}
          {curTab === 'ws' && pages > 1 && !phone && (
            <div className="pager">
              <span className="pgno num">{String(pg + 1).padStart(2, '0')}</span><span className="kd num">/ {String(pages).padStart(2, '0')}</span>
              <button className="dbtn" type="button" aria-label="上一页" disabled={pg === 0} onClick={() => setPage(pg - 1)}><Icon name="left" /></button>
              <button className="dbtn" type="button" aria-label="下一页" disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)}><Icon name="right" /></button>
            </div>
          )}
          {phone && (curTab === 'ws' ? wsF.chips : curTab === 'todo' ? todoF.chips : noteF.chips)}
        </div>

        {curTab === 'todo' && (!data ? <Loading /> : todos.length === 0 ? <p className="kd" style={{ margin: 0 }}>都处理完了，新的工作会在这里出现，也会弹窗通知你。</p> : (
          <Rows rows={todoSort.apply(todoRows)} label="要处理" sort={todoSort.sort} onSort={todoSort.choose} onOpen={(t) => (t.wsId && (open || []).some((w) => w.id === t.wsId) ? setSelId(t.wsId) : setSelTodo(t))}
            tone={(t) => (t.tone === 'red' ? 'late' : '')}
            cols={[
              { h: '类别', w: '120px', m: 'side', sk: 'tag', c: (t) => <Pill tone={t.tone}>{t.tag}</Pill> },
              { h: '事项', w: 'minmax(180px, 1.3fr)', m: 'main', cls: 'b', sk: 'title', c: (t) => t.title },
              { h: '说明', w: 'minmax(200px, 2fr)', cls: 'k', c: (t) => t.sub },
              { h: '下一步', w: 'minmax(96px, 0.6fr)', m: 'none', c: (t) => <span className="xmini green">{t.cta}</span> },
            ]} />
        ))}

        {curTab === 'ws' && (!open ? <Loading /> : shown.length === 0 ? <NoMatch filtered={wsF.filtered} text={wsF.filtered ? '没有符合筛选的工作表' : scope === 'mine' ? '没有你负责的工作表' : scope === 'parts' ? '没有待料的工作表' : '没有进行中的工作表'} onClear={wsF.clear}>
            {scope !== 'all' && <button className="dbtn wide" type="button" onClick={() => { setScope('all'); setPage(0); }}>看全部工作表</button>}
          </NoMatch> : (
          <><WsRows rows={shown} sort={wsSort.sort} onSort={(k) => { wsSort.choose(k); setPage(0); }} />{phone && <Pager page={pg} pages={pages} onChange={setPage} bottom />}</>
        ))}

        {curTab === 'notes' && (
          <div className="col" style={{ gap: 14 }}>
            {!notes ? <Loading n={2} /> : notes.length === 0 ? <p className="kd" style={{ margin: 0 }}>没有通知</p> : (
              <Rows rows={noteSort.apply(notes)} label="通知" sort={noteSort.sort} onSort={noteSort.choose} onOpen={(n) => { setSelNote(n.id); if (!(n.readBy || []).includes(staff!.id)) store.update(`notifications/${n.id}`, { readBy: [...(n.readBy || []), staff!.id] }); }}
                tone={(n) => ((n.readBy || []).includes(staff!.id) ? 'dim' : '')}
                cols={[
                  { h: '通知', w: 'minmax(200px, 1.4fr)', m: 'main', sk: 'title', c: (n) => <Dot tone={n.tone || 'grey'}><b style={{ fontWeight: (n.readBy || []).includes(staff!.id) ? 500 : 700 }}>{noteText(n, getPrefs().lang).title}</b></Dot> },
                  { h: '内容', w: 'minmax(200px, 2fr)', cls: 'k', c: (n) => noteText(n, getPrefs().lang).body || '—' },
                  { h: '时间', w: '110px', m: 'side', cls: 'k', sk: 'time', c: (n) => fmtTime(n.createdAt) },
                ]} />
            )}
            <div className="pushbar">
              <span className="col" style={{ gap: 2, minWidth: 0 }}><b>弹窗通知与提示音</b><span className="kd">在这台手机或电脑上接收弹窗通知和提示音</span>{pushMsg && <span className="kd">{pushMsg}</span>}</span>
              <button className="btn ghost sm" type="button" onClick={async () => setPushMsg(await enablePush(staff!.id).catch((e) => friendlyError(e, '没有开启成功，请再试一次')))}><Icon name="bell" />开启弹窗通知</button>
            </div>
          </div>
        )}
      </section>
      {selId && (open || []).some((w) => w.id === selId) && <WsSheet w={(open || []).find((w) => w.id === selId)!} onClose={() => setSelId(null)} />}
      {selTodo && (
        <Sheet label={selTodo.title} title={selTodo.title} chips={<Pill tone={selTodo.tone}>{selTodo.tag}</Pill>} onClose={() => setSelTodo(null)}
          foot={<Link className="btn" to={selTodo.href}>{selTodo.cta}<Icon name="right" /></Link>}>
          <p style={{ margin: 0, lineHeight: 1.6 }}>{selTodo.sub}</p>
        </Sheet>
      )}
      {selNote && (() => { const n0 = (notes || []).find((x) => x.id === selNote); const n = n0 && { ...n0, ...noteText(n0, getPrefs().lang) }; return n && (
        <Sheet label={`通知 ${n.title}`} title={n.title} sub={fmtTime(n.createdAt)} onClose={() => setSelNote(null)}
          foot={n.href ? <Link className="btn" to={n.href}>打开<Icon name="right" /></Link> : undefined}>
          {n.body && <p style={{ margin: 0, lineHeight: 1.6 }}>{n.body}</p>}
        </Sheet>
      ); })()}
    </>
  );
}
