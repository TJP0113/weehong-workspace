"""Playwright 测试辅助（示范模式，配合 scripts/dev/preview.sh）。

用法：
  import sys; sys.path.insert(0, 'scripts/dev')
  from pw import browser, login, shot, BASE
  with browser() as (p, launch):
      pg = launch(390, 844)          # 手机；电脑用 launch(1280, 900)
      login(pg, '林', lang='zh')     # 示范帐号：张 管理员 / 陈 货仓 / 林 文员 / 黄、李 维修员
      pg.goto(BASE + '/worksheets'); shot(pg, 'worksheets_m')

浏览器：有 CHROME_PATH（Claude Code 云端环境预装的 Chrome）就用它，不用另外下载 Playwright 浏览器。
"""
import os
from contextlib import contextmanager
from playwright.sync_api import sync_playwright

BASE = os.environ.get('PREVIEW_URL', 'http://localhost:4173')
SHOTS = os.environ.get('SHOTS_DIR', '/tmp/shots')


@contextmanager
def browser():
    with sync_playwright() as p:
        exe = os.environ.get('CHROME_PATH')
        opened = []

        def launch(w=1280, h=900, mobile=None):
            mobile = w < 500 if mobile is None else mobile
            b = p.chromium.launch(**({'executable_path': exe} if exe and os.path.exists(exe) else {}))
            opened.append(b)
            pg = b.new_page(viewport={'width': w, 'height': h}, is_mobile=mobile, has_touch=mobile)
            pg.errors = []
            pg.on('pageerror', lambda e: pg.errors.append(str(e)))
            return pg

        try:
            yield p, launch
        finally:
            for b in opened:
                b.close()


def login(pg, name, lang='zh'):
    """示范模式登录：在登录页按示范帐号的名字。"""
    pg.goto(BASE + '/'); pg.wait_for_timeout(600)
    pg.evaluate("l => localStorage.setItem('weehong-prefs', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('weehong-prefs')||'{}'),{lang:l})))", lang)
    pg.evaluate("localStorage.removeItem('weehong-demo-user'); sessionStorage.removeItem('weehong-demo-user')")
    pg.reload(); pg.wait_for_timeout(900)
    pg.get_by_role('button').filter(has_text=name).first.click(); pg.wait_for_timeout(1200)


def shot(pg, name, full=False):
    os.makedirs(SHOTS, exist_ok=True)
    path = os.path.join(SHOTS, f'{name}.png')
    pg.screenshot(path=path, full_page=full)
    return path


def overflow(pg):
    """横向溢出的像素（0 才对）。"""
    return pg.evaluate('document.documentElement.scrollWidth - innerWidth')


def squashed(pg):
    """被压扁的元素（空清单才对）：flex 直排容器里，子元素的内容比它本身高，而它不是用来上下捲动的。
    常见原因：可横向滑动的 .seg / .tabs（overflow-x: auto）放在会捲动的弹窗 / 侧栏里，min-height 变 0 被压成一条线。
    修法：在那个容器加 `> * { flex-shrink: 0; }`，或给元素 flex: none。"""
    return pg.evaluate("""() => [...document.querySelectorAll('body *')].filter((el) => {
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false;
      const s = getComputedStyle(el), p = el.parentElement && getComputedStyle(el.parentElement);
      if (!p || !p.display.includes('flex') || !p.flexDirection.startsWith('column')) return false;
      if (s.overflowY === 'visible' || el.scrollHeight - el.clientHeight < 4) return false;
      // 本来就设计成上下捲动的（有 max-height 或 flex: 1 撑满）不算
      return s.maxHeight === 'none' && parseFloat(s.flexGrow) === 0 && parseFloat(s.flexShrink) > 0;
    }).map((el) => el.tagName.toLowerCase() + '.' + [...el.classList].join('.') + ' ' + Math.round(el.clientHeight) + '/' + el.scrollHeight + 'px')""")


# 共用：真正看得到的文字（祖先透明、visibility hidden、收起来的选单、只给读屏的 .sr 都不算）
_VISIBLE_TEXT = """
  const shown = (el) => {
    if (el.closest('[aria-hidden="true"], [inert], svg, option, script, style, template')) return false;
    const det = el.closest('details:not([open])'); if (det && !el.closest('summary')) return false; // 收起来的 <details>
    for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.15 || s.contentVisibility === 'hidden') return false;
      if (s.clip && s.clip !== 'auto' || (s.clipPath && s.clipPath.startsWith('inset(50%'))) return false;
      const r = a.getBoundingClientRect(); if (r.width <= 1 || r.height <= 1) return false;
    }
    return true;
  };
  const texts = (root) => {
    const out = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode());) {
      if (!n.textContent.trim()) continue;
      const el = n.parentElement; if (!el || !shown(el)) continue;
      const r = document.createRange(); r.selectNodeContents(n);
      out.push({ n, el, r });
    }
    return out;
  };
  // 固定 / 黏住的元素（底部导航、工具列、弹窗）自成一层：底下的内容捲过去被盖住是正常的
  const layerOf = (e) => { for (let a = e; a; a = a.parentElement) { const p = getComputedStyle(a).position; if (p === 'fixed' || p === 'sticky') return a; } return null; };
  const name = (e) => e.tagName.toLowerCase() + '.' + [...e.classList].join('.');
  // 故意叠在角落的小数字徽章
  const badge = (e) => !!e.closest('.count, .bi, .badge, .dot, .ndot');
"""


