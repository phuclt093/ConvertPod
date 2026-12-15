import './style.css';
import {
  DEFAULT_CONVERT_OPTIONS,
  detectCategory,
  formatBytes,
  formatSizeDelta,
  getCategoryLabel,
  getDefaultTargetForFile,
  getExtension,
  getTargetOptionsForFile,
} from './core/formats';
import type { ConvertOptions, FileCategory, TargetFormat } from './core/formats';
import { convertFile } from './converters/index';
import type { ConversionResult } from './converters/index';
import { mergeFilesToPdf, convertPdfFile } from './converters/pdf';
import { inspectZipFile, packFilesToZip } from './converters/archive';
import type { ZipEntryInfo } from './converters/archive';

type AppMode = 'convert' | 'merge-pdf' | 'pdf-tools' | 'zip';

interface QueueItem {
  id: string;
  file: File;
  category: FileCategory;
  target: TargetFormat;
  thumbUrl?: string;
  status: 'idle' | 'working' | 'done' | 'error';
  progress: number;
  progressLabel?: string;
  result?: ConversionResult;
  error?: string;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const dropzone = $<HTMLDivElement>('dropzone');
const fileInput = $<HTMLInputElement>('file-input');
const dzTitle = $<HTMLDivElement>('dz-title');
const dzSub = $<HTMLDivElement>('dz-sub');
const btnPickFiles = $<HTMLButtonElement>('btn-pick-files');
const btnPasteHint = $<HTMLButtonElement>('btn-paste-hint');

const panelConvert = $<HTMLDivElement>('panel-convert');
const convertCount = $<HTMLSpanElement>('convert-count');
const quickTargets = $<HTMLDivElement>('quick-targets');
const btnToggleOpts = $<HTMLButtonElement>('btn-toggle-opts');
const btnAddMore = $<HTMLButtonElement>('btn-add-more');
const btnConvertAll = $<HTMLButtonElement>('btn-convert-all');
const btnDownloadZip = $<HTMLButtonElement>('btn-download-zip');
const btnClearAll = $<HTMLButtonElement>('btn-clear-all');
const optsDrawer = $<HTMLDivElement>('opts-drawer');
const convertList = $<HTMLDivElement>('convert-list');

const optQuality = $<HTMLInputElement>('opt-quality');
const optQualityVal = $<HTMLElement>('opt-quality-val');
const optMaxWidth = $<HTMLSelectElement>('opt-maxwidth');
const optScale = $<HTMLSelectElement>('opt-scale');
const optPdfRange = $<HTMLInputElement>('opt-pdf-range');
const optCsvBom = $<HTMLInputElement>('opt-csv-bom');
const optJsonPretty = $<HTMLInputElement>('opt-json-pretty');

const panelMerge = $<HTMLDivElement>('panel-merge');
const mergeCount = $<HTMLSpanElement>('merge-count');
const mergeList = $<HTMLDivElement>('merge-list');
const mergeResult = $<HTMLDivElement>('merge-result');
const btnMergeAdd = $<HTMLButtonElement>('btn-merge-add');
const btnMergeRun = $<HTMLButtonElement>('btn-merge-run');
const btnMergeClear = $<HTMLButtonElement>('btn-merge-clear');

const panelPdfTools = $<HTMLDivElement>('panel-pdf-tools');
const pdfToolName = $<HTMLSpanElement>('pdf-tool-name');
const pdfToolMeta = $<HTMLSpanElement>('pdf-tool-meta');
const ptRange = $<HTMLInputElement>('pt-range');
const ptRotate = $<HTMLSelectElement>('pt-rotate');
const ptSplitEach = $<HTMLInputElement>('pt-split-each');
const btnPdfChange = $<HTMLButtonElement>('btn-pdf-change');
const btnPdfRun = $<HTMLButtonElement>('btn-pdf-run');
const pdfToolResult = $<HTMLDivElement>('pdf-tool-result');

const panelZip = $<HTMLDivElement>('panel-zip');
const zipStatusPill = $<HTMLSpanElement>('zip-status-pill');
const zipStatusHint = $<HTMLSpanElement>('zip-status-hint');
const btnZipAdd = $<HTMLButtonElement>('btn-zip-add');
const btnZipPack = $<HTMLButtonElement>('btn-zip-pack');
const btnZipClear = $<HTMLButtonElement>('btn-zip-clear');
const zipNameRow = $<HTMLDivElement>('zip-name-row');
const zipOutName = $<HTMLInputElement>('zip-out-name');
const zipList = $<HTMLDivElement>('zip-list');
const zipResult = $<HTMLDivElement>('zip-result');

const toastEl = $<HTMLDivElement>('toast');
const modeTabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.mode-tab'));
const formatCards = Array.from(document.querySelectorAll<HTMLButtonElement>('.fmt-card'));

let activeMode: AppMode = 'convert';
let nextId = 1;
let toastTimer: number | undefined;
let convertQueue: QueueItem[] = [];
let mergeQueue: Array<{ id: string; file: File; category: FileCategory; thumbUrl?: string }> = [];
let pdfToolFile: File | null = null;
let pdfToolPageCount = 0;
let zipModeState: 'empty' | 'pack' | 'inspect' = 'empty';
let zipPackFiles: Array<{ id: string; file: File }> = [];
let zipInspectData: {
  sourceName: string;
  entries: ZipEntryInfo[];
  extractOne: (entryPath: string) => Promise<Blob>;
} | null = null;

function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 2600);
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function readOptions(): ConvertOptions {
  return {
    ...DEFAULT_CONVERT_OPTIONS,
    quality: Math.max(0.4, Math.min(1, Number(optQuality.value) / 100 || 0.9)),
    maxWidth: Math.max(0, Number(optMaxWidth.value) || 0),
    renderScale: Math.max(1, Math.min(3, Number(optScale.value) || 2)),
    csvBom: optCsvBom.checked,
    jsonPretty: optJsonPretty.checked,
    pdfPageRange: optPdfRange.value.trim(),
    pdfRotation: 0,
    pdfSplitEachPage: false,
  };
}

