/* 仓库 · 常用单位：加入零件时，单位（UOM）的下拉选项。可以加、删、排顺序（第一个是默认单位） */
import { useState } from 'react';
import { useApp } from '../lib/app';
import { store } from '../lib/store';
import { Icon } from './Icon';
import { Modal, useUi } from './ui';

export function UomManager({ onClose }: { onClose: () => void }) {
  const { uoms } = useApp();
  const { toast } = useUi();
  const [list, setList] = useState<string[]>(uoms);
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const add = () => {
    const u = v.trim().toUpperCase();
    if (!u) return;
    if (!list.includes(u)) setList([...list, u]);
    setV('');
  };
  const first = (u: string) => setList([u, ...list.filter((x) => x !== u)]);
  const save = async () => {
    setBusy(true);
    try { await store.set('settings/uoms', { list }); toast('已保存常用单位'); onClose(); } finally { setBusy(false); }
  };
  return (
    <Modal title="常用单位（UOM）" sub="加入零件时可以直接点选；也可以自己打别的单位" onClose={onClose}>
      <div className="uomlist" role="list">
        {list.map((u, i) => (
          <span key={u} className={`uomchip ${i === 0 ? 'first' : ''}`} role="listitem">
            <button type="button" className="uomchip-name" title={i === 0 ? '默认单位' : '设为默认单位'} onClick={() => first(u)}>{u}{i === 0 && <small>默认</small>}</button>
            <button type="button" className="uomchip-x" aria-label={`删除 ${u}`} onClick={() => setList(list.filter((x) => x !== u))}><Icon name="x" size={13} /></button>
          </span>
        ))}
        {list.length === 0 && <span className="small muted">还没有常用单位</span>}
      </div>
      <form className="uomadd" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input className="input" value={v} onChange={(e) => setV(e.target.value.toUpperCase())} placeholder="新单位，例如 BOX" aria-label="新单位" />
        <button className="btn ghost" type="submit" disabled={!v.trim()}><Icon name="plus" />加入</button>
      </form>
      <span className="small muted">点单位名称可以设为默认单位（加入零件时预先填好）。</span>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
        <button className="btn ghost" type="button" onClick={onClose}>取消</button>
        <button className="btn" type="button" disabled={busy || list.length === 0} onClick={save}>保存</button>
      </div>
    </Modal>
  );
}
