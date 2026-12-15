/**
 * Pure binary & text encoders (không phụ thuộc DOM, chạy được cả trên browser lẫn Node unit test).
 */

/** Mã hóa RGBA pixel buffer sang file Windows BMP 24-bit chuẩn */
export function encodeBmpFromRgba(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): Uint8Array {
  const rowSize = Math.floor((24 * width + 31) / 32) * 4;
  const pixelArraySize = rowSize * height;
  const fileSize = 54 + pixelArraySize;
  const buf = new ArrayBuffer(fileSize);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  // BITMAPFILEHEADER (14 bytes)
  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(10, 54, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // bottom-up
  view.setUint16(26, 1, true); // planes
  view.setUint16(28, 24, true); // bpp
  view.setUint32(30, 0, true); // BI_RGB
  view.setUint32(34, pixelArraySize, true);
  view.setInt32(38, 2835, true); // 72 DPI
  view.setInt32(42, 2835, true);

  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * width * 4;
    const dstRow = 54 + y * rowSize;
    for (let x = 0; x < width; x++) {
      const si = srcRow + x * 4;
      const di = dstRow + x * 3;
      const alpha = rgba[si + 3] / 255;
      // Nền trắng khi chuyển ảnh có kênh alpha sang BMP 24-bit
      const r = Math.round(rgba[si] * alpha + 255 * (1 - alpha));
      const g = Math.round(rgba[si + 1] * alpha + 255 * (1 - alpha));
      const b = Math.round(rgba[si + 2] * alpha + 255 * (1 - alpha));
      out[di] = b;
      out[di + 1] = g;
      out[di + 2] = r;
    }
  }
  return out;
}

export interface IcoPngEntry {
  size: number; // 16..256 (256 được ghi thành 0 theo chuẩn ICO)
  pngBytes: Uint8Array;
}

/** Đóng gói nhiều ảnh PNG (16/32/48/64/128/256px) thành 1 file Windows .ico chuẩn */
export function encodeIcoFromPngs(entries: IcoPngEntry[]): Uint8Array {
  const count = entries.length;
  const headerSize = 6 + count * 16;
  let totalSize = headerSize;
  for (const e of entries) totalSize += e.pngBytes.byteLength;

  const buf = new ArrayBuffer(totalSize);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  // ICONDIR
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type = 1 (ICO)
  view.setUint16(4, count, true);

  let offset = headerSize;
  for (let i = 0; i < count; i++) {
    const e = entries[i];
    const dirOff = 6 + i * 16;
    const dimByte = e.size >= 256 ? 0 : e.size;
    out[dirOff] = dimByte; // width
    out[dirOff + 1] = dimByte; // height
    out[dirOff + 2] = 0; // palette
    out[dirOff + 3] = 0; // reserved
    view.setUint16(dirOff + 4, 1, true); // color planes
    view.setUint16(dirOff + 6, 32, true); // bits per pixel
    view.setUint32(dirOff + 8, e.pngBytes.byteLength, true);
    view.setUint32(dirOff + 12, offset, true);

    out.set(e.pngBytes, offset);
    offset += e.pngBytes.byteLength;
  }
  return out;
}

export function escapeXml(val: string): string {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeXmlTag(tag: string): string {
  const clean = tag.replace(/[^a-zA-Z0-9_.-]+/g, '_').replace(/^[^a-zA-Z_]+/, '');
  return clean || 'item';
}

/** Chuyển đối tượng/mảng JS bất kỳ thành XML gọn gàng, có thụt lề */
export function objectToXml(data: unknown, rootName = 'root', indent = 0): string {
  const pad = '  '.repeat(indent);
  const tag = sanitizeXmlTag(rootName);

  if (data === null || data === undefined) {
    return `${pad}<${tag} />`;
  }
  if (typeof data !== 'object') {
    return `${pad}<${tag}>${escapeXml(String(data))}</${tag}>`;
  }
  if (Array.isArray(data)) {
    const childTag = tag.endsWith('s') && tag.length > 2 ? tag.slice(0, -1) : 'row';
    const inner = data.map((item) => objectToXml(item, childTag, indent + 1)).join('\n');
    return inner ? `${pad}<${tag}>\n${inner}\n${pad}</${tag}>` : `${pad}<${tag} />`;
  }
  const entries = Object.entries(data as Record<string, unknown>);
  if (!entries.length) return `${pad}<${tag} />`;
  const inner = entries.map(([k, v]) => objectToXml(v, k, indent + 1)).join('\n');
  return `${pad}<${tag}>\n${inner}\n${pad}</${tag}>`;
}

/** Tạo bảng Markdown chuẩn từ mảng đối tượng hoặc mảng 2 chiều */
export function rowsToMarkdownTable(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '_Không có dữ liệu_';
  const headers: string[] = [];
  for (const r of rows) {
    for (const k of Object.keys(r)) {
      if (!headers.includes(k)) headers.push(k);
    }
  }
  const esc = (v: unknown) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const headLine = `| ${headers.map(esc).join(' | ')} |`;
  const sepLine = `| ${headers.map(() => '---').join(' | ')} |`;
  const bodyLines = rows.map((r) => `| ${headers.map((h) => esc(r[h])).join(' | ')} |`);
  return [headLine, sepLine, ...bodyLines].join('\n');
}

/** Tạo trang HTML bảng sạch đẹp (hỗ trợ in ấn & tiếng Việt UTF-8) */
export function rowsToHtmlTable(rows: Record<string, unknown>[], title: string): string {
  const esc = (v: unknown) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const headers: string[] = [];
  for (const r of rows) {
    for (const k of Object.keys(r)) {
      if (!headers.includes(k)) headers.push(k);
    }
  }
  const ths = headers.map((h) => `<th>${esc(h)}</th>`).join('');
  const trs = rows
    .map((r) => `<tr>${headers.map((h) => `<td>${esc(r[h])}</td>`).join('')}</tr>`)
    .join('\n      ');
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; margin: 28px; color: #0f172a; background: #f8fafc; }
    h1 { font-size: 20px; margin: 0 0 16px; }
    .wrap { overflow-x: auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
    th, td { padding: 9px 12px; border-bottom: 1px solid #e2e8f0; text-align: left; }
    th { background: #f1f5f9; font-weight: 600; color: #1e293b; }
    tr:nth-child(even) td { background: #fafafa; }
  </style>
</head>
<body>
  <h1>${esc(title)}</h1>
  <div class="wrap">
    <table>
      <thead><tr>${ths}</tr></thead>
      <tbody>
      ${trs}
      </tbody>
    </table>
  </div>
</body>
</html>`;
}

/** Chuyển HTML đơn giản (từ DOCX hoặc trang web) sang Markdown sạch */
export function htmlToMarkdown(html: string): string {
  let s = html || '';
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '');
  s = s.replace(/<style[\s\S]*?<\/style>/gi, '');
  s = s.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n# $1\n\n');
  s = s.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n## $1\n\n');
  s = s.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n### $1\n\n');
  s = s.replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, '\n#### $1\n\n');
  s = s.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, '**$2**');
  s = s.replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, '*$2*');
  s = s.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`');
  s = s.replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)');
  s = s.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '- $1\n');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(p|div|tr|ul|ol|blockquote)>/gi, '\n\n');
  s = s.replace(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi, '$1 | ');
  s = s.replace(/<[^>]+>/g, '');
  s = s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
  return s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
