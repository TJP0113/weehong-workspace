/* 设置 · 备份与还原：只有管理员。下载整个系统的资料；出问题时上传备份，回到备份当时的进度 */
import { useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { useUi } from '../../components/ui';
import { useApp } from '../../lib/app';
import { friendlyError } from '../../lib/friendlyError';
import { download, exportAll, markBackup, readFile, restore, summary, type BackupFile } from '../../lib/backup';
import { setMaintenance } from '../../lib/maintenance';
import { useDoc } from '../../lib/store';
import { fmtTime } from '../../lib/utils';

type Prog = { text: string; done?: number; total?: number } | null;

export default function BackupSettings() {
  const { role, staff, maintenance } = useApp();
  const { toast, confirm } = useUi();
  const last = useDoc<{ at: string; byName: string; count: number }>(role === 'admin' ? 'settings/backup' : null);
  const [prog, setProg] = useState<Prog>(null);
  const [file, setFile] = useState<BackupFile | null>(null);
  const [fileName, setFileName] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  if (role !== 'admin') return <section className="card"><h2>备份与还原</h2><p className="muted" style={{ margin: 0 }}>只有管理员可以备份或还原资料。</p></section>;
  const busy = !!prog;
  const onProg = (text: string, done?: number, total?: number) => setProg({ text, done, total });

  const doBackup = async () => {
    onProg('准备中');
    try {
      const f = await exportAll(staff!, onProg);
      download(f);
      await markBackup(f, staff!).catch(() => undefined);
      toast(`已下载备份，共 ${f.docs.length} 笔资料`);
    } catch (e) { toast(friendlyError(e, '没有备份成功，请再试一次'), undefined, 'error'); }
    setProg(null);
  };

  const pick = async (f?: File) => {
    if (!f) return;
    try { setFile(await readFile(f)); setFileName(f.name); } catch (e) { setFile(null); toast(friendlyError(e, '读不到这个备份文件'), undefined, 'error'); }
  };

  const doRestore = async () => {
    if (!file) return;
    const ok = await confirm({
      title: `还原到 ${fmtTime(file.at)} 的资料？`,
      body: `整个系统会回到备份当时的进度：之后新增的资料会删除，之后的修改会改回去。开始前会先自动下载一份现在的资料（以防万一）；还原期间会开启维护模式，其他员工暂时不能使用。你自己的账号不会被改动。`,
      ok: '开始还原', danger: true,
    });
    if (!ok) return;
    const wasOn = !!maintenance?.on;
    try {
      if (!wasOn) await setMaintenance(true, staff!, '正在还原备份资料，完成后会恢复。', '');
      const r = await restore(file, staff!, onProg);
      toast(`已还原到 ${fmtTime(file.at)}：写回 ${r.written} 笔，删除 ${r.deleted} 笔`);
      setFile(null); setFileName('');
    } catch (e) {
      toast(`还原没有完成：${friendlyError(e, '出错了')}。现在的资料已经先下载了，可以再试一次。`, undefined, 'error');
    } finally {
      if (!wasOn) await setMaintenance(false, staff!, '', '').catch(() => undefined);
      setProg(null);
    }
  };

  const pct = prog?.total ? Math.round(((prog.done || 0) / prog.total) * 100) : null;
  return (
    <>
      <section className="card setform" aria-labelledby="bk-h">
        <div className="col" style={{ gap: 4 }}>
          <h2 id="bk-h">下载备份</h2>
          <span className="k">把整个系统的资料下载成一个文件（工作表、零件、验车、顾客、租赁、运输、人员和设置）。建议每个礼拜下载一次，存在电脑或 Google Drive。</span>
        </div>
        <p className="small muted" style={{ margin: 0 }}>维修照片不在备份文件里；备份文件记着照片的位置，还原后照片照样看得到。</p>
        <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <button className="btn" type="button" disabled={busy} onClick={doBackup}><Icon name="download" />下载备份</button>
          <span className="small muted">{last ? `上次备份：${fmtTime(last.at)} · ${last.byName} · ${last.count} 笔` : '还没有备份过'}</span>
        </div>
      </section>

      <section className="card setform" aria-labelledby="rs-h">
        <div className="col" style={{ gap: 4 }}>
          <h2 id="rs-h">从备份还原</h2>
          <span className="k">系统资料出问题时，上传之前下载的备份文件，整个系统回到备份当时的进度。</span>
        </div>
        <input ref={ref} type="file" accept=".json,application/json" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        {file ? (
          <div className="col" style={{ gap: 10 }}>
            <div className="bkfile">
              <b>{fileName}</b>
              <span className="small">{fmtTime(file.at)} 由 {file.by} 备份 · 共 {file.docs.length} 笔</span>
              <ul className="bkcount">
                {summary(file).map((x) => <li key={x.k}><span>{x.label}</span><b className="num">{x.n}</b></li>)}
              </ul>
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button className="btn danger" type="button" disabled={busy} onClick={doRestore}><Icon name="sync" />还原到这个时间点</button>
              <button className="btn ghost" type="button" disabled={busy} onClick={() => { setFile(null); setFileName(''); }}>换一个文件</button>
            </div>
          </div>
        ) : (
          <div><button className="btn ghost" type="button" disabled={busy} onClick={() => ref.current?.click()}><Icon name="folder" />选择备份文件</button></div>
        )}
      </section>

      {prog && (
        <section className="card" role="status" aria-live="polite">
          <div className="col" style={{ gap: 8 }}>
            <b>{prog.text}{pct !== null ? ` · ${pct}%` : '…'}</b>
            <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}><i style={{ width: `${pct ?? 8}%` }} /></div>
            <span className="small muted">请不要关掉这个页面。</span>
          </div>
        </section>
      )}
    </>
  );
}
