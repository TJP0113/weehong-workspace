import { useState } from 'react';
import { ActButton, useUi } from '../../components/ui';
import { useUnsaved } from '../../lib/useUnsaved';
import { useApp } from '../../lib/app';
import { store } from '../../lib/store';
import type { GeneralSettings } from '../../lib/types';
import { ReadOnlyNote } from './Settings';

const list = (s: string) => s.split(/[\n,，]/).map((x) => x.trim()).filter(Boolean);

/* 公司资料：按用途分四段（打印、运输、验车、机械与零件）；标签只写名称，用途写在字段下面 */
export default function General() {
  const { general, can } = useApp();
  const { toast } = useUi();
  const edit = can('settings.edit');
  const [g, setG] = useState<GeneralSettings>(general);
  const [vehicles, setVehicles] = useState(general.vehicles.join('\n'));
  const [kinds, setKinds] = useState(general.machineKinds.join('，'));
  const [cats, setCats] = useState(general.partCategories.join('\n'));
  const snap = JSON.stringify([g, vehicles, kinds, cats]);
  const [saved, setSaved] = useState(snap);
  useUnsaved(edit && snap !== saved);
  const save = async () => {
    await store.set('settings/general', { ...g, vehicles: list(vehicles), machineKinds: list(kinds), partCategories: list(cats) }, true);
    setSaved(snap);
    toast('已保存公司资料');
  };
  const hint = (t: string) => <span className="small muted">{t}</span>;
  return (
    <section className="card setform">
      <div className="col" style={{ gap: 4 }}>
        <h2>公司资料</h2>
        {edit ? <span className="k">这里的资料全公司共用，改完按最下面的「保存」。</span> : <ReadOnlyNote />}
      </div>

      <fieldset className="setsec">
        <legend>打印在工作表上</legend>
        <div className="grid2">
          <div className="field"><label htmlFor="g-n">公司名称</label><input id="g-n" className="input" disabled={!edit} value={g.companyName} onChange={(e) => setG({ ...g, companyName: e.target.value })} /></div>
          <div className="field"><label htmlFor="g-p">公司电话</label><input id="g-p" className="input" type="tel" disabled={!edit} value={g.companyPhone || ''} onChange={(e) => setG({ ...g, companyPhone: e.target.value })} /></div>
          <div className="field" style={{ gridColumn: '1 / -1' }}><label htmlFor="g-a">公司地址</label><input id="g-a" className="input" disabled={!edit} value={g.companyAddress || ''} onChange={(e) => setG({ ...g, companyAddress: e.target.value })} /></div>
        </div>
      </fieldset>

      <fieldset className="setsec">
        <legend>运输</legend>
        <div className="grid2">
          <div className="field" style={{ gridColumn: '1 / -1' }}><label htmlFor="g-d">货仓地址</label><input id="g-d" className="input" disabled={!edit} value={g.depotAddress} onChange={(e) => setG({ ...g, depotAddress: e.target.value })} placeholder="可直接贴 Google Maps 上的地址" />{hint('运输路线的起点和终点。')}</div>
          <div className="field" style={{ gridColumn: '1 / -1' }}><label htmlFor="g-v">运输车辆</label><textarea id="g-v" className="input" rows={3} disabled={!edit} value={vehicles} onChange={(e) => setVehicles(e.target.value)} placeholder={'公司货车 JQT 2210\n拖车 JRB 5503'} />{hint('一行一辆。')}</div>
        </div>
      </fieldset>

      <fieldset className="setsec">
        <legend>验车</legend>
        <div className="grid2">
          <div className="field"><label htmlFor="g-pk">预约网站</label><input id="g-pk" className="input" type="url" disabled={!edit} value={g.puspakomUrl || ''} onChange={(e) => setG({ ...g, puspakomUrl: e.target.value.trim() })} placeholder="https://gicheck.my/" />{hint('「打开 GiCheck 预约网站」按钮会开这个网址。')}</div>
          <div className="field"><label htmlFor="g-qr">QR Code 网址</label><input id="g-qr" className="input" type="url" disabled={!edit} value={g.gicheckQrUrl || ''} onChange={(e) => setG({ ...g, gicheckQrUrl: e.target.value.trim() })} placeholder="空白就开预约网站" />{hint('「拿验车 QR Code」按钮会开这个网址。')}</div>
        </div>
      </fieldset>

      <fieldset className="setsec">
        <legend>机械与零件</legend>
        <div className="grid2">
          <div className="field" style={{ gridColumn: '1 / -1' }}><label htmlFor="g-k">机械种类</label><input id="g-k" className="input" disabled={!edit} value={kinds} onChange={(e) => setKinds(e.target.value)} />{hint('用逗号分开。')}</div>
          <div className="field" style={{ gridColumn: '1 / -1' }}><label htmlFor="g-c">零件快速勾选分类</label><textarea id="g-c" className="input" rows={3} disabled={!edit} value={cats} onChange={(e) => setCats(e.target.value)} />{hint('一行一个，加零件时可以按分类快速勾选。')}</div>
        </div>
      </fieldset>

      {edit && <ActButton className="btn" style={{ alignSelf: 'flex-start' }} onClick={save}>保存</ActButton>}
    </section>
  );
}
