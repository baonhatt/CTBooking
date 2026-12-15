# Việc còn lại — làm từ 03/12/2026

Tình trạng cuối ngày 02/12/2026: đợt A/B lên live sáng 02/12 (12.21), **đợt C lên live 02/12 ~15:36** (12.22 trong `docs/ke-hoach-tai-cau-truc-chi-nhanh.md`): backend `0f1ad304`, admin `d95b7c9e`, `main` = `9b351903` (code = `f7f8754`), web khách `6b3cbfc9`, migration 0014. Chi tiết từng việc đã làm: `docs/viec-sua-loi-2026-12-01.md`.

Quay lại bản cũ nếu live lỗi: backend `bae68738`, admin `93e28ec0`, web `bec49adf`; DB Time Travel về bookmark trong `db_backup/live-20261202-1530-bookmark.txt` (sao lưu `db_backup/live-20261202-1530-before-batchC.sql`).

Luật giữ nguyên: ghi DB live / deploy live / push `main` phải có user đồng ý từng bước; dữ liệu thử chỉ `@example.com`, không gửi email / SMS thật; không đụng `toys`; commit mới, không `--amend`; file CRLF; chỉ một `next dev` trong `next-client` chung.

## Tình trạng 03/12/2026

| Mục | Kết quả |
|---|---|
| 1.1 | 08:05 `check-payments --remote`: không lỗi, không việc chờ nhân viên; chưa có chuyển khoản SePay mới sau đợt C — vẫn theo dõi |
| 1.2, 1.4 | Chưa có — chờ đơn / thư thật |
| 1.3, 2.3 | Đợt **D1**: gặp 429 thì chờ 1 giây hỏi lại một lần (cùng hạn 10 giây), vẫn 429 → "SePay đang bận, vui lòng thử lại sau ít giây." (có test). Chưa bấm thử trên preview / live (cần đăng nhập) |
| 2.1 | User tự chuyển `TURNSTILE_SECRET`, `CLOUDINARY_API_KEY`, `INDEXNOW_KEY` thành Secret trên dashboard (live + preview); đợt **D3** (`bb0c2953`) bỏ 3 tên này khỏi `wrangler.toml`, local dùng khóa thử Turnstile trong `worker/.dev.vars`. Deploy preview `445a68b2` không lỗi; gửi mã Turnstile giả lên live và preview đều trả 403 (Worker đọc được Secret). Còn: user đăng nhập thật 1 lần trên live để chắc giá trị Secret đúng; nên đổi khóa Turnstile mới vì khóa cũ vẫn nằm trong lịch sử git |
| 2.2, 2.4, 2.6 | Xong trong đợt **D1** |
| 2.5 | Không sửa: `wrangler.toml` cố ý không có `INDEXNOW_KEY` ở preview (trang preview không được gửi cho máy tìm kiếm); cảnh báo của wrangler là bình thường |
| 3.1 | User 03/12: **bỏ hẳn** ảnh QR trong email vé — khách chỉ đọc mã đặt vé cho nhân viên, không quét. Không gợi ý lại |
| 3.2 | Không còn nhánh `worktree-agent-*` nào trên máy |
| 3.3 | User: để sau |
| 5 | Xong: phiên Trang HTML `6f357031` (4 file đợt C) và `76e2963c` (viết lại `luong-dat-ve-thanh-toan.md` mục 2 / 4 / 5 / 5b theo sổ tiền `payments`; ghi D2–D4 vào 2 file luồng); trưởng nhóm rà, sửa câu 429 theo D1 và câu RSC theo số đo preview (503). Sơ đồ DB đọc lại từ live 03/12 (`e17139f4`): 39 bảng, số cột khớp, số dòng mới |
| 7.1 | Đơn #249 (`CS624736916800`) trên preview đã `expired` và đóng lúc 08:36 02/12 — để nguyên, không cần hủy |
| 7.2 | DB local dựng lại từ bản xuất preview 03/12 08:12 (bản cũ chép ở `worker/.wrangler/state-backup-2026-12-03T01-12-37-792Z`): 214 đơn, 6 nhân viên, 0 tài khoản `zz-*`, không còn migration chờ |
| 7.3 | Đã tắt server local (03/12) |
| 7.4 | Đã lưu trữ phiên "Rà kỹ mẫu email"; 03/12 lưu trữ thêm "Trang HTML", "Trao đổi kế hoạch tái cấu trúc chi nhánh", "Restore database từ live về local"; "Hỏi đáp" vẫn mở (chờ user tự lưu trữ khi không dùng nữa) |
| 8 | `ADMIN_UI_SYNC_TODO.md` đã được các đợt sau phủ hết: L1–L11 + A1–A80 rà mọi màn admin; thư quên mật khẩu không còn báo "Email không tồn tại"; hộp sắp hết phiên đã theo giao diện mới |

**Đợt D1 lên live 03/12/2026** (user đồng ý trong phiên trưởng nhóm), commit `2f1d6e72`, không migration, không ghi DB:
- preview: backend `5f94d9fa`, admin `3547ce7b`, nhánh `preview` `82a32eb4..2f1d6e72`;
- live: backend `f9f0f0f9-21e3-4e56-ba69-06a3dfee5cd5`, admin `848dcf98`, `main` `9b351903..2f1d6e72`;
- kiểm sau deploy: `/api/maintenance` = `{"site":false,"admin":false}`, `/api/branches` 200, `/api/admin/auth/me` không phiên 401, web khách `/`, `/booking`, `/bai-viet`, `/account` 200, tab admin "Quản trị Cinesphere";
- quay lại bản cũ: backend `0f1ad304`, admin `d95b7c9e`.

**Thử bảo trì trên preview (mục 4), 03/12:** `MAINTENANCE_SITE = 1` → mọi URL web khách hiện trang bảo trì, API khách 503, webhook SePay không bị chặn, admin vẫn chạy; deploy lại backend preview (`9bf73824`) biến vẫn còn (`keep_vars` đúng). Phát hiện Cloudflare Pages trả trang bảo trì với **200 + noindex** (máy tìm kiếm có thể gỡ trang) → đợt **D2** (`4e780c6e`): middleware lấy HTML trang bảo trì và trả **503** thật (+ `Retry-After`, `no-store`, `noindex`); kiểm trên preview 1440 / 375 px. D2 lên live 03/12 (user đồng ý): push `main` `2f1d6e72..4e780c6e`, web khách `8129b4fb`. Chưa thử `MAINTENANCE_ADMIN` trên preview. Preview hiện để 2 biến = `0` (tắt).

**Đợt D4 — bố cục admin (user duyệt ảnh, lên live 03/12)**, commit `ccb0d2bd`, chỉ admin: modal xem phim (Thông tin thêm | Gói vé chia đôi, gói vé gom theo chi nhánh, cuộn riêng tối đa 300px); form sửa phim (chi nhánh trải hết hàng, 2 cột; Thời lượng / Đánh giá / Ngày phát hành / Trạng thái một hàng); khung AdminDialog `overflow-clip` + nút mục của form chi nhánh cuộn đúng phần thân (trước đây đẩy mất tiêu đề, hở khoảng trắng dưới nút Lưu). Admin preview `016b537e`, admin live `75c18a7e`, `main` / `preview` = `ccb0d2bd`. Quay lại admin: `848dcf98`.

**D5** (`30a6d766`): wrangler 4.124 → 4.170 (chỉ công cụ deploy / dev / D1; đã thử dry-run, dev local, D1, deploy preview thật). User 03/12: **bỏ hẳn ảnh QR** trong email vé.

