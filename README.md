# CFOP 3×3 · Web Trainer

Web app học và luyện **CFOP 3×3** với cube 3D tương tác, kèm bộ **119 trường hợp** (F2L · OLL · PLL), công cụ kiểm chứng công thức tự động và bấm giờ kiểu cstimer.

- **119 case**: F2L 41 · OLL 57 · PLL 21
- **276 công thức duy nhất**: 191 web + 85 CubingCompass (34 công thức CC trùng công thức web đã gộp vào thẻ web với nhãn `≡CC#xx`, vẫn phủ 119/119 case)
- **Cube 3D**: Three.js, sticker bo góc, xoay/zoom, animation từng move
- **Từng bước**: Next / Prev / Bắt đầu lại; highlight token đang chạy
- **Kiểm chứng**: round-trip parser 276/276, phủ CubingCompass 119/119 (34 trùng web đã gộp), đối chiếu F2L trên cùng scramble chính
- **Âm thanh**: tiếng xoay cube thật (CC0), khác tiếng whoosh khi xoay nguyên khối `x/y/z`; bật/tắt bằng icon loa góc trên phải
- **Tốc độ**: thanh trượt từ `0.1×` đến `2×`
- **Học theo màu**: F2L giữ màu phần F2L + tâm; OLL chỉ tô vàng sticker định hướng; PLL giữ màu tầng cuối — phần còn lại màu xám
- **Quy ước màu**: `U` vàng · `D` trắng · `F` xanh lá · `B` xanh dương · `R` đỏ · `L` cam (đồng bộ cube 3D, sơ đồ 6 mặt, chú giải và favicon)
- **Song ngữ Việt / English**: mặc định tiếng Việt, chuyển bằng nút `VI | EN` ở góc trên phải; lựa chọn được lưu lại
- **Chế độ Sáng / Tối**: nút mặt trăng / mặt trời ở góc trên phải; lần đầu tự theo cài đặt hệ thống, sau đó lưu lựa chọn trong `localStorage` — áp dụng cho cả tab học, bấm giờ, kiểm chứng và drawer mobile
- **Bấm giờ**: scramble 3×3 ngẫu nhiên 20 move, giữ Space / chạm để chuẩn bị, thả để bắt đầu; **chế độ focus toàn màn hình** khi đồng hồ chạy; kiểm tra 15 giây WCA tùy chọn; giữ màn hình sáng; xem trước **6 mặt Rubik** dạng khai triển 2D theo scramble hiện tại; lịch sử lưu `localStorage`; thống kê Best / Mean / Ao5 / Ao12; thêm `+2` / `DNF`, xóa từng lần, xóa hết, xuất–nhập JSON
- **Responsive**: tối ưu cho PC, laptop, tablet, phone; sidebar dạng drawer trên màn hình nhỏ, thanh tab cuộn ngang và vùng chạm lớn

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
├── favicon.svg / favicon-32.png / apple-touch-icon.png  # icon tab & mobile
├── src/
│   ├── main.js                    # UI, sidebar, điều khiển, tab kiểm chứng / bấm giờ
│   ├── cube.js                    # simulator cube 3x3 + parser move
│   ├── cube3d.js                  # renderer Three.js + animation
│   ├── verify.js                  # logic kiểm chứng công thức
│   ├── sound.js                   # âm thanh xoay cube
│   ├── i18n.js                    # song ngữ Việt / English
│   ├── theme.js                   # chuyển chế độ sáng / tối
│   ├── wakelock.js                # giữ màn hình sáng khi dùng bấm giờ
│   ├── timer.js                   # bấm giờ, scramble, 6 mặt cube, thống kê, lịch sử
│   ├── style.css                  # giao diện + responsive
│   ├── rubik-turn.wav             # sample tiếng xoay (CC0)
│   └── data/cases.json            # 119 case / 276 công thức duy nhất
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
- **Ghi nhớ công thức đang học**: bấm chọn công thức nào trong case thì lựa chọn được lưu vào `localStorage` theo từng case, tự chọn lại khi mở lại case / tải lại trang; thẻ công thức có nhãn `★ Đang học` và case có dấu `★` trong danh sách.
- **Chống trùng công thức**: công thức CC trùng với công thức web được gộp thành một thẻ duy nhất, gắn nhãn `≡CC#xx` (34 trường hợp trong F2L/OLL/PLL); không hiển thị hoặc in lặp trong sổ học.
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
- **Độ phủ CubingCompass**: xác nhận 119/119 case có công thức CC (34 công thức CC trùng web đã gộp thành nhãn `≡CC#xx` trên thẻ web).
- Hiển thị cảnh báo nếu có công thức không khớp thế chính và cho phép mở trực tiếp case đó.

