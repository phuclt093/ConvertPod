import { buildOutputFilename, detectCategory, parsePageRange } from '../core/formats';
import type { ConvertOptions, TargetFormat } from '../core/formats';
import { renderImageToCanvas } from './image';
import type { ConversionResult } from './image';

let pdfWorkerConfigured = false;

async function getPdfJs() {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfWorkerConfigured) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url,
    ).toString();
    pdfWorkerConfigured = true;
  }
  return pdfjs;
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error(`Không thể xuất ảnh ${mime} từ trang PDF.`))),
      mime,
      quality,
    );
  });
}

export async function convertPdfFile(
  file: File,
  target: TargetFormat,
  opts: ConvertOptions,
  onProgress?: (pct: number, label?: string) => void,
): Promise<ConversionResult> {
  const arrayBuf = await file.arrayBuffer();

  // Tách / xoay trang PDF bằng pdf-lib
  if (target === 'pdf-edit') {
    const { PDFDocument, degrees } = await import('pdf-lib');
    const srcDoc = await PDFDocument.load(arrayBuf, { ignoreEncryption: true });
    const total = srcDoc.getPageCount();
    const indices = parsePageRange(opts.pdfPageRange, total);
    if (!indices.length) {
      throw new Error(`Dải trang "${opts.pdfPageRange}" không hợp lệ (tài liệu có ${total} trang).`);
    }

    if (opts.pdfSplitEachPage && indices.length > 1) {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      for (let i = 0; i < indices.length; i++) {
        const idx = indices[i];
        const single = await PDFDocument.create();
        const [copied] = await single.copyPages(srcDoc, [idx]);
        if (opts.pdfRotation) {
          copied.setRotation(degrees((copied.getRotation().angle + opts.pdfRotation) % 360));
        }
        single.addPage(copied);
        const bytes = await single.save();
        const num = String(idx + 1).padStart(String(total).length, '0');
        zip.file(`trang-${num}.pdf`, bytes);
        onProgress?.(Math.round(((i + 1) / indices.length) * 90), `Đang tách trang ${idx + 1}/${total}`);
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      return {
        blob: zipBlob,
        filename: buildOutputFilename(file.name, 'zip', '-tach-trang'),
        mimeType: 'application/zip',
        note: `${indices.length} file PDF riêng`,
      };
    }

    const outDoc = await PDFDocument.create();
    const copiedPages = await outDoc.copyPages(srcDoc, indices);
    for (const p of copiedPages) {
      if (opts.pdfRotation) {
        p.setRotation(degrees((p.getRotation().angle + opts.pdfRotation) % 360));
      }
      outDoc.addPage(p);
    }
    const bytes = await outDoc.save();
    return {
      blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }),
      filename: buildOutputFilename(file.name, 'pdf', '-edited'),
      mimeType: 'application/pdf',
      note: `${indices.length}/${total} trang${opts.pdfRotation ? ` · Xoay ${opts.pdfRotation}°` : ''}`,
    };
  }

  // Các chế độ cần render/đọc nội dung bằng pdfjs-dist
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(arrayBuf) });
  const pdf = await loadingTask.promise;
  const total = pdf.numPages;
  const indices = parsePageRange(opts.pdfPageRange, total);
  const pageNumbers = (indices.length ? indices : Array.from({ length: total }, (_, i) => i)).map((i) => i + 1);

  if (target === 'pdf-txt' || target === 'pdf-html') {
    const sections: string[] = [];
    for (let i = 0; i < pageNumbers.length; i++) {
      const pNo = pageNumbers[i];
      const page = await pdf.getPage(pNo);
      const tc = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = '';
      let lastY: number | null = null;
      for (const item of tc.items) {
        if (!('str' in item)) continue;
        const y = Array.isArray(item.transform) ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = item.str;
        } else {
          currentLine += (currentLine && item.str && !currentLine.endsWith(' ') ? ' ' : '') + item.str;
        }
        lastY = y;
      }
      if (currentLine.trim()) lines.push(currentLine.trim());
      sections.push(`--- Trang ${pNo} ---\n${lines.join('\n')}`);
      onProgress?.(Math.round(((i + 1) / pageNumbers.length) * 95), `Đọc chữ trang ${pNo}/${total}`);
    }

    if (target === 'pdf-txt') {
      const text = sections.join('\n\n');
      return {
        blob: new Blob([text], { type: 'text/plain;charset=utf-8' }),
        filename: buildOutputFilename(file.name, 'txt'),
        mimeType: 'text/plain;charset=utf-8',
        note: `${pageNumbers.length} trang văn bản`,
      };
    }

    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const htmlBody = sections
      .map((sec) => {
        const [head, ...rest] = sec.split('\n');
        return `<section class="page"><h2>${esc(head)}</h2><pre>${esc(rest.join('\n'))}</pre></section>`;
      })
      .join('\n');
    const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(file.name)}</title>
  <style>
    body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; max-width: 860px; margin: 28px auto; padding: 0 18px; color: #0f172a; background: #f8fafc; line-height: 1.6; }
    .page { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px 22px; margin-bottom: 16px; }
    h2 { font-size: 13px; color: #4f46e5; margin: 0 0 10px; text-transform: uppercase; letter-spacing: .04em; }
    pre { margin: 0; white-space: pre-wrap; font-family: inherit; font-size: 14px; }
  </style>
</head>
<body>${htmlBody}</body>
</html>`;
    return {
      blob: new Blob([html], { type: 'text/html;charset=utf-8' }),
      filename: buildOutputFilename(file.name, 'html'),
      mimeType: 'text/html;charset=utf-8',
      note: `${pageNumbers.length} trang HTML`,
    };
  }

  // Xuất PDF -> PNG / JPG / WebP
  const ext = target === 'pdf-jpg' ? 'jpg' : target === 'pdf-webp' ? 'webp' : 'png';
  const mime = target === 'pdf-jpg' ? 'image/jpeg' : target === 'pdf-webp' ? 'image/webp' : 'image/png';
  const scale = Math.max(1, Math.min(3, opts.renderScale || 2));

  const renderPage = async (pNo: number): Promise<Blob> => {
    const page = await pdf.getPage(pNo);
    const viewport = page.getViewport({ scale });
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(viewport.width));
    cv.height = Math.max(1, Math.round(viewport.height));
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    return canvasToBlob(cv, mime, target === 'pdf-png' ? undefined : opts.quality);
  };

  if (pageNumbers.length === 1) {
    onProgress?.(50, `Đang xuất trang ${pageNumbers[0]}…`);
    const imgBlob = await renderPage(pageNumbers[0]);
    return {
      blob: imgBlob,
      filename: buildOutputFilename(file.name, ext),
      mimeType: mime,
      note: `1 trang · ${scale}x`,
    };
  }

  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const padWidth = String(total).length;
  for (let i = 0; i < pageNumbers.length; i++) {
    const pNo = pageNumbers[i];
    const imgBlob = await renderPage(pNo);
    zip.file(`trang-${String(pNo).padStart(padWidth, '0')}.${ext}`, imgBlob);
    onProgress?.(Math.round(((i + 1) / pageNumbers.length) * 92), `Xuất ảnh trang ${pNo}/${total}`);
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return {
    blob: zipBlob,
    filename: buildOutputFilename(file.name, 'zip', `-pages-${ext}`),
    mimeType: 'application/zip',
    note: `${pageNumbers.length} ảnh ${ext.toUpperCase()} trong ZIP`,
  };
}

/** Ghép nhiều file PDF và/hoặc hình ảnh theo thứ tự thành 1 file PDF duy nhất */
export async function mergeFilesToPdf(
  files: File[],
  opts: ConvertOptions,
  onProgress?: (pct: number, label?: string) => void,
): Promise<ConversionResult> {
  if (!files.length) throw new Error('Hãy thêm ít nhất 1 file PDF hoặc ảnh để ghép.');
  const { PDFDocument } = await import('pdf-lib');
  const outDoc = await PDFDocument.create();
  let totalPages = 0;

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const cat = detectCategory(f.name, f.type);
    onProgress?.(Math.round(((i + 0.5) / files.length) * 90), `Đang ghép ${f.name}…`);

    if (cat === 'pdf') {
      const src = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true });
      const pages = await outDoc.copyPages(src, src.getPageIndices());
      for (const p of pages) {
        outDoc.addPage(p);
        totalPages++;
      }
    } else if (cat === 'image') {
      const { canvas, width, height } = await renderImageToCanvas(f, opts, true);
      const jpgBlob = await canvasToBlob(canvas, 'image/jpeg', Math.max(0.65, opts.quality));
      const embedded = await outDoc.embedJpg(await jpgBlob.arrayBuffer());
      const maxPt = 842;
      const scale = Math.min(1, maxPt / Math.max(width, height));
      const pageW = Math.max(72, Math.round(width * scale));
      const pageH = Math.max(72, Math.round(height * scale));
      const page = outDoc.addPage([pageW, pageH]);
      page.drawImage(embedded, { x: 0, y: 0, width: pageW, height: pageH });
      totalPages++;
    } else {
      throw new Error(`Không thể ghép file "${f.name}" (chỉ hỗ trợ PDF và hình ảnh).`);
    }
  }

  onProgress?.(98, 'Đang đóng gói PDF…');
  const bytes = await outDoc.save();
  const stamp = new Date().toISOString().slice(0, 10);
  return {
    blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }),
    filename: `ConvertPod-Merged-${stamp}.pdf`,
    mimeType: 'application/pdf',
    note: `${totalPages} trang từ ${files.length} file`,
  };
}
