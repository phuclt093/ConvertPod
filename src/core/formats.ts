export type FileCategory = 'image' | 'pdf' | 'data' | 'document' | 'archive' | 'unknown';

export type TargetFormat =
  | 'webp'
  | 'jpg'
  | 'png'
  | 'bmp'
  | 'ico'
  | 'pdf'
  | 'base64'
  | 'pdf-png'
  | 'pdf-jpg'
  | 'pdf-webp'
  | 'pdf-txt'
  | 'pdf-html'
  | 'pdf-edit'
  | 'xlsx'
  | 'csv'
  | 'json'
  | 'yaml'
  | 'xml'
  | 'html'
  | 'md'
  | 'txt'
  | 'zip';

export interface TargetOption {
  id: TargetFormat;
  label: string;
  ext: string;
  hint?: string;
}

export interface ConvertOptions {
  /** Chất lượng ảnh 0.4 - 1.0 (cho JPG/WebP) */
  quality: number;
  /** Chiều rộng tối đa (px), 0 = giữ nguyên kích thước gốc */
  maxWidth: number;
  /** Hệ số phóng khi render SVG/PDF sang ảnh (1, 1.5, 2, 3) */
  renderScale: number;
  /** Thêm UTF-8 BOM cho CSV để Excel không lỗi tiếng Việt */
  csvBom: boolean;
  /** Làm đẹp JSON (indent 2 spaces) */
  jsonPretty: boolean;
  /** Dải trang PDF cần tách (vd: "1-3, 5"), rỗng = tất cả */
  pdfPageRange: string;
  /** Góc xoay PDF: 0 | 90 | 180 | 270 */
  pdfRotation: 0 | 90 | 180 | 270;
  /** Tách mỗi trang PDF thành 1 file riêng trong ZIP */
  pdfSplitEachPage: boolean;
}

export const DEFAULT_CONVERT_OPTIONS: ConvertOptions = {
  quality: 0.9,
  maxWidth: 0,
  renderScale: 2,
  csvBom: true,
  jsonPretty: true,
  pdfPageRange: '',
  pdfRotation: 0,
  pdfSplitEachPage: false,
};

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp', 'gif', 'svg', 'ico', 'heic', 'heif']);
const DATA_EXTS = new Set(['xlsx', 'xls', 'ods', 'csv', 'tsv', 'json', 'yaml', 'yml', 'xml']);
const DOC_EXTS = new Set(['docx', 'md', 'markdown', 'html', 'htm', 'txt']);
const ARCHIVE_EXTS = new Set(['zip']);

export function getExtension(filename: string): string {
  const clean = (filename || '').trim();
  const idx = clean.lastIndexOf('.');
  if (idx <= 0 || idx === clean.length - 1) return '';
  return clean.slice(idx + 1).toLowerCase();
}

export function getBaseName(filename: string): string {
  const clean = (filename || 'file').trim();
  const idx = clean.lastIndexOf('.');
  if (idx <= 0) return clean;
  return clean.slice(0, idx);
}

export function detectCategory(filename: string, mimeType = ''): FileCategory {
  const ext = getExtension(filename);
  if (ext === 'pdf' || mimeType === 'application/pdf') return 'pdf';
  if (IMAGE_EXTS.has(ext) || mimeType.startsWith('image/')) return 'image';
  if (DATA_EXTS.has(ext)) return 'data';
  if (DOC_EXTS.has(ext)) return 'document';
  if (ARCHIVE_EXTS.has(ext) || mimeType === 'application/zip' || mimeType === 'application/x-zip-compressed') {
    return 'archive';
  }
  if (mimeType === 'application/json') return 'data';
  if (mimeType === 'text/csv') return 'data';
  if (mimeType === 'text/html' || mimeType === 'text/plain' || mimeType === 'text/markdown') return 'document';
  return 'unknown';
}

export function getCategoryLabel(cat: FileCategory): string {
  switch (cat) {
    case 'image':
      return 'Hình ảnh';
    case 'pdf':
      return 'Tài liệu PDF';
    case 'data':
      return 'Bảng tính & Dữ liệu';
    case 'document':
      return 'Văn bản';
    case 'archive':
      return 'File nén ZIP';
    default:
      return 'Khác';
  }
}