function makeThumbIfImage(file: File, cat: FileCategory): string | undefined {
  if (cat !== 'image') return undefined;
  const ext = getExtension(file.name);
  if (ext === 'heic' || ext === 'heif') return undefined;
  return URL.createObjectURL(file);
}

function revokeQueueThumbs(items: Array<{ thumbUrl?: string }>): void {
  for (const it of items) {
    if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl);
  }
}

function updateDropzonePrompt(): void {
  const hasContent =
    (activeMode === 'convert' && convertQueue.length > 0) ||
    (activeMode === 'merge-pdf' && mergeQueue.length > 0) ||
    (activeMode === 'pdf-tools' && pdfToolFile !== null) ||
    (activeMode === 'zip' && zipModeState !== 'empty');

  dropzone.classList.toggle('compact', hasContent);

  if (activeMode === 'convert') {
    fileInput.accept = '';
    fileInput.multiple = true;
    dzTitle.textContent = hasContent ? 'Kéo thêm file vào đây hoặc dán Ctrl+V' : 'Kéo thả file vào đây hoặc bấm để chọn';
    dzSub.innerHTML =
      'Hỗ trợ PNG, JPG, WebP, HEIC, SVG, ICO, PDF, DOCX, XLSX, CSV, JSON, YAML, XML, MD, ZIP · Dán ảnh nhanh bằng <kbd>Ctrl+V</kbd>';
  } else if (activeMode === 'merge-pdf') {
    fileInput.accept = '.pdf,application/pdf,image/*,.heic,.heif,.svg';
    fileInput.multiple = true;
    dzTitle.textContent = hasContent ? 'Kéo thêm PDF hoặc ảnh để nối tiếp' : 'Thả nhiều file PDF và/hoặc Hình ảnh để ghép thành 1 PDF';
    dzSub.textContent = 'Hỗ trợ ghép trộn lẫn PDF, PNG, JPG, WebP, HEIC, SVG theo đúng thứ tự bạn sắp xếp.';
  } else if (activeMode === 'pdf-tools') {
    fileInput.accept = '.pdf,application/pdf';
    fileInput.multiple = false;
    dzTitle.textContent = hasContent ? 'Thả file PDF khác để thay thế' : 'Thả 1 file PDF vào đây để tách trang hoặc xoay trang';
    dzSub.textContent = 'Trích xuất đúng các trang bạn cần (vd: 1-3, 5), xoay 90°/180°/270°, hoặc tách từng trang riêng.';
  } else {
    fileInput.accept = '';
    fileInput.multiple = true;
    dzTitle.textContent = hasContent ? 'Kéo thêm file để nén ZIP hoặc thả 1 file .ZIP để giải nén' : 'Thả nhiều file để nén ZIP — hoặc thả file .ZIP để xem & giải nén';
    dzSub.textContent = 'Tự động nhận biết: thả 1 file .zip để mở xem & tải lẻ từng file, hoặc thả nhiều file bất kỳ để đóng gói .zip.';
  }
}

