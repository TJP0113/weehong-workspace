/* WhatsApp 讯息范本：5 种讯息 × 3 种语言，管理员自己改；空的就用系统默认。 */
import { useRef, useState } from 'react';
import { useUi } from '../../components/ui';
import { useApp } from '../../lib/app';
import { friendlyError } from '../../lib/friendlyError';
import { useUnsaved } from '../../lib/useUnsaved';
import { store } from '../../lib/store';
import { WA_DEFAULTS, WA_KINDS, WA_LANGS, WA_TAGS, waFill, waTemplate, type WaKind, type WaLang, type WaTemplates } from '../../lib/inspection';

const SAMPLE = { customer: 'TNG SUPPLIES', plate: 'WYM 9508', expiry: '2026-12-16', date: '2026-12-15', place: 'PUSPAKOM Tampoi', renew: { insurance: 'done', roadtax: 'done' }, history: [{ result: 'fail', note: 'brake test', date: '2026-12-15' }] } as any;

export function WaTemplatesCard() {
  const { general, can } = useApp();
  const { toast } = useUi();
  const edit = can('settings.edit');
  const [all, setAll] = useState<WaTemplates>({ ...(general.waTemplates as WaTemplates) });
  const [kind, setKind] = useState<WaKind>('expiry');
  const [lang, setLang] = useState<WaLang>('zh');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const key = `${kind}.${lang}` as const;
  const text = waTemplate(kind, lang, all);
  const custom = (k: string) => !!all[k as keyof WaTemplates]?.trim() && all[k as keyof WaTemplates] !== WA_DEFAULTS[k.split('.')[1] as WaLang][k.split('.')[0] as WaKind];
  const dirty = JSON.stringify(all) !== JSON.stringify(general.waTemplates || {});
  useUnsaved(edit && dirty);
  const set = (v: string) => setAll((a) => ({ ...a, [key]: v }));
  const insert = (tag: string) => {
    const el = ta.current;
    const at = el ? el.selectionStart : text.length;
    const end = el ? el.selectionEnd : text.length;
    set(text.slice(0, at) + `{${tag}}` + text.slice(end));
    requestAnimationFrame(() => { if (el) { el.focus(); const p = at + tag.length + 2; el.setSelectionRange(p, p); } });
  };
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const clean: WaTemplates = {};
      for (const [k, v] of Object.entries(all)) if (v && custom(k)) clean[k as keyof WaTemplates] = v;
      // update 会整个换掉 waTemplates（恢复默认的那则才会真的删掉）；还没有设定文件时用 set
      await store.update('settings/general', { waTemplates: clean }).catch(() => store.set('settings/general', { waTemplates: clean }, true));
      setAll(clean);
      toast('已保存讯息范本');
    } catch (x) { setErr(friendlyError(x)); }
    setBusy(false);
  };
  return (
    <section className="card">
      <div className="col" style={{ gap: 4 }}>
        <h2>WhatsApp 讯息范本</h2>
        <span className="k">验车时按「WhatsApp」会带出这里的文字，员工发送前还可以再改。</span>
      </div>
      <div className="field"><span className="lbl">讯息</span>
        <div className="seg" role="tablist" aria-label="讯息">{WA_KINDS.map((x) => <button key={x.k} type="button" role="tab" aria-selected={kind === x.k} className={kind === x.k ? 'on' : ''} onClick={() => setKind(x.k)}>{x.l}{WA_LANGS.some((l) => custom(`${x.k}.${l.k}`)) ? ' •' : ''}</button>)}</div>
      </div>
      <div className="field"><span className="lbl">语言</span>
        <div className="chips" role="group" aria-label="语言">{WA_LANGS.map((x) => <button key={x.k} type="button" aria-pressed={lang === x.k} className={`choice ${lang === x.k ? 'on' : ''}`} onClick={() => setLang(x.k)} translate="no">{x.l}</button>)}</div>
      </div>
      <div className="field">
        <label htmlFor="wa-tpl">内容{custom(key) ? '（已修改）' : '（系统默认）'}</label>
        <textarea id="wa-tpl" data-nocaps ref={ta} className="input autogrow" rows={5} disabled={!edit} value={text} onChange={(e) => set(e.target.value)} />
        {edit && <div className="chips" role="group" aria-label="插入资料">
          <span className="small muted">插入：</span>
          {WA_TAGS.map((t) => <button key={t.k} type="button" className="btn ghost sm" onClick={() => insert(t.k)}>{t.l}</button>)}
        </div>}
        <span className="small muted">「验车地点」和「不通过原因」没有资料时会自动省略。</span>
      </div>
      <div className="field"><span className="lbl">预览（示范资料）</span>
        <div className="wapreview notranslate" translate="no">{waFill(text, SAMPLE, lang)}</div>
      </div>
      {err && <div className="small" role="alert" style={{ color: 'var(--red-ink, #B42318)' }}>{err}</div>}
      {edit && <div className="chips">
        <button className="btn" type="button" disabled={!dirty || busy} onClick={save}>{busy ? '保存中…' : '保存范本'}</button>
        {custom(key) && <button className="btn ghost" type="button" onClick={() => set(WA_DEFAULTS[lang][kind])}>这一则恢复默认</button>}
      </div>}
    </section>
  );
}