**D6 + D7 lên live 03/12 ~10:40** (user đồng ý), commit `588d32a6`:
- D6: modal xem phim xếp gói vé như web khách (thứ tự hiển thị → giá → id); trước đây không ORDER BY nên mỗi chi nhánh một kiểu.
- D7 (user quyết 03/12): phim, gói vé, voucher **không còn "Tất cả chi nhánh"** — form ẩn nút, máy chủ trả 400 (`assertBranchList`); chi nhánh mở sau phải tự tick. Bài viết và ảnh trang chủ vẫn giữ. Migration **0015** (chỉ dữ liệu) đổi mục còn "tất cả" thành danh sách chi nhánh hiện có: live 2 gói đang tắt (id 4, 5) → chi nhánh 1–4.
- Sao lưu `db_backup/live-20261203-1036-before-0015.sql`, mốc Time Travel trong `db_backup/live-20261203-1036-bookmark.txt`; preview sao lưu `db_backup/preview-20261203-1034-before-0015.sql`.
- Preview: backend `25130364`, admin `26a2b37e`. Live: backend `37729a49-c174-4710-80eb-29fd0a7cfddc`, admin `caf01d74`, `main` `30a6d766..588d32a6`. Kiểm: số gói khách thấy mỗi chi nhánh không đổi, `/` `/booking` 200, `check-payments --remote` không lỗi.
- Quay lại: backend `f9f0f0f9`, admin `75c18a7e`, DB về mốc Time Travel trên.

**Điền số tiền cho dòng "Dữ liệu cũ" (03/12 ~11:15, user đồng ý):** sổ tiền có 53 dòng `legacy` (đơn trả trước khi có sổ tiền 30/11, dữ liệu cũ chỉ lưu mã `FT…`, không lưu số tiền → màn hình "Không rõ số tiền"). Đối chiếu file xuất SePay `Lich_su_giao_dich_2026-12-03.xlsx` (40 giao dịch): **27** khớp (26 theo mã tham chiếu, 1 theo mã đơn trong nội dung), số tiền đều bằng giá đơn → điền `amount`, `sepay_id`, `content`, `transfer_at`, ghi chú "lấy từ sao kê SePay (đối chiếu 03/12/2026)"; tổng 13.614.500 đ. 26 dòng còn lại không có trong file → vẫn trống. 13 giao dịch trong file không gắn đơn (chuyển thử 2.000 đ, nội dung tự do, mã đơn đầu năm không còn trong DB) — user: bỏ qua. Sao lưu `db_backup/live-20261203-1114-before-legacy-amounts.sql`, mốc `db_backup/live-20261203-1114-bookmark.txt`, lệnh đã chạy `db_backup/live-20261203-1114-fill-legacy-amounts.sql`; thử trước trên local; `check-payments --remote` không lỗi.

**D8 — admin, lên live 04/12** (user đồng ý), commit `8cfe5bfc..74084265`, chỉ admin:
- Bảng Đơn hàng: cột ngắn cố định đo theo dữ liệu thật (Mã 128, Loại 86, SL 44, Doanh thu 116 canh phải, Thời gian 150, Thao tác 80), Sản phẩm 17%, Chi nhánh / Khách hàng chia phần còn lại; đo 1366 / 1440 / 1920 không tràn, không cuộn ngang.
- Soát vé: ô "Chi nhánh soát vé" chỉ để cảnh báo (không gửi lên máy chủ; cho vào / xác nhận luôn theo chi nhánh của đơn); lưu trên máy (localStorage); Super Admin mặc định "Mọi chi nhánh (không cảnh báo)"; nhân viên 1 chi nhánh chỉ thấy tên; khi lệch chi nhánh: viền vàng + nút "Tôi đang soát vé tại <chi nhánh của vé>" + ô thu phóng 2 nhịp / 2 s, nghỉ 1 s, dừng khi nhấn nút hoặc nhấn / focus ô (trước đây danh sách thả xuống trượt theo ô — thấy trong video user).
- Admin preview `2046007d`, admin live `07649a4d`, `main` / `preview` = `74084265`. Quay lại admin: `caf01d74`.
- **D9** (04/12, `faea0bba`): từ màn 1700px Chi nhánh dừng ở 16%, Doanh thu 140px, Thời gian 190px (1920: 255 / 401 / 140 / 190; 1440 không đổi). Admin preview `cb2a5e34`, live `fb36415a`; quay lại `07649a4d`.

**Đợt bố cục 07/12/2026 — lên preview + live (user đồng ý sau khi review local)**, `a5ec628a..c60785c7`, không migration, không ghi DB live:
- `d0c028c3` (phiên "Rà và thiết kế lại bố cục đơn vé"): modal Chi tiết đơn admin (phương án A: mã đơn trên tiêu đề, dải 4 số, Lịch sử đơn từ đơn + sổ tiền + nhật ký + email_logs, "Mở ở Soát vé"); web khách /booking (thẻ Thanh toán dính, form trước), /qr-payment (phone: QR đầu trang + Lưu ảnh QR + Số tiền / Nội dung CK + cảnh báo trong màn đầu; desktop: Hủy / Kiểm tra trên thanh dính), trang kết quả (Xem vé của tôi / Tạo tài khoản theo `has_account` của đơn). API trạng thái đơn thêm `has_account`, `expiry_date` (chỉ đơn đã trả).
- `e6a964e2..c60785c7` (phiên "Bố cục admin đợt 2"): Soát vé ưu tiên desktop (kết luận + khách + nút trong màn đầu, đơn hết hạn hiện đúng); Việc cần xử lý (API mới `GET /api/admin/unmatched-transfers/:id/suggestions` gợi ý đơn khi gán, cột Nhận/cần ghi chênh, hoàn tiền điền sẵn); Voucher (form 2 cột cân, doanh thu + nhân viên bán); Thư viện media; Chi nhánh (tab thật, số phim/gói/đơn chờ/vé chưa dùng); Lịch chiếu (lưới giờ); Nhật ký (cột Thiết bị, bỏ IP); Khách hàng (Tổng chi); Vai trò; Bảng điều khiển 1024; sửa nhỏ Phim/Gói/Bài viết/Nhân viên/Cài đặt.
- Preview: backend `5f519173`, admin `b5fbe964`, web `ece2db81`. Live: backend `db00a90f`, admin `641df80f`, web `1b6d13b9`; `main` / `preview` = `c60785c7`. Kiểm: các trang 200, API mới 401 khi chưa đăng nhập, trang QR mới có trên live, `check-payments --remote` không lỗi.
- Quay lại: backend `37729a49`, admin `fb36415a`, web: bản production trước trên Cloudflare Pages.
- Đã xử lý tiếp (07/12, lên preview + live): `a7894f82` email dài ở bảng Khách hàng cắt "…" giữ @domain; `9f11d80d` web khách: giá giỏ hàng 1 dòng (phone), thẻ Giá vé bỏ khoảng trống, "Đơn hàng của tôi" gọn + bộ lọc trạng thái, modal vé "Dùng được tới" (API đơn của khách thêm `checked_in_at`). Preview: backend `426791f1`, admin `36e575a1`, web `5230b2db`. Live: backend `2a0a522e`, admin `ae4046d0`, web `2de194b0`; `main` / `preview` = `9f11d80d`. Quay lại: backend `db00a90f`, admin `641df80f`. Dữ liệu giả local (ZZ*, tài khoản `zz-bo-cuc-taikhoan@example.com`, nhân viên id 7) vẫn giữ; lệnh dọn trong `ra-bo-cuc-tong/bao-cao.md` mục 5.5 và `phac-admin-dot2/huong-dan-review.md`.

**Đợt 07/12 chiều — lên preview + live (user đồng ý)**, `31442c1a..48a470fd`, chỉ admin + backend, không migration, không ghi DB:
- `48a470fd` **sửa lỗi**: Super Admin tạo phim / gói / voucher mới bị máy chủ từ chối (form còn mặc định "tất cả chi nhánh" sau D7) → mặc định danh sách cụ thể các chi nhánh (`listed_branches_scope`), có test, kiểm trên trình duyệt.
- `a30ac861` canh lề cột toàn admin (hằng `ADMIN_COL_TEXT/NUM/CHIP/ACTIONS`; mã đặt vé canh trái, tiền/số đếm canh phải).
- `c23bc799` Chi tiết đơn: mốc "Đã hủy" cho đơn đóng trước 0007 (lấy giờ cập nhật cuối, như ô Ngày hủy); 2 cột bằng nhau.
- `03a637fe` modal khách hàng không còn thoáng hiện "Không tìm thấy khách hàng" khi đóng.
- Preview: backend `880eef6d`, admin `8561c64b`. Live: backend `952cf163`, admin `da08a9d8`; `main` / `preview` = `48a470fd`. Quay lại: backend `2a0a522e`, admin `ae4046d0`.
- Còn để ngỏ: form gói vé nên làm lại bố cục, form phim chỉnh nhỏ, form không cuộn tới ô lỗi (báo cáo `ra-form-phim-goi/bao-cao.md`, ảnh phác `ra-form-phim-goi/anh/phac-*`) — chờ user quyết. → Đã làm ở đợt dưới.

