import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FieldInput } from '../components/FieldInput';
import { Icon } from '../components/Icon';
import { BackButton } from '../components/BackButton';
import { PageHero } from '../components/glass';
import { ActButton, Missing, useUi } from '../components/ui';
import { friendlyError } from '../lib/friendlyError';
import { leaveOverlays } from '../lib/overlays';
import { useUnsaved } from '../lib/useUnsaved';
import { createWorksheet, jobLines } from '../lib/actions';
import { VehicleDialog } from '../components/VehiclePicker';
import { HeroVehicle } from '../components/TruckArt';
import { AssigneeChips, useAssignable } from '../components/WsAssign';
import { vehicleDef, vehicleFor, vehicleImg } from '../lib/vehicles';
import { useApp } from '../lib/app';
import { store, useCollection } from '../lib/store';
import { LOCATIONS, locationLabel, needsSite, type WsLocation, siteHref, WS_TYPES, wsTypesLabel, type Inspection, type Machine, type RentalOrder, type Worksheet, type WorksheetType } from '../lib/types';
import { fmtDate, today } from '../lib/utils';

export default function NewWorksheet() {
  const { staff, fields, can } = useApp();
  const nav = useNavigate();
  const { toast } = useUi();
  const [params] = useSearchParams();
  const enabled = fields.filter((f) => f.enabled);
  const plateField = enabled.find((f) => f.role === 'plate');
  const [lookup, setLookup] = useState('');
  const [values, setValues] = useState<Record<string, string>>(() => {
    const v: Record<string, string> = {};
    enabled.forEach((f) => { if (f.role === 'date') v[f.id] = today(); });
    return v;
  });
  const [types, setTypes] = useState<WorksheetType[]>(['repair']);
  const toggleType = (k: WorksheetType) => setTypes((x) => (x.includes(k) ? x.filter((y) => y !== k) : WS_TYPES.map((t) => t.key).filter((y) => y === k || x.includes(y))));
  const [desc, setDesc] = useState('');
  const [location, setLocation] = useState<WsLocation>('shop');
  const [site, setSite] = useState('');
  const jobs = jobLines(desc);
  const [assignees, setAssignees] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // 员工自己填过或选过东西：离开前先问
  const [touched, setTouched] = useState(false);
  useUnsaved(touched && !busy);
  const [source, setSource] = useState<Worksheet['source']>();
  const [machineCode, setMachineCode] = useState<string>();

  const mechanics = useAssignable();
  // searched on 查找 / Enter, not on every keystroke; "jqt5521", "JQT 5521" and "JQT  5521" all match
  const [key, setKey] = useState('');
  const { variants, plateGuess } = useMemo(() => {
    const a = key.trim().toUpperCase().replace(/\s+/g, ' ');
    if (!a) return { variants: [] as string[], plateGuess: '' };
    const spaced = a.replace(/\s/g, '').replace(/^([A-Z]+)(\d+)([A-Z]*)$/, (_, x, y, z) => [x, y, z].filter(Boolean).join(' '));
    const dashed = a.replace(/[\s-]/g, '').replace(/^([A-Z]+)(\d+)$/, '$1-$2'); // machine codes like EX-07
    return { variants: [...new Set([a, spaced, a.replace(/\s/g, ''), dashed])].slice(0, 10), plateGuess: spaced };
  }, [key]);
  const history = useCollection<Worksheet>(key.length >= 3 ? 'worksheets' : null, { where: [['plate', 'in', variants]], orderBy: ['createdAt', 'desc'], limit: 5 });
  const machine = useCollection<Machine>(key.length >= 2 ? 'machines' : null, { where: [['code', 'in', variants]] });
  // 按「查找」、按 Enter，或打完车牌离开栏位都会找；同一个车牌不会重复找
  const runLookup = (text = lookup, box = true) => { const k = text.trim(); if (k.length < 2 || k.toUpperCase() === key.toUpperCase()) return; fromBox.current = box; setKey(k); };
  const fromBox = useRef(true);
  const searchedDone = !!key && history !== null && machine !== null;

  // prefill from an inspection or a rental order
  useEffect(() => {
    const iid = params.get('inspection');
    const rid = params.get('rental');
    if (iid) store.get<Inspection>(`inspections/${iid}`).then((i) => {
      if (!i) return;
      setLookup(i.plate);
      setTypes(['inspection']);
      setSource({ kind: 'inspection', id: i.id, label: `验车服务 · ${i.date ? `${i.noBooking ? '' : '预约 '}${fmtDate(i.date)} 验车` : i.noBooking ? '不用预约' : '未预约验车日期'}` });
      fill({ plate: i.plate, customer: i.customer, model: i.model || '' });
    });
    if (rid) store.get<RentalOrder>(`rentalOrders/${rid}`).then(async (o) => {
      if (!o) return;
      const m = await store.get<Machine>(`machines/${o.machineCode}`);
      setLookup(o.machineCode);
      setTypes(['prerental']);
      setMachineCode(o.machineCode);
      setSource({ kind: 'rental', id: o.id, label: `${o.no} · ${o.machineCode} 出租前检查` });
      fill({ customer: o.client, model: m?.name || o.machineName, serial: m?.serial || '' });
      setSrcKind(m?.kind || '');
      setAssignees(o.mechanics?.length ? o.mechanics : o.mechanic ? [o.mechanic] : []);
    });
    const mc = params.get('machine');
    if (mc) store.get<Machine>(`machines/${mc}`).then((m) => {
      if (!m) return;
      setSrcKind(m.kind || '');
      setLookup(m.code);
      setMachineCode(m.code);
      setTypes([(params.get('type') as WorksheetType) || 'maintenance']);
      const t = (params.get('type') as WorksheetType) || 'maintenance';
      setSource({ kind: 'maintenance', id: m.code, label: t === 'maintenance' ? `${m.code} 每月保养${m.status === 'rented' ? ` · 派人到现场：${m.location}` : ''}` : `${m.code} 维修${params.get('why') ? ` · ${params.get('why')}` : ''}` });
      fill({ customer: m.client || '本公司', model: m.name, serial: m.serial || '' });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fill = (byRole: Record<string, string>) => setValues((v) => {
    const n = { ...v };
    enabled.forEach((f) => { if (f.role && byRole[f.role] !== undefined && byRole[f.role] !== '') n[f.id] = byRole[f.role]; });
    return n;
  });

  const found = history?.[0];
  const mFound = machine?.[0];
  // picture: the same plate's last worksheet, else a guess from the model once it is known
  const [vehicleType, setVehicleType] = useState('');
  // 从租赁订单 / 机械页面开的工作表：用机械种类（例如 照明塔、挖掘机）猜图片
  const [srcKind, setSrcKind] = useState('');
  const [vehicleTouched, setVehicleTouched] = useState(false);
  const [picking, setPicking] = useState(false);
  const modelText = enabled.filter((f) => f.role === 'model').map((f) => values[f.id] || '').join(' ');
  const plateText = plateField ? values[plateField.id] || '' : '';
  const shownVehicle = vehicleTouched ? vehicleType
    : found?.vehicleType || vehicleFor({ model: `${modelText} ${mFound?.kind || srcKind}`, plate: plateText, machineCode })?.k || '';
  // 只补空白的栏位，不盖掉已经填的；上一次自动带入的，换了车牌就跟着换
  const auto = useRef<Record<string, string>>({});
  const putFound = (next: Record<string, string>, old: Record<string, string>, box: boolean) => setValues((v) => {
    const n = { ...v };
    enabled.forEach((f) => {
      if (f.role === 'date' || f.role === 'mileage') return;
      const was = v[f.id] || '';
      const free = !was || was === old[f.id] || (f.id === plateField?.id && box);
      if (free) n[f.id] = next[f.id] || (f.id === plateField?.id ? was : '');
    });
    return n;
  });
  useEffect(() => {
    if (!searchedDone) return;
    const byRole = (o: Record<string, string>) => Object.fromEntries(enabled.filter((f) => f.role && o[f.role]).map((f) => [f.id, o[f.role!]]));
    const next: Record<string, string> = found ? { ...found.fields }
      : mFound ? byRole({ model: mFound.name, serial: mFound.serial || '', customer: mFound.client || '' })
        : plateField ? { [plateField.id]: plateGuess } : {};
    if (!found && mFound) setMachineCode(mFound.code);
    putFound(next, auto.current, fromBox.current);
    auto.current = next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchedDone, key, found?.id, mFound?.id]);

  const missing = enabled.filter((f) => f.required && !values[f.id]);
  const needSite = needsSite(location) && !site.trim();

  const link = async (id: string) => {
      // opening the service worksheet also records that the car has come in, if nobody pressed 车已送到厂
      if (source?.kind === 'inspection') { const ins = await store.get<Inspection>(`inspections/${source.id}`); await store.update(`inspections/${source.id}`, { worksheetId: id, ...(ins && !ins.receivedAt ? { receivedAt: today() } : {}) }); }
      if (source?.kind === 'rental') await store.update(`rentalOrders/${source.id}`, { worksheetId: id });
  };
  const submit = async () => {
    setBusy(true);
    let id = '', warn = '';
    try {
      const a = (mechanics || []).filter((m) => assignees.includes(m.id));
      await createWorksheet({ staff: staff!, fields, values, types, description: desc, parts: [], source, machineCode, assignees: a, vehicleType: shownVehicle, location, site, onMade: (x) => { id = x; } });
    } catch (e) {
      if (!id) { toast(friendlyError(e, '没有建立成功，请再试一次'), undefined, 'error'); setBusy(false); return; }
      console.error(e);
      warn = '工作表已建立，但维修事项或通知可能没有存好，请检查这张工作表，不用再建一张';
    }
    // 工作表已经在了：连回验车 / 租赁单失败就再试一次，还是不行也只提醒，不让人重复建立
    try { await link(id).catch(() => new Promise((r) => { setTimeout(r, 1500); }).then(() => link(id))); } catch (e) {
      console.error(e);
      warn = warn || '工作表已建立，但还没连到验车或租赁单，不用再建一张';
    }
    toast(warn || '已建立工作表，并通知了维修员', undefined, warn ? 'error' : undefined);
    await leaveOverlays();
    nav(`/worksheets/${id}`, { replace: true }); // back from the new worksheet skips the filled-in form
  };

  if (!can('ws.create')) return <p className="muted">你的角色没有建立工作表的权限。</p>;
  return (
    <>
      <div className="wshead"><BackButton fallback="/worksheets" /><span className="gchip"><span className="hide-sm">按步骤填写，右边会显示将建立的内容</span><span className="onlyphone">按步骤填写，最下面会显示将建立的内容</span></span></div>
      {/* the picture picked (or guessed) for this vehicle shows here straight away, like on the worksheet itself */}
      <PageHero label="新建工作表" title={<>新建<br />工作表</>}
        art={shownVehicle ? <HeroVehicle v={vehicleDef(shownVehicle)} onChange={() => setPicking(true)} /> : undefined} />
      <div className="row" onInput={() => setTouched(true)} onChange={() => setTouched(true)} onClick={(e) => { if ((e.target as HTMLElement).closest('[role="checkbox"], [role="radio"], [aria-pressed]')) setTouched(true); }}>
        <div className="col grow" style={{ gap: 20 }}>
          <section className="card">
            <h2><span className="muted" style={{ marginRight: 8 }}>1</span>是哪辆车 / 哪台机械？</h2>
            <form className="lookup" role="search" onSubmit={(e) => { e.preventDefault(); runLookup(); }}>
              <label className="searchbox">
                <Icon name="search" size={18} />
                <input value={lookup} onChange={(e) => setLookup(e.target.value)} onBlur={() => runLookup()} placeholder="车牌或机械代号" aria-label="车牌或机械代号" enterKeyHint="search" />
              </label>
              <button className="btn" type="submit" disabled={lookup.trim().length < 2}><Icon name="search" />查找</button>
            </form>
            {searchedDone && (found || mFound
              ? <span className="small" style={{ color: 'var(--green-ink)' }}>找到 {found ? `${found.plate} 上次的工作表 ${found.no}` : `机械 ${mFound!.code}`}，已补上空白的资料，请核对</span>
              : <span className="small muted">没有 {key.toUpperCase()} 的记录，是新车辆。请填写下面的资料。</span>)}
            <div className="row" style={{ gap: 16 }}>
              <div className="grid2" style={{ flex: '2 1 360px' }}>
                {enabled.map((f) => <FieldInput key={f.id} f={f} value={values[f.id] || ''} onChange={(v) => setValues((x) => ({ ...x, [f.id]: v }))} onBlur={f.role === 'plate' ? () => runLookup(values[f.id] || '', false) : undefined} />)}
              </div>
              {history && history.length > 0 && (
                <div className="col" style={{ flex: '1 1 220px', gap: 8 }}>
                  <span className="k">这辆车的维修记录</span>
                  {history.map((h) => <Link key={h.id} to={`/worksheets/${h.id}`} className="sub small" style={{ display: 'flex', justifyContent: 'space-between', textDecoration: 'none' }}><span>{fmtDate(h.createdAt)} · {wsTypesLabel(h)}</span><span className="muted">{h.no}</span></Link>)}
                </div>
              )}
            </div>
          </section>

          <section className="card">
            <h2><span className="muted" style={{ marginRight: 8 }}>2</span>故障和工作表类型</h2>
            <div className="field"><label htmlFor="desc">故障 / 顾客要求（一行一项）</label>
              <textarea id="desc" className="input" rows={4} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={'例如：\n刹车有异声\n换机油\n检查冷气'} />
              <span className="small muted">{jobs.length ? `会建立 ${jobs.length} 项维修事项，每项可以打 ✓ 或 ✗` : '每一行会变成一项维修事项'}</span>
            </div>
            <span className="lbl">工作表类型 <span className="small muted" style={{ fontWeight: 400 }}>可多选</span></span>
            <div className="grid-auto typegrid" role="group" aria-label="工作表类型，可多选">
              {WS_TYPES.map((t) => {
                const on = types.includes(t.key);
                return (
                  <button key={t.key} type="button" role="checkbox" aria-checked={on} className={`choice ${on ? 'on' : ''}`} onClick={() => toggleType(t.key)} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: 14, minHeight: 72, textAlign: 'left' }}>
                    <span className={`check ${on ? 'on' : ''}`} style={{ marginTop: 2 }}>{on && <Icon name="check" size={13} stroke={3.5} />}</span>
                    <span className="col" style={{ gap: 4 }}><b>{t.label}</b><span className="small muted" style={{ fontWeight: 400 }}>{t.hint}</span></span>
                  </button>
                );
              })}
            </div>
            {types.length === 0 && <span className="small" style={{ color: 'var(--amber-ink)' }}>至少选一种类型</span>}
          </section>

          <section className="card">
            <h2><span className="muted" style={{ marginRight: 8 }}>3</span>派工和地点</h2>
            <div className="field"><span className="lbl">派给维修员（选填，可多选）</span>
              <AssigneeChips people={mechanics} sel={assignees} onChange={setAssignees} label="派给维修员，可多选" />
              <span className="small muted">{assignees.length ? `会通知：${(mechanics || []).filter((m) => assignees.includes(m.id)).map((m) => m.name).join('、')}` : '先不派工，通知所有维修员'}</span>
            </div>
            <div className="field"><span className="lbl">维修地点</span>
              <div className="seg2" role="radiogroup" aria-label="维修地点">
                {LOCATIONS.map((o) => <button key={o.k} type="button" role="radio" aria-checked={location === o.k} className={location === o.k ? 'on' : ''} onClick={() => setLocation(o.k)}>{o.l}</button>)}
              </div>
            </div>
            {needsSite(location) && (
              <div className="field"><label htmlFor="site">{location === 'towing' ? '拖车地址 / 地图链接 *' : '出场地址 / 地图链接 *'}</label>
                <textarea id="site" className="input" rows={2} value={site} onChange={(e) => setSite(e.target.value)} placeholder="填地址，或贴上 Google Maps / Waze 链接" />
                {site.trim() && <a className="small" href={siteHref(site)} target="_blank" rel="noreferrer">在地图打开，确认位置</a>}
              </div>
            )}
          </section>

          <section className="card">
            <h2><span className="muted" style={{ marginRight: 8 }}>4</span>车辆图片 <span className="small muted" style={{ fontWeight: 400 }}>选填</span></h2>
            <div className="field">
              <button type="button" className="vpick" onClick={() => setPicking(true)} aria-label={`车辆图片：${vehicleDef(shownVehicle)?.label || '没有图片'}，选择图片`}>
                {shownVehicle ? <img src={vehicleImg(shownVehicle, true)} alt="" /> : <span className="vpick-none"><Icon name="camera" size={20} /></span>}
                <span className="col" style={{ gap: 2, alignItems: 'flex-start' }}><b>{vehicleDef(shownVehicle)?.label || '没有图片'}</b><span className="small muted">{vehicleTouched ? '已选择' : shownVehicle ? '自动选的，可以更换' : '点一下选择'}</span></span>
              </button>
            </div>
          </section>

        </div>

        <aside className="col aside stick" style={{ gap: 16 }}>
          <section className="card">
            <h2>将建立</h2>
            <div className="col small" style={{ gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span className="k">车辆</span><b>{values[plateField?.id || ''] || lookup || '—'}</b></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span className="k">类型</span><b style={{ textAlign: 'right' }}>{types.map((k) => WS_TYPES.find((t) => t.key === k)?.label).join(' + ') || '—'}</b></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span className="k">维修地点</span><b>{locationLabel(location)}</b></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span className="k">维修员</span><b style={{ textAlign: 'right' }}>{(mechanics || []).filter((m) => assignees.includes(m.id)).map((m) => m.name).join('、') || '先不派工'}</b></div>
              {jobs.length > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span className="k">维修事项</span><b>{jobs.length} 项</b></div>}
              {source && <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span className="k">来源</span><b style={{ textAlign: 'right' }}>{source.label}</b></div>}
            </div>
            {(missing.length > 0 || needSite) && <Missing list={[...missing.map((f) => f.label), ...(needSite ? [location === 'towing' ? '拖车地址' : '出场地址'] : [])]} />}
            <ActButton className="btn big" style={{ whiteSpace: 'normal', height: 'auto', minHeight: 56, padding: '12px 20px', lineHeight: 1.25 }} busyText="建立中…" disabled={missing.length > 0 || needSite || types.length === 0} onClick={submit}>建立工作表并通知维修员</ActButton>
            <span className="small muted">建立后状态为“待维修”，出现在工作表看板。零件在工作表里按「加入零件」添加。</span>
          </section>
        </aside>
      </div>

      {picking && <VehicleDialog value={shownVehicle} onClose={() => setPicking(false)} onSave={(k) => { setVehicleType(k); setVehicleTouched(true); }} />}
    </>
  );
}
