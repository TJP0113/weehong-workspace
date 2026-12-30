import { useState } from 'react';
import { Icon } from '../components/Icon';
import { useApp } from '../lib/app';
import { DEMO_USERS } from '../lib/demo';
import { DEMO } from '../lib/firebase';
import { resetDemo, restartReads, retryReads } from '../lib/store';
import { roleLabel } from '../lib/types';
import { friendlyError } from '../lib/friendlyError';
import { setPrefs, usePrefs, type Lang } from '../lib/prefs';

/** 登录前也能换语言（不用先登录再到设置里找） */
function LangSwitch() {
  const [{ lang }] = usePrefs();
  return (
    <div className="loginlang notranslate" translate="no" role="group" aria-label="Language 语言 Bahasa">
      {([['zh', '中文'], ['en', 'English'], ['ms', 'Bahasa Melayu']] as [Lang, string][]).map(([k, l]) => (
        <button key={k} type="button" aria-pressed={lang === k} className={lang === k ? 'on' : ''} lang={k === 'zh' ? 'zh-Hans' : k} onClick={() => { if (lang !== k) { setPrefs({ lang: k }); location.reload(); } }}>{l}</button>
      ))}
    </div>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <section className="card" style={{ width: '100%', maxWidth: 460, padding: '40px 36px', gap: 24, border: '1px solid var(--line2)' }}>
        <div className="brand"><img className="logo-dark" src="/logo-white.png" alt="WEE HONG" style={{ height: 72 }} /><img className="logo-light" src="/logo-color.png" alt="WEE HONG" style={{ height: 72 }} /></div>
        <LangSwitch />
        {children}
        <a className="small muted" href="/privacy.html" style={{ alignSelf: 'center' }}>隐私权政策</a>
      </section>
    </div>
  );
}

export default function Login() {
  const { signIn } = useApp();
  const [err, setErr] = useState('');
  const [going, setGoing] = useState(false);
  const google = async () => {
    setErr(''); setGoing(true);
    try { await signIn(); } catch (e) { setErr(authMsg(e)); }
    setGoing(false);
  };
  if (DEMO) {
    return (
      <Frame>
        <div className="col" style={{ gap: 8 }}>
          <h1 style={{ fontSize: '1.75rem' }}>维修工作表系统 · 示范</h1>
          <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>这是示范版，资料只存在这个浏览器里。选一个身份进入试用：</p>
        </div>
        <div className="col" style={{ gap: 8 }}>
          {DEMO_USERS.map((u) => (
            <button key={u.email} className="btn ghost" style={{ justifyContent: 'space-between', minHeight: 52 }} type="button" onClick={() => signIn(u.email)}>
              <span>{u.name}</span><span className="muted">{roleLabel(u.role)}</span>
            </button>
          ))}
        </div>
        <button className="btn ghost sm" type="button" onClick={() => { resetDemo(); location.reload(); }}>重置示范资料</button>
      </Frame>
    );
  }
  return (
    <Frame>
      <div className="col" style={{ gap: 8 }}>
        <h1 style={{ fontSize: '1.75rem' }}>登录维修工作表系统</h1>
        <p className="muted" style={{ margin: 0 }}>用 Google 账号，或用 email + 密码登录。</p>
      </div>
      <button className="btn big" type="button" disabled={going} aria-busy={going || undefined} style={{ background: '#fff', color: '#1A1A1D' }} onClick={google}>
        <Icon name="user" size={20} /> {going ? '登录中…' : '使用 Google 账号登录'}
      </button>
      {err && <p role="alert" style={{ color: 'var(--red-ink)', margin: 0 }}>{err}</p>}
      <div className="logindiv" aria-hidden="true"><span>或用 email 登录</span></div>
      <PasswordLogin />
      <div className="sub" style={{ display: 'flex', gap: 12 }}>
        <Icon name="lock" size={18} style={{ marginTop: 2, color: 'var(--muted)' }} />
        <span className="small muted" style={{ lineHeight: 1.6 }}>只有管理员加入“人员名单”的 email 才能登录。无法登录请联系管理员。</span>
      </div>
    </Frame>
  );
}

/** Firebase 登录错误换成员工看得懂的话 */
function authMsg(e: any): string {
  const c = e?.code || '';
  if (c === 'auth/invalid-credential' || c === 'auth/wrong-password' || c === 'auth/user-not-found') return 'email 或密码不对。第一次用 email 登录，请先按「第一次使用 / 忘记密码」设定密码。';
  if (c === 'auth/invalid-email') return 'email 格式不对，请检查一下';
  if (c === 'auth/weak-password') return '密码太短，至少要 6 个字';
  if (c === 'auth/too-many-requests') return '试太多次了，请过几分钟再试，或按「忘记密码」重设';
  if (c === 'auth/network-request-failed') return '连不上网络，请检查网络后再试';
  if (c === 'auth/operation-not-allowed') return '系统还没开启 email + 密码登录，请联系管理员';
  if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') return '';
  return friendlyError(e, '登录失败，请再试一次');
}