**Đợt bố cục 3 — 07/12 tối, lên preview + live (user đồng ý)**, `bf5f9fc6..8cab3498`, admin + backend, không migration, không ghi DB:
- `d32c68e8`, `f0219660` form gói vé và form phim bố cục mới; bấm Lưu khi thiếu ô thì cuộn và focus ô lỗi.
- `cfe1a6bc` Bảng điều khiển:
  - 5 thẻ đầu trang: doanh thu hôm nay / tháng, đơn hôm nay, việc cần xử lý, vé sắp hết hạn 3 ngày.
  - "Phân tích doanh thu" Ngày / Tháng / Năm, có cột kỳ trước và doanh thu theo chi nhánh.
  - Bỏ 2 biểu đồ cuối trang; ô chọn năm chuyển vào tab Năm.
  - API mới `GET /api/admin/dashboard/today`, `/revenue-series` (doanh thu cần `dashboard.view_revenue`).
- `d4e343d4` Chi tiết gói vé; `84a6fc81`, `dcdb0b31` Chi tiết voucher (hiệu quả lên đầu, "Lần dùng gần đây"); `32f708c4` soạn bài viết: khung cao theo nội dung, thanh công cụ dính.
- `8cab3498` thẻ "Doanh thu mang về" của voucher đếm đơn đã thanh toán (không đếm lượt giữ chỗ của đơn chưa trả).
- Preview: backend `88965501`, admin `d550939c`. Live: backend `ce474cf4`, admin `171f6c39`; `main` / `preview` = `8cab3498`. Quay lại: backend `952cf163`, admin `da08a9d8`.
- Còn để ngỏ: bấm mã đơn trong "Lần dùng gần đây" chưa mở chi tiết đơn (cần cơ chế mở đơn từ trang khác); `getRevenueByMonth` / `revenue-month` không còn trang nào dùng, dọn đợt sau.

**Form voucher — 07/12 tối, lên preview + live (user đồng ý)**, `d8aa71f7..ba8c4007`, chỉ admin, không migration, không ghi DB:
- `712cbec9` form Thêm / Sửa voucher cùng kiểu form gói / phim: phạm vi ở đầu hộp thoại, ô có đơn vị, hiệu lực chung khối giảm giá, gói áp dụng lấp cột phải. 1440×900 không cuộn (trước 111 / 296px), 1366 cuộn 87px, 1024 cuộn 173px.
- `e009e7fe` đóng form không còn nháy "Thêm voucher VR" / ô trống.
- `ba8c4007` ô mô tả voucher ghi "Mô tả cho khách" (khách thấy khi áp mã), ở cả form và chi tiết.
- Admin preview `6ed9e87e`, live `f1a8ad6c`; backend không đổi; `main` / `preview` = `ba8c4007`. Quay lại admin: `171f6c39`.
- Nhắc user: xem lại mô tả các voucher đang chạy, vì nội dung này hiện cho khách.

**Thử nhân viên theo chi nhánh — 07/12 tối, lên preview + live (user đồng ý)**, `edefe0f7..7ed17f18`, chỉ admin, không migration, không ghi DB:
- Thử bằng 3 nhân viên local (NV HCM, QL HN, QT BD; danh sách + mật khẩu trong ghi chú phiên trưởng nhóm `tai-khoan-nhan-vien-thu.md`), mở hết module + modal ở 1440×900. Server đã chặn đúng mọi chỗ; lỗi chỉ ở giao diện (nút bật nhưng bấm thì 403).
- `edefe0f7` voucher dùng chung / chi nhánh khác: dòng (công tắc, sửa, xóa, khôi phục) và nút "Chỉnh sửa" ở chi tiết tắt, kèm lý do.
- `5d388112` bài viết: như trên ở danh sách; trang sửa mở bài khóa ở chế độ xem. Quy tắc chung `staff_may_modify_scope` (`client/lib/branch-scope.ts`) = `staffMayModify` server.
- `4f9df879` media: vị trí đã đủ tệp mà tệp cần thay là tệp dùng chung → báo, tắt "Bắt đầu tải lên" (trước: nén + tải lên xong mới 403).
- `76eaf59d` gói vé "chưa gắn chi nhánh" cũng khóa với nhân viên chi nhánh.
- `f2b2d7c4` gán chuyển khoản: nút "Gán vào …" chỉ bật khi tìm thấy đơn chưa thanh toán (trước bật cả khi "Không tìm thấy vé", đơn đã thanh toán, hoặc chưa tra xong).
- `7ed17f18` chip dưới tên ở header hiện vai trò thật ("Quản trị chi nhánh"…), trước luôn "Nhân viên".
- Admin preview `a26ca9ae`, live `345d1218`; backend không đổi; `main` / `preview` = `cea9818f`. Quay lại admin: `f1a8ad6c`.
- ~~Còn để lại (bố cục, không phải quyền): modal chi tiết chi nhánh cuộn ~275–298px ở 1440, chi tiết phim 107px, thư viện media 7px; trang xem bài viết vẫn hiện thanh công cụ CKEditor.~~ Xong 08/12, xem dưới.

**Bố cục chi tiết — 08/12, lên preview + live (user đồng ý)**, chỉ admin, không migration, không ghi DB:
- `a9a546f5` (phiên "Bố cục admin đợt 2"): chi tiết chi nhánh 3 cột, chi tiết phim (4 số liệu cạnh tên, mô tả dưới Thông tin thêm, ẩn khung ảnh trống), thư viện media vừa thân hộp thoại, trang xem bài viết ẩn thanh CKEditor. `e235082c` (trưởng nhóm): thẻ số liệu phim một dòng ("Ngừng hoạt động" không xuống dòng).
- Đo 1440×900: chi nhánh (4) / phim (10) / media không cuộn thân hộp thoại (gói vé áp dụng và lưới tệp tự cuộn bên trong, đúng thiết kế); 1366×768 / 1024×768 cuộn 40–127px; 375 một cột, không tràn ngang.
- Admin preview `d78e9151`, live `217b4aba`; `main` / `preview` = `e235082c`. Quay lại admin: `345d1218`.

**Theo dõi live, 08/12 (chỉ đọc):** 1.1 xong — chuyển khoản SePay thật đầu tiên sau đợt C (07/12 13:48 giờ VN, `CS671776526333`, 350.000 đ) tự xác nhận; `check-payments --remote` không lỗi, không việc chờ nhân viên. 1.2: email vé thật gửi được (07/12) — còn user tự xem giao diện trong Gmail. 1.4 xong — từ 02/12: 5 OTP, 5 thư chào mừng, 1 OTP nhân viên, không thư lỗi. 1.3 chưa có dữ liệu.

**Tài liệu kỹ thuật theo kịp 07/12 — xong 08/12** (`luong-du-lieu.html` 22 module / 85 thao tác, dò lại toàn bộ số dòng `{{file:dòng}}` theo code `09adaa79`; `luong-dat-ve-thanh-toan.md` mục 1, 4–8; sơ đồ DB không đổi). Hai chỗ dẫn cũ vượt cuối file còn để lại: `staff-management.ts:905-987`, `staff-auth.ts:656-722`. Trước đó còn thiếu: `luong-du-lieu.html` và `luong-dat-ve-thanh-toan.md` chưa có `GET /api/admin/dashboard/today`, `/revenue-series` (`cfe1a6bc`), `GET /api/admin/unmatched-transfers/:id/suggestions` (`bbbf1e2a`), trạng thái đơn thêm `has_account` / `expiry_date` (`d0c028c3`), đơn của khách thêm `checked_in_at` (`9f11d80d`), mô tả voucher hiện cho khách khi áp mã.


