import type { ConversionResult } from './image';

export interface ZipEntryInfo {
  path: string;
  name: string;
  dir: boolean;
  size: number;
  compressedSize: number;
}

/** Nén danh sách file bất kỳ thành 1 file ZIP gọn gàng */
export async function packFilesToZip(
  files: Array<{ file: File; customName?: string }>,
  archiveName?: string,
  onProgress?: (pct: number) => void,
): Promise<ConversionResult> {
  if (!files.length) throw new Error('Hãy thêm ít nhất 1 file để nén ZIP.');
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();

  const used = new Set<string>();
  for (const item of files) {
    let name = item.customName || item.file.name;
    if (used.has(name)) {
      const dot = name.lastIndexOf('.');
      const base = dot > 0 ? name.slice(0, dot) : name;
      const ext = dot > 0 ? name.slice(dot) : '';
      let n = 2;
      while (used.has(`${base}-${n}${ext}`)) n++;
      name = `${base}-${n}${ext}`;
    }
    used.add(name);
    zip.file(name, item.file);
  }

  const blob = await zip.generateAsync(
    { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } },
    (meta) => onProgress?.(Math.round(meta.percent)),
  );
  const stamp = new Date().toISOString().slice(0, 10);
  const finalName = archiveName
    ? (archiveName.endsWith('.zip') ? archiveName : `${archiveName}.zip`)
    : `ConvertPod-${stamp}.zip`;

  return {
    blob,
    filename: finalName,
    mimeType: 'application/zip',
    note: `${files.length} file trong ZIP`,
  };
}

/** Đọc danh sách các file bên trong 1 file .zip để xem trước và tải lẻ từng file */
export async function inspectZipFile(file: File): Promise<{
  entries: ZipEntryInfo[];
  extractOne: (entryPath: string) => Promise<Blob>;
}> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const entries: ZipEntryInfo[] = [];

  zip.forEach((relPath, zipObj) => {
    if (zipObj.dir) return;
    // Bỏ qua metadata rác của macOS
    if (relPath.startsWith('__MACOSX/') || relPath.endsWith('.DS_Store')) return;
    const raw = zipObj as unknown as { _data?: { uncompressedSize?: number; compressedSize?: number } };
    const name = relPath.split('/').pop() || relPath;
    entries.push({
      path: relPath,
      name,
      dir: false,
      size: raw._data?.uncompressedSize || 0,
      compressedSize: raw._data?.compressedSize || 0,
    });
  });

  entries.sort((a, b) => a.path.localeCompare(b.path));

  return {
    entries,
    extractOne: async (entryPath: string) => {
      const entry = zip.file(entryPath);
      if (!entry) throw new Error(`Không tìm thấy file "${entryPath}" trong gói ZIP.`);
      return entry.async('blob');
    },
  };
}