function setMode(mode: AppMode): void {
  activeMode = mode;
  for (const t of modeTabs) {
    const on = t.dataset.mode === mode;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  panelConvert.classList.toggle('hidden', mode !== 'convert' || convertQueue.length === 0);
  panelMerge.classList.toggle('hidden', mode !== 'merge-pdf' || mergeQueue.length === 0);
  panelPdfTools.classList.toggle('hidden', mode !== 'pdf-tools' || pdfToolFile === null);
  panelZip.classList.toggle('hidden', mode !== 'zip' || zipModeState === 'empty');
  updateDropzonePrompt();
}

function renderConvertPanel(): void {
  panelConvert.classList.toggle('hidden', activeMode !== 'convert' || convertQueue.length === 0);
  updateDropzonePrompt();
  if (!convertQueue.length) return;

  convertCount.textContent = `${convertQueue.length} file`;
  const doneItems = convertQueue.filter((it) => it.status === 'done' && it.result);
  btnDownloadZip.classList.toggle('hidden', doneItems.length < 2);
  const working = convertQueue.some((it) => it.status === 'working');
  btnConvertAll.disabled = working;

  // Render thanh "Đổi tất cả sang:" theo các nhóm đang có trong hàng đợi
  quickTargets.innerHTML = '';
  const cats = new Set(convertQueue.map((it) => it.category));
  if (convertQueue.length >= 2) {
    if (cats.size === 1 && cats.has('image')) {
      const lbl = document.createElement('span');
      lbl.className = 'qt-label';
      lbl.textContent = 'Đổi tất cả ảnh sang:';
      quickTargets.append(lbl);
      const presets: Array<{ id: TargetFormat; label: string }> = [
        { id: 'webp', label: 'WebP' },
        { id: 'jpg', label: 'JPG' },
        { id: 'png', label: 'PNG' },
        { id: 'pdf', label: 'PDF' },
        { id: 'ico', label: 'ICO' },
      ];
      for (const p of presets) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'qt-pill';
        b.textContent = p.label;
        b.onclick = () => {
          for (const it of convertQueue) {
            if (it.category === 'image') {
              it.target = p.id;
              it.status = 'idle';
              it.result = undefined;
              it.error = undefined;
            }
          }
          renderConvertPanel();
          showToast(`Đã chọn chuyển tất cả ảnh sang ${p.label}`);
        };
        quickTargets.append(b);
      }
    } else if (cats.size === 1 && cats.has('data')) {
      const lbl = document.createElement('span');
      lbl.className = 'qt-label';
      lbl.textContent = 'Đổi tất cả sang:';
      quickTargets.append(lbl);
      const presets: Array<{ id: TargetFormat; label: string }> = [
        { id: 'xlsx', label: 'XLSX' },
        { id: 'csv', label: 'CSV' },
        { id: 'json', label: 'JSON' },
        { id: 'yaml', label: 'YAML' },
      ];
      for (const p of presets) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'qt-pill';
        b.textContent = p.label;
        b.onclick = () => {
          for (const it of convertQueue) {
            const valid = getTargetOptionsForFile(it.file.name, it.file.type);
            if (valid.some((v) => v.id === p.id)) {
              it.target = p.id;
              it.status = 'idle';
              it.result = undefined;
              it.error = undefined;
            }
          }
          renderConvertPanel();
        };
        quickTargets.append(b);
      }
    }
  }

  convertList.innerHTML = '';
  for (const item of convertQueue) {
    const row = document.createElement('div');
    row.className = `file-row ${item.status}`;

    const thumb = document.createElement('div');
    thumb.className = `file-thumb cat-${item.category}`;
    if (item.thumbUrl) {
      const img = document.createElement('img');
      img.src = item.thumbUrl;
      img.alt = '';
      thumb.append(img);
    } else {
      thumb.textContent = (getExtension(item.file.name) || 'FILE').slice(0, 4);
    }

    const info = document.createElement('div');
    info.className = 'file-info';
    const nameEl = document.createElement('div');
    nameEl.className = 'file-name';
    nameEl.textContent = item.file.name;
    nameEl.title = item.file.name;

    const meta = document.createElement('div');
    meta.className = 'file-meta';
    meta.innerHTML = `<span>${formatBytes(item.file.size)}</span><span>·</span><span>${getCategoryLabel(item.category)}</span>`;

    if (item.status === 'done' && item.result) {
      const delta = formatSizeDelta(item.file.size, item.result.blob.size);
      const afterSpan = document.createElement('span');
      afterSpan.textContent = `→ ${formatBytes(item.result.blob.size)}`;
      afterSpan.style.fontWeight = '700';
      afterSpan.style.color = '#065f46';
      meta.append(afterSpan);
      if (delta.text) {
        const dp = document.createElement('span');
        dp.className = `delta-pill ${delta.smaller ? 'smaller' : 'larger'}`;
        dp.textContent = delta.text;
        meta.append(dp);
      }
      if (item.result.note) {
        const noteSpan = document.createElement('span');
        noteSpan.textContent = `· ${item.result.note}`;
        meta.append(noteSpan);
      }
    } else if (item.status === 'working' && item.progressLabel) {
      const lbl = document.createElement('span');
      lbl.textContent = `· ${item.progressLabel}`;
      lbl.style.color = '#4f46e5';
      lbl.style.fontWeight = '600';
      meta.append(lbl);
    }

    info.append(nameEl, meta);

    if (item.status === 'working') {
      const track = document.createElement('div');
      track.className = 'prog-track';
      const fill = document.createElement('div');
      fill.className = 'prog-fill';
      fill.style.width = `${Math.max(8, item.progress)}%`;
      track.append(fill);
      info.append(track);
    }

    if (item.status === 'error' && item.error) {
      const errEl = document.createElement('div');
      errEl.className = 'file-err';
      errEl.textContent = item.error;
      info.append(errEl);
    }

    const targetBox = document.createElement('div');
    targetBox.className = 'file-target';
    const arrow = document.createElement('span');
    arrow.className = 'arrow-sep';
    arrow.textContent = '→';
    const sel = document.createElement('select');
    sel.className = 'target-select';
    sel.disabled = item.status === 'working';
    const options = getTargetOptionsForFile(item.file.name, item.file.type);
    for (const o of options) {
      const optEl = document.createElement('option');
      optEl.value = o.id;
      optEl.textContent = o.label;
      if (o.id === item.target) optEl.selected = true;
      sel.append(optEl);
    }
    sel.onchange = () => {
      item.target = sel.value as TargetFormat;
      item.status = 'idle';
      item.result = undefined;
      item.error = undefined;
      renderConvertPanel();
    };
    targetBox.append(arrow, sel);

    const actions = document.createElement('div');
    actions.className = 'file-actions';

    if (item.status === 'done' && item.result) {
      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'btn sm success';
      dlBtn.textContent = 'Tải về';
      dlBtn.onclick = () => triggerDownload(item.result!.blob, item.result!.filename);
      actions.append(dlBtn);
    } else {
      const runBtn = document.createElement('button');
      runBtn.type = 'button';
      runBtn.className = 'btn sm primary';
      runBtn.textContent = item.status === 'working' ? 'Đang xử lý…' : 'Chuyển';
      runBtn.disabled = item.status === 'working';
      runBtn.onclick = () => void runSingleConvert(item);
      actions.append(runBtn);
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn del';
    delBtn.title = 'Xóa file này khỏi hàng đợi';
    delBtn.textContent = '×';
    delBtn.disabled = item.status === 'working';
    delBtn.onclick = () => {
      if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
      convertQueue = convertQueue.filter((x) => x.id !== item.id);
      renderConvertPanel();
    };
    actions.append(delBtn);

    row.append(thumb, info, targetBox, actions);
    convertList.append(row);
  }
}

