import { buildOutputFilename, detectCategory } from '../core/formats';
import type { ConvertOptions, TargetFormat } from '../core/formats';
import { packFilesToZip } from './archive';
import { convertDataFile } from './data';
import { convertDocumentFile } from './document';
import { convertImageFile } from './image';
import type { ConversionResult } from './image';
import { convertPdfFile } from './pdf';

export type { ConversionResult };

export async function convertFile(
  file: File,
  target: TargetFormat,
  opts: ConvertOptions,
  onProgress?: (pct: number, label?: string) => void,
): Promise<ConversionResult> {
  const cat = detectCategory(file.name, file.type);

  if (target === 'zip') {
    return packFilesToZip([{ file }], buildOutputFilename(file.name, 'zip'), (p) => onProgress?.(p, 'Đang nén ZIP…'));
  }

  if (cat === 'image') {
    onProgress?.(25, 'Đang xử lý ảnh…');
    const res = await convertImageFile(file, target, opts);
    onProgress?.(100, 'Hoàn tất');
    return res;
  }

  if (cat === 'pdf') {
    return convertPdfFile(file, target, opts, onProgress);
  }

  if (cat === 'data') {
    onProgress?.(35, 'Đang chuyển đổi dữ liệu…');
    const res = await convertDataFile(file, target, opts);
    onProgress?.(100, 'Hoàn tất');
    return res;
  }

  if (cat === 'document') {
    onProgress?.(35, 'Đang xử lý văn bản…');
    const res = await convertDocumentFile(file, target);
    onProgress?.(100, 'Hoàn tất');
    return res;
  }

  throw new Error(`Chưa hỗ trợ chuyển file "${file.name}" sang định dạng ${target.toUpperCase()}.`);
}
