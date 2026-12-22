/* 顾客：搜索 AutoCount 顾客精简索引（不整份载入），没搜索时列出最近进厂的顾客。点进去是顾客页面。 */
import { useMemo, useState } from 'react';
import { t } from '../lib/i18n';
import { AcImportDialog, ImportUndoButton } from '../components/AcImportDialog';
import { Icon } from '../components/Icon';
import { useApp } from '../lib/app';
import { useNavigate } from 'react-router-dom';
import { DarkZone, DSearch, GlassStat, PageHero } from '../components/glass';
import { Rows } from '../components/Rows';
import { Loading } from '../components/ui';
import { customerHref } from '../components/CustomerLink';
import { useBackState } from '../lib/useBackState';
import { qWords, useDebounced } from '../lib/queries';
import { customerPhone, qCustomersByCode, qCustomersByName } from '../lib/customers';
import { useCollection, useCount, useDoc } from '../lib/store';
import type { Customer, Worksheet } from '../lib/types';
import { fmtDate, includesAny } from '../lib/utils';

interface Recent { id: string; name: string; raw?: string; plate: string; last: string; n: number }

export default function Customers() {
  const nav = useNavigate();
  const [q, setQ] = useBackState('cust.q', '');
  const dq = useDebounced(q);
  const on = dq.trim().length >= 1;
  const byName = useCollection<Customer>(on ? 'customers' : null, qCustomersByName(dq, 20));
  const byCode = useCollection<Customer>(on ? 'customers' : null, qCustomersByCode(dq, 10));
  // 名字中间的字（打 ENTERPRISE、货运也找得到）
  const wq = on ? qWords(dq, 20) : null;
  const byWord = useCollection<Customer>(wq ? 'customers' : null, wq || {});
  const hits = on && byName && byCode ? [...new Map([...byName, ...byCode, ...(byWord || []).filter((c) => includesAny([c.name, c.code], dq))].map((c) => [c.id, c])).values()].filter((c) => c.active !== false) : null;
  // nothing typed: customers of the latest 60 worksheets (one small query, never the whole list)
  const latest = useCollection<Worksheet>(on ? null : 'worksheets', { orderBy: ['createdAt', 'desc'], limit: 60 });
  const recent = useMemo(() => {
    const m = new Map<string, Recent>();
    (latest || []).forEach((w) => {
      const n = (w.customer || '').trim();
      if (!n || n === '本公司') return;
      const r = m.get(n);
      if (r) r.n += 1; else m.set(n, { id: n, name: n, raw: w.customer || n, plate: w.plate || w.machineCode || '', last: w.createdAt, n: 1 });
    });
    return [...m.values()];
  }, [latest]);
  const { role } = useApp();
  const [importing, setImporting] = useState(false);
  const imp = useDoc<Record<string, { at: string; by: string }>>('settings/imports');
  const total = useCount('customers', { where: [['active', '==', true]] });
  return (
    <>
      <PageHero label="顾客"
        title={<span translate="no">{t('顾客')}</span>}
        sub="顾客名单从 AutoCount 导出的 Excel 导入。搜索名字或编号，点进去看这个顾客的维修历史、车辆、验车和租赁。"
        kicker={imp?.customers && <span className="datechip">上次导入 {fmtDate(imp.customers.at)} · {imp.customers.by}</span>}
        actions={role === 'admin' && <><button className="btn ghost hide-sm" type="button" onClick={() => setImporting(true)}><Icon name="folder" />从 Excel 导入顾客</button><span className="hide-sm"><ImportUndoButton kind="customers" /></span></>}
        side={<GlassStat title="顾客" items={[{ n: total ?? '…', label: 'AutoCount 顾客' }, { n: recent.length, label: '近期来厂的顾客' }]} />} />
      <DarkZone label="顾客列表" bar={<DSearch value={q} onChange={setQ} placeholder="顾客名字或 AutoCount 编号" />}>
        {on ? (
          !hits ? <Loading /> : hits.length === 0 ? <p className="kd" style={{ margin: 0 }}>AutoCount 名单里没有「{dq.trim()}」开头的顾客</p> : (
            <Rows rows={hits} label="搜索结果" onOpen={(c) => nav(customerHref(c.name))} rowLabel={(c) => `${c.name}，查看顾客资料`}
              cols={[
                { h: '顾客', w: 'minmax(180px, 2fr)', m: 'main', cls: 'b', c: (c) => c.name },
                { h: '编号', w: 'minmax(100px, 0.8fr)', m: 'side', cls: 'k', c: (c) => <span className="num">{c.code || '—'}</span> },
                { h: '电话', w: 'minmax(120px, 1fr)', cls: 'k', c: (c) => <span className="num">{customerPhone(c) || '—'}</span> },
              ]} />
          )
        ) : (
          !latest ? <Loading /> : recent.length === 0 ? <p className="kd" style={{ margin: 0 }}>还没有工作表</p> : (
            <>
              <p className="kd small" style={{ margin: 0 }}>最近进厂的顾客（最近 60 张工作表）</p>
              <Rows rows={recent} label="最近进厂的顾客" onOpen={(r) => nav(customerHref(r.raw || r.name))} rowLabel={(r) => `${r.name}，查看顾客资料`}
                cols={[
                  { h: '顾客', w: 'minmax(180px, 2fr)', m: 'main', cls: 'b', c: (r) => r.name },
                  { h: '最近车辆', w: 'minmax(110px, 1fr)', c: (r) => (r.plate ? <span className="dplate">{r.plate}</span> : '—') },
                  { h: '最近进厂', w: 'minmax(100px, 0.9fr)', m: 'side', cls: 'k', c: (r) => <span className="num">{fmtDate(r.last)}</span> },
                  { h: '近期工作表', w: '90px', cls: 'k', c: (r) => `${r.n} 张` },
                ]} />
            </>
          )
        )}
      </DarkZone>
      {importing && <AcImportDialog kind="customers" onClose={() => setImporting(false)} />}
    </>
  );
}