async function runSingleConvert(item: QueueItem): Promise<void> {
  item.status = 'working';
  item.progress = 15;
  item.progressLabel = 'Đang chuẩn bị…';
  item.error = undefined;
  renderConvertPanel();

  try {
    const res = await convertFile(item.file, item.target, readOptions(), (pct, lbl) => {
      item.progress = pct;
      item.progressLabel = lbl;
      renderConvertPanel();
    });
    item.status = 'done';
    item.progress = 100;
    item.result = res;
  } catch (err) {
    item.status = 'error';
    item.error = err instanceof Error ? err.message : String(err);
  }
  renderConvertPanel();
}

async function runConvertAll(): Promise<void> {
  const pending = convertQueue.filter((it) => it.status !== 'done');
  if (!pending.length) {
    showToast('Tất cả file đã chuyển đổi xong!');
    return;
  }
  for (const item of pending) {
    await runSingleConvert(item);
  }
  const okCount = convertQueue.filter((it) => it.status === 'done').length;
  showToast(`Đã chuyển đổi xong ${okCount}/${convertQueue.length} file!`);
}

async function downloadAllAsZip(): Promise<void> {
  const doneItems = convertQueue.filter((it) => it.status === 'done' && it.result);
  if (!doneItems.length) return;
  btnDownloadZip.disabled = true;
  btnDownloadZip.textContent = 'Đang nén ZIP…';
  try {
    const files = doneItems.map((it) => ({
      file: new File([it.result!.blob], it.result!.filename, { type: it.result!.mimeType }),
      customName: it.result!.filename,
    }));
    const res = await packFilesToZip(files);
    triggerDownload(res.blob, res.filename);
    showToast(`Đã tải gói ${doneItems.length} file (.zip)`);
  } catch (err) {
    showToast(err instanceof Error ? err.message : String(err));
  } finally {
    btnDownloadZip.disabled = false;
    btnDownloadZip.textContent = 'Tải tất cả (.zip)';
  }
}