### 5. Âm thanh & tốc độ
- Tiếng xoay cube lấy từ bản ghi thật **“Rubik Cube Turn - 9” — SpaceJoe** (Freesound #486585, **CC0 1.0**), đã cắt ngắn còn ~0,26 giây tại `src/rubik-turn.wav`.
- Move 180° phát 2 nhịp.
- Xoay nguyên khối `x / y / z` phát tiếng whoosh nhẹ khác với tiếng xoay mặt cube (không có tiếng “tách” nhựa).
- Nút loa ở góc trên bên phải bật/tắt âm thanh; trạng thái lưu trong `localStorage`.
- Thanh trượt tốc độ từ `0.1×` đến `2×`, mốc `0.25× / 0.5× / 1× / 1.5× / 2×`.

### 6. Bấm giờ & thống kê
- Tab **Bấm giờ** tạo scramble 3×3 ngẫu nhiên 20 move, có nút tạo scramble mới và sao chép.
- Khung **Sáu mặt Rubik sau scramble** hiển thị sơ đồ khai triển 2D (`U / L F R B / D`) đúng theo trạng thái scramble hiện tại, kèm chú giải màu; tự cập nhật khi tạo scramble mới, sau mỗi lần giải và khi đổi ngôn ngữ.
- Giữ `Space` (hoặc chạm/giữ vùng đồng hồ) khoảng 0,3 giây để chuyển sang trạng thái sẵn sàng (đỏ → xanh), thả để bắt đầu; bấm `Space` hoặc chạm lần nữa để dừng. Có chống nảy phím Space (bàn phím HE/rapid trigger): bỏ qua `keydown` nhiễu trong ~0,15 giây ngay sau lúc bắt đầu hoặc dừng, tránh tự dừng ở 0,01 giây.
- **Chế độ focus**: ngay khi đồng hồ bắt đầu chạy, app chuyển sang màn hình toàn màn hình chỉ còn đồng hồ cỡ lớn và dòng gợi ý dừng — ẩn header, scramble, thống kê, 6 mặt cube và lịch sử; dừng giờ sẽ tự trở lại giao diện bình thường. Khi bật kiểm tra 15 giây, scramble vẫn hiển thị trong lúc kiểm tra, chỉ vào focus lúc bắt đầu giải.
- **Giữ màn hình sáng** (bật mặc định): dùng Screen Wake Lock API để điện thoại không tự khóa/tắt màn hình khi đang mở tab Bấm giờ; tự nhả khi rời tab, tự xin lại khi quay lại tab hoặc khi màn hình bật lại; có thể tắt trong tab Bấm giờ (lưu trong `cfop-web-timer-settings-v1`). Trình duyệt không hỗ trợ sẽ hiển thị tùy chọn bị khóa kèm chú thích.
- Bật tùy chọn **Kiểm tra 15 giây (WCA)**: nhấn `Space`/chạm để bắt đầu đếm ngược 15 giây; quá 15 giây tự cộng `+2`, quá 17 giây tính `DNF`.
- Mỗi lần giải lưu `localStorage` cùng scramble và thời điểm; thống kê **Best / Mean / Ao5 / Ao12** (Ao5/Ao12 bỏ giá trị tốt nhất và xấu nhất, DNF tính là giá trị xấu nhất).
- Trong lịch sử có thể bật/tắt `+2`, `DNF`, xóa từng lần giải, xóa toàn bộ (bấm xác nhận 2 lần), xuất file JSON và nhập lại từ file JSON (tự bỏ qua lần giải trùng `id`).
- Khóa `localStorage`: `cfop-web-timer-history-v1`, `cfop-web-timer-settings-v1`, `cfop-web-lang`, `cfop-web-theme`, `cfop-web-mastered-v1`, `cfop-web-chosen-formulas-v1`, `cfop-web-sound`.

### 7. Giao diện responsive & sáng / tối
- **PC / laptop**: sidebar cố định, cube 3D và danh sách công thức chia 2 cột; tự chuyển 1 cột khi màn hình hẹp hơn.
- **Tablet / phone**: nút menu mở sidebar dạng drawer kèm nền mờ; thanh tab cuộn ngang; vùng chạm nút và ô lịch sử tối ưu cho cảm ứng; bố cục timer chuyển 1 cột, thống kê 2×2 trên phone.
- **Chế độ Sáng / Tối**: nút mặt trăng (sáng) / mặt trời (tối) trên header; theme được đặt trước khi vẽ trang để tránh nháy màu, tự theo `prefers-color-scheme` lần đầu và ghi đè bằng lựa chọn người dùng trong `localStorage`.
- Bảng kiểm chứng cuộn ngang gọn trong thẻ trên màn hình nhỏ, không tạo cuộn ngang toàn trang.

## Deploy GitHub Pages

Repo là static site, không cần build. Cách nhanh nhất:

1. Tạo repo **public** trên GitHub, ví dụ `cfop-3x3-web-trainer`.
2. Push nội dung thư mục này lên nhánh `main` (root repo).
3. Vào **Settings → Pages → Build and deployment → Deploy from a branch**:
   - Branch: `main`
   - Folder: `/ (root)`
4. Chờ 1–2 phút, site sẽ ở `https://<username>.github.io/<repo>/`.

Repo đã có `.nojekyll` để GitHub Pages phục vụ file tĩnh trực tiếp. `scripts/export_data.py` chỉ dùng để xuất lại `src/data/cases.json` từ pipeline nguồn, không cần chạy khi deploy.

Lưu ý cache: khi sửa CSS/JS, tăng số phiên bản `?v=10` ở `index.html` và các câu lệnh `import ... from './...js?v=10'` để trình duyệt (đặc biệt Firefox) tải bản mới ngay, tránh tình trạng HTML mới đi kèm CSS cũ.

## Nguồn & ghi công

- Công thức web: [rubikstore.vn](https://rubikstore.vn) — 41 F2L / 57 OLL / 21 PLL nâng cao (Rubik Ocean).
- Công thức bổ sung: **CubingCompass 3×3×3** (F2L / OLL / PLL đầy đủ).
- Âm thanh: **“Rubik Cube Turn - 9” — SpaceJoe**, Freesound #486585, CC0 1.0: https://freesound.org/people/SpaceJoe/sounds/486585/
- Thư viện đồ hoạ: [Three.js](https://threejs.org/) r188 (MIT), vendor trong `vendor/three/`.