export function getTargetOptionsForFile(filename: string, mimeType = ''): TargetOption[] {
  const ext = getExtension(filename);
  const cat = detectCategory(filename, mimeType);

  if (cat === 'image') {
    const all: TargetOption[] = [
      { id: 'webp', label: 'WebP (nhẹ nhất)', ext: 'webp' },
      { id: 'jpg', label: 'JPG (phổ biến)', ext: 'jpg' },
      { id: 'png', label: 'PNG (không nén mất nét)', ext: 'png' },
      { id: 'pdf', label: 'PDF (tài liệu)', ext: 'pdf' },
      { id: 'ico', label: 'ICO (biểu tượng Windows)', ext: 'ico' },
      { id: 'bmp', label: 'BMP (ảnh không nén)', ext: 'bmp' },
      { id: 'base64', label: 'Base64 Data URL (.txt)', ext: 'txt' },
    ];
    // Vẫn giữ đủ định dạng để người dùng có thể nén lại (vd JPG -> JPG chất lượng thấp hơn / resize)
    return all;
  }

  if (cat === 'pdf') {
    return [
      { id: 'pdf-png', label: 'Ảnh PNG (từng trang)', ext: 'png' },
      { id: 'pdf-jpg', label: 'Ảnh JPG (nhẹ hơn)', ext: 'jpg' },
      { id: 'pdf-webp', label: 'Ảnh WebP', ext: 'webp' },
      { id: 'pdf-txt', label: 'Văn bản TXT (trích chữ)', ext: 'txt' },
      { id: 'pdf-html', label: 'Trang web HTML', ext: 'html' },
      { id: 'pdf-edit', label: 'Tách / Xoay trang PDF', ext: 'pdf' },
    ];
  }

  if (cat === 'data') {
    const opts: TargetOption[] = [
      { id: 'xlsx', label: 'Excel (.xlsx)', ext: 'xlsx' },
      { id: 'csv', label: 'CSV (UTF-8 chuẩn Excel)', ext: 'csv' },
      { id: 'json', label: 'JSON', ext: 'json' },
      { id: 'yaml', label: 'YAML (.yaml)', ext: 'yaml' },
      { id: 'xml', label: 'XML (.xml)', ext: 'xml' },
      { id: 'html', label: 'Bảng HTML (in đẹp)', ext: 'html' },
      { id: 'md', label: 'Bảng Markdown (.md)', ext: 'md' },
    ];
    return opts.filter((o) => {
      if (ext === 'yml' && o.id === 'yaml') return false;
      return o.ext !== ext;
    });
  }

  if (cat === 'document') {
    const opts: TargetOption[] = [
      { id: 'pdf', label: 'PDF (hỗ trợ tiếng Việt)', ext: 'pdf' },
      { id: 'html', label: 'HTML (trình bày đẹp)', ext: 'html' },
      { id: 'md', label: 'Markdown (.md)', ext: 'md' },
      { id: 'txt', label: 'Văn bản thuần (.txt)', ext: 'txt' },
    ];
    return opts.filter((o) => {
      if (ext === 'markdown' && o.id === 'md') return false;
      if (ext === 'htm' && o.id === 'html') return false;
      return o.ext !== ext;
    });
  }

  if (cat === 'archive') {
    return [{ id: 'zip', label: 'Đóng gói lại ZIP', ext: 'zip' }];
  }

  return [{ id: 'zip', label: 'Nén thành ZIP', ext: 'zip' }];
}

export function getDefaultTargetForFile(filename: string, mimeType = ''): TargetFormat {
  const ext = getExtension(filename);
  const cat = detectCategory(filename, mimeType);

  if (cat === 'image') {
    if (ext === 'heic' || ext === 'heif' || ext === 'png' || ext === 'bmp' || ext === 'webp' || ext === 'avif') {
      return 'jpg';
    }
    if (ext === 'svg' || ext === 'ico') return 'png';
    return 'webp';
  }
  if (cat === 'pdf') return 'pdf-png';
  if (cat === 'data') {
    if (ext === 'xlsx' || ext === 'xls' || ext === 'ods') return 'csv';
    if (ext === 'csv' || ext === 'tsv') return 'xlsx';
    if (ext === 'json') return 'xlsx';
    if (ext === 'yaml' || ext === 'yml' || ext === 'xml') return 'json';
    return 'json';
  }
  if (cat === 'document') {
    if (ext === 'docx') return 'pdf';
    if (ext === 'md' || ext === 'markdown') return 'html';
    if (ext === 'html' || ext === 'htm') return 'md';
    return 'pdf';
  }
  return 'zip';
}

export function buildOutputFilename(inputName: string, targetExt: string, suffix = ''): string {
  const base = getBaseName(inputName).replace(/[\\/:*?"<>|]+/g, '_').trim() || 'convertpod';
  return `${base}${suffix}.${targetExt}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatSizeDelta(beforeBytes: number, afterBytes: number): { text: string; smaller: boolean } {
  if (beforeBytes <= 0) return { text: '', smaller: false };
  const pct = Math.round(((afterBytes - beforeBytes) / beforeBytes) * 100);
  if (pct < 0) return { text: `${pct}%`, smaller: true };
  if (pct > 0) return { text: `+${pct}%`, smaller: false };
  return { text: '0%', smaller: false };
}

/**
 * Parse chuỗi phạm vi trang PDF dạng "1-3, 5, 8-10" (1-based) sang mảng chỉ số 0-based hợp lệ.
 * Nếu chuỗi rỗng -> trả về tất cả các trang `[0, 1, ..., totalPages - 1]`.
 */
export function parsePageRange(raw: string, totalPages: number): number[] {
  if (totalPages <= 0) return [];
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return Array.from({ length: totalPages }, (_, i) => i);
  }
  const seen = new Set<number>();
  const result: number[] = [];
  const tokens = trimmed.split(/[,;\s]+/).filter(Boolean);
  for (const token of tokens) {
    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (rangeMatch) {
      let start = Number(rangeMatch[1]);
      let end = Number(rangeMatch[2]);
      const step = start <= end ? 1 : -1;
      for (let p = start; step > 0 ? p <= end : p >= end; p += step) {
        if (p >= 1 && p <= totalPages && !seen.has(p - 1)) {
          seen.add(p - 1);
          result.push(p - 1);
        }
      }
      continue;
    }
    if (/^\d+$/.test(token)) {
      const p = Number(token);
      if (p >= 1 && p <= totalPages && !seen.has(p - 1)) {
        seen.add(p - 1);
        result.push(p - 1);
      }
    }
  }
  return result;
}
