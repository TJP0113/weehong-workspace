/* 手机导出名单用的 PDF：iPhone 加到主画面的 App 按打印常常没有反应，所以直接做成 PDF 文件再保存 / 分享。
   每页先画在 canvas（中文、英文都用手机本身的字体，不用另外下载字体），再把图片包成 A4 横向 PDF。 */

export interface PdfList { file: string; company: string; title: string; meta: string; head: string[]; rows: string[][]; wide: boolean[] }

const DPI = 200, MM = DPI / 25.4;
const W = Math.round(297 * MM), H = Math.round(210 * MM), M = Math.round(12 * MM);
const FONT = '"Manrope", "Noto Sans SC", "PingFang SC", system-ui, sans-serif';

/** 太长就换行：先在空格断，中文或没有空格的长字逐字断 */
function wrap(g: CanvasRenderingContext2D, text: string, max: number): string[] {
  if (g.measureText(text).width <= max) return [text];
  const out: string[] = [];
  let line = '';
  for (const word of text.match(/[⺀-￿]|[^\s⺀-￿]+\s*|\s+/g) || []) {
    if (g.measureText((line + word).trimEnd()).width <= max) { line += word; continue; }
    if (line.trim()) out.push(line.trimEnd());
    line = '';
    for (const ch of word) {
      if (line && g.measureText(line + ch).width > max) { out.push(line); line = ''; }
      line += ch;
    }
  }
  if (line.trim()) out.push(line.trimEnd());
  return out;
}

export async function listPdf(o: PdfList): Promise<File> {
  await document.fonts?.ready;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  if (!g) throw new Error('canvas');
  const head = ['#', ...o.head], wide = [false, ...o.wide], rows = o.rows.map((r, i) => [String(i + 1), ...r]);
  const inner = W - M * 2;
  const font = (px: number, bold = false) => { g.font = `${bold ? 700 : 400} ${px}px ${FONT}`; };

  // 字从 10pt 起，栏位太多放不下就一起缩小；公司名、服务这类长栏位可以换行
  let px = 0, pad = 0, widths: number[] = [];
  for (let pt = 10; pt >= 5; pt -= 0.5) {
    px = pt * DPI / 72; pad = px * 0.55;
    font(px, true); const hw = head.map((h) => g.measureText(h).width);
    font(px);
    widths = head.map((_, i) => {
      const most = Math.max(0, ...rows.map((r) => g.measureText(r[i] || '').width));
      return Math.max(hw[i], Math.min(most, px * (wide[i] ? 16 : 24))) + pad * 2;
    });
    if (widths.reduce((a, b) => a + b, 0) <= inner) break;
  }
  const sum = widths.reduce((a, b) => a + b, 0);
  widths = widths.map((w) => w * inner / sum);
  const lh = px * 1.4;
  const cells = (r: string[], bold = false) => { font(px, bold); return r.map((v, i) => wrap(g, v || '', widths[i] - pad * 2)); };
  const high = (cs: string[][]) => Math.max(1, ...cs.map((x) => x.length)) * lh + pad * 1.4;
  const headCells = cells(head, true);

  const jpgs: Uint8Array[] = [];
  let y = 0;
  const line = (w: number, color: string) => { g.fillStyle = color; g.fillRect(M, y, inner, w); };
  const draw = (cs: string[][], bold: boolean) => {
    font(px, bold); g.fillStyle = '#000';
    let x = M;
    cs.forEach((ls, i) => { ls.forEach((s, n) => g.fillText(s, x + pad, y + pad * 0.7 + lh * n + px * 1.05)); x += widths[i]; });
    y += high(cs);
  };
  const start = () => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); y = M;
    if (!jpgs.length) {
      const p = DPI / 72;
      g.fillStyle = '#000'; font(9 * p, true); g.fillText(o.company, M, y + 9 * p);
      font(16 * p, true); g.fillText(o.title, M, y + 28 * p, inner * 0.65);
      g.fillStyle = '#333'; font(9 * p); g.textAlign = 'right'; g.fillText(o.meta, W - M, y + 28 * p, inner * 0.33); g.textAlign = 'left';
      y += 38 * p; line(4, '#000'); y += 10 * p;
    }
    draw(headCells, true); line(3, '#000'); y += 3;
  };
  const finish = async () => {
    g.fillStyle = '#333'; font(8 * DPI / 72); g.textAlign = 'right'; g.fillText(String(jpgs.length + 1), W - M, H - M * 0.4); g.textAlign = 'left';
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.85));
    if (!b) throw new Error('jpeg');
    jpgs.push(new Uint8Array(await b.arrayBuffer()));
  };
  start();
  for (const r of rows) {
    const cs = cells(r);
    if (y + high(cs) > H - M) { await finish(); start(); }
    draw(cs, false); line(1, '#bbb');
  }
  await finish();
  c.width = c.height = 0; // 手机记忆体有限，画完马上放掉
  return new File([pack(jpgs)], `${o.file}.pdf`, { type: 'application/pdf' });
}

/** 把每页图片包成 PDF（每页三个物件：页面、内容、图片） */
function pack(jpgs: Uint8Array[]): Blob {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], at: number[] = [];
  let size = 0;
  const put = (d: string | Uint8Array) => { const u = typeof d === 'string' ? enc.encode(d) : d; parts.push(u); size += u.length; };
  const obj = (n: number, body: () => void) => { at[n] = size; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
  const PW = 841.89, PH = 595.28, id = (i: number) => 3 + i * 3;
  put('%PDF-1.4\n');
  obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => put(`<< /Type /Pages /Count ${jpgs.length} /Kids [${jpgs.map((_, i) => `${id(i)} 0 R`).join(' ')}] >>`));
  jpgs.forEach((j, i) => {
    const n = id(i), draw = `q ${PW} 0 0 ${PH} 0 0 cm /P Do Q`;
    obj(n, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Contents ${n + 1} 0 R /Resources << /XObject << /P ${n + 2} 0 R >> >> >>`));
    obj(n + 1, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    obj(n + 2, () => { put(`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.length} >>\nstream\n`); put(j); put('\nendstream'); });
  });
  const xref = size, total = 3 + jpgs.length * 3;
  put(`xref\n0 ${total}\n0000000000 65535 f \n${at.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}
