import { useState, useRef } from 'react';
import { inspWords } from '../lib/searchWords';
import { CustomerLink } from '../components/CustomerLink';
import { CustomerInput } from '../components/CustomerInput';
import { customerCodeOf, phoneAfterPick, rememberPhone } from '../lib/customers';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { DateInput } from '../components/DateInput';
import { BackButton } from '../components/BackButton';
import { HeroVehicle } from '../components/TruckArt';
import { vehicleFor } from '../lib/vehicles';
import { ActButton, Empty, Loading, Modal, Pill, useUi } from '../components/ui';
import { useApp } from '../lib/app';
import { expiryLeft, failedBefore, needsRetest, renewOnly, renewText, stageIdx, stageLabel, stageOf, tiText, WA_KINDS } from '../lib/inspection';
import { store, useCollection, useDoc } from '../lib/store';
import type { Inspection, InspFile, Worksheet } from '../lib/types';
import { fmtDate, fmtMD, fmtTime, statusOf } from '../lib/utils';
import { BILL_FIELDS, fmtRM, InspActions, serviceNames } from './Inspections';
import { billSlipPng, billSlipText, printBillSlip } from '../lib/billSlip';
import { shareOut } from '../lib/share';
import { MarkStar, useInspMarks } from '../components/InspMark';

interface S { k: 'done' | 'fail' | 'cur' | ''; title: string; who: string; note?: string; when?: string; ws?: Worksheet; files?: InspFile[]; ti?: boolean }
const READY = ['repaired', 'clerk', 'review', 'closed'];

