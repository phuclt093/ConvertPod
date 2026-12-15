# ConvertPod

Công cụ web chuyển đổi file đa năng, siêu tốc và **100% cục bộ ngay trên trình duyệt** (không tải file lên server, không quảng cáo, không giới hạn lượt).

## Tính năng chính
- **Hình ảnh & Icon:** `PNG / JPG / WebP / AVIF / HEIC (iPhone) / SVG / BMP / ICO` → `WebP / JPG / PNG / PDF / ICO đa kích thước (16→256px) / BMP / Base64`, hỗ trợ dán ảnh trực tiếp bằng `Ctrl+V`, tùy chỉnh chất lượng và giới hạn chiều rộng.
- **Tài liệu PDF:** Chuyển PDF sang ảnh `PNG / JPG / WebP` (1x–3x), trích xuất chữ `TXT / HTML`, **Ghép nhiều PDF & Ảnh thành 1 file PDF**, **Tách trang theo dải (`1-3, 5`) & Xoay trang (`90°/180°/270°`)**.
- **Bảng tính & Dữ liệu:** Chuyển chéo `XLSX / XLS / ODS / CSV / TSV / JSON / YAML / XML` sang `XLSX / CSV (có UTF-8 BOM chống lỗi font Excel) / JSON / YAML / XML / Bảng HTML / Bảng Markdown`.
- **Văn bản:** `DOCX / Markdown / HTML / TXT` → `PDF` (hỗ trợ đầy đủ tiếng Việt Unicode khổ A4), `HTML` độc lập, `Markdown`, `TXT`.
- **Nén & Giải nén ZIP:** Đóng gói nhiều file thành `.zip`, hoặc thả file `.zip` để xem danh sách & tải lẻ từng file ngay.

## Chạy cục bộ & Build
```bash
npm install
npm run dev        # Chạy dev server
npm run typecheck  # Kiểm tra TypeScript
npm test           # Chạy unit test
npm run build      # Build bản tĩnh vào dist/ (sẵn sàng deploy Cloudflare Pages)
```
