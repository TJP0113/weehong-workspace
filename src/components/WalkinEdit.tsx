/* 修改 / 删除顾客资料。
   - 不在 AutoCount 名单的顾客（walk-in）：电话存在 walkins/{名称}，只在本系统用。
   - AutoCount 顾客（只有管理员）：改名会连 customers 名单一起改；电话存在 phoneOwn，不回写 AutoCount。
   名称一改，这个顾客所有的工作表、验车、验车名单、租赁订单、出租中的机械都跟着改；
   新名称如果是另一个 AutoCount 顾客，就是合并到那个顾客（对上它的编号）。
   删除：还有任何记录就不能删（先删单或合并到别的顾客），免得留下找不到顾客的历史。 */
import { useState } from 'react';
import { fleetWords, inspWords, searchWords, wsWords } from '../lib/searchWords';
import { Modal, useUi } from './ui';
import { CustomerInput } from './CustomerInput';
import { fetchAll, store, type Q } from '../lib/store';
import { customerCodeOf } from '../lib/customers';
import { logChange } from '../lib/actions';
import { useApp } from '../lib/app';
import { friendlyError } from '../lib/friendlyError';
import { now } from '../lib/utils';
import type { Customer } from '../lib/types';
import { Icon } from './Icon';

export { fetchAll } from '../lib/store';

