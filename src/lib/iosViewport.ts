// iOS 26（主屏幕 App 和 Safari）的系统 bug：打开键盘再收起后，画面高度没有还原，
// 固定在底部的导航会浮到画面中间，下面露出一条底色。
// 做法：记住见过的最大高度；键盘收起后高度还是变小，就把整页外框暂时隐藏再显示，
// 逼 WebKit 重新量一次画面高度（滚动位置保留）。Safari 的 offsetTop 没归零时，原地滚一下让它归位。

const isIOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function typing(el: Element | null) {
  if (!el) return false;
  const t = el.tagName;
  return t === 'TEXTAREA' || t === 'SELECT' || (t === 'INPUT' && !['button', 'checkbox', 'radio', 'submit', 'file', 'range', 'color'].includes((el as HTMLInputElement).type)) || (el as HTMLElement).isContentEditable;
}

export function installIosViewportFix() {
  if (!isIOS) return;
  let maxH = window.innerHeight;
  let lastW = window.innerWidth;
  let timer = 0;

  window.addEventListener('resize', () => {
    // 转向（宽度变了）才重设最大值
    if (window.innerWidth !== lastW) { lastW = window.innerWidth; maxH = window.innerHeight; return; }
    if (!typing(document.activeElement)) maxH = Math.max(maxH, window.innerHeight);
  });

  const repair = () => {
    if (typing(document.activeElement)) return; // 又在打字，键盘还在
    const vv = window.visualViewport;
    if (window.innerHeight < maxH - 4) {
      const el = (document.querySelector('.shell') as HTMLElement | null) || document.body;
      const x = window.scrollX, y = window.scrollY;
      const prev = el.style.display;
      el.style.display = 'none';
      void el.offsetHeight; // 强制重新排版
      el.style.display = prev;
      window.scrollTo(x, y);
    } else if (vv && vv.offsetTop > 0) {
      window.scrollTo(window.scrollX, window.scrollY);
    }
  };

  document.addEventListener('focusout', (e) => {
    if (!typing(e.target as Element)) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => { repair(); window.setTimeout(repair, 350); }, 140);
  });
  // 切回 App 时也检查一次
  document.addEventListener('visibilitychange', () => { if (!document.hidden) window.setTimeout(repair, 200); });
}