**Rà trang Tài khoản web khách, 08/12 (local, 1440 và 375):** danh sách đơn, hồ sơ, đổi mật khẩu, hộp chi tiết vé đều ổn, không tràn ngang ở 375. Có **1 lỗi thật**, đã sửa trong commit `09adaa79`, đã lên live 08/12:
- Đơn đã đóng (hết hạn / hủy) có tiền về muộn chờ nhân viên vẫn hiện "Hết hạn thanh toán", nằm trong mục "Đã hủy". Đúng ra phải hiện "Đã nhận tiền – chờ xác nhận", nằm trong mục "Đang chờ".
- Nguyên nhân phía server: câu SQL con `orderHasWaitingMoneySql` / `orderBankRefSql` (`server/lib/payment-ledger.ts`) in mã đơn thành `"id"` trần khi truy vấn chỉ có bảng `bookings`, nên đọc nhầm `payments.id`. API `/api/user/transactions` vì vậy luôn trả `payment_received_late: false`, và bộ lọc danh sách khớp "nhờ may". Mã chuyển khoản trong chi tiết đơn admin không bị, vì truy vấn đó có join nên tên cột đã kèm tên bảng.
- Nguyên nhân phía web: `OrderCard.tsx` và `TicketDetailDialog.tsx` xét "hết hạn" trước "tiền về muộn"; giờ xét tiền về muộn trước.
- Đã thêm 2 test (`users.transactions.test.ts`). Toàn bộ 1665 test qua, `tsc` server và web sạch.
- **Lên preview + live 08/12 (user đồng ý)** từ cây sạch `85c1f545`. Không có migration, không ghi DB.
  - Backend preview `06752389`, backend live `df44b05d`. `main` / `preview` = `85c1f545`; web khách tự build (trang Tài khoản `page-ae477fd7ef9b382f.js`).
  - Đã kiểm: API live và preview trả 401 khi chưa đăng nhập, 200 cho danh sách chi nhánh; bundle web xét tiền về muộn trước hết hạn; trang live không lỗi console.
  - Câu SQL mới chạy được trên DB live (chỉ đọc). Hiện có 0 đơn đã đóng còn tiền chờ, nên chưa thấy trên dữ liệu thật.
  - Admin không đổi. Quay lại: backend `wrangler rollback`; web khách rollback bản Pages trước.

**Bố cục web khách + 2 sửa nhỏ, lên preview + live 08/12 (user đồng ý):** commit `94afb8a6` (nhãn "Mọi phim ở chi nhánh" ở form gói admin và lỗi server), `8bc7e136` (mục 1–4 của `docs/ra-bo-cuc-web-khach-2026-12-08.md` và thẻ "Giá vé"), `ee8cea75` (menu header ở 1024). Deploy từ cây sạch `8bc7e136`; commit cuối chỉ đổi web khách. Không có migration, không ghi DB.
- Backend preview `d7389735`, backend live `f73586aa`. Admin preview `9ebeb3d5`, admin live `26be5247`; bundle có tên Cloudinary và câu báo mới.
- `main` / `preview` = `ee8cea75`; web khách tự build (preview `a3d98e8c`, live `a839fecc`).
- Đã kiểm preview và live: ở 1024 menu nằm trong ☰, header không tràn; ở 1280 menu một dòng; giá cách nút 16px ở cả 4 thẻ; không lỗi console.
- Quay lại: backend `wrangler rollback`; admin / web khách rollback bản Pages trước.
- Đã xoá dữ liệu thử `zz-ux-khach@example.com` (user / tài khoản 70, đơn 301–305 và đơn chờ) trong DB local; đã tắt server local.

**Giỏ hàng theo chi nhánh, lên preview + live 08/12 (user đồng ý):** commit `bb4f3254`, chỉ đổi web khách (backend, admin, DB không đổi). Vẫn lưu trong localStorage, mỗi chi nhánh một khoá `cinesphere_cart_items_<mã chi nhánh>`; giỏ cũ tự chia một lần theo chi nhánh của từng gói (chi tiết: `docs/ra-bo-cuc-web-khach-2026-12-08.md`).
- `main` / `preview` = `bb4f3254`; web khách tự build (preview `612cdd8b`, live `fb9d1a6f`).
- Đã kiểm preview và live bằng giỏ thử ZZ (đã xoá): giỏ cũ chia đúng chi nhánh; số trên header và ô giỏ chỉ tính chi nhánh đang chọn; dòng "Còn N gói trong giỏ ở … · Chuyển sang" đổi đúng chi nhánh và giỏ; không lỗi console.
- Sau đó bỏ dòng "Còn N gói trong giỏ ở … · Chuyển sang" theo ý user (commit `ec42b47c`): preview `ca195a7d`, live `40de7187`. Đã kiểm cả hai: ô giỏ chỉ còn giỏ của chi nhánh đang chọn, không còn dòng đó, không lỗi console.
- Quay lại: rollback bản Pages trước của cinema-next. Giỏ đã chia không tự gộp lại: bản cũ đọc khoá `cinesphere_cart_items` nên khách sẽ thấy giỏ trống.

**Rà soát bộ lọc admin + dashboard mới, lên preview + live 10/12 (user đồng ý):** `aa56a28b..d1e00c9f` (kế hoạch và tiến độ: `docs/ra-soat-admin-bo-loc-dashboard-2026-12-10.md`). Không migration, không ghi DB. Deploy từ cây sạch `d1e00c9f`.
- Gồm: thanh lọc chung cho mọi danh sách (lọc trên URL, tự tìm, chọn số dòng, sắp theo cột); dashboard một thanh chọn kỳ, thẻ "Lịch chiếu hôm nay", hàng "Hôm nay" tự làm mới 3 phút; Nhật ký email và tab "Email gửi lỗi" giới hạn theo chi nhánh; Nhật ký hoạt động lọc theo chi nhánh của nhân viên và giới hạn theo chi nhánh cho người không phải siêu quản trị; xuất CSV bảng giá và nhật ký hoạt động; sửa lỗi tìm nhân viên bỏ qua giới hạn chi nhánh (`fccc64ae`). Đã bỏ 3 route `/api/admin/dashboard/revenue-date|revenue-7days|revenue-month`.
- Preview: backend `707ab8a0`, admin `7d91eb0c`, web `04b5574e`. Live: backend `7a11e3d8`, admin `5c95be49`, web `b227c0bd`; `main` / `preview` = `d1e00c9f`.
- Kiểm: trang admin / web khách 200; API mới (`dashboard/showtimes-today`, `tickets/export`, `audit-logs/export`) trả 401 khi chưa đăng nhập; admin live tải trang không lỗi console; bản build admin có đủ biến Cloudinary. Chưa đăng nhập vào admin preview / live để xem giao diện (user tự xem).
- Quay lại: backend live `f73586aa`, admin live `26be5247`, web live `9037658d` (bản Production trước của cinema-next, `aa56a28`); backend preview `d7389735`.
- Sau đó (10/12, user đồng ý): ô chọn ở mọi thanh lọc tự rộng theo lựa chọn dài nhất (`ac737e75`, chỉ admin). Đã chọn lựa chọn dài nhất ở từng màn và chụp kiểm ở 1366; 1024 và 375 không tràn ngang. Admin preview `aa8f78a3`, admin live `c2478932`. Quay lại admin: `5c95be49`.

**Lên preview và live, 11/12 (user đồng ý):** `2c01c5d4`, `afa214fb`, `277b5e70`; không có migration. Plan: docs/ke-hoach-2026-12-11-tim-kiem-goi-ve.md.
- Tìm kiếm ở mọi màn admin không phân biệt hoa thường (cả chữ có dấu), cắt khoảng trắng 2 đầu.
- Gói vé, Voucher, Chi nhánh mở ra mặc định đang bán / đang bật / đang hoạt động; có thêm "Mọi trạng thái".
- Huy hiệu chi nhánh hiện tên thật thay "Chi nhánh #3" (API `branches/options?namesOnly=true`). Dòng vàng "Khách không thấy gói ở: …" và bộ lọc "Bị ẩn ở chi nhánh" chỉ tính chi nhánh của nhân viên chi nhánh.
- Form gói vé: tick chi nhánh thì tự tick phim của chi nhánh đó, bỏ tick thì bỏ phim chỉ chiếu ở đó.
- Kiểm local bằng siêu quản trị và quản lý HCM; tsc sạch, 1799 test đạt.
- Backend preview `c5226168`, admin preview `85f1838c`; backend live `fcc2bec5`, admin live `e9fedbdc`.
- Quay lại: backend live `7a11e3d8`, admin live `c2478932`, backend preview `707ab8a0`, admin preview `aa8f78a3`.

