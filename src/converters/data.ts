import { objectToXml, rowsToHtmlTable, rowsToMarkdownTable } from '../core/encoders';
import { buildOutputFilename, getBaseName, getExtension } from '../core/formats';
import type { ConvertOptions, TargetFormat } from '../core/formats';
import type { ConversionResult } from './image';

function parseXmlToData(xmlText: string): unknown {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const errNode = doc.querySelector('parsererror');
  if (errNode) {
    throw new Error('File XML không hợp lệ hoặc bị lỗi cú pháp.');
  }
  const nodeToObj = (el: Element): unknown => {
    const children = Array.from(el.children);
    if (!children.length) {
      return (el.textContent || '').trim();
    }
    const obj: Record<string, unknown> = {};
    for (const child of children) {
      const k = child.tagName;
      const val = nodeToObj(child);
      if (k in obj) {
        if (!Array.isArray(obj[k])) obj[k] = [obj[k]];
        (obj[k] as unknown[]).push(val);
      } else {
        obj[k] = val;
      }
    }
    return obj;
  };
  return { [doc.documentElement.tagName]: nodeToObj(doc.documentElement) };
}

function normalizeToRows(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) {
    return data.map((item) => {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const flat: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
          flat[k] = v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
        }
        return flat;
      }
      return { value: item };
    });
  }
  if (data && typeof data === 'object') {
    const entries = Object.entries(data as Record<string, unknown>);
    // Nếu root XML/JSON bọc 1 mảng (vd { root: { row: [...] } }), tự động mở lớp mảng cho gọn bảng
    if (entries.length === 1 && Array.isArray(entries[0][1])) {
      return normalizeToRows(entries[0][1]);
    }
    if (entries.length === 1 && entries[0][1] && typeof entries[0][1] === 'object') {
      const innerEntries = Object.entries(entries[0][1] as Record<string, unknown>);
      if (innerEntries.length === 1 && Array.isArray(innerEntries[0][1])) {
        return normalizeToRows(innerEntries[0][1]);
      }
    }
    return [data as Record<string, unknown>];
  }
  return [{ value: data }];
}

export async function convertDataFile(
  file: File,
  target: TargetFormat,
  opts: ConvertOptions,
): Promise<ConversionResult> {
  const ext = getExtension(file.name);
  let rawData: unknown;
  let rows: Record<string, unknown>[] = [];
  let sheetLabel = '';

  if (ext === 'xlsx' || ext === 'xls' || ext === 'ods' || ext === 'csv' || ext === 'tsv') {
    const XLSX = await import('xlsx');
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const firstSheet = wb.SheetNames[0];
    if (!firstSheet) throw new Error('File bảng tính không có trang tính nào.');
    const ws = wb.Sheets[firstSheet];
    rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
    rawData = rows;
    sheetLabel = `${rows.length} dòng`;
  } else if (ext === 'json') {
    const text = await file.text();
    rawData = JSON.parse(text);
    rows = normalizeToRows(rawData);
    sheetLabel = `${rows.length} bản ghi`;
  } else if (ext === 'yaml' || ext === 'yml') {
    const yaml = await import('js-yaml');
    const text = await file.text();
    rawData = yaml.load(text);
    rows = normalizeToRows(rawData);
    sheetLabel = `${rows.length} bản ghi`;
  } else if (ext === 'xml') {
    const text = await file.text();
    rawData = parseXmlToData(text);
    rows = normalizeToRows(rawData);
    sheetLabel = `${rows.length} bản ghi`;
  } else {
    throw new Error(`Không hỗ trợ đọc định dạng dữ liệu .${ext}`);
  }

  if (target === 'xlsx') {
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{}]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const outArr = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    return {
      blob: new Blob([outArr], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      filename: buildOutputFilename(file.name, 'xlsx'),
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      note: `Excel · ${sheetLabel}`,
    };
  }

  if (target === 'csv') {
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{}]);
    const csvBody = XLSX.utils.sheet_to_csv(ws);
    const content = (opts.csvBom ? '\uFEFF' : '') + csvBody;
    return {
      blob: new Blob([content], { type: 'text/csv;charset=utf-8' }),
      filename: buildOutputFilename(file.name, 'csv'),
      mimeType: 'text/csv;charset=utf-8',
      note: `${sheetLabel}${opts.csvBom ? ' · UTF-8 BOM' : ''}`,
    };
  }

  if (target === 'json') {
    const out = JSON.stringify(rawData, null, opts.jsonPretty ? 2 : 0);
    return {
      blob: new Blob([out], { type: 'application/json;charset=utf-8' }),
      filename: buildOutputFilename(file.name, 'json'),
      mimeType: 'application/json;charset=utf-8',
      note: sheetLabel,
    };
  }

  if (target === 'yaml') {
    const yaml = await import('js-yaml');
    const out = yaml.dump(rawData, { indent: 2, lineWidth: 120, noRefs: true });
    return {
      blob: new Blob([out], { type: 'text/yaml;charset=utf-8' }),
      filename: buildOutputFilename(file.name, 'yaml'),
      mimeType: 'text/yaml;charset=utf-8',
      note: sheetLabel,
    };
  }

  if (target === 'xml') {
    const out = `<?xml version="1.0" encoding="UTF-8"?>\n${objectToXml(rawData, 'dataset', 0)}\n`;
    return {
      blob: new Blob([out], { type: 'application/xml;charset=utf-8' }),
      filename: buildOutputFilename(file.name, 'xml'),
      mimeType: 'application/xml;charset=utf-8',
      note: sheetLabel,
    };
  }

  if (target === 'md') {
    const out = rowsToMarkdownTable(rows);
    return {
      blob: new Blob([out], { type: 'text/markdown;charset=utf-8' }),
      filename: buildOutputFilename(file.name, 'md'),
      mimeType: 'text/markdown;charset=utf-8',
      note: `Bảng Markdown · ${sheetLabel}`,
    };
  }

  if (target === 'html') {
    const out = rowsToHtmlTable(rows, getBaseName(file.name));
    return {
      blob: new Blob([out], { type: 'text/html;charset=utf-8' }),
      filename: buildOutputFilename(file.name, 'html'),
      mimeType: 'text/html;charset=utf-8',
      note: `Bảng HTML · ${sheetLabel}`,
    };
  }

  throw new Error(`Chưa hỗ trợ xuất sang định dạng .${target}`);
}