/* ==================== MERGE PDF MODE ==================== */
function renderMergePanel(): void {
  panelMerge.classList.toggle('hidden', activeMode !== 'merge-pdf' || mergeQueue.length === 0);
  updateDropzonePrompt();
  if (!mergeQueue.length) return;

  mergeCount.textContent = `${mergeQueue.length} file`;
  mergeList.innerHTML = '';

  mergeQueue.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'file-row';

    const thumb = document.createElement('div');
    thumb.className = `file-thumb cat-${item.category}`;
    if (item.thumbUrl) {
      const img = document.createElement('img');
      img.src = item.thumbUrl;
      thumb.append(img);
    } else {
      thumb.textContent = (getExtension(item.file.name) || 'PDF').slice(0, 4);
    }

    const info = document.createElement('div');
    info.className = 'file-info';
    info.innerHTML = `
      <div class="file-name">${idx + 1}. ${item.file.name.replace(/</g, '&lt;')}</div>
      <div class="file-meta"><span>${formatBytes(item.file.size)}</span><span>·</span><span>${getCategoryLabel(item.category)}</span></div>
    `;

    const spacer = document.createElement('div');

    const actions = document.createElement('div');
    actions.className = 'file-actions';

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'icon-btn';
    upBtn.textContent = '▲';
    upBtn.title = 'Đưa lên trên';
    upBtn.disabled = idx === 0;
    upBtn.onclick = () => {
      [mergeQueue[idx - 1], mergeQueue[idx]] = [mergeQueue[idx], mergeQueue[idx - 1]];
      renderMergePanel();
    };

    const dnBtn = document.createElement('button');
    dnBtn.type = 'button';
    dnBtn.className = 'icon-btn';
    dnBtn.textContent = '▼';
    dnBtn.title = 'Đưa xuống dưới';
    dnBtn.disabled = idx === mergeQueue.length - 1;
    dnBtn.onclick = () => {
      [mergeQueue[idx + 1], mergeQueue[idx]] = [mergeQueue[idx], mergeQueue[idx + 1]];
      renderMergePanel();
    };

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn del';
    delBtn.textContent = '×';
    delBtn.onclick = () => {
      if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
      mergeQueue = mergeQueue.filter((x) => x.id !== item.id);
      mergeResult.classList.add('hidden');
      renderMergePanel();
    };

    actions.append(upBtn, dnBtn, delBtn);
    row.append(thumb, info, spacer, actions);
    mergeList.append(row);
  });
}

async function runMergePdf(): Promise<void> {
  if (!mergeQueue.length) return;
  btnMergeRun.disabled = true;
  btnMergeRun.textContent = 'Đang ghép PDF…';
  mergeResult.classList.add('hidden');
  try {
    const res = await mergeFilesToPdf(
      mergeQueue.map((m) => m.file),
      readOptions(),
      (_pct, lbl) => {
        if (lbl) btnMergeRun.textContent = lbl;
      },
    );
    triggerDownload(res.blob, res.filename);
    mergeResult.innerHTML = '';
    const txt = document.createElement('span');
    txt.textContent = `✓ Đã ghép xong: ${res.filename} (${formatBytes(res.blob.size)} · ${res.note})`;
    const dl = document.createElement('button');
    dl.type = 'button';
    dl.className = 'btn sm success';
    dl.textContent = 'Tải lại PDF';
    dl.onclick = () => triggerDownload(res.blob, res.filename);
    mergeResult.append(txt, dl);
    mergeResult.classList.remove('hidden');
    showToast('Đã ghép thành công 1 file PDF!');
  } catch (err) {
    showToast(err instanceof Error ? err.message : String(err));
  } finally {
    btnMergeRun.disabled = false;
    btnMergeRun.textContent = 'Ghép thành 1 file PDF';
  }
}

/* ==================== PDF SPLIT / ROTATE MODE ==================== */
async function loadPdfToolFile(file: File): Promise<void> {
  pdfToolFile = file;
  pdfToolName.textContent = file.name;
  pdfToolMeta.textContent = `${formatBytes(file.size)} · Đang đếm số trang…`;
  pdfToolResult.classList.add('hidden');
  panelPdfTools.classList.remove('hidden');
  updateDropzonePrompt();

  try {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
    pdfToolPageCount = doc.getPageCount();
    pdfToolMeta.textContent = `${formatBytes(file.size)} · ${pdfToolPageCount} trang`;
  } catch {
    pdfToolPageCount = 0;
    pdfToolMeta.textContent = `${formatBytes(file.size)}`;
  }
}

