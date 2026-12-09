/* 网址打错或那一页已经不存在：说清楚，并给两条出路，不再悄悄跳回首页 */
import { Link, useLocation } from 'react-router-dom';
import { Icon } from '../components/Icon';

export default function NotFound() {
  const { pathname } = useLocation();
  // 网址最后一段像单号或车牌，就帮他带去搜索
  const last = decodeURIComponent(pathname.split('/').filter(Boolean).pop() || '');
  const guess = /^[A-Za-z0-9-]{3,}$/.test(last) ? last : '';
  return (
    <section className="card pagenote" aria-labelledby="nf-h">
      <span className="pagenote-icon" aria-hidden="true"><Icon name="route" size={22} /></span>
      <h1 id="nf-h">找不到这个页面</h1>
      <p className="muted">网址可能打错了，或这一页已经不存在。</p>
      <code className="pagenote-code notranslate">{pathname}</code>
      <div className="pagenote-acts">
        <Link className="btn" to="/">回到我的工作</Link>
        {guess ? <Link className="btn ghost" to={`/search?q=${encodeURIComponent(guess)}`}><Icon name="search" />搜索「{guess}」</Link>
          : <Link className="btn ghost" to="/search"><Icon name="search" />搜索工作表</Link>}
      </div>
    </section>
  );
}
