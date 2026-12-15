import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOutputFilename,
  detectCategory,
  formatBytes,
  formatSizeDelta,
  getDefaultTargetForFile,
  getTargetOptionsForFile,
  parsePageRange,
} from '../src/core/formats.ts';
import {
  encodeBmpFromRgba,
  encodeIcoFromPngs,
  htmlToMarkdown,
  objectToXml,
  rowsToHtmlTable,
  rowsToMarkdownTable,
} from '../src/core/encoders.ts';

test('formats: nhận diện nhóm file và định dạng đích mặc định thông minh', () => {
  assert.equal(detectCategory('photo.HEIC'), 'image');
  assert.equal(detectCategory('vector.svg'), 'image');
  assert.equal(detectCategory('hop-dong.PDF'), 'pdf');
  assert.equal(detectCategory('bao-cao.xlsx'), 'data');
  assert.equal(detectCategory('config.yml'), 'data');
  assert.equal(detectCategory('don-xin-nghi.docx'), 'document');
  assert.equal(detectCategory('backup.zip'), 'archive');

  assert.equal(getDefaultTargetForFile('IMG_001.HEIC'), 'jpg');
  assert.equal(getDefaultTargetForFile('banner.jpg'), 'webp');
  assert.equal(getDefaultTargetForFile('logo.svg'), 'png');
  assert.equal(getDefaultTargetForFile('tailieu.pdf'), 'pdf-png');
  assert.equal(getDefaultTargetForFile('bang-luong.xlsx'), 'csv');
  assert.equal(getDefaultTargetForFile('danh-sach.csv'), 'xlsx');
  assert.equal(getDefaultTargetForFile('thuyet-minh.docx'), 'pdf');

  const csvTargets = getTargetOptionsForFile('data.csv').map((o) => o.id);
  assert.equal(csvTargets.includes('csv'), false);
  assert.equal(csvTargets.includes('xlsx'), true);
  assert.equal(csvTargets.includes('json'), true);
});

test('formats: buildOutputFilename, formatBytes, formatSizeDelta', () => {
  assert.equal(buildOutputFilename('Báo cáo: tháng 12.xlsx', 'csv'), 'Báo cáo_ tháng 12.csv');
  assert.equal(buildOutputFilename('slide.pdf', 'zip', '-pages-png'), 'slide-pages-png.zip');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(2 * 1024 * 1024), '2.00 MB');

  assert.deepEqual(formatSizeDelta(1000, 250), { text: '-75%', smaller: true });
  assert.deepEqual(formatSizeDelta(1000, 1200), { text: '+20%', smaller: false });
});

test('formats: parsePageRange hỗ trợ dải trang xuôi/ngược và loại trùng lặp', () => {
  assert.deepEqual(parsePageRange('', 4), [0, 1, 2, 3]);
  assert.deepEqual(parsePageRange('1-3, 5', 6), [0, 1, 2, 4]);
  assert.deepEqual(parsePageRange('3-1, 2, 99', 4), [2, 1, 0]);
  assert.deepEqual(parsePageRange('10-12', 4), []);
});

test('encoders: tạo BMP 24-bit chuẩn với nền trắng khi ảnh có alpha', () => {
  // 2x1 RGBA: pixel 0 đỏ đục, pixel 1 trong suốt (phải blend thành trắng 255,255,255)
  const rgba = new Uint8Array([
    255, 0, 0, 255,
    0, 0, 0, 0,
  ]);
  const bmp = encodeBmpFromRgba(rgba, 2, 1);
  assert.equal(bmp[0], 0x42); // 'B'
  assert.equal(bmp[1], 0x4d); // 'M'
  // Row size padded to 4 bytes: 2*3 = 6 -> 8 bytes -> total = 54 + 8 = 62
  assert.equal(bmp.byteLength, 62);
  // Pixel 0 ở BGR: (0, 0, 255)
  assert.equal(bmp[54], 0);
  assert.equal(bmp[55], 0);
  assert.equal(bmp[56], 255);
  // Pixel 1 trong suốt -> trắng (255, 255, 255)
  assert.equal(bmp[57], 255);
  assert.equal(bmp[58], 255);
  assert.equal(bmp[59], 255);
});

test('encoders: đóng gói nhiều PNG thành Windows .ICO chuẩn', () => {
  const fakePng16 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2]);
  const fakePng256 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 3, 4, 5]);
  const ico = encodeIcoFromPngs([
    { size: 16, pngBytes: fakePng16 },
    { size: 256, pngBytes: fakePng256 },
  ]);
  const view = new DataView(ico.buffer);
  assert.equal(view.getUint16(0, true), 0);
  assert.equal(view.getUint16(2, true), 1); // ICO type
  assert.equal(view.getUint16(4, true), 2); // 2 images
  assert.equal(ico[6], 16); // width 16
  assert.equal(ico[22], 0); // width 256 được mã hóa thành 0
  assert.equal(ico.byteLength, 6 + 32 + fakePng16.byteLength + fakePng256.byteLength);
});

test('encoders: XML, Markdown table, HTML table và HTML -> Markdown', () => {
  const rows = [
    { 'Họ tên': 'Nguyễn Văn A', 'Điểm': 9.5 },
    { 'Họ tên': 'Trần Thị B', 'Điểm': 8.0 },
  ];
  const md = rowsToMarkdownTable(rows);
  assert.ok(md.includes('| Họ tên | Điểm |'));
  assert.ok(md.includes('| Nguyễn Văn A | 9.5 |'));

  const html = rowsToHtmlTable(rows, 'Bảng điểm');
  assert.ok(html.includes('<title>Bảng điểm</title>'));
  assert.ok(html.includes('<td>Nguyễn Văn A</td>'));

  const xml = objectToXml(rows, 'students');
  assert.ok(xml.includes('<students>'));
  assert.ok(xml.includes('<student>'));
  assert.ok(xml.includes('Nguyễn Văn A'));

  const convertedMd = htmlToMarkdown('<h1>Tiêu đề</h1><p>Đoạn <strong>in đậm</strong> &amp; <em>nghiêng</em></p>');
  assert.equal(convertedMd, '# Tiêu đề\n\nĐoạn **in đậm** & *nghiêng*');
});