async function runPdfTools(): Promise<void> {
  if (!pdfToolFile) return;
  btnPdfRun.disabled = true;
  btnPdfRun.textContent = 'Đang xử lý PDF…';
  pdfToolResult.classList.add('hidden');
  try {
    const opts: ConvertOptions = {
      ...readOptions(),
      pdfPageRange: ptRange.value.trim(),
      pdfRotation: (Number(ptRotate.value) || 0) as 0 | 90 | 180 | 270,
      pdfSplitEachPage: ptSplitEach.checked,
    };
    const res = await convertPdfFile(pdfToolFile, 'pdf-edit', opts);
    triggerDownload(res.blob, res.filename);
    pdfToolResult.innerHTML = '';
    const txt = document.createElement('span');
    txt.textContent = `✓ Hoàn tất: ${res.filename} (${formatBytes(res.blob.size)} · ${res.note})`;
    const dl = document.createElement('button');
    dl.type = 'button';
    dl.className = 'btn sm success';
    dl.textContent = 'Tải lại';
    dl.onclick = () => triggerDownload(res.blob, res.filename);
    pdfToolResult.append(txt, dl);
    pdfToolResult.classList.remove('hidden');
    showToast('Đã xử lý xong PDF!');
  } catch (err) {
    showToast(err instanceof Error ? err.message : String(err));
  } finally {
    btnPdfRun.disabled = false;
    btnPdfRun.textContent = 'Xử lý & Tải về';
  }
}

/* ==================== ZIP MODE ==================== */
function renderZipPanel(): void {
  panelZip.classList.toggle('hidden', activeMode !== 'zip' || zipModeState === 'empty');
  updateDropzonePrompt();
  if (zipModeState === 'empty') return;

  zipList.innerHTML = '';
  if (zipModeState === 'inspect' && zipInspectData) {
    zipStatusPill.textContent = `Giải nén: ${zipInspectData.sourceName}`;
    zipStatusHint.textContent = `${zipInspectData.entries.length} file bên trong`;
    btnZipPack.classList.add('hidden');
    zipNameRow.classList.add('hidden');

    if (!zipInspectData.entries.length) {
      zipList.innerHTML = '<div class="bar-hint">Gói ZIP này không chứa file nào.</div>';
      return;
    }

    for (const entry of zipInspectData.entries) {
      const row = document.createElement('div');
      row.className = 'file-row';

      const ext = getExtension(entry.name);
      const cat = detectCategory(entry.name);
      const thumb = document.createElement('div');
      thumb.className = `file-thumb cat-${cat}`;
      thumb.textContent = (ext || 'FILE').slice(0, 4);

      const info = document.createElement('div');
      info.className = 'file-info';
      const nameEl = document.createElement('div');
      nameEl.className = 'file-name';
      nameEl.textContent = entry.path;
      nameEl.title = entry.path;
      const metaEl = document.createElement('div');
      metaEl.className = 'file-meta';
      metaEl.textContent = entry.size > 0 ? formatBytes(entry.size) : 'File trong ZIP';
      info.append(nameEl, metaEl);

      const spacer = document.createElement('div');
      const actions = document.createElement('div');
      actions.className = 'file-actions';
      const dl = document.createElement('button');
      dl.type = 'button';
      dl.className = 'btn sm primary';
      dl.textContent = 'Tải file';
      dl.onclick = async () => {
        dl.disabled = true;
        dl.textContent = 'Đang giải nén…';
        try {
          const blob = await zipInspectData!.extractOne(entry.path);
          triggerDownload(blob, entry.name);
        } catch (err) {
          showToast(err instanceof Error ? err.message : String(err));
        } finally {
          dl.disabled = false;
          dl.textContent = 'Tải file';
        }
      };
      actions.append(dl);
      row.append(thumb, info, spacer, actions);
      zipList.append(row);
    }
    return;
  }

  // Pack mode
  zipStatusPill.textContent = `Đóng gói ZIP (${zipPackFiles.length} file)`;
  const totalBytes = zipPackFiles.reduce((s, f) => s + f.file.size, 0);
  zipStatusHint.textContent = `Tổng dung lượng gốc: ${formatBytes(totalBytes)}`;
  btnZipPack.classList.remove('hidden');
  zipNameRow.classList.remove('hidden');
  if (!zipOutName.value.trim()) {
    zipOutName.value = `ConvertPod-${new Date().toISOString().slice(0, 10)}.zip`;
  }

  for (const item of zipPackFiles) {
    const row = document.createElement('div');
    row.className = 'file-row';
    const cat = detectCategory(item.file.name, item.file.type);
    const thumb = document.createElement('div');
    thumb.className = `file-thumb cat-${cat}`;
    thumb.textContent = (getExtension(item.file.name) || 'FILE').slice(0, 4);

    const info = document.createElement('div');
    info.className = 'file-info';
    const nameEl = document.createElement('div');
    nameEl.className = 'file-name';
    nameEl.textContent = item.file.name;
    const metaEl = document.createElement('div');
    metaEl.className = 'file-meta';
    metaEl.textContent = formatBytes(item.file.size);
    info.append(nameEl, metaEl);

    const spacer = document.createElement('div');
    const actions = document.createElement('div');
    actions.className = 'file-actions';
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn del';
    delBtn.textContent = '×';
    delBtn.onclick = () => {
      zipPackFiles = zipPackFiles.filter((x) => x.id !== item.id);
      if (!zipPackFiles.length) zipModeState = 'empty';
      renderZipPanel();
    };
    actions.append(delBtn);
    row.append(thumb, info, spacer, actions);
    zipList.append(row);
  }
}