**Lên preview và live, 11/12 chiều (user đồng ý "Đẩy lên live"):** `e2f3d915`, `9f44580d`, `52f957d4`, `01fdc2dd`, `35e8282c`, `2947be1d`; không có migration, không ghi DB.
- Chữ admin: voucher "Toàn đơn" (kèm giải thích), bỏ chữ "Cloudinary" ở các nút tải ảnh, tên chi nhánh mặc định hiện dưới nút "Lấy từ chi nhánh mặc định". Tài liệu quyền: `docs/huong-dan-quyen-vai-tro.md`.
- Quyền khớp máy chủ: các ô chỉ Super Admin làm được bị khóa "SA" trong ma trận vai trò; sửa phim / gói vé / voucher mà không có quyền Bật/tắt thì không đổi được trạng thái (cả form lẫn API); nút thêm / xóa / ẩn chi nhánh và nút khôi phục vai trò chỉ dành cho Super Admin; bỏ quyền `ticket_check:history` khỏi seed và ma trận (dòng cũ trong DB live vô hại, không còn nơi nào đọc).
- Tải ảnh: quyền của form (bài viết, gói vé, chi nhánh) chỉ tải được vào thư mục ảnh của form đó; `uploads:upload` tải được mọi mục.
- Ô số nguyên (thứ tự, mỗi khách dùng, thời hạn vé, OTP): chỉ gõ được số, xóa trắng được, bấm ra ngoài hoặc Enter thì về giá trị mặc định / giới hạn kèm thông báo.
- Một quy tắc SĐT cho khách và nhân viên (`shared/phone.ts`): 0 + 9–10 chữ số, +84 tính như 0, ô chỉ giữ chữ số (gõ từng phím "+84" được); máy chủ kiểm và lưu dạng chữ số ở đặt vé phim / VR, đăng ký, sửa tài khoản, thêm / sửa nhân viên, hồ sơ cá nhân. SĐT và hotline chi nhánh giữ định dạng hiển thị nhưng chỉ gõ được số và dấu phân cách, cần 8–15 chữ số; máy chủ chỉ kiểm số nào thực sự đổi.
- Kiểm: review độc lập 5 commit (3304 test server / worker / shared), sửa 6 điểm nhẹ; bản sạch `2947be1d` tsc qua, 1854 test qua; local bằng Super Admin (ma trận SA, ghi chú chi nhánh mặc định, Enter ở thời hạn vé, ô SĐT chi nhánh) và trang đặt vé; live: API ký tải ảnh không đăng nhập 401, admin / web / `/booking` 200, ô SĐT trang đặt vé live bỏ chữ và đổi +84 thành 0.
- Preview: backend `74d31c5e`, admin `ae9c3911`. Live: backend `e9bdb1ac`, admin `8267ee75`, web `92109d56`; `main` / `preview` = `2947be1d`.
- Quay lại: backend live `07dd0143`, admin live `d5d224d1`, web live `5f0f4f80`.
- Chưa lên lúc đó: phần trạng thái đang tải và form bài viết mới (lên ngay sau, xem đợt dưới).

**Lên preview và live, 11/12 tối (user: "đưa hết commit lên"):** `9d7a790f`, `2027603d`, `0374bb6d`; chỉ admin, không migration, không ghi DB.
- Trạng thái đang tải ở mọi màn admin: khung xám thay cho giá trị mặc định / "Chưa có …" / số đếm 0 giả khi đang tải; modal sửa khóa nút Lưu tới khi có dữ liệu. Danh sách đầy đủ: `docs/ra-soat-admin-trang-thai-dang-tai-2026-12-11.md`.
- Form tạo / sửa bài viết mới (`PostForm.tsx` dùng chung): khung soạn 420 px, thanh công cụ 1 hàng, cột phải "Hiển thị" và "Google & chia sẻ", ô kéo-thả ảnh (JPG / PNG / WEBP, tối đa 10MB vì ảnh bài viết tải lên không nén), báo lỗi dưới ô, đường dẫn đi theo cả tiêu đề.
- Review độc lập, sửa 5 điểm nhỏ (`0374bb6d`): chữ gõ trong lúc lưu bài không bị ghi đè; lỗi ảnh cũ tự tắt khi lưu được; trang Cấu hình tải lỗi thì không kẹt khung xám; số "việc cần xử lý" cũ không hiện cho người không có quyền.
- Kiểm: bản sạch tsc qua, 1869 test qua; local bằng Super Admin (form bài viết mới: báo lỗi, đường dẫn tự sinh, mở bài có sẵn không báo "Chưa lưu" sai; trang Cấu hình); live: admin / web / `/booking` / `/bai-viet` 200, API ký tải ảnh không đăng nhập 401, admin live không lỗi console. Chưa lưu thử bài thật (cần đăng nhập live, user tự thử).
- Preview: backend `ddb77f6c`, admin `49857660`. Live: backend `681d12cc`, admin `87db5a07`, web `f031a82a`; `main` / `preview` = `0374bb6d`.
- Quay lại: backend live `e9bdb1ac`, admin live `8267ee75`, web live `92109d56`.

**Lên preview và live, 11/12 khuya (user: "key search … làm xong lên preview và live", "xong đẩy hết lên preview và live"):** `7c6d1068`, `aaf6a1c4`, `4339438f`; không migration, không ghi DB.
- Ô tìm kiếm chỉ tìm tên / mã (không tìm mô tả, tóm tắt, nội dung bài: chữ thường gặp như "tham gia", "thăm quan" và thẻ HTML làm ra kết quả lạ). Chốt theo màn:

  | Màn | Tìm theo |
  |---|---|
  | Phim, phim đã xóa | tên phim |
  | Gói vé (+ đã xóa) | tên gói, mã gói (bỏ mô tả, loại: đã có tab) |
  | Voucher (+ đã xóa) | mã, tên (bỏ mô tả: ghi chú, người bán) |
  | Vai trò (+ đã xóa) | tên vai trò |
  | Bài viết admin, trang Tin tức khách | tiêu đề (bỏ tóm tắt, nội dung) |
  | Giữ nguyên | chi nhánh (tên, địa chỉ, mã); nhân viên, khách (tên, email, SĐT); đơn hàng, giao dịch (mã, email, SĐT, voucher); chuyển khoản chưa khớp (nội dung, mã NH); nhật ký hoạt động, nhật ký email; lịch chiếu; tệp media |

  Ô tìm ghi rõ: "Tên phim", "Tiêu đề bài viết", "Tên vai trò".
