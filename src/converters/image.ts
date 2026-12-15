import { encodeBmpFromRgba, encodeIcoFromPngs } from '../core/encoders';
import { buildOutputFilename, getExtension } from '../core/formats';
import type { ConvertOptions, TargetFormat } from '../core/formats';

export interface ConversionResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  note?: string;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể đọc dữ liệu hình ảnh này.'));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error(`Trình duyệt không hỗ trợ xuất định dạng ${mime}.`))),
      mime,
      quality,
    );
  });
}

/** Giải mã mọi định dạng ảnh (bao gồm HEIC iPhone & SVG vector) thành HTMLImageElement + thông số gốc */
export async function decodeImageFile(file: File, svgScale = 2): Promise<{ img: HTMLImageElement; width: number; height: number; cleanup: () => void }> {
  const ext = getExtension(file.name);
  let sourceBlob: Blob = file;

  if (ext === 'heic' || ext === 'heif' || file.type === 'image/heic' || file.type === 'image/heif') {
    const mod = await import('heic2any');
    const heic2any = mod.default || mod;
    const converted = await heic2any({ blob: file, toType: 'image/png', quality: 1 });
    sourceBlob = Array.isArray(converted) ? converted[0] : converted;
  }

  const url = URL.createObjectURL(sourceBlob);
  try {
    const img = await loadImageElement(url);
    const isSvg = ext === 'svg' || file.type === 'image/svg+xml';
    let w = img.naturalWidth || 1024;
    let h = img.naturalHeight || 1024;
    if (isSvg) {
      const scale = Math.max(1, Math.min(4, svgScale || 2));
      w = Math.round(w * scale);
      h = Math.round(h * scale);
    }
    return { img, width: w, height: h, cleanup: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

export async function renderImageToCanvas(
  file: File,
  opts: ConvertOptions,
  fillWhiteBg: boolean,
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const { img, width: rawW, height: rawH, cleanup } = await decodeImageFile(file, opts.renderScale);
  try {
    let targetW = rawW;
    let targetH = rawH;
    if (opts.maxWidth > 0 && targetW > opts.maxWidth) {
      const ratio = opts.maxWidth / targetW;
      targetW = Math.max(1, Math.round(targetW * ratio));
      targetH = Math.max(1, Math.round(targetH * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d')!;
    if (fillWhiteBg) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);
    return { canvas, width: targetW, height: targetH };
  } finally {
    cleanup();
  }
}

export async function convertImageFile(
  file: File,
  target: TargetFormat,
  opts: ConvertOptions,
): Promise<ConversionResult> {
  if (target === 'ico') {
    const { img, width, height, cleanup } = await decodeImageFile(file, 2);
    try {
      const sizes = [16, 32, 48, 64, 128, 256];
      const entries = [];
      for (const s of sizes) {
        const cv = document.createElement('canvas');
        cv.width = s;
        cv.height = s;
        const ctx = cv.getContext('2d')!;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        // Canh giữa giữ đúng tỷ lệ gốc (không bóp méo icon)
        const ratio = Math.min(s / width, s / height);
        const dw = Math.max(1, Math.round(width * ratio));
        const dh = Math.max(1, Math.round(height * ratio));
        const dx = Math.round((s - dw) / 2);
        const dy = Math.round((s - dh) / 2);
        ctx.drawImage(img, dx, dy, dw, dh);
        const pngBlob = await canvasToBlob(cv, 'image/png');
        entries.push({ size: s, pngBytes: new Uint8Array(await pngBlob.arrayBuffer()) });
      }
      const icoBytes = encodeIcoFromPngs(entries);
      return {
        blob: new Blob([icoBytes as BlobPart], { type: 'image/x-icon' }),
        filename: buildOutputFilename(file.name, 'ico'),
        mimeType: 'image/x-icon',
        note: 'Đa kích thước 16→256px',
      };
    } finally {
      cleanup();
    }
  }

  if (target === 'bmp') {
    const { canvas, width, height } = await renderImageToCanvas(file, opts, true);
    const imgData = canvas.getContext('2d')!.getImageData(0, 0, width, height);
    const bmpBytes = encodeBmpFromRgba(imgData.data, width, height);
    return {
      blob: new Blob([bmpBytes as BlobPart], { type: 'image/bmp' }),
      filename: buildOutputFilename(file.name, 'bmp'),
      mimeType: 'image/bmp',
      note: `${width} × ${height} px`,
    };
  }

  if (target === 'pdf') {
    const { canvas, width, height } = await renderImageToCanvas(file, opts, true);
    const jpegBlob = await canvasToBlob(canvas, 'image/jpeg', Math.max(0.5, opts.quality));
    const { PDFDocument } = await import('pdf-lib');
    const pdfDoc = await PDFDocument.create();
    const embedded = await pdfDoc.embedJpg(await jpegBlob.arrayBuffer());
    // Đặt trang vừa khít theo tỷ lệ ảnh (quy đổi ~72dpi chuẩn PDF, giữ kích thước hợp lý)
    const maxPt = 842;
    const scale = Math.min(1, maxPt / Math.max(width, height));
    const pageW = Math.max(72, Math.round(width * scale));
    const pageH = Math.max(72, Math.round(height * scale));
    const page = pdfDoc.addPage([pageW, pageH]);
    page.drawImage(embedded, { x: 0, y: 0, width: pageW, height: pageH });
    const bytes = await pdfDoc.save();
    return {
      blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }),
      filename: buildOutputFilename(file.name, 'pdf'),
      mimeType: 'application/pdf',
      note: `1 trang · ${width}×${height}px`,
    };
  }

  if (target === 'base64') {
    const { canvas, width, height } = await renderImageToCanvas(file, opts, false);
    const dataUrl = canvas.toDataURL('image/png');
    return {
      blob: new Blob([dataUrl], { type: 'text/plain;charset=utf-8' }),
      filename: buildOutputFilename(file.name, 'txt', '-base64'),
      mimeType: 'text/plain;charset=utf-8',
      note: `Data URL · ${width}×${height}px`,
    };
  }

  const isJpg = target === 'jpg';
  const mime = isJpg ? 'image/jpeg' : target === 'webp' ? 'image/webp' : 'image/png';
  const ext = isJpg ? 'jpg' : target === 'webp' ? 'webp' : 'png';
  const { canvas, width, height } = await renderImageToCanvas(file, opts, isJpg);
  const blob = await canvasToBlob(canvas, mime, target === 'png' ? undefined : opts.quality);
  return {
    blob,
    filename: buildOutputFilename(file.name, ext),
    mimeType: mime,
    note: `${width} × ${height} px`,
  };
}