async function runZipPack(): Promise<void> {
  if (!zipPackFiles.length) return;
  btnZipPack.disabled = true;
  btnZipPack.textContent = 'Đang nén ZIP…';
  zipResult.classList.add('hidden');
  try {
    const res = await packFilesToZip(
      zipPackFiles.map((x) => ({ file: x.file })),
      zipOutName.value.trim() || undefined,
    );
    triggerDownload(res.blob, res.filename);
    zipResult.innerHTML = '';
    const txt = document.createElement('span');
    txt.textContent = `✓ Đã tạo gói ZIP: ${res.filename} (${formatBytes(res.blob.size)})`;
    const dl = document.createElement('button');
    dl.type = 'button';
    dl.className = 'btn sm success';
    dl.textContent = 'Tải lại ZIP';
    dl.onclick = () => triggerDownload(res.blob, res.filename);
    zipResult.append(txt, dl);
    zipResult.classList.remove('hidden');
    showToast('Đã nén thành công file ZIP!');
  } catch (err) {
    showToast(err instanceof Error ? err.message : String(err));
  } finally {
    btnZipPack.disabled = false;
    btnZipPack.textContent = 'Nén thành file .ZIP';
  }
}

/* ==================== UNIFIED FILE INGESTION ==================== */
async function handleIncomingFiles(fileList: FileList | File[]): Promise<void> {
  const files = Array.from(fileList || []);
  if (!files.length) return;

  if (activeMode === 'merge-pdf') {
    let added = 0;
    for (const f of files) {
      const cat = detectCategory(f.name, f.type);
      if (cat !== 'pdf' && cat !== 'image') {
        showToast(`Bỏ qua "${f.name}" — Ghép PDF chỉ nhận file PDF và hình ảnh.`);
        continue;
      }
      mergeQueue.push({
        id: `m-${nextId++}`,
        file: f,
        category: cat,
        thumbUrl: makeThumbIfImage(f, cat),
      });
      added++;
    }
    if (added > 0) {
      mergeResult.classList.add('hidden');
      renderMergePanel();
    }
    return;
  }

  if (activeMode === 'pdf-tools') {
    const pdf = files.find((f) => detectCategory(f.name, f.type) === 'pdf');
    if (!pdf) {
      showToast('Chế độ Tách & Xoay chỉ nhận file PDF.');
      return;
    }
    await loadPdfToolFile(pdf);
    return;
  }

  if (activeMode === 'zip') {
    // Nếu thả đúng 1 file .zip vào lúc đang trống -> tự động mở chế độ xem & giải nén
    if (files.length === 1 && detectCategory(files[0].name, files[0].type) === 'archive' && zipPackFiles.length === 0) {
      try {
        const inspected = await inspectZipFile(files[0]);
        zipInspectData = { sourceName: files[0].name, ...inspected };
        zipModeState = 'inspect';
        zipResult.classList.add('hidden');
        renderZipPanel();
        return;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Không đọc được file ZIP này.');
        return;
      }
    }
    zipInspectData = null;
    zipModeState = 'pack';
    for (const f of files) {
      zipPackFiles.push({ id: `z-${nextId++}`, file: f });
    }
    zipResult.classList.add('hidden');
    renderZipPanel();
    return;
  }

  // Default: Convert mode (nếu thả duy nhất 1 file .zip khi hàng đợi đang rỗng -> gợi ý mở chế độ giải nén ZIP ngay!)
  if (files.length === 1 && detectCategory(files[0].name, files[0].type) === 'archive' && convertQueue.length === 0) {
    setMode('zip');
    await handleIncomingFiles(files);
    showToast('Đã tự mở trình xem & giải nén ZIP cho file của bạn!');
    return;
  }

  for (const f of files) {
    const cat = detectCategory(f.name, f.type);
    convertQueue.push({
      id: `c-${nextId++}`,
      file: f,
      category: cat,
      target: getDefaultTargetForFile(f.name, f.type),
      thumbUrl: makeThumbIfImage(f, cat),
      status: 'idle',
      progress: 0,
    });
  }
  renderConvertPanel();
}

