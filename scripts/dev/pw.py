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
    pg.evaluate("localStorage.removeItem('weehong-demo-user')")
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
