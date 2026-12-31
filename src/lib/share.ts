/* 用手机内建的分享（WhatsApp、Telegram、电邮…）传出去；电脑或旧浏览器没有分享功能时，改成复制到剪贴板。 */
import { copyText } from '../components/CopyBtn';

export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed';

/** 把做好的文件交给使用者：手机开分享画面（可存到「文件」或传 WhatsApp），不支持就直接下载。
    「again」＝手机要求再按一次才肯开分享画面（做文件花了太久）。 */
export async function shareFile(file: File): Promise<'shared' | 'saved' | 'cancelled' | 'again'> {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file] }); return 'shared'; } catch (e) {
      const n = (e as Error)?.name;
      if (n === 'AbortError') return 'cancelled';
      if (n === 'NotAllowedError') return 'again';
    }
  }
  const url = URL.createObjectURL(file), a = document.createElement('a');
  a.href = url; a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'saved';
}

export async function shareOut(o: { title: string; text: string; url?: string; file?: File | null }): Promise<ShareResult> {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  try {
    if (o.file && nav.share && nav.canShare?.({ files: [o.file] })) {
      // 带文件分享时 WhatsApp 会忽略 url，所以链接放进文字里
      await nav.share({ files: [o.file], title: o.title, text: o.url ? `${o.text}\n${o.url}` : o.text });
      return 'shared';
    }
    if (nav.share) { await nav.share({ title: o.title, text: o.text, url: o.url }); return 'shared'; }
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') return 'cancelled';
    // 其他错误（例如权限）就改用复制
  }
  return (await copyText(o.url ? `${o.text}\n${o.url}` : o.text)) ? 'copied' : 'failed';
}