/* ==================== EVENTS ==================== */
for (const tab of modeTabs) {
  tab.onclick = () => setMode(tab.dataset.mode as AppMode);
}

btnPickFiles.onclick = (e) => {
  e.stopPropagation();
  fileInput.click();
};
btnAddMore.onclick = () => fileInput.click();
btnMergeAdd.onclick = () => fileInput.click();
btnPdfChange.onclick = () => fileInput.click();
btnZipAdd.onclick = () => fileInput.click();

dropzone.onclick = (e) => {
  if ((e.target as HTMLElement).closest('button')) return;
  fileInput.click();
};
dropzone.onkeydown = (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileInput.click();
  }
};

fileInput.onchange = () => {
  if (fileInput.files && fileInput.files.length) {
    void handleIncomingFiles(fileInput.files);
    fileInput.value = '';
  }
};

let dragCounter = 0;
document.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragCounter++;
  dropzone.classList.add('drag-over');
});
document.addEventListener('dragover', (e) => {
  e.preventDefault();
});
document.addEventListener('dragleave', () => {
  dragCounter = Math.max(0, dragCounter - 1);
  if (dragCounter === 0) dropzone.classList.remove('drag-over');
});
document.addEventListener('drop', (e) => {
  e.preventDefault();
  dragCounter = 0;
  dropzone.classList.remove('drag-over');
  if (e.dataTransfer?.files?.length) {
    void handleIncomingFiles(e.dataTransfer.files);
  }
});

// Dán ảnh trực tiếp từ Clipboard (Ctrl+V)
window.addEventListener('paste', (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;
  const pasted: File[] = [];
  for (const it of Array.from(items)) {
    if (it.kind === 'file') {
      const f = it.getAsFile();
      if (f) {
        const ext = f.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
        const named = f.name && f.name !== 'image.png'
          ? f
          : new File([f], `clipboard-${Date.now()}.${ext}`, { type: f.type || 'image/png' });
        pasted.push(named);
      }
    }
  }
  if (pasted.length) {
    e.preventDefault();
    void handleIncomingFiles(pasted);
    showToast(`Đã dán ${pasted.length} file từ Clipboard!`);
  }
});

btnPasteHint.onclick = async (e) => {
  e.stopPropagation();
  if (!navigator.clipboard?.read) {
    showToast('Hãy nhấn Ctrl+V bất kỳ đâu trên trang để dán ảnh từ Clipboard!');
    return;
  }
  try {
    const clipItems = await navigator.clipboard.read();
    const files: File[] = [];
    for (const ci of clipItems) {
      const imgType = ci.types.find((t) => t.startsWith('image/'));
      if (imgType) {
        const blob = await ci.getType(imgType);
        const ext = imgType.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
        files.push(new File([blob], `clipboard-${Date.now()}.${ext}`, { type: imgType }));
      }
    }
    if (files.length) {
      await handleIncomingFiles(files);
      showToast(`Đã dán ${files.length} ảnh từ Clipboard!`);
    } else {
      showToast('Không thấy ảnh trong Clipboard — thử copy ảnh rồi nhấn Ctrl+V nhé.');
    }
  } catch {
    showToast('Nhấn Ctrl+V trực tiếp trên trang để dán ảnh từ Clipboard!');
  }
};

btnToggleOpts.onclick = () => {
  optsDrawer.classList.toggle('hidden');
};
optQuality.oninput = () => {
  optQualityVal.textContent = `${optQuality.value}%`;
};
btnConvertAll.onclick = () => void runConvertAll();
btnDownloadZip.onclick = () => void downloadAllAsZip();
btnClearAll.onclick = () => {
  revokeQueueThumbs(convertQueue);
  convertQueue = [];
  renderConvertPanel();
};

btnMergeRun.onclick = () => void runMergePdf();
btnMergeClear.onclick = () => {
  revokeQueueThumbs(mergeQueue);
  mergeQueue = [];
  mergeResult.classList.add('hidden');
  renderMergePanel();
};

btnPdfRun.onclick = () => void runPdfTools();

btnZipPack.onclick = () => void runZipPack();
btnZipClear.onclick = () => {
  zipModeState = 'empty';
  zipPackFiles = [];
  zipInspectData = null;
  zipResult.classList.add('hidden');
  renderZipPanel();
};

for (const card of formatCards) {
  card.onclick = () => {
    if (card.dataset.switchMode === 'zip') {
      setMode('zip');
    } else {
      setMode('convert');
    }
    const prevAccept = fileInput.accept;
    fileInput.accept = card.dataset.accept || '';
    fileInput.click();
    setTimeout(() => {
      fileInput.accept = prevAccept;
    }, 300);
  };
}

setMode('convert');