export interface Walkin { id: string; name: string; phone?: string; by?: string; at?: string }
/** walkins 文件的编号：名称去掉前后空格、转小写，斜线换掉（Firestore 编号不能有 /） */
export const walkinId = (name: string) => name.trim().toLowerCase().replace(/\//g, '_') || '_';

/** 这个顾客的所有记录（按名称；AutoCount 顾客另外按编号找，改过名的旧单也找得到） */
async function recordsOf(names: string[], code?: string) {
  const inNames: Q = { where: [['customer', 'in', names]] };
  const byCode = (path: string) => (code ? fetchAll<any>(path, { where: [['customerCode', '==', code]] }) : Promise.resolve([] as any[]));
  const uniq = (...lists: any[][]) => [...new Map(lists.flat().map((x) => [x.id, x])).values()];
  const [ws, wsC, insp, inspC, fleet, fleetC, orders, ordersC, machines] = await Promise.all([
    fetchAll<any>('worksheets', inNames), byCode('worksheets'),
    fetchAll<any>('inspections', inNames), byCode('inspections'),
    fetchAll<any>('inspFleet', inNames), byCode('inspFleet'),
    fetchAll<any>('rentalOrders', { where: [['client', 'in', names]] }), byCode('rentalOrders'),
    fetchAll<any>('machines', { where: [['client', 'in', names]] }),
  ]);
  return { ws: uniq(ws, wsC), insp: uniq(insp, inspC), fleet: uniq(fleet, fleetC), orders: uniq(orders, ordersC), machines };
}

export function WalkinEditDialog({ name, names, walkin, cust, onClose, onRenamed, onDeleted }: {
  name: string; names: string[]; walkin: Walkin | null; cust?: Customer | null;
  onClose: () => void; onRenamed: (to: string) => void; onDeleted?: () => void;
}) {
  const { fields, staff, role } = useApp();
  const { toast, confirm } = useUi();
  const ac = !!cust;
  const oldPhone = (ac ? cust!.phoneOwn : walkin?.phone) || '';
  const [to, setTo] = useState(name);
  const [phone, setPhone] = useState(oldPhone);
  const [busy, setBusy] = useState('');
  const [blocked, setBlocked] = useState('');
  const next = to.trim().replace(/\s+/g, ' ');
  const renaming = !!next && next !== name;
  const err = !next ? '顾客名称不能空白' : phone.trim() && phone.replace(/\D/g, '').length < 8 ? '电话号码看起来不完整' : '';

  const savePhone = async (forName: string) => {
    const v = phone.trim();
    if (ac) { await store.update(`customers/${cust!.id}`, { phoneOwn: v, phoneOwnBy: staff!.name, phoneOwnAt: now() }); return; }
    if (v) await store.set(`walkins/${walkinId(forName)}`, { name: forName, phone: v, by: staff!.name, at: now() });
    else if (walkin) await store.remove(`walkins/${walkin.id}`);
  };

  const save = async () => {
    if (err) { toast(err); return; }
    try {
      if (renaming) {
        const code = await customerCodeOf(next);
        const merge = !!code && code !== cust?.code;
        if (!(await confirm({
          title: `把「${name}」改成「${next}」？`,
          body: merge
            ? `这个顾客的工作表、验车、验车名单和租赁订单都会一起改名，并对上 AutoCount 编号 ${code}。`
            : ac ? 'AutoCount 顾客名单和这个顾客的工作表、验车、验车名单和租赁订单都会一起改名。AutoCount 里也要改成一样，不然 AutoCount 资料有变动时，名单上的名称会被改回去。'
            : '这个顾客的工作表、验车、验车名单和租赁订单都会一起改名。',
          ok: '改名',
        }))) return;
        const custField = fields.find((f) => f.role === 'customer');
        setBusy('正在找这个顾客的资料…');
        const r = await recordsOf(names, cust?.code);
        const total = r.ws.length + r.insp.length + r.fleet.length + r.orders.length + r.machines.length;
        let n = 0;
        const step = () => setBusy(`正在改名… ${++n} / ${total}`);
        const cc = merge ? { customerCode: code } : {};
        for (const w of r.ws) {
          await store.update(`worksheets/${w.id}`, { customer: next, customerLower: next.toLowerCase(), words: wsWords({ ...w, customer: next }), ...cc, ...(custField ? { fields: { ...(w.fields || {}), [custField.id]: next } } : {}) });
          await logChange(w.id, staff!, `顾客名称 ${name} → ${next}`).catch(() => undefined);
          step();
        }
        for (const i of r.insp) { await store.update(`inspections/${i.id}`, { customer: next, words: inspWords({ ...i, customer: next }), ...cc }); step(); }
        for (const f of r.fleet) { await store.update(`inspFleet/${f.id}`, { customer: next, ...cc, words: fleetWords({ ...f, customer: next }), changed: { via: `顾客改名（原 ${name}）`, by: staff!.name, at: now() } }); step(); }
        for (const o of r.orders) { await store.update(`rentalOrders/${o.id}`, { client: next, ...cc }); step(); }
        for (const m of r.machines) { await store.update(`machines/${m.id}`, { client: next }); step(); }
        if (ac && !merge) {
          await store.update(`customers/${cust!.id}`, { name: next, nameLower: next.toLowerCase(), words: searchWords(next, cust!.code) });
          if (phone.trim() !== oldPhone) await savePhone(next);
        } else if (!ac) {
          // 电话跟着新名称走；旧的那笔删掉
          if (walkin) await store.remove(`walkins/${walkin.id}`).catch(() => undefined);
          if (!code && phone.trim()) await store.set(`walkins/${walkinId(next)}`, { name: next, phone: phone.trim(), by: staff!.name, at: now() });
        }
        toast(`已改名，共更新 ${total} 笔资料${merge ? '，已对上 AutoCount' : ''}`);
        onRenamed(next);
        return;
      }
      if (phone.trim() !== oldPhone) {
        setBusy('正在保存…');
        await savePhone(name);
        toast('已保存电话');
      }
      onClose();
    } catch (e) { toast(friendlyError(e), undefined, 'error'); setBusy(''); }
  };

  const remove = async () => {
    setBlocked('');
    try {
      setBusy('正在检查这个顾客的记录…');
      const r = await recordsOf(names, cust?.code);
      setBusy('');
      const parts = ([[r.ws.length, '张工作表'], [r.insp.length, '笔验车'], [r.fleet.length, '辆验车名单的车'], [r.orders.length, '张租赁订单'], [r.machines.length, '台出租中的机械']] as [number, string][])
        .filter(([n]) => n).map(([n, l]) => `${n} ${l}`);
      if (parts.length) {
        setBlocked(`这个顾客还有 ${parts.join('、')}，不能删除。请先删掉这些记录，或把顾客名称改成正确的顾客（会合并过去）。`);
        return;
      }
      if (!(await confirm({
        title: `删除顾客「${name}」？`,
        body: ac ? '会从顾客名单拿掉。AutoCount 里没有删的话，这个顾客的资料有变动时会再同步回来。' : '会从顾客名单拿掉，存在本系统的电话也会一起删除。',
        ok: '删除', danger: true,
      }))) return;
      setBusy('正在删除…');
      if (walkin) await store.remove(`walkins/${walkin.id}`);
      if (ac) {
        // 规则只让没有本系统电话的顾客被删：先清掉电话
        if (cust!.phoneOwn) await store.update(`customers/${cust!.id}`, { phoneOwn: '', phoneOwnBy: staff!.name, phoneOwnAt: now() });
        await store.remove(`customers/${cust!.id}`);
      }
      toast(`已删除顾客 ${name}`);
      onDeleted?.();
    } catch (e) { setBusy(''); toast(friendlyError(e, '没有删除成功，请再试一次'), undefined, 'error'); }
  };

  return (
    <Modal title="修改顾客资料" sub={ac ? `AutoCount 顾客 · ${cust!.code || '—'}。改的资料只存在本系统，不会回写 AutoCount。` : '这个顾客不在 AutoCount 名单，资料只存在本系统。'} onClose={onClose} locked={!!busy}>
      <div className="field">
        <label htmlFor="wk-n">顾客名称 *</label>
        <CustomerInput id="wk-n" value={to} onChange={setTo} />
        <span className="small muted">打错字或名字被截断都可以在这里改。选到另一个 AutoCount 顾客，就会和那个顾客合并。</span>
      </div>
      <div className="field">
        <label htmlFor="wk-p">WhatsApp 电话（选填）</label>
        <input id="wk-p" className="input num" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="例如：012-345 6789" />
        {ac && cust!.phone && <span className="small muted">AutoCount 电话：{cust!.phone}。这里留空就用 AutoCount 的电话。</span>}
      </div>
      {err && <span className="small" role="alert" style={{ color: 'var(--red-ink)' }}>{err}</span>}
      {blocked && <span className="small" role="alert" style={{ color: 'var(--red-ink)' }}>{blocked}</span>}
      {busy && <span className="small" role="status">{busy}</span>}
      <div className="dlgfoot">
        {role === 'admin' && <button className="btn ghost danger" type="button" style={{ marginRight: 'auto' }} disabled={!!busy} onClick={remove}><Icon name="trash" />删除顾客</button>}
        <button className="btn ghost" type="button" disabled={!!busy} onClick={onClose}>取消</button>
        <button className="btn" type="button" disabled={!!busy} onClick={save}>{renaming ? '改名并保存' : '保存'}</button>
      </div>
    </Modal>
  );
}
