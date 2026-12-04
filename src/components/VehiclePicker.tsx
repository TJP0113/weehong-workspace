/* Vehicle pictures: the hero of a worksheet shows the kind of vehicle or machine it is.
   The picture is picked once per worksheet (and carried to the next worksheet of the same plate). */
import { useState } from 'react';
import { VEHICLES, vehicleImg, type VehicleDef } from '../lib/vehicles';
import { Icon } from './Icon';
import { Modal } from './ui';

/** Grid of small pictures to pick from. `value` '' = none picked. */
export function VehicleGrid({ value, onPick }: { value: string; onPick: (k: string) => void }) {
  const groups: VehicleDef['group'][] = ['车辆', '机械'];
  return (
    <div className="col" style={{ gap: 14 }}>
      {groups.map((g) => (
        <div key={g} className="col" style={{ gap: 8 }}>
          <span className="small muted">{g}</span>
          <div className="vgrid" role="radiogroup" aria-label={g === '车辆' ? '车辆图片' : '机械图片'}>
            {VEHICLES.filter((v) => v.group === g).map((v) => (
              <button key={v.k} type="button" role="radio" aria-checked={value === v.k} className={`vtile ${value === v.k ? 'on' : ''}`} onClick={() => onPick(value === v.k ? '' : v.k)}>
                <img src={vehicleImg(v.k, true)} alt="" loading="lazy" />
                <span>{v.label}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function VehicleDialog({ value, onClose, onSave }: { value: string; onClose: () => void; onSave: (k: string) => Promise<void> | void }) {
  const [k, setK] = useState(value);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="车辆图片" sub="选一张最接近的，工作表顶部会显示这张图" onClose={onClose}>
      <VehicleGrid value={k} onPick={setK} />
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <button className="btn" type="button" disabled={busy || k === value} onClick={async () => { setBusy(true); await onSave(k); onClose(); }}>
          <Icon name="check" />保存
        </button>
      </div>
    </Modal>
  );
}
