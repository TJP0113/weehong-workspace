/* 通知内容：每种推送通知的标题和内文，管理员自己改；没改的用系统默认（notifyTemplates.ts）。 */
import { useMemo, useRef, useState } from 'react';
import { useUi } from '../../components/ui';
import { useApp } from '../../lib/app';
import { friendlyError } from '../../lib/friendlyError';
import { useUnsaved } from '../../lib/useUnsaved';
import { NOTIFY_DEFS, NOTIFY_SAMPLE, defaultText, fillNotifyIn, showTags, storeTags, tagLabel, templateIn, type NotifyDef, type NotifyTemplates } from '../../lib/notifyTemplates';
import { tr } from '../../lib/autoTranslate';
import { usePrefs } from '../../lib/prefs';
import { store } from '../../lib/store';

const GROUPS = [...new Set(NOTIFY_DEFS.map((d) => d.group))];

export function NotifyTemplatesCard() {
  const { general, can } = useApp();
  const { toast } = useUi();
  const [{ lang }] = usePrefs();
  const edit = can('settings.edit');
  const [all, setAll] = useState<NotifyTemplates>(() => ({ ...(general.notifyTemplates || {}) }));
  const [group, setGroup] = useState<NotifyDef['group']>('工作表');
  const [key, setKey] = useState('ws.repaired');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const focus = useRef<'title' | 'body'>('body');
  const tRef = useRef<HTMLInputElement>(null);
  const bRef = useRef<HTMLTextAreaElement>(null);

  // 存的是 {状态}，栏位里按画面语言显示成 {Status}
  const def = NOTIFY_DEFS.find((d) => d.key === key)!;
  const title = all[key]?.title ?? def.title, body = all[key]?.body ?? def.body;
  // 没改过的栏位显示画面语言的默认文字；栏位清空时照样留空
  const shown = templateIn(key, { [key]: { title, body } }, lang);
  const titleShown = title.trim() ? showTags(shown.title, lang) : title, bodyShown = body.trim() ? showTags(shown.body, lang) : body;
  const isCustom = (d: NotifyDef) => { const s = all[d.key]; return !!s && ((s.title ?? d.title) !== d.title || (s.body ?? d.body) !== d.body); };
  const dirty = useMemo(() => JSON.stringify(clean(all)) !== JSON.stringify(clean(general.notifyTemplates || {})), [all, general.notifyTemplates]);
  useUnsaved(edit && dirty);
  const set = (part: 'title' | 'body', v: string) => {
    const s = storeTags(v, lang);
    // 改回和默认一样就当作没改过，其他语言的人才会继续收到自己语言的默认文字
    setAll((a) => ({ ...a, [key]: { title, body, [part]: s === defaultText(key, lang)[part] ? def[part] : s } }));
  };

  const insert = (tag: string) => {
    const part = focus.current;
    const el = part === 'title' ? tRef.current : bRef.current;
    const cur = part === 'title' ? titleShown : bodyShown;
    const at = el?.selectionStart ?? cur.length, end = el?.selectionEnd ?? cur.length;
    const label = tagLabel(tag, lang);
    set(part, cur.slice(0, at) + `{${label}}` + cur.slice(end));
    requestAnimationFrame(() => { if (el) { el.focus(); const p = at + label.length + 2; el.setSelectionRange(p, p); } });
  };
  const pick = (d: NotifyDef) => setKey(d.key);
  const pickGroup = (g: NotifyDef['group']) => { setGroup(g); setKey(NOTIFY_DEFS.find((d) => d.group === g)!.key); };

  const save = async () => {
    setBusy(true); setErr('');
    try {
      const c = clean(all);
      await store.update('settings/general', { notifyTemplates: c }).catch(() => store.set('settings/general', { notifyTemplates: c }, true));
      setAll(c);
      toast('已保存通知内容，之后发出的通知会用新的文字');
    } catch (x) { setErr(friendlyError(x)); }
    setBusy(false);
  };

  const pvTitle = fillNotifyIn(titleShown.trim() ? shown.title : '', NOTIFY_SAMPLE, lang, tr) || fillNotifyIn(defaultText(key, lang).title, NOTIFY_SAMPLE, lang, tr);
  const pvBody = fillNotifyIn(bodyShown.trim() ? shown.body : defaultText(key, lang).body, NOTIFY_SAMPLE, lang, tr);
  const items = NOTIFY_DEFS.filter((d) => d.group === group);

  return (
    <section className="card">
      <div className="col" style={{ gap: 4 }}>
        <h2>通知内容</h2>
        <span className="k">手机和电脑弹出的通知用这里的文字。大括号里的资料会自动换成真的内容，没有资料就省略；没改过的通知和状态会跟着收件人的语言，改过的句子照你写的发。</span>
      </div>
      <div className="field"><span className="lbl">类别</span>
        <div className="seg" role="tablist" aria-label="类别">{GROUPS.map((g) => <button key={g} type="button" role="tab" aria-selected={group === g} className={group === g ? 'on' : ''} onClick={() => pickGroup(g)}>{g}{NOTIFY_DEFS.some((d) => d.group === g && isCustom(d)) ? ' •' : ''}</button>)}</div>
      </div>
      <div className="ntlist" role="listbox" aria-label="通知">
        {items.map((d) => <button key={d.key} type="button" role="option" aria-selected={key === d.key} className={`ntrow ${key === d.key ? 'on' : ''}`} onClick={() => pick(d)}>
          <span className="ntname">{d.label}</span>
          <span className="small muted">{d.to}</span>
          {isCustom(d) && <span className="choice-role">已修改</span>}
        </button>)}
      </div>

      <div className="ntedit">
        <div className="field">
          <label htmlFor="nt-title">标题</label>
          <input id="nt-title" ref={tRef} data-nocaps className="input" disabled={!edit} value={titleShown} onFocus={() => { focus.current = 'title'; }} onChange={(e) => set('title', e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="nt-body">内文</label>
          <textarea id="nt-body" ref={bRef} data-nocaps className="input autogrow" rows={3} disabled={!edit} value={bodyShown} onFocus={() => { focus.current = 'body'; }} onChange={(e) => set('body', e.target.value)} />
        </div>
        {edit && <div className="chips" role="group" aria-label="插入资料">
          <span className="small muted">插入到游标位置：</span>
          {def.vars.map((v) => <button key={v} type="button" className="btn ghost sm notranslate" translate="no" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(v)}>{tagLabel(v, lang)}</button>)}
        </div>}
        <div className="field"><span className="lbl">预览（示范资料）</span>
          <div className="ntpreview notranslate" translate="no" aria-live="polite">
            <img src="/icon-192.png" alt="" width={38} height={38} />
            <div className="ntpv-txt"><b>{pvTitle}</b>{pvBody && <span>{pvBody}</span>}</div>
            <span className="ntpv-time">{tr('现在', lang)}</span>
          </div>
        </div>
      </div>

      {err && <div className="small" role="alert" style={{ color: 'var(--red-ink, #B42318)' }}>{err}</div>}
      {edit && <div className="chips">
        <button className="btn" type="button" disabled={!dirty || busy} onClick={save}>{busy ? '保存中…' : '保存通知内容'}</button>
        {isCustom(def) && <button className="btn ghost" type="button" onClick={() => setAll((a) => { const n = { ...a }; delete n[key]; return n; })}>这一则恢复默认</button>}
      </div>}
    </section>
  );
}

/** 只保存和默认不一样的那几则 */
function clean(all: NotifyTemplates): NotifyTemplates {
  const out: NotifyTemplates = {};
  for (const d of NOTIFY_DEFS) {
    const s = all[d.key];
    if (!s) continue;
    const t = s.title ?? d.title, b = s.body ?? d.body;
    if (t !== d.title || b !== d.body) out[d.key] = { title: t, body: b };
  }
  return out;
}