- Form gói vé: tick chi nhánh thì phim của chi nhánh tự tick, không hiện thông báo; bỏ hàng thẻ phim đã chọn (dấu tick trong danh sách là đủ, "Đã chọn N" vẫn ở đầu mục).
- Form chi nhánh: dòng "Từ: …" dưới "Lấy từ chi nhánh mặc định" có tên chi nhánh in đậm màu xanh.
- Đổi mật khẩu (Hồ sơ cá nhân): trình duyệt không tự điền mật khẩu cũ nữa (bỏ ô email ẩn, ô mật khẩu cũ khai báo `new-password`).
- Giỏ hàng web khách: nút thùng rác trên đầu giỏ hỏi "Xóa toàn bộ giỏ hàng? N gói trong giỏ sẽ bị xóa." (Giữ lại / Xóa hết); Esc chỉ đóng hộp hỏi, giỏ vẫn mở. Xóa 1 gói vẫn 1 lần bấm, không hỏi, không hoàn tác (user chốt).
- Kiểm: bản sạch `4339438f` tsc qua, 1873 test qua (chỉ `middleware.test.ts` lỗi ở worktree deploy vì thiếu `next`, qua ở main); local: giỏ thử ZZ trong localStorage (xóa 1 gói, hỏi khi xóa hết, Giữ lại, Xóa hết, Esc); API tìm bài trên preview và live: "tham" / "span" / "color" → 0, "8 ky quan" → đúng 1 bài.
- Preview: backend `314cf10e`, admin `f5837d59`. Live: backend `c126d1ca`, admin `a138bdb6`, web `4a9aa620`; `main` / `preview` = `4339438f`.
- Quay lại: backend live `681d12cc`, admin live `87db5a07`, web live `f031a82a`.
- Chưa thử trên trình duyệt thật: ô mật khẩu cũ không tự điền (cần user đăng nhập admin, mở Hồ sơ → Đổi mật khẩu); lưu bài viết cũ trên live (local đã lưu được bài #3).

**Lên preview và live, 11/12 đêm (user: "ok xong hết rồi thì lên preview và live"):** `f904cf67`; không migration, không ghi DB.
- Bộ lọc mọi màn admin rà lại theo truy vấn máy chủ (ô lọc không có nhãn hiện ra, nên chữ của lựa chọn phải tự nói nó lọc gì):
  - Gói vé: "Bị ẩn vì chi nhánh thiếu phim" chỉ tính gói đang bán (máy chủ); chọn nó thì Trạng thái về "Đang bán", đổi sang Ngừng bán / Mọi trạng thái thì tự bỏ; phim ngừng hoạt động ghi "(ngừng hoạt động)" trong ô lọc Phim; dòng đếm "N gói đang bán".
  - Voucher: Trạng thái chia nhóm "Công tắc" / "Với khách"; "Sắp hết lượt" chỉ voucher đang bật; lọc được "Toàn đơn" (giá trị `whole_order`); "Không gắn NV bán"; dòng đếm "N voucher đang bật".
  - Đơn hàng: loại đơn không chồng nhau (VR không còn gồm combo); "Vé quá hạn, chưa dùng" / "Vé sắp quá hạn (chưa dùng)"; chọn tình trạng vé thì Trạng thái thanh toán về "Đã thanh toán"; "Theo ngày thanh toán (chỉ đơn đã trả)"; thẻ Bảng điều khiển "Vé sắp quá hạn" mở kèm `status=paid`.
  - Khách hàng "Có đơn (kể cả chưa thanh toán)", "Đang hoạt động"; Chi nhánh, Phim ("Gói đang bán"), Bài viết ("Đã lưu trữ"), Email ("Gửi lỗi"), Nhật ký ("Voucher"), Nhân viên / Vai trò đã xóa, Chuyển khoản, Lịch chiếu: dòng đếm và chữ.
  - Giữ: "(ngừng)" sau tên chi nhánh (dài hơn làm ô chọn chi nhánh rộng thêm ~75 px); "Chỉ phim", "Voucher chung" ở form voucher / cột NV bán (dùng chung màn khác).
- Form bài viết: "Google & chia sẻ" là khung rộng dưới Nội dung, mọi ô mở sẵn, hai cột khớp từng hàng (đo ở 1440 / 1366 / 1024); Tóm tắt cao bằng ảnh đại diện; dòng tắt "Google & chia sẻ" ở cột Hiển thị (đứng yên khi cuộn, từ 1280 px) báo tình trạng, vàng khi bài chưa có mô tả, bấm "Sửa ↓" nhảy xuống; Tóm tắt trống thì nhắc vàng "Nên viết: làm mô tả trên Google".
- Kiểm: bản sạch tsc qua, 1878 test qua (`middleware.test.ts` thiếu `next` ở worktree deploy); 3 agent sửa theo nhóm file riêng, trưởng nhóm đọc diff máy chủ; bundle live không có `localhost:8080`.
- Preview: backend `b15d52a7`, admin `750a151a`. Live: backend `ae5c3b10`, admin `296ac5bf`, web `678d5850`; `main` / `preview` = `f904cf67`.
- Quay lại: backend live `c126d1ca`, admin live `a138bdb6`, web live `4a9aa620`.

**Lên preview và live, 14/12 (user: "ok" cho preview, "Đưa lên live"):** `19c26784`, `2f1a74a1`, `c69cb093`; không migration, không ghi DB preview / live.
- Admin: đơn vãng lai có nhãn "Khách vãng lai" ở danh sách đơn, chi tiết đơn và Soát vé; danh sách hiện tên khách đã nhập (Excel thêm "(khách vãng lai)"); đơn vãng lai không có nút "Xem khách hàng"; Soát vé đếm ngày còn lại làm tròn lên như chi tiết đơn.
- Web khách: mọi trang theo kiểu trang chủ (kế hoạch: docs/ke-hoach-giao-dien-web-khach-2026-12-11.md); sửa khi review: trả tiền từ trang tài khoản hiện mã vé ở trang thành công, bảng lịch chiếu đóng bằng Esc, chi tiết vé một số lượng mỗi dòng, ô email trống báo "Vui lòng nhập email", mã giảm giá sai báo ngay dưới ô, tên gói VR trên điện thoại bấm được 33 px, thông báo nổi tránh menu liên hệ đang mở.
- Kiểm: bản sạch tsc qua, 1881 test qua (`middleware.test.ts` thiếu `next` ở worktree deploy); preview và live ở 390: `/`, `/booking`, `/bai-viet`, `/checkout`, `/reset-password`, 404 mở được, không tràn ngang; API live: bảo trì tắt, `/api/branches` 200, API admin 401 khi chưa đăng nhập; bản build admin có biến Cloudinary.
- Preview: backend `c342bdff`, admin `06095678`. Live: backend `71752926`, admin `b6abbb77`, web `8cb627f9`; `main` / `preview` = `c69cb093`.
- Quay lại: backend live `ae5c3b10`, admin live `296ac5bf`, web live `678d5850`.
- Còn: hộp OTP chưa mở thật (2FA tắt). Dữ liệu thử ZZ chỉ ở DB local (`node scripts/seed-review-local.cjs remove` để dọn).
- Sau đó (14/12, user "Sửa luôn", "Lên preview và live"): `4336a9d1` nút liên hệ không còn hiện thoáng qua (~0,2 giây) mỗi lần mở trang chủ: trước đây coi Zalo / gọi điện là bật khi chi nhánh chưa tải xong. Chỉ web khách. Đo trên live sau deploy: 3 lần tải, nút không hiện lần nào. Local (bật tạm Zalo + gọi điện cho chi nhánh 2): nút hiện khi chi nhánh tải xong; ở 1440 thông báo nổi nằm trên nút Zalo, cách 30 px. Web preview `030247ab`, live `8e94066c`; `main` / `preview` = `4336a9d1`. Quay lại web live: `8cb627f9`.
- DB local: chi nhánh 2 đang bật cả nút Zalo và gọi điện để user xem (live / preview vẫn tắt); bản sao trước khi bật: `worker/.wrangler/state-backup-contact-2026-12-14T03-56-05-130Z`.
- Deploy cuối 14/12 (user: "deploy lần cuối để preview và live đều từ commit mới nhất"): sau khi cập nhật tài liệu (`luong-dat-ve-thanh-toan.md` mục 3, 6, 7, 9d; mục "Kết quả" trong `ke-hoach-giao-dien-web-khach-2026-12-11.md`; ghi chú này), backend, admin và web khách preview + live đều deploy lại từ commit chứa ghi chú này; code giống `4336a9d1`, chỉ khác tài liệu. Mã bản deploy: tra trên Cloudflare theo commit (Workers `cinema-worker` / `cinema-worker-preview`, Pages `cinema-admin-pages`, `cinema-next`). Quay lại: backend live `71752926`, admin live `b6abbb77`, web live `8e94066c`; backend preview `c342bdff`, admin preview `06095678`, web preview `030247ab`.
- Sau đó (14/12, user: "lên preview và live đi rồi review sau"): phim của các gói trong đơn hiện một lần khi mọi gói có cùng phim, mỗi gói một danh sách khi khác nhau (trang QR, trang kết quả, hộp chi tiết vé; `luong-dat-ve-thanh-toan.md` mục 6). Chỉ web khách + script seed (thêm đơn chờ thứ hai có 2 gói khác phim, `pay` trả cả hai đơn chờ: ZZRVMOIT, ZZRVMOI2). Kiểm ở local: 2 gói cùng phim và khác phim trên trang QR (1024), trang kết quả (1024 / 390), hộp chi tiết vé (390); 69 test web khách qua. Backend, admin, web khách preview + live deploy lại từ commit chứa ghi chú này. Quay lại: backend live `3b1d7c83`, admin live `8bb04dd6`, web live `1d8499b4`; backend preview `48712f35`, admin preview `1bece1d8`, web preview `b71aba25`.
- Sau đó (14/12, user: "nên đưa banner lên đầu, khách muốn v", rồi "Đưa lên luôn"): banner chi nhánh trên trang chủ về lại dải ngang hết bề rộng ngay dưới header (bản giao diện mới đã đặt nó trong khung bên phải chữ hero); chữ hero và khung video 8K nằm dưới; chi nhánh không có banner như cũ. Chỉ web khách. Kiểm ở local (chi nhánh Bình Dương): banner 1216 × 616 ở 1440 và 1366, 945 × 478 ở 1024, 358 × 201 ở 390 (nguyên ảnh), không tràn ngang. Backend, admin, web khách preview + live deploy lại từ commit chứa ghi chú này. Quay lại: backend live `d08d8ccd`, admin live `e4526f91`, web live `f223004a`; backend preview `0e15babd`, admin preview `48a631b0`, web preview `1440691c`.
- Sau đó (14/12, user: "Làm theo đề xuất", về xuất / nhập Excel lịch chiếu): màn Lịch chiếu admin có "Xuất Excel" (file .xlsx: trang Lịch chiếu với cột Phim chọn trong danh sách, trang Danh sách phim, trang Hướng dẫn) và "Nhập từ Excel" (xem trước: thêm / đổi / giữ / bỏ / lỗi theo từng dòng; còn lỗi thì không lưu; lưu thay cả lịch chi nhánh trong một lần, ghi nhật ký "Nhập Excel"). Quyền: xuất cần Xem, nhập cần Thêm + Xóa như "Sao chép lịch". API mới `POST /api/admin/showtimes/replace` (server kiểm lại mọi dòng). Thư viện mới `exceljs` (chỉ tải khi bấm nút). Không đổi DB. Kiểm ở local: xuất, nhập file lỗi (từng dòng lỗi, không lưu được), nhập file đúng rồi nhập lại file gốc (lịch khớp bản sao lưu); 3790 test qua. User duyệt ("Ổn, đưa lên"); backend, admin, web khách preview + live deploy lại từ commit chứa ghi chú này. Quay lại: backend live `5b015ecc`, admin live `81410764`, web live `4c20c12c`; backend preview `077e3d0f`, admin preview `b710f0be`, web preview `7e5cb73b`.
- Sau đó (15/12, user: "nên tính toán để có 1 height cố định... ảnh banner đang bị nền mờ gì à?", rồi chọn "width cố định, height theo ảnh, ảnh đủ nội dung" và "làm xong đẩy lên preview live luôn"): khung banner rộng bằng khung nội dung (1216 px trên PC), cao theo tỉ lệ banner đầu tiên của chi nhánh, tối đa bằng ảnh 16:9 (684 px ở 1216); ảnh luôn hiện trọn, không cắt (ảnh cao hơn 16:9 hoặc khác tỉ lệ banner đầu có viền tối hai bên); khung giữ chiều cao khi chuyển banner. Bỏ lớp phủ đen trên ảnh (nguyên nhân "nền mờ"). Admin, form chi nhánh: ghi chú nên dùng ảnh 16:9, các banner cùng tỉ lệ; ô xem trước hiện trọn ảnh. Kiểm ở local: Tân Phú (ảnh 3:2) khung 1216 × 684, ảnh 1023 × 682; Bình Dương (16:9) khung 1216 × 684 ở 1440 và 1366, 945 × 532 ở 1024, 358 × 201 ở 390; không tràn ngang. Backend, admin, web khách preview + live deploy lại từ commit chứa ghi chú này. Quay lại: backend live `90f42b51`, admin live `415f8732`, web live `cfb5c765`; backend preview `c079ea4a`, admin preview `ccf59016`, web preview `25a7a9fa`.
- Sau đó (15/12, user gửi trang chủ Galaxy: "chứ ở cinema nó cũng dẹt thiệt", rồi "Chốt, đưa lên"): khung banner dẹt lại như các web rạp lớn: 2,4:1 từ 640 px (1216 × 507 trên PC, trước 684 cao), điện thoại giữ 16:9; ảnh luôn hiện trọn, hai bên lấp bằng chính ảnh đó phóng to, làm nhòe, hơi tối (không còn đo tỉ lệ ảnh, bỏ hook useImageAspect). Admin: ghi chú nên dùng ảnh 1920 × 800 (2,4:1). Kiểm ở local: Bình Dương (16:9) ảnh 898 × 505, Tân Phú (3:2) 758 × 505, tiêu đề hero từ 711 px ở 1440 và 1366; 1024: khung 945 × 394; 390: 358 × 201; không tràn ngang. Nút "Đặt vé ngay" vẫn dưới màn hình đầu trên laptop; thanh mua vé nhanh kiểu Galaxy chưa làm. Backend, admin, web khách preview + live deploy lại từ commit chứa ghi chú này. Quay lại: backend live `4129aaab`, admin live `ac625dc2`, web live `953fb647`; backend preview `9246c631`, admin preview `e0e02275`, web preview `ccb50898`.

**Dọn dẹp, 08/12:**
- Đã push docs `3f11dda0` lên `main` / `preview` (chỉ tài liệu).
- Đã xoá mọi dữ liệu thử ZZ / `zz-*@example.com` trong DB local (bản sao trước khi xoá nằm trong scratchpad của phiên):
  - nhân viên 6–10;
  - tài khoản khách 66–67 và phiên đăng nhập của chúng;
  - đơn 249–260 cùng chuyển khoản giả;
  - voucher ZZRB*, gói 42–45, phim 43.
- Giữ nguyên đơn 247, 248 (DON THU cũ) và 261, vì không phải dữ liệu ZZ.
- Đã tắt server local và lưu trữ 3 phiên: bố cục admin 2, thiết kế đơn vé, hỏi đáp.

---

## 0. Tình trạng các mục dưới, rà lại 11/12 tối

- **Đã xong** (code hiện tại đã có): 2.1 `TURNSTILE_SECRET` thành Secret (03/12); 2.2 không còn thừa dấu chấm; 2.3 SePay 429 thử lại 1 lần sau 1 giây; 2.4 tab đăng nhập admin "Quản trị Cinesphere"; 2.5 preview cố ý không có `INDEXNOW_KEY` (trang preview không gửi máy tìm kiếm); 2.6 PUT phim dùng `statusCode`; 3.2 không còn nhánh `worktree-agent-*`; mục 8 dòng 1 (đồng bộ giao diện admin) đã đóng 03/12.
- **Còn mở, cần user:**
  - 1.1–1.4 theo dõi live (SePay thật, email vé thật, "Kiểm tra SePay" ở Soát vé, OTP): chưa có ai ghi kết quả ở đây.
  - 4. Bảo trì: `MAINTENANCE_SITE` đã thử trên preview 03/12; **`MAINTENANCE_ADMIN` chưa thử** (user bật biến trên dashboard preview, trưởng nhóm kiểm).
  - 3.3 nâng wrangler (không gấp).
  - 6. Nội dung nhập trong admin (mô tả gói, nhãn chi nhánh).
  - 7.1 đơn thử preview `CS624736916800`: hủy hay để.
  - 7.4 lưu trữ các phiên đã xong, kể cả "post-form-redesign" và "admin-loading-state" (đã lên live 11/12): chỉ khi user đồng ý.
  - Thử 2 việc ở đợt 11/12 khuya: ô mật khẩu cũ không tự điền; lưu bài viết cũ trên live.
- **Còn mở, trưởng nhóm làm được:**
  - 5. Tài liệu: `luong-du-lieu.html` (sửa 08/12) chưa có các đợt 11/12: quy tắc SĐT chung (`shared/phone.ts`), quyền tải ảnh theo thư mục form, khóa SA trong ma trận vai trò, khóa tìm kiếm mới, trạng thái đang tải, form bài viết mới, hỏi trước khi xóa hết giỏ. `so-do-database-live.html` và `thiet-ke-database-dat-ve.md` (03/12) không cần đổi (11/12 không đổi DB).
  - Dọn worktree deploy `.claude/worktrees/deploy-1112b` khi không deploy nữa (gỡ junction `node_modules` trước khi `git worktree remove`).

## 1. Theo dõi trên live (ngay đầu ngày)

| # | Việc | Cách làm | Ghi chú |
|---|---|---|---|
| 1.1 | Lần chuyển khoản SePay thật đầu tiên sau đợt C | Xem đơn tự xác nhận đúng, mã đặt vé mới không có 0/O/1/I; `node scripts/check-payments.cjs --remote` | chỉ đọc |
| 1.2 | Email vé thật đầu tiên (giao diện mới) | User tự đặt 1 vé thật, xem trong Gmail máy tính + điện thoại (cả chế độ tối), Outlook nếu có: logo, dải màu, mã font đơn cách, tiêu đề "Đặt vé thành công – Cinesphere <chi nhánh>" không có mã | cần user nhận thư |
| 1.3 | Lần đầu bấm "Kiểm tra SePay" ở Soát vé trên live | Xem log Worker (`wrangler tail`): trên preview SePay trả **429 Too Many Requests** (giới hạn ~2 lần / giây / IP); gọi thẳng với tham số mới thì 200 | nếu live cũng 429 thường xuyên → làm 2.3 |
| 1.4 | Thư mã OTP đăng ký / đăng nhập thật | Đọc "Nhật ký email" admin: gửi được, đúng loại | |

## 2. Sửa nhỏ còn sót (gom 1 đợt, preview rồi live)

| # | Việc | Chỗ | Ai |
|---|---|---|---|
| 2.1 | **Bảo mật:** `TURNSTILE_SECRET` đang là biến thường trong `worker/wrangler.toml` (nằm trong code) → chuyển thành Secret trên Cloudflare (live + preview), xóa khỏi toml. Cân nhắc đổi khóa mới vì khóa cũ đã nằm trong git | `worker/wrangler.toml`, dashboard Cloudflare | user làm dashboard / `wrangler secret put` (có user đồng ý) |
| 2.2 | Câu cảnh báo SePay thừa dấu chấm: "…vui lòng thử lại sau.. Chỉ bấm xác nhận…" | `client/components/admin/content/TicketCheckContent.tsx` (ghép `{lý do}.`) | Bàn giao |
| 2.3 | SePay 429 từ Worker: thử lại 1 lần sau ~1 giây khi gặp 429, hoặc báo SePay; câu báo "SePay đang bận, thử lại sau ít giây" | `server/routes/admin/sepay.ts` | sau khi thấy kết quả 1.3 |
| 2.4 | Tab trình duyệt trang đăng nhập admin còn tên cũ ("CINESPHERE - Huyễn cảnh không gian \| Đặt Vé Ngay") → "Đăng nhập - Quản trị Cinesphere" | `index.html` / trang đăng nhập admin | Bàn giao |
| 2.5 | `INDEXNOW_KEY` không có trong `[env.preview.vars]` (wrangler cảnh báo khi deploy preview) | `worker/wrangler.toml` | ai cũng được |
| 2.6 | `movies.router.ts:196` (PUT phim) còn chọn mã trạng thái bằng cách dò chữ trong câu lỗi — đổi sang `statusCode` như gói vé | `worker/src/routes/admin/movies.router.ts` | Bàn giao |

## 3. Cần user quyết

| # | Câu hỏi | Ghi chú |
|---|---|---|
| 3.1 | ~~Ảnh QR mã đặt vé trong email vé~~ | Bỏ hẳn (user 03/12): khách chỉ dùng mã |
| 3.2 | Có xóa các nhánh git cũ `worktree-agent-*` trên máy không? | Từ đợt A/B |
| 3.3 | Nâng wrangler 4.124 → bản mới? | Chỉ khuyến nghị, không gấp |

## 4. Thử bật bảo trì thật trên Cloudflare (chưa làm, chỉ mới thử ở local)

1. Preview: user vào Cloudflare → Worker preview → Settings → Variables, thêm `MAINTENANCE_SITE = 1` → trưởng nhóm kiểm `preview.cinesphere.com.vn` mọi URL hiện trang bảo trì (503), webhook SePay vẫn nhận → user xóa biến → web tự vào lại. Làm tương tự `MAINTENANCE_ADMIN`.
2. Kiểm luôn `keep_vars = true`: bật biến trên dashboard rồi deploy preview lại → biến phải còn (deploy không tắt bảo trì).
3. Ghi cách bật / tắt bảo trì trên live vào tài liệu cho user.

## 5. Cập nhật tài liệu (chưa làm — đợt C chưa được ghi vào các file này)

| File | Cập nhật lần cuối | Cần thêm |
|---|---|---|
| `docs/luong-du-lieu.html` | 02/12 09:09 (mới tới A/B) | Đợt C: cột `audit_logs.description` (0014); chế độ bảo trì (2 biến, `GET /api/maintenance`, 503, middleware web khách, trang bảo trì admin); `PATCH /api/admin/auth/me` (nhân viên tự sửa họ tên / SĐT, email khóa); kiểm SePay theo khoảng ngày (bỏ `keyword`); OTP tách đăng ký / đăng nhập; email mới (tiêu đề không mã, tạo mã trước khi gửi); mã đặt vé bỏ 0/O/1/I; `ADMIN_BASE_URL`; nhật ký ghi mã đặt vé thay id |
| `docs/so-do-database-live.html` | 01/12 | Bảng `app_settings` (0013, live 02/12 sáng); cột `audit_logs.description` (0014) |
| `docs/thiet-ke-database-dat-ve.md` | 01/12 | Cột 0014; quy tắc mã đặt vé mới |
| `docs/luong-dat-ve-thanh-toan.md` | 26/11 | Kiểm SePay khi xác nhận tay (khoảng ngày, 429); tạo mã trước khi gửi email; email vé mới; bảo trì khi khách đang ở trang QR |

Giao phiên "Trang HTML" (đã viết `luong-du-lieu.html`), trưởng nhóm rà khớp code + DB live, commit, push docs (có user đồng ý).

## 6. Nội dung nhập trong admin (không phải code — user / nhân viên sửa)

- Gói "Vé xem phim 1 người" có mô tả "vé 1 người" viết thường.
- Trong 7 gói VR chỉ "VR ATTACK" có mô tả.
- Chi nhánh → thông tin thêm: nhãn "Tên người đại diện" → "Người đại diện" (dữ liệu `extra_info` của cả 4 chi nhánh).
- Thẻ gói trang chủ: nhãn "GÓI VÉ PHIM" + tên "VÉ XEM PHIM …" hơi lặp (đặt tên gói).

## 7. Dọn dẹp

| # | Việc | Chỗ |
|---|---|---|
| 7.1 | Đơn thử preview `CS624736916800` (`zz-preview-dotc@example.com`, đã tự hết hạn) — hủy / để nguyên | preview |
| 7.2 | ~~Dữ liệu thử local: đơn #249–#256, tài khoản `zz-khach-local@example.com`, `zz-ra-soat@example.com`, nhân viên thử #7, #8, #10, #11 (`zz-doi-mk@example.com`), vai trò thử, chuyển khoản giả `ZZREF99*` ~~ Xong 08/12 (xoá theo tiền tố ZZ) | DB local |
| 7.3 | ~~Tắt server local (api 8787, admin 8080, web 3000) khi xong việc~~ Xong 08/12 | |
| 7.4 | Lưu trữ các phiên đã xong: "Rà kỹ mẫu email", "Hỏi đáp" (nếu không dùng nữa), "Sửa 7 điểm review", "Danh sách phim của đơn" | chỉ khi user đồng ý |

## 8. Việc cũ vẫn treo (từ trước đợt C)

- Rà các màn admin chưa đồng bộ giao diện theo `docs/ADMIN_UI_SYNC_TODO.md` (memory "Admin UI sync follow-up").
- `toys`: giữ nguyên, ẩn, không dọn cho tới khi user muốn.
