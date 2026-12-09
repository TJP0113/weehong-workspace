/* 全系统输入自动大写（等于开了 Caps Lock）。
   在 React 读到之前把文字换成大写：用原生的 value setter，React 才会当作一次正常的输入。
   不处理：电邮、密码、网址、数字和日期栏、搜索栏，有链接的内容，以及标了 data-nocaps 的地方（例如设定用的英文代号）。 */
const SKIP = new Set(['email', 'password', 'url', 'number', 'date', 'datetime-local', 'time', 'month', 'week', 'search', 'file', 'checkbox', 'radio', 'range', 'color', 'hidden']);
const inputSet = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
const areaSet = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
const LINK = /https?:\/\/|www\.|maps\.app|waze\.com/i;

function onInput(e: Event) {
  const el = e.target;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
  if ((e as InputEvent).isComposing) return; // 中文输入法还在选字
  if (el instanceof HTMLInputElement && SKIP.has(el.type)) return;
  if (el.closest('[data-nocaps]')) return;
  const v = el.value;
  const up = v.toUpperCase();
  if (up === v || LINK.test(v)) return;
  const a = el.selectionStart, b = el.selectionEnd;
  (el instanceof HTMLInputElement ? inputSet : areaSet).call(el, up);
  try { if (a != null && b != null) el.setSelectionRange(a, b); } catch { /* 有些栏位不支援 */ }
}

export function installCaps() {
  window.addEventListener('input', onInput, true);
  // 中文输入法选完字后补一次（拼音里夹的英文也要变大写）
  window.addEventListener('compositionend', (e) => { const el = e.target as HTMLElement; setTimeout(() => el.dispatchEvent(new Event('input', { bubbles: true })), 0); }, true);
}
