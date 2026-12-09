/* 页面出错时不再整页空白：保留左边选单，显示出错原因和重新载入按钮 */
import { Component, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

export class PageError extends Component<{ children: ReactNode; root?: boolean }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  componentDidCatch(err: Error) { console.error('页面出错', err); }
  render() {
    const { err } = this.state;
    if (!err) return this.props.children;
    return (
      <section className="card" role="alert" style={{ maxWidth: 640, margin: '40px auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ margin: 0 }}>这个页面打不开</h2>
        <p className="muted" style={{ margin: 0 }}>请先按「重新载入」。如果还是打不开，把下面这行截图发给负责系统的人。</p>
        <code className="small" style={{ background: 'var(--card2)', border: '1px solid var(--line)', borderRadius: 10, padding: '8px 10px', wordBreak: 'break-word' }}>{err.message || String(err)}</code>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn" type="button" onClick={() => location.reload()}>重新载入</button>
          {this.props.root ? <a className="btn ghost" href="/">回到我的工作</a> : <Link className="btn ghost" to="/" onClick={() => this.setState({ err: null })}>回到我的工作</Link>}
        </div>
      </section>
    );
  }
}
