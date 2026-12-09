/* 页面出错时不再整页空白：保留左边选单，显示出错原因和重新载入按钮 */
import { Component, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from './Icon';

export class PageError extends Component<{ children: ReactNode; root?: boolean }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  componentDidCatch(err: Error) { console.error('页面出错', err); }
  render() {
    const { err } = this.state;
    if (!err) return this.props.children;
    return (
      <section className="card pagenote warn" role="alert">
        <span className="pagenote-icon" aria-hidden="true"><Icon name="warn" size={22} /></span>
        <h1>这个页面打不开</h1>
        <p className="muted">请先按「重新载入」。如果还是打不开，把下面这行截图发给负责系统的人。</p>
        <code className="pagenote-code notranslate">{err.message || String(err)}</code>
        <div className="pagenote-acts">
          <button className="btn" type="button" onClick={() => location.reload()}>重新载入</button>
          {this.props.root ? <a className="btn ghost" href="/">回到我的工作</a> : <Link className="btn ghost" to="/" onClick={() => this.setState({ err: null })}>回到我的工作</Link>}
        </div>
      </section>
    );
  }
}