export default function InspectionDetail() {
  const { id } = useParams();
  const i = useDoc<Inspection>(`inspections/${id}`);
  const wss = useCollection<Worksheet>(i?.plate ? 'worksheets' : null, { where: [['plate', '==', i?.plate || '']] });
  const { can, statuses } = useApp();
  const [edit, setEdit] = useState(false);
  const { on: canMark, marks } = useInspMarks();
  const { toast } = useUi();
  const [sharing, setSharing] = useState(false);
  if (i === undefined || !wss) return <Loading />;
  if (i === null) return <Empty title="找不到这笔验车" action={<Link className="btn ghost sm" to="/inspections">回到验车服务</Link>} />;

  const shareBill = async () => {
    if (!i.billing) return;
    setSharing(true);
    const r = await shareOut({ title: `收费单 ${i.plate}`, text: billSlipText(i), file: await billSlipPng(i).catch(() => null) });
    setSharing(false);
    if (r === 'copied') toast('这台装置不能直接分享，已复制收费单文字，可以贴到 WhatsApp');
    else if (r === 'failed') toast('分享失败，请改用「导出单据」', undefined, 'error');
  };
  const s = stageOf(i);
  const idx = stageIdx(s);
  const hist = i.history || [];
  const linked = wss.filter((w) => (w.source?.kind === 'inspection' && w.source.id === i.id) || w.id === i.worksheetId).sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1));
  // the worksheet for attempt n is the last one made between the previous failed test and this test
  const wsFor = (n: number) => {
    const from = n > 0 ? hist[n - 1].date : '';
    const to = hist[n]?.date || '9999';
    return [...linked].reverse().find((w) => w.createdAt.slice(0, 10) >= from && w.createdAt.slice(0, 10) <= to);
  };
  const lastNote = i.notified?.length ? i.notified[i.notified.length - 1] : null;
  const steps: S[] = [];
  const ro = renewOnly(i); // 只更新保险 / 路税：没有通知、预约、送厂、验车这几步
  if (ro) steps.push({ k: 'done', title: '登记', who: '文员', note: `${fmtDate(i.createdAt.slice(0, 10))} 登记` });
  if (!ro) steps.push({ k: idx > 0 || lastNote ? 'done' : 'cur', title: '到期前通知顾客（WhatsApp）', who: '文员', note: lastNote ? `已通知 ${i.notified!.length} 次 · ${WA_KINDS.find((x) => x.k === lastNote.kind)?.l || ''} · ${lastNote.by}` : i.expiry ? `验车到期日 ${fmtDate(i.expiry)}` : '还没通知', when: lastNote ? fmtTime(lastNote.at) : undefined });
  for (let n = 0; !ro && n <= hist.length; n++) {
    const h = hist[n];
    const current = n === hist.length;
    const re = n > 0 ? '复验' : '验车';
    // 2 / 8: the customer's date, then the booking on the PUSPAKOM website
    const booking = current && s === 'book';
    steps.push({ k: !current || idx > 1 || !!i.wantDate ? 'done' : booking ? 'cur' : '', title: n ? '确认复验日期' : '顾客确认要验车和日期', who: '文员',
      note: current ? (i.wantDate ? `顾客要 ${fmtDate(i.wantDate)}${i.wantNote ? ` · ${i.wantNote}` : ''}` : idx > 1 ? '—' : '等顾客回复') : undefined });
    steps.push({ k: !current || idx > 1 ? 'done' : booking && i.wantDate ? 'cur' : '', title: `PUSPAKOM 预约${re}`, who: current && i.noBooking ? '不用预约' : '文员在 GiCheck 网站预约',
      note: (current ? i.date : h?.date) ? `${re} ${fmtDate(current ? i.date : h!.date)}${current && i.place ? ` · ${i.place}` : ''}` : current && i.noBooking ? '没有指定日期' : '还没预约',
      when: current && i.bookedAt ? fmtTime(i.bookedAt) : undefined });
    const w = wsFor(n);
    const svcDone = !current || idx > 2;
    // 先记录了通过、工作表还没做完：这一步照实显示还在进行
    const wsOpen = h?.result === 'pass' && !!w && !READY.includes(w.status);
    // first round: the customer brings the car in before the test; a retest car is already with us
    if (n === 0) {
      const inShop = !!i.receivedAt || !!w || svcDone;
      steps.push({ k: inShop ? 'done' : s === 'service' ? 'cur' : '', title: '车送到厂', who: '验车前一两天 · 员工按「车已送到厂」', note: i.receivedAt ? `${fmtDate(i.receivedAt)} 到厂，当天开保养工作表` : s === 'service' ? `等顾客把车送来 · ${fmtDate(i.date)} 验车` : '验车前一两天送来维修 / 保养' });
    }
    steps.push({ k: wsOpen ? 'cur' : svcDone ? 'done' : s === 'service' && (n > 0 || !!i.receivedAt || !!w) ? 'cur' : '', title: n ? '再维修' : '维修 / 保养', who: w ? `维修员 · ${w.assigneeName || '未派工'}` : svcDone ? '—' : '货仓管理员开工作表', note: w ? `${w.no} · ${statusOf(statuses, w.status).label}` : svcDone ? '没有开工作表，直接验车' : current && n === 0 && !i.receivedAt ? '车送到厂当天开保养工作表' : '还没开工作表', when: n === 0 && i.receivedAt ? `到场 ${fmtDate(i.receivedAt)}` : undefined, ws: w });
    if (h) steps.push({ k: h.result === 'pass' ? 'done' : 'fail', title: re, who: `文员记录结果${h.by ? ` · ${h.by}` : ''}`, note: h.result === 'pass' ? `通过${h.note ? ` · ${h.note}` : ''}` : h.note ? `不通过：${h.note}` : '不通过', when: fmtDate(h.date), files: h.reports });
    else steps.push({ k: s === 'inspect' ? 'cur' : '', title: re, who: '送去验车 · 文员记录结果', note: i.date ? `预约 ${fmtDate(i.date)}${i.place ? ` · ${i.place}` : ''}${s === 'inspect' ? (i.sentAt ? ` · 已送验 ${fmtTime(i.sentAt)}，等结果` : ' · 待送验') : ''}` : i.noBooking ? '不用预约 · 车到了送去验' : '还没预约日期' });
    if (!h || h.result === 'pass') break;
  }
  const passed = idx >= 4;
  const items = (['insurance', 'roadtax'] as const).filter((k) => i.renew?.[k]).map((k) => `${k === 'insurance' ? '保险' : '路税'}${i.renew![k] === 'done' ? `已更新${i.renew![`${k}Expiry`] ? `（到 ${fmtDate(i.renew![`${k}Expiry`])}）` : ''}` : '待更新'}`);
  steps.push({ k: s === 'renew' ? 'cur' : idx > 4 ? 'done' : '', title: ro ? '更新保险 / 路税' : '更新保险 / 路税（顾客需要的话）', who: '文员', note: passed ? (items.length ? items.join(' · ') : '不需要更新') : i.services?.some((x) => x !== 'inspection') ? '已选要更新，验车通过后处理' : '通过后选要不要更新', ti: true, files: i.ti?.files });
  steps.push({ k: s === 'invoice' ? 'cur' : s === 'done' ? 'done' : '', title: '开单 / 完成', who: '文员', note: i.invoiceNo ? `开单号码 ${i.invoiceNo}${i.nextExpiry ? ` · 下一次到期 ${fmtDate(i.nextExpiry)}（已记进顾客名单）` : ''}` : i.nextExpiry ? `下一次到期 ${fmtDate(i.nextExpiry)}（验车通过时已填写）` : ro ? '更新好就开单' : '开单时填下一次验车到期日', when: i.invoicedAt ? fmtTime(i.invoicedAt) : undefined });

  const ti = tiText(i);
  const red = needsRetest(i);
  const latest = linked.find((w) => w.id === i.worksheetId) || linked[linked.length - 1];
  const left = expiryLeft(i);
  const allReports = hist.flatMap((h) => h.reports || []);

  return (
    <>
      <div className="wshead">
        <BackButton fallback="/inspections" />
        <span className="gchip">验车服务</span>
        <span className="gchip dark"><i style={{ background: `var(--${i.cancelled ? 'muted' : red ? 'red' : s === 'done' ? 'green' : 'blue'})` }} />{stageLabel(i)}</span>
        {(i.attempt || 1) > 1 && <span className="gchip">第 {i.attempt} 次</span>}
        {canMark && <MarkStar i={i} mark={marks.get(i.id)} className="chip" />}
        {marks.get(i.id)?.note && <span className="gchip marktext notranslate">{marks.get(i.id)!.note}</span>}
      </div>
      <section className="hero" aria-label="车辆概要">
        <div className="hero-text">
          <span className="k"><CustomerLink name={i.customer} />{[i.model, i.phone].filter(Boolean).map((x) => ` · ${x}`).join('')}</span>
          <h1 className="plate-big">{i.plate.split(/\s+/).map((x, n) => <span key={n} style={{ display: 'block' }}>{x}</span>)}</h1>
          <div className="chips">
            {i.services && <div className="infochip"><span>登记的服务</span><b>{serviceNames(i)}</b></div>}
            {ro ? <div className="infochip"><span>进度</span><b>{renewText(i)}</b></div> : <>
            <div className="infochip"><span>验车到期日</span><b>{i.expiry ? `${fmtMD(i.expiry)}${left !== null && left >= 0 && idx < 4 ? ` · 还有 ${left} 天` : ''}` : '—'}</b></div>
            <div className="infochip"><span>{failedBefore(i) && idx < 4 ? '复验日期' : '验车日期'}</span><b>{i.date ? fmtMD(i.date) : i.noBooking ? '不用预约' : '未预约'}</b></div>
            {i.place && <div className="infochip"><span>地点</span><b>{i.place}</b></div>}
            <div className="infochip"><span>工作表</span><b>{linked.length ? `${linked.length} 张` : '还没开'}</b></div>
            </>}
          </div>
        </div>
        <HeroVehicle v={vehicleFor({ vehicleType: linked[0]?.vehicleType, model: i.model, plate: i.plate })} />
      </section>
      {/* on phones the next step comes before the long timeline */}
      {s !== 'done' && <section className="card only-mobile" style={{ marginBottom: 16 }}><h2>下一步</h2><div className="col" style={{ gap: 10 }}><InspActions i={i} ws={latest} big /></div></section>}
      <div className="row">
        <section className="card grow">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}><div className="col" style={{ gap: 4 }}><h2>{ro ? '更新进度' : '验车流程进度'}</h2><span className="k">{ro ? '登记 → 更新保险 / 路税 → 开单' : red ? '验车不通过，维修后复验' : '通知顾客 → 预约 → 维修保养 → 验车 → 开单'}</span></div><span className="small muted">{steps.filter((x) => x.k === 'done' || x.k === 'fail').length} / {steps.length} 步完成</span></div>
          <ol className="steps">
            {steps.map((x, n) => (
              <li key={n} className={`step ${x.k}`}>
                <div className="rail"><span className="dot">{x.k === 'done' ? <Icon name="check" size={14} stroke={3} /> : x.k === 'fail' ? <Icon name="x" size={14} stroke={3} /> : n + 1}</span><span className="bar" /></div>
                <div className="body">
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><b style={{ fontSize: '1.05rem', color: x.k ? undefined : 'var(--muted)' }}>{x.title}</b><Pill tone={x.k === 'done' ? 'green' : x.k === 'fail' ? 'red' : x.k === 'cur' ? 'blue' : 'grey'}>{x.k === 'done' ? '已完成' : x.k === 'fail' ? '不通过' : x.k === 'cur' ? '进行中' : '未开始'}</Pill></div>
                  <span className="small" style={{ color: 'var(--ink3)' }}>{x.who}</span>
                  {x.note && <span className="small" style={{ color: x.k === 'fail' ? 'var(--red-ink)' : 'var(--muted)' }}>{x.note}</span>}
                  {x.ti && ti && <div className="tiline" role="status"><b translate="no">TrustInsure</b><Pill tone={ti.tone}>{ti.text}</Pill>{ti.note && <span className="small">{ti.note}</span>}</div>}
                  {x.when && <span className="small muted num">{x.when}</span>}
                  {x.files && x.files.length > 0 && <div className="entryline">{x.files.map((f) => <a key={f.path} className="filechip" href={f.url} target="_blank" rel="noreferrer"><Icon name="ws" size={14} />{f.name}</a>)}</div>}
                  {x.ws && <Link className="small" to={`/worksheets/${x.ws.id}`}>打开工作表 {x.ws.no}</Link>}
                  {x.k === 'cur' && x.ws && READY.includes(x.ws.status) && <span className="small" style={{ color: 'var(--green-ink)' }}>工作表已完成，可以准备验车</span>}
                </div>
              </li>
            ))}
          </ol>
        </section>
        <div className="col aside" style={{ gap: 16 }}>
          {s !== 'done' && <section className="card only-desktop"><h2>下一步</h2><div className="col" style={{ gap: 10 }}><InspActions i={i} ws={latest} big /></div></section>}
          <section className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h2>车辆资料</h2>{can('inspection.edit') && <button className="btn ghost sm" type="button" onClick={() => setEdit(true)}><Icon name="edit" />修改</button>}</div>
            <dl className="kv">
              <div className="full"><dt>顾客公司名</dt><dd><CustomerLink name={i.customer} /></dd></div>
              <div><dt>车牌</dt><dd>{i.plate}</dd></div><div><dt>车型</dt><dd>{i.model || '—'}</dd></div>
              <div><dt>WhatsApp</dt><dd className="num">{i.phone || '—'}</dd></div>
              {!ro && <div><dt>验车到期日</dt><dd className="num">{fmtDate(i.expiry)}</dd></div>}
              {i.nextExpiry && <div><dt>下次到期日</dt><dd className="num">{fmtDate(i.nextExpiry)}</dd></div>}
              {i.invoiceNo && <div><dt>开单号码</dt><dd className="num">{i.invoiceNo}</dd></div>}
            </dl>
          </section>
          {i.billing && (
            <section className="card" aria-labelledby="bill-h">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <h2 id="bill-h">收费资料</h2>
                <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <button className="btn ghost sm" type="button" disabled={sharing} onClick={shareBill}><Icon name="share" size={15} />分享单据</button>
                  <button className="btn ghost sm" type="button" onClick={() => printBillSlip(i)}><Icon name="print" size={15} />导出单据</button>
                </span>
              </div>
              <dl className="kv">
                {BILL_FIELDS.map(([k, l]) => { const n = (i.billing as any)[k]; return typeof n === 'number' ? <div key={k}><dt>{l}{k === 'other' && i.billing!.otherNote ? `（${i.billing!.otherNote}）` : ''}</dt><dd className="num">{fmtRM(n)}</dd></div> : null; })}
                <div className="full"><dt>合计</dt><dd className="num"><b>{fmtRM(i.billing.total)}</b></dd></div>
              </dl>
              <span className="small muted">{i.billing.by} · {fmtDate(i.billing.at.slice(0, 10))}</span>
            </section>
          )}
          {!ro && <section className="card">
            <h2>验车记录</h2>
            {hist.map((h, n) => <div key={n} className="sub col" style={{ gap: 6 }}><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span className="small num">{fmtDate(h.date)} · 第 {n + 1} 次</span><Pill tone={h.result === 'pass' ? 'green' : 'red'}>{h.result === 'pass' ? '通过' : '不通过'}</Pill></div>{h.note && <span className="small muted notranslate">{h.note}</span>}{(h.reports || []).length > 0 && <div className="entryline">{h.reports!.map((f) => <a key={f.path} className="filechip" href={f.url} target="_blank" rel="noreferrer"><Icon name="ws" size={14} />{f.name}</a>)}</div>}</div>)}
            {!hist.length && <p className="muted small">还没有验车记录</p>}
            {allReports.length > 0 && <span className="small muted">{`共 ${allReports.length} 份不通过报告`}</span>}
          </section>}
          <section className="card">
            <h2>WhatsApp 记录</h2>
            {(i.notified || []).slice().reverse().map((x, n) => <div key={n} className="sub small" style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span><span>{WA_KINDS.find((k) => k.k === x.kind)?.l || x.kind}</span> · <span>{x.by}</span></span><span className="muted num">{fmtTime(x.at)}</span></div>)}
            {!i.notified?.length && <p className="muted small">还没有用 WhatsApp 通知过</p>}
          </section>
        </div>
      </div>
      {edit && <EditInfo i={i} onClose={() => setEdit(false)} />}
    </>
  );
}