def clipped(pg, scope='body'):
    """文字超出框（空清单才对）：文字跑出会裁切的外框，而且没有「…」。
    修法：让它换行（min-width: 0、overflow-wrap: anywhere），或单行加 text-overflow: ellipsis 并能看到全文。"""
    return pg.evaluate("(scope) => {" + _VISIBLE_TEXT + """
      const out = [];
      const seen = new Set();
      for (const { n, el, r } of texts(document.querySelector(scope) || document.body)) {
        if (seen.has(el)) continue;
        const t = r.getBoundingClientRect(); if (!t.width || !t.height) continue;
        for (let a = el; a && a !== document.body; a = a.parentElement) {
          const as = getComputedStyle(a);
          const cx = ['hidden', 'clip'].includes(as.overflowX), cy = ['hidden', 'clip'].includes(as.overflowY);
          const sx = ['auto', 'scroll'].includes(as.overflowX);
          if (sx) break; // 本来就可以横向滑动
          if (!cx && !cy) continue;
          if (as.textOverflow === 'ellipsis' || getComputedStyle(el).textOverflow === 'ellipsis') break;
          if (+as.webkitLineClamp > 0 || +getComputedStyle(el).webkitLineClamp > 0) break;
          const b = a.getBoundingClientRect();
          const over = Math.max(cx ? Math.max(b.left - t.left, t.right - b.right) : 0, cy ? Math.max(b.top - t.top, t.bottom - b.bottom) : 0);
          if (over > 2) { seen.add(el); out.push(`${name(el)} 「${n.textContent.trim().slice(0, 30)}」 超出 ${Math.round(over)}px（被 ${name(a)} 切掉）`); }
          break;
        }
      }
      return out;
    }""", scope)


def overlaps(pg, scope='body'):
    """文字叠在一起 / 被同一层的东西盖住（空清单才对）。
    固定在画面上的东西（底部导航、工具列）盖住捲动中的内容不算；捲到最底还被盖住的另外用 hidden_at_end() 查。"""
    return pg.evaluate("(scope) => {" + _VISIBLE_TEXT + """
      const items = [];
      for (const { n, el, r } of texts(document.querySelector(scope) || document.body)) {
        if (badge(el)) continue;
        for (const t of r.getClientRects()) {
          if (t.width < 2 || t.height < 2 || t.bottom < 0 || t.top > innerHeight || t.right < 0 || t.left > innerWidth) continue;
          items.push({ el, t, text: n.textContent.trim().slice(0, 24), layer: layerOf(el) });
        }
      }
      const out = new Set();
      for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
        const A = items[i], B = items[j];
        if (A.el === B.el || A.layer !== B.layer) continue;
        const w = Math.min(A.t.right, B.t.right) - Math.max(A.t.left, B.t.left), h = Math.min(A.t.bottom, B.t.bottom) - Math.max(A.t.top, B.t.top);
        if (w <= 1 || h <= 1) continue;
        const small = Math.min(A.t.width * A.t.height, B.t.width * B.t.height);
        if (w * h > small * 0.25) out.add(`叠在一起：「${A.text}」(${name(A.el)}) 和「${B.text}」(${name(B.el)})`);
      }
      for (const it of items) {
        const x = it.t.left + it.t.width / 2, y = it.t.top + it.t.height / 2;
        const hit = document.elementFromPoint(x, y);
        if (!hit || hit === it.el || it.el.contains(hit) || hit.contains(it.el) || badge(hit)) continue;
        const hl = layerOf(hit);
        if (hl !== it.layer) continue; // 别的一层（弹窗、底部导航、黏住的工具列）盖住捲动中的内容不算
        if (hit.closest('.overlay') && !hit.closest('.overlay').contains(it.el)) continue;
        if (hit.closest('.toast, .toasts')) continue;
        out.add(`被盖住：「${it.text}」(${name(it.el)}) 被 ${name(hit)} 盖住`);
      }
      return [...out];
    }""", scope)


def hidden_at_end(pg):
    """捲到最底，内容的最后几行还被底部导航 / 工具列盖住（空清单才对）。"""
    pg.evaluate("""() => { scrollTo(0, document.documentElement.scrollHeight); document.querySelectorAll('.main, .qbody, .dialog').forEach((e) => { e.scrollTop = e.scrollHeight; }); }""")
    pg.wait_for_timeout(250)
    return pg.evaluate("() => {" + _VISIBLE_TEXT + """
      const out = new Set();
      for (const { n, el, r } of texts(document.body)) {
        if (layerOf(el) || badge(el)) continue;
        if (document.querySelector('.qsheet, .overlay')) break; // 开着侧栏 / 弹窗时只查它自己（另外查）
        for (const t of r.getClientRects()) {
          if (t.width < 2 || t.bottom < innerHeight * 0.5 || t.top > innerHeight) continue;
          const hit = document.elementFromPoint(t.left + t.width / 2, Math.min(innerHeight - 1, t.top + t.height / 2));
          if (!hit || hit === el || el.contains(hit) || hit.contains(el)) continue;
          const hl = layerOf(hit); if (!hl || hit.closest('.toast, .toasts, .overlay, .qov')) continue;
          out.add(`捲到底还被盖住：「${n.textContent.trim().slice(0, 24)}」(${name(el)}) 被 ${name(hl)}`);
        }
      }
      return [...out];
    }""")
