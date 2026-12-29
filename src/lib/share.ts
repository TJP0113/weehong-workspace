/* 用手机内建的分享（WhatsApp、Telegram、电邮…）传出去；电脑或旧浏览器没有分享功能时，改成复制到剪贴板。 */
import { copyText } from '../components/CopyBtn';

export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed';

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
