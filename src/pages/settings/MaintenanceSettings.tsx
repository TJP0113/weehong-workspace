/* 设置 · 网站维护：只有管理员能开关 */
import { useState } from 'react';
import { Icon } from '../../components/Icon';
import { DateInput } from '../../components/DateInput';
import { useUi } from '../../components/ui';
import { useApp } from '../../lib/app';
import { useUnsaved } from '../../lib/useUnsaved';
import { setMaintenance, whenLabel } from '../../lib/maintenance';

// datetime-local 要本地时间格式 yyyy-mm-ddThh:mm
const toLocal = (iso?: string) => { if (!iso) return ''; const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };

export default function MaintenanceSettings() {
  const { maintenance: m, staff, role } = useApp();
  const { toast, confirm } = useUi();
  const [msg, setMsg] = useState(m.message || '');
  const [until, setUntil] = useState(toLocal(m.until));
  const [busy, setBusy] = useState(false);
  useUnsaved(role === 'admin' && !busy && msg !== (m.message || ''));
  if (role !== 'admin') return <section className="card"><h2>网站维护</h2><p className="muted" style={{ margin: 0 }}>只有管理员可以开启或结束维护模式。</p></section>;
  const [uDate, uTime] = [until.slice(0, 10), until.slice(11, 16)];
  const setU = (d: string, t: string) => setUntil(d ? `${d}T${t || '17:00'}` : '');
  const untilIso = until ? new Date(until).toISOString() : '';
  const run = async (on: boolean) => {
    setBusy(true);
    try { await setMaintenance(on, staff!, msg, on ? untilIso : ''); } finally { setBusy(false); }
  };
  const start = async () => {
    const ok = await confirm({
      title: '开启维护模式？',
      body: '开启后，除了管理员，所有员工会马上看到维护页面，不能查看或修改任何资料。他们正在填写还没保存的内容会丢失，建议先通知大家。',
      ok: '开启维护模式', danger: true,
    });
    if (!ok) return;
    await run(true);
    toast('维护模式已开启，其他员工现在只看到维护页面');
  };
  const stop = async () => { await run(false); toast('维护已结束，所有员工可以正常使用'); };
  const update = async () => { await run(true); toast('已更新给员工看的说明'); };
  return (
    <section className="card" aria-labelledby="mt-set-h">
      <h2 id="mt-set-h">网站维护</h2>
      <div className={`maintstate ${m.on ? 'on' : ''}`} role="status">
        <span className="maintdot" aria-hidden="true" />
        <div className="col" style={{ gap: 2 }}>
          <b>{m.on ? '维护模式开启中' : '系统正常运作'}</b>
          <span className="small">{m.on ? `其他员工只看到维护页面 · ${m.byName || ''} 于 ${whenLabel(m.at || '')} 开启` : '开启后只有管理员能使用系统，适合更新资料、导入或检查问题时用。'}</span>
        </div>
      </div>
      <div className="field"><label htmlFor="mt-msg">给员工看的说明（可不填）</label>
        <textarea id="mt-msg" className="input" rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="例如：系统更新中，约 30 分钟后恢复。急事请打电话给办公室。" /></div>
      <div className="field" style={{ maxWidth: 360 }}><label htmlFor="mt-until">预计恢复时间（可不填）</label>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 120px', gap: 8 }}>
          <DateInput id="mt-until" value={uDate} onChange={(d) => setU(d, uTime)} />
          <input className="input" type="time" aria-label="预计恢复时刻" value={uTime} disabled={!uDate} onChange={(e) => setU(uDate, e.target.value)} />
        </div></div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {m.on ? <>
          <button className="btn" type="button" disabled={busy} onClick={stop}><Icon name="check" />结束维护</button>
          <button className="btn ghost" type="button" disabled={busy} onClick={update}>更新说明</button>
        </> : <button className="btn danger" type="button" disabled={busy} onClick={start}><Icon name="lock" />开启维护模式</button>}
      </div>
    </section>
  );
}
