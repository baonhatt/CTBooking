# Việc còn lại — làm từ 03/12/2026

Tình trạng cuối ngày 02/12/2026: đợt A/B lên live sáng 02/12 (12.21), **đợt C lên live 02/12 ~15:36** (12.22 trong `docs/ke-hoach-tai-cau-truc-chi-nhanh.md`): backend `0f1ad304`, admin `d95b7c9e`, `main` = `9b351903` (code = `f7f8754`), web khách `6b3cbfc9`, migration 0014. Chi tiết từng việc đã làm: `docs/viec-sua-loi-2026-12-01.md`.

Quay lại bản cũ nếu live lỗi: backend `bae68738`, admin `93e28ec0`, web `bec49adf`; DB Time Travel về bookmark trong `db_backup/live-20261202-1530-bookmark.txt` (sao lưu `db_backup/live-20261202-1530-before-batchC.sql`).

Luật giữ nguyên: ghi DB live / deploy live / push `main` phải có user đồng ý từng bước; dữ liệu thử chỉ `@example.com`, không gửi email / SMS thật; không đụng `toys`; commit mới, không `--amend`; file CRLF; chỉ một `next dev` trong `next-client` chung.

---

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
| 3.1 | Có in **ảnh QR mã đặt vé** trong email vé không (nhân viên quét thay vì gõ)? | Cần thêm 1 route tạo ảnh QR trên máy chủ (Gmail không hiện ảnh data:) |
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
| 7.2 | Dữ liệu thử local: đơn #249–#256, tài khoản `zz-khach-local@example.com`, `zz-ra-soat@example.com`, nhân viên thử #7, #8, #10, #11 (`zz-doi-mk@example.com`), vai trò thử, chuyển khoản giả `ZZREF99*` | DB local — dựng lại từ bản sao preview mới nhất cho sạch |
| 7.3 | Tắt server local (api 8787, admin 8080, web 3000) khi xong việc | |
| 7.4 | Lưu trữ các phiên đã xong: "Rà kỹ mẫu email", "Hỏi đáp" (nếu không dùng nữa), "Sửa 7 điểm review", "Danh sách phim của đơn" | chỉ khi user đồng ý |

## 8. Việc cũ vẫn treo (từ trước đợt C)

- Rà các màn admin chưa đồng bộ giao diện theo `docs/ADMIN_UI_SYNC_TODO.md` (memory "Admin UI sync follow-up").
- `toys`: giữ nguyên, ẩn, không dọn cho tới khi user muốn.
