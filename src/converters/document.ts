import { htmlToMarkdown } from '../core/encoders';
import { buildOutputFilename, getBaseName, getExtension } from '../core/formats';
import type { TargetFormat } from '../core/formats';
import type { ConversionResult } from './image';

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function wrapStandaloneHtml(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; max-width: 820px; margin: 36px auto; padding: 0 22px; color: #0f172a; line-height: 1.7; background: #fff; }
    h1, h2, h3 { color: #0f172a; margin-top: 1.4em; line-height: 1.3; }
    h1 { font-size: 26px; border-bottom: 1px solid #e2e8f0; padding-bottom: 8px; }
    h2 { font-size: 20px; }
    pre, code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #f1f5f9; border-radius: 6px; }
    code { padding: 2px 6px; font-size: 0.9em; }
    pre { padding: 14px; overflow-x: auto; }
    pre code { background: none; padding: 0; }
    blockquote { margin: 16px 0; padding: 8px 16px; border-left: 4px solid #6366f1; background: #eef2ff; color: #312e81; }
    table { border-collapse: collapse; width: 100%; margin: 16px 0; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
    th { background: #f8fafc; }
    img { max-width: 100%; height: auto; }
  </style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
}

function htmlToPlainText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (doc.body.innerText || doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

interface TextBlock {
  text: string;
  size: number;
  weight: 'normal' | 'bold';
  gapAfter: number;
  indent: number;
  color: string;
}

function parseBlocksFromMarkdown(md: string): TextBlock[] {
  const lines = (md || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: TextBlock[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      blocks.push({ text: '', size: 22, weight: 'normal', gapAfter: 12, indent: 0, color: '#0f172a' });
      continue;
    }
    if (line.startsWith('### ')) {
      blocks.push({ text: line.slice(4).trim(), size: 28, weight: 'bold', gapAfter: 14, indent: 0, color: '#1e293b' });
    } else if (line.startsWith('## ')) {
      blocks.push({ text: line.slice(3).trim(), size: 32, weight: 'bold', gapAfter: 16, indent: 0, color: '#1e1b4b' });
    } else if (line.startsWith('# ')) {
      blocks.push({ text: line.slice(2).trim(), size: 38, weight: 'bold', gapAfter: 20, indent: 0, color: '#0f172a' });
    } else if (/^[-*•]\s+/.test(line)) {
      const clean = line.replace(/^[-*•]\s+/, '• ').replace(/\*\*(.*?)\*\*/g, '$1').replace(/\*(.*?)\*/g, '$1');
      blocks.push({ text: clean, size: 23, weight: 'normal', gapAfter: 10, indent: 26, color: '#0f172a' });
    } else {
      const clean = line.replace(/\*\*(.*?)\*\*/g, '$1').replace(/\*(.*?)\*/g, '$1').replace(/`([^`]+)`/g, '$1');
      blocks.push({ text: clean, size: 23, weight: 'normal', gapAfter: 12, indent: 0, color: '#0f172a' });
    }
  }
  return blocks;
}

/**
 * Kết xuất văn bản Unicode (tiếng Việt đầy đủ dấu) thành PDF khổ A4 sắc nét qua Canvas + pdf-lib.
 * Không cần tải thêm file font hàng MB, không bị lỗi WinAnsi với ký tự tiếng Việt.
 */
async function renderUnicodeBlocksToPdf(blocks: TextBlock[], title: string): Promise<{ bytes: Uint8Array; pages: number }> {
  // Khổ A4 ở ~150 DPI (1240 x 1754 px) cho chữ rất sắc nét mà dung lượng vẫn gọn
  const W = 1240;
  const H = 1754;
  const marginX = 96;
  const marginTop = 96;
  const marginBottom = 104;
  const maxContentY = H - marginBottom;

  const { PDFDocument } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(title);

  const pageCanvases: HTMLCanvasElement[] = [];
  const createPage = () => {
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'top';
    pageCanvases.push(cv);
    return { cv, ctx };
  };

  let { ctx } = createPage();
  let y = marginTop;

  const wrapLine = (text: string, maxWidth: number): string[] => {
    if (!text) return [''];
    const words = text.split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        // Nếu 1 từ quá dài thì cắt theo ký tự
        if (ctx.measureText(word).width > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
    return lines;
  };

  for (const blk of blocks) {
    if (!blk.text) {
      y += blk.gapAfter;
      if (y > maxContentY) {
        ({ ctx } = createPage());
        y = marginTop;
      }
      continue;
    }
    const fontStr = `${blk.weight} ${blk.size}px "Segoe UI", "Inter", "Noto Sans", system-ui, sans-serif`;
    ctx.font = fontStr;
    ctx.fillStyle = blk.color;
    const lineHeight = Math.round(blk.size * 1.48);
    const availW = W - marginX * 2 - blk.indent;
    const wrapped = wrapLine(blk.text, availW);

    for (const ln of wrapped) {
      if (y + lineHeight > maxContentY) {
        ({ ctx } = createPage());
        ctx.font = fontStr;
        ctx.fillStyle = blk.color;
        y = marginTop;
      }
      ctx.fillText(ln, marginX + blk.indent, y);
      y += lineHeight;
    }
    y += blk.gapAfter;
  }

  // Đánh số trang nhỏ gọn ở chân trang
  const totalPages = pageCanvases.length;
  for (let i = 0; i < totalPages; i++) {
    const cv = pageCanvases[i];
    const pctx = cv.getContext('2d')!;
    pctx.font = 'normal 18px "Segoe UI", system-ui, sans-serif';
    pctx.fillStyle = '#94a3b8';
    pctx.textAlign = 'center';
    pctx.fillText(`${i + 1} / ${totalPages}`, W / 2, H - 60);

    const jpgBlob = await new Promise<Blob>((resolve, reject) =>
      cv.toBlob((b) => (b ? resolve(b) : reject(new Error('Không tạo được trang PDF.'))), 'image/jpeg', 0.92),
    );
    const embedded = await pdfDoc.embedJpg(await jpgBlob.arrayBuffer());
    // Kích thước A4 chuẩn theo point (595.28 x 841.89)
    const page = pdfDoc.addPage([595.28, 841.89]);
    page.drawImage(embedded, { x: 0, y: 0, width: 595.28, height: 841.89 });
  }

  const bytes = await pdfDoc.save();
  return { bytes, pages: totalPages };
}

export async function convertDocumentFile(file: File, target: TargetFormat): Promise<ConversionResult> {
  const ext = getExtension(file.name);
  const title = getBaseName(file.name);
  let htmlFragment = '';
  let markdownText = '';
  let plainText = '';

  if (ext === 'docx') {
    const mammoth = await import('mammoth');
    const arrayBuffer = await file.arrayBuffer();
    const res = await mammoth.convertToHtml({ arrayBuffer });
    htmlFragment = res.value || '';
    markdownText = htmlToMarkdown(htmlFragment);
    plainText = htmlToPlainText(htmlFragment);
  } else if (ext === 'md' || ext === 'markdown') {
    markdownText = await file.text();
    const { marked } = await import('marked');
    htmlFragment = await marked.parse(markdownText);
    plainText = htmlToPlainText(htmlFragment);
  } else if (ext === 'html' || ext === 'htm') {
    const rawHtml = await file.text();
    const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
    htmlFragment = doc.body ? doc.body.innerHTML : rawHtml;
    markdownText = htmlToMarkdown(htmlFragment);
    plainText = htmlToPlainText(htmlFragment);
  } else {
    plainText = await file.text();
    markdownText = plainText;
    htmlFragment = `<pre style="white-space:pre-wrap;font-family:inherit;background:none;padding:0">${escapeHtml(plainText)}</pre>`;
  }

  if (target === 'html') {
    const full = wrapStandaloneHtml(title, htmlFragment);
    return {
      blob: new Blob([full], { type: 'text/html;charset=utf-8' }),
      filename: buildOutputFilename(file.name, 'html'),
      mimeType: 'text/html;charset=utf-8',
      note: 'HTML độc lập',
    };
  }

  if (target === 'md') {
    return {
      blob: new Blob([markdownText], { type: 'text/markdown;charset=utf-8' }),
      filename: buildOutputFilename(file.name, 'md'),
      mimeType: 'text/markdown;charset=utf-8',
      note: 'Markdown',
    };
  }

  if (target === 'txt') {
    return {
      blob: new Blob([plainText], { type: 'text/plain;charset=utf-8' }),
      filename: buildOutputFilename(file.name, 'txt'),
      mimeType: 'text/plain;charset=utf-8',
      note: `${plainText.length.toLocaleString('vi-VN')} ký tự`,
    };
  }

  if (target === 'pdf') {
    const blocks = parseBlocksFromMarkdown(markdownText || plainText);
    const { bytes, pages } = await renderUnicodeBlocksToPdf(blocks, title);
    return {
      blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }),
      filename: buildOutputFilename(file.name, 'pdf'),
      mimeType: 'application/pdf',
      note: `${pages} trang A4`,
    };
  }

  throw new Error(`Chưa hỗ trợ chuyển văn bản sang .${target}`);
}
