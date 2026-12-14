/* 不在 AutoCount 名单的顾客（walk-in）：修改名称、补 WhatsApp 电话。
   名称一改，这个顾客所有的工作表、验车、验车名单、租赁订单、出租中的机械都跟着改；
   新名称如果是 AutoCount 里的顾客，就顺便对上 AutoCount 编号（之后改用编号找，不怕再改名）。
   电话存在 walkins/{名称}，只在本系统用，不回写 AutoCount。 */
import { useState } from 'react';
import { Modal, useUi } from './ui';
import { CustomerInput } from './CustomerInput';
import { store, type Q } from '../lib/store';
import { customerCodeOf } from '../lib/customers';
import { logChange } from '../lib/actions';
import { useApp } from '../lib/app';
import { now } from '../lib/utils';

export interface Walkin { id: string; name: string; phone?: string; by?: string; at?: string }
/** walkins 文件的编号：名称去掉前后空格、转小写，斜线换掉（Firestore 编号不能有 /） */
export const walkinId = (name: string) => name.trim().toLowerCase().replace(/\//g, '_') || '_';

/** 一次读完（不持续监听）：改名时要拿到全部相关文件 */
export function fetchAll<T>(path: string, q: Q): Promise<(T & { id: string })[]> {
  return new Promise((resolve, reject) => {
    let off: (() => void) | undefined;
    let done = false;
    off = store.watch<T>(path, q, (rows) => { if (done) return; done = true; resolve(rows); setTimeout(() => off?.(), 0); }, (e) => { if (!done) { done = true; reject(e); } });
  });
}

export function WalkinEditDialog({ name, names, walkin, onClose, onRenamed }: {
  name: string; names: string[]; walkin: Walkin | null; onClose: () => void; onRenamed: (to: string) => void;
}) {
  const { fields, staff } = useApp();
  const { toast, confirm } = useUi();
  const [to, setTo] = useState(name);
  const [phone, setPhone] = useState(walkin?.phone || '');
  const [busy, setBusy] = useState('');
  const next = to.trim().replace(/\s+/g, ' ');
  const renaming = !!next && next !== name;
  const err = !next ? '顾客名称不能空白' : phone.trim() && phone.replace(/\D/g, '').length < 8 ? '电话号码看起来不完整' : '';

  const save = async () => {
    if (err) { toast(err); return; }
    try {
      if (renaming) {
        const code = await customerCodeOf(next);
        if (!(await confirm({
          title: `把「${name}」改成「${next}」？`,
          body: `这个顾客的工作表、验车、验车名单和租赁订单都会一起改名${code ? `，并对上 AutoCount 编号 ${code}` : ''}。`,
          ok: '改名',
        }))) return;
        const custField = fields.find((f) => f.role === 'customer');
        const inNames: Q = { where: [['customer', 'in', names]] };
        setBusy('正在找这个顾客的资料…');
        const [ws, insp, fleet, orders, machines] = await Promise.all([
          fetchAll<any>('worksheets', inNames),
          fetchAll<any>('inspections', inNames),
          fetchAll<any>('inspFleet', inNames),
          fetchAll<any>('rentalOrders', { where: [['client', 'in', names]] }),
          fetchAll<any>('machines', { where: [['client', 'in', names]] }),
        ]);
        const total = ws.length + insp.length + fleet.length + orders.length + machines.length;
        let n = 0;
        const step = () => setBusy(`正在改名… ${++n} / ${total}`);
        const cc = code ? { customerCode: code } : {};
        for (const w of ws) {
          await store.update(`worksheets/${w.id}`, { customer: next, customerLower: next.toLowerCase(), ...cc, ...(custField ? { fields: { ...(w.fields || {}), [custField.id]: next } } : {}) });
          await logChange(w.id, staff!, `顾客名称 ${name} → ${next}`).catch(() => undefined);
          step();
        }
        for (const i of insp) { await store.update(`inspections/${i.id}`, { customer: next, ...cc }); step(); }
        for (const f of fleet) { await store.update(`inspFleet/${f.id}`, { customer: next, ...cc }); step(); }
        for (const o of orders) { await store.update(`rentalOrders/${o.id}`, { client: next, ...cc }); step(); }
        for (const m of machines) { await store.update(`machines/${m.id}`, { client: next }); step(); }
        // 电话跟着新名称走；旧的那笔删掉
        if (walkin) await store.remove(`walkins/${walkin.id}`).catch(() => undefined);
        if (!code && phone.trim()) await store.set(`walkins/${walkinId(next)}`, { name: next, phone: phone.trim(), by: staff!.name, at: now() });
        toast(`已改名，共更新 ${total} 笔资料${code ? '，已对上 AutoCount' : ''}`);
        onRenamed(next);
        return;
      }
      if ((phone.trim() || '') !== (walkin?.phone || '')) {
        setBusy('正在保存…');
        if (phone.trim()) await store.set(`walkins/${walkinId(name)}`, { name, phone: phone.trim(), by: staff!.name, at: now() });
        else if (walkin) await store.remove(`walkins/${walkin.id}`);
        toast('已保存电话');
      }
      onClose();
    } catch (e: any) { toast(`保存失败：${e.message}`); setBusy(''); }
  };

  return (
    <Modal title="修改顾客资料" sub="这个顾客不在 AutoCount 名单，资料只存在本系统。" onClose={busy ? () => undefined : onClose}>
      <div className="field">
        <label htmlFor="wk-n">顾客名称</label>
        <CustomerInput id="wk-n" value={to} onChange={setTo} />
        <span className="small muted">打错字或名字被截断都可以在这里改。选到 AutoCount 里的顾客，就会和那个顾客合并。</span>
      </div>
      <div className="field">
        <label htmlFor="wk-p">WhatsApp 电话（选填）</label>
        <input id="wk-p" className="input num" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="例如：012-345 6789" />
      </div>
      {err && <span className="small" role="alert" style={{ color: 'var(--red-ink)' }}>{err}</span>}
      {busy && <span className="small" role="status">{busy}</span>}
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
        <button className="btn ghost" type="button" disabled={!!busy} onClick={onClose}>取消</button>
        <button className="btn" type="button" disabled={!!busy} onClick={save}>{renaming ? '改名并保存' : '保存'}</button>
      </div>
    </Modal>
  );
}