function EditInfo({ i, onClose }: { i: Inspection; onClose: () => void }) {
  const { toast } = useUi();
  const { staff } = useApp();
  const lastAuto = useRef({ v: '' });
  const [f, setF] = useState({ plate: i.plate, customer: i.customer, model: i.model || '', phone: i.phone || '', expiry: i.expiry || '', place: i.place || '' });
  const set = (k: string, v: string) => setF({ ...f, [k]: v });
  return (
    <Modal title="修改车辆资料" sub={i.plate} onClose={onClose}>
      <div className="grid2">
        <div className="field"><label htmlFor="e-p">车牌</label><input id="e-p" className="input" value={f.plate} onChange={(e) => set('plate', e.target.value)} /></div>
        <div className="field"><label htmlFor="e-c">顾客公司</label><CustomerInput id="e-c" value={f.customer} onChange={(v) => set('customer', v)} onPick={(c) => setF((x) => ({ ...x, customer: c.name, phone: phoneAfterPick(c, x.phone, lastAuto.current) }))} /></div>
        <div className="field"><label htmlFor="e-m">车型</label><input id="e-m" className="input" value={f.model} onChange={(e) => set('model', e.target.value)} /></div>
        <div className="field"><label htmlFor="e-ph">顾客 WhatsApp 电话</label><input id="e-ph" className="input" inputMode="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></div>
        {!renewOnly(i) && <><div className="field"><label htmlFor="e-x">验车到期日</label><DateInput id="e-x" value={f.expiry} onChange={(v) => set('expiry', v)} /></div>
        <div className="field"><label htmlFor="e-pl">验车地点</label><input id="e-pl" className="input" value={f.place} onChange={(e) => set('place', e.target.value)} /></div></>}
      </div>
      <div className="dlgfoot"><button className="btn ghost" type="button" onClick={onClose}>取消</button><ActButton className="btn" disabled={!f.plate.trim() || !f.customer.trim()} onClick={async () => { await store.update(`inspections/${i.id}`, { ...f, plate: f.plate.trim().toUpperCase(), words: inspWords(f), customerCode: f.customer === i.customer && i.customerCode ? i.customerCode : await customerCodeOf(f.customer) }); rememberPhone(f.customer, f.phone, staff?.name || ''); toast('已保存'); onClose(); }}>保存</ActButton></div>
    </Modal>
  );
}