/** email + 密码：登录；第一次使用就设定密码（寄验证信）；忘记密码寄重设信 */
function PasswordLogin() {
  const { signInPassword, setupPassword, resetPassword } = useApp();
  const [mode, setMode] = useState<'login' | 'setup' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const go = (m: typeof mode) => { setMode(m); setErr(''); setMsg(''); setPw(''); setPw2(''); };
  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setErr(''); setMsg('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setErr('请输入正确的 email'); return; }
    if (mode !== 'reset' && pw.length < 6) { setErr('密码至少要 6 个字'); return; }
    if (mode === 'setup' && pw !== pw2) { setErr('两次输入的密码不一样'); return; }
    setBusy(true);
    try {
      if (mode === 'login') await signInPassword(email, pw);
      else if (mode === 'setup') setMsg(await setupPassword(email, pw));
      else { await resetPassword(email); setMsg(`如果 ${email.trim()} 有账号，重设密码的信已经寄出，请打开邮箱按信里的链接。`); }
    } catch (e) { setErr(authMsg(e)); }
    setBusy(false);
  };
  return (
    <form className="col" style={{ gap: 12 }} onSubmit={submit} noValidate>
      {mode !== 'login' && <h2 style={{ fontSize: '1.1rem', margin: 0 }}>{mode === 'setup' ? '第一次使用：设定密码' : '忘记密码'}</h2>}
      <div className="field"><label htmlFor="lg-e">Email</label>
        <input id="lg-e" className="input" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="例如：ali@gmail.com" /></div>
      {mode !== 'reset' && <div className="field"><label htmlFor="lg-p">{mode === 'setup' ? '设定密码（至少 6 个字）' : '密码'}</label>
        <div className="pwbox"><input id="lg-p" className="input" type={show ? 'text' : 'password'} data-nocaps autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete={mode === 'setup' ? 'new-password' : 'current-password'} value={pw} onChange={(e) => setPw(e.target.value)} />
          <button className="linkbtn lglink" type="button" aria-pressed={show} onClick={() => setShow(!show)}>{show ? '隐藏密码' : '显示密码'}</button></div></div>}
      {mode === 'setup' && <div className="field"><label htmlFor="lg-p2">再输入一次密码</label>
        <input id="lg-p2" className="input" type={show ? 'text' : 'password'} data-nocaps autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>}
      {err && <p role="alert" style={{ color: 'var(--red-ink)', margin: 0 }}>{err}</p>}
      {msg && <p role="status" className="sub small" style={{ margin: 0, lineHeight: 1.6 }}>{msg}</p>}
      <button className="btn big" type="submit" disabled={busy}>
        {busy ? '请稍候…' : mode === 'login' ? '登录' : mode === 'setup' ? '设定密码并寄验证信' : '寄重设密码的信'}
      </button>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        {mode === 'login'
          ? <><button className="linkbtn lglink" type="button" onClick={() => go('setup')}>第一次使用</button><button className="linkbtn lglink" type="button" onClick={() => go('reset')}>忘记密码</button></>
          : <button className="linkbtn lglink" type="button" onClick={() => go('login')}>返回登录</button>}
      </div>
    </form>
  );
}

/** 用 email + 密码设了账号，但还没点验证信 */
export function VerifyEmail() {
  const { authUser, resendVerify, recheckVerify, signOut } = useApp();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Frame>
      <div className="col" style={{ gap: 8 }}>
        <h1 style={{ fontSize: '1.6rem' }}>请先验证你的 email</h1>
        <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>验证信已经寄到 <b style={{ color: 'var(--ink)' }}>{authUser?.email}</b>。打开邮箱，点信里的链接，再回来按下面的按钮。找不到信的话，看一下垃圾邮件。</p>
      </div>
      <button className="btn big" type="button" disabled={busy} onClick={async () => {
        setBusy(true); setMsg('');
        try { if (!(await recheckVerify())) setMsg('还没有验证。请先点验证信里的链接，再按一次。'); } catch (e) { setMsg(authMsg(e)); }
        setBusy(false);
      }}>我已经验证了</button>
      {msg && <p role="status" className="small" style={{ margin: 0, color: 'var(--amber-ink)' }}>{msg}</p>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="btn ghost" type="button" onClick={async () => { try { await resendVerify(); setMsg('已再寄一次验证信'); } catch (e) { setMsg(authMsg(e)); } }}>再寄一次验证信</button>
        <button className="btn ghost" type="button" onClick={() => signOut()}>换一个账号</button>
      </div>
    </Frame>
  );
}

export function NoAccess() {
  const { authUser, signOut } = useApp();
  const [checking, setChecking] = useState(false);
  // 重新读名单（不用登出）：管理员刚加好、或之前的读取卡住时用
  const recheck = () => { setChecking(true); restartReads((k) => k.includes('users/')); retryReads(); setTimeout(() => setChecking(false), 2500); };
  return (
    <Frame>
      <div className="col" style={{ gap: 8 }}>
        <h1 style={{ fontSize: '1.6rem' }}>这个账号还没有权限</h1>
        <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}><b style={{ color: 'var(--ink)' }}>{authUser?.email}</b> 不在人员名单里，或已被停用。请管理员到“设置 · 人员与权限”加入这个 email。</p>
      </div>
      <button className="btn" type="button" disabled={checking} onClick={recheck}>{checking ? '检查中…' : '管理员加好了，重新检查'}</button>
      <button className="btn ghost" type="button" onClick={() => signOut()}>换一个账号</button>
    </Frame>
  );
}
