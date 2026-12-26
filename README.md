# CFOP 3×3 · Web Trainer

Web app học và luyện **CFOP 3×3** với cube 3D tương tác, kèm bộ **119 trường hợp** (F2L · OLL · PLL) và công cụ kiểm chứng công thức tự động.

- **119 case**: F2L 41 · OLL 57 · PLL 21
- **311 công thức**: 192 web + 119 CubingCompass
- **Cube 3D**: Three.js, sticker bo góc, xoay/zoom, animation từng move
- **Từng bước**: Next / Prev / Bắt đầu lại; highlight token đang chạy
- **Kiểm chứng**: round-trip parser 311/311, phủ CubingCompass 119/119, đối chiếu F2L trên cùng scramble chính
- **Âm thanh**: tiếng xoay cube thật (CC0), khác tiếng whoosh khi xoay nguyên khối `x/y/z`; bật/tắt bằng icon loa góc trên phải
- **Tốc độ**: thanh trượt từ `0.1×` đến `2×`
- **Học theo màu**: F2L giữ màu phần F2L + tâm; OLL chỉ tô vàng sticker định hướng; PLL giữ màu tầng cuối — phần còn lại màu xám

## Chạy local

Project chạy hoàn toàn tĩnh, không cần cài npm — Three.js đã được vendor sẵn trong `vendor/three/`.

```bash
python3 -m http.server 5173
```

Mở `http://localhost:5173` (hoặc `npm run dev` cũng gọi lệnh trên).

Lưu ý: cần chạy qua HTTP server (không mở trực tiếp `file://`) để trình duyệt cho phép ES module, `fetch('src/data/cases.json')` và Web Audio.

## Cấu trúc thư mục

```text
.
├── index.html                     # trang chính
├── src/
│   ├── main.js                    # UI, sidebar, điều khiển, tab kiểm chứng
│   ├── cube.js                    # simulator cube 3x3 + parser move
│   ├── cube3d.js                  # renderer Three.js + animation
│   ├── verify.js                  # logic kiểm chứng công thức
│   ├── sound.js                   # âm thanh xoay cube
│   ├── style.css                  # giao diện
│   ├── rubik-turn.wav             # sample tiếng xoay (CC0)
│   └── data/cases.json            # 119 case / 311 công thức
├── vendor/three/                  # Three.js r188 (vendor offline)
├── scripts/export_data.py         # xuất lại cases.json từ pipeline nguồn
├── booklets/                      # sổ học A4/A5 (PDF + LaTeX)
│   ├── f2l/F2L-41-So-hoc-A4.{pdf,tex}
│   ├── oll/OLL-57-So-hoc-A4.{pdf,tex}
│   ├── pll/PLL-21-So-hoc-A4.{pdf,tex}
│   ├── cfop-a4/CFOP-3x3-Tong-hop-A4.{pdf,tex}
│   └── cfop-a5/CFOP-3x3-Tong-hop-A5.{pdf,tex}
├── references/cubingcompass/      # tài liệu gốc tham khảo (không đưa lên git)
├── .nojekyll
└── README.md
```

## Tính năng chi tiết

### 1. Xem case & cube 3D
- Chọn **F2L / OLL / PLL**, lọc theo nhóm, tìm theo số case, tên hoặc chuỗi move.
- Cube 3D hiển thị đúng trạng thái case (nghịch đảo công thức đang chọn).
- Kéo chuột để xoay góc nhìn, lăn chuột để zoom.
- Ô màu xám = sticker không cần quan sát (giống sơ đồ trong sổ học).

### 2. Hướng dẫn từng bước
- `Bắt đầu`: tua cube về trạng thái case của công thức đang chọn, đặt về bước 0.
- `Bước tiếp ▶` (Next): thực hiện đúng move kế tiếp, highlight token tương ứng, cập nhật `Bước i / N`.
- `◀ Bước trước`: lùi lại một bước.
- Chọn công thức khác rồi bấm `Bước tiếp ▶`: tự tua về case của công thức đó và chạy bước 1.
- Move 180° (`U2`, `R2`…) xử lý như 2 nhịp.

### 3. Đối chiếu công thức
- `Phát toàn bộ công thức`: tua về case rồi phát toàn bộ công thức đang chọn.
- `Tua về case chuẩn`: tua cube về trạng thái case tính từ công thức web chính.
- `Chạy thử công thức này`: thực thi công thức đang chọn ngay từ trạng thái cube hiện tại, không tua lại — dùng để kiểm tra công thức thay thế / CC có khớp case chuẩn không.
- `Cube đã giải`: reset cube đã giải.

### 4. Kiểm chứng tự động
Tab **Kiểm chứng** chạy trực tiếp bằng simulator JavaScript:
- **Round-trip parser**: tua nghịch đảo công thức rồi thực thi lại → phải về cube giải.
- **Đối chiếu F2L**: lấy scramble từ công thức web chính, chạy từng công thức thay thế / CC; phải giải xong cross + cả 4 slot F2L. Công thức CC có AUF được bỏ qua tự động.
- **Độ phủ CubingCompass**: xác nhận 119/119 case có công thức CC.
- Hiển thị cảnh báo nếu có công thức không khớp thế chính và cho phép mở trực tiếp case đó.

### 5. Âm thanh & tốc độ
- Tiếng xoay cube lấy từ bản ghi thật **“Rubik Cube Turn - 9” — SpaceJoe** (Freesound #486585, **CC0 1.0**), đã cắt ngắn còn ~0,26 giây tại `src/rubik-turn.wav`.
- Move 180° phát 2 nhịp.
- Xoay nguyên khối `x / y / z` phát tiếng whoosh nhẹ khác với tiếng xoay mặt cube (không có tiếng “tách” nhựa).
- Nút loa ở góc trên bên phải bật/tắt âm thanh; trạng thái lưu trong `localStorage`.
- Thanh trượt tốc độ từ `0.1×` đến `2×`, mốc `0.25× / 0.5× / 1× / 1.5× / 2×`.

## Deploy GitHub Pages

Repo là static site, không cần build. Cách nhanh nhất:

1. Tạo repo **public** trên GitHub, ví dụ `cfop-3x3-web-trainer`.
2. Push nội dung thư mục này lên nhánh `main` (root repo).
3. Vào **Settings → Pages → Build and deployment → Deploy from a branch**:
   - Branch: `main`
   - Folder: `/ (root)`
4. Chờ 1–2 phút, site sẽ ở `https://<username>.github.io/<repo>/`.

Repo đã có `.nojekyll` để GitHub Pages phục vụ file tĩnh trực tiếp. `scripts/export_data.py` chỉ dùng để xuất lại `src/data/cases.json` từ pipeline nguồn, không cần chạy khi deploy.

## Nguồn & ghi công

- Công thức web: [rubikstore.vn](https://rubikstore.vn) — 41 F2L / 57 OLL / 21 PLL nâng cao (Rubik Ocean).
- Công thức bổ sung: **CubingCompass 3×3×3** (F2L / OLL / PLL đầy đủ).
- Âm thanh: **“Rubik Cube Turn - 9” — SpaceJoe**, Freesound #486585, CC0 1.0: https://freesound.org/people/SpaceJoe/sounds/486585/
- Thư viện đồ hoạ: [Three.js](https://threejs.org/) r188 (MIT), vendor trong `vendor/three/`.
