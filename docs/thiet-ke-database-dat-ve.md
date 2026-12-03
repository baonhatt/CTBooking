# Thiết kế database — review lần cuối và mô hình đích (ưu tiên luồng đặt vé)

> Soạn 30/11/2026 từ cấu trúc DB live (chỉ đọc) và code hiện tại (`main` = `0354599`).
> Sơ đồ hiện trạng: `docs/so-do-database-live.html`.
> Mỗi đợt thay đổi đi theo quy trình cũ: bản sao live ở local → preview → live, hỏi trước mỗi bước ghi.
> Đợt sửa lỗi C lên live 02/12/2026 ~15:36 (code `f7f8754`, migration 0014): cột `audit_logs.description`, mã đặt vé mới không có 0 / O / 1 / I, đơn đã thanh toán luôn được tạo mã trước khi gửi email vé (mục 4, `bookings`). Bảng `app_settings` (0013) lên live sáng 02/12/2026 (mục 3.2, B12).
> Đợt 1 (bảng `payments`, `closed_at`, luật đúng tiền) lên live 30/11/2026. Đợt 2+3 gộp (đọc / ghi chỉ chỗ mới, migration 0008 + 0009 dọn bảng cũ) lên live 01/12/2026 — biên bản `docs/ke-hoach-tai-cau-truc-chi-nhanh.md` 12.14–12.15. Sơ đồ hiện trạng: `docs/so-do-database-live.html`.

## 0. Luật thanh toán (đã chốt)

- Đơn chỉ **tự** thành "đã thanh toán" khi **một** lần chuyển có số tiền **đúng bằng** `total_price` của đơn và đến trong 10 phút.
- Chuyển thiếu, chuyển dư, hay quá 10 phút: **không** tự xác nhận, **không cộng dồn** các lần chuyển. Mỗi lần chuyển là một dòng `payments` (`insufficient` / `overpaid` / `late`), hiện ở "Đơn cần xử lý" để nhân viên kiểm tra, xác nhận tay hoặc hoàn tiền tay.
- Mốc 10 phút tính theo giờ ngân hàng ghi nhận lần chuyển (`transactionDate`), như trước: chuyển trong hạn mà SePay báo trễ vẫn tính là đúng hạn.
- Trang QR không hiện "còn thiếu"; đơn đã nhận một phần tiền vẫn hết hạn như thường sau 10 phút.
- Trước đợt 1, code nhận số tiền **≥** giá đơn (chuyển dư vẫn thành paid) — đã sửa thành đúng bằng.

## 1. Nguyên tắc dùng để đánh giá

1. **Mỗi bảng một việc**: đọc tên bảng là biết nó trả lời câu hỏi nghiệp vụ nào.
2. **Mỗi sự thật lưu một chỗ**: không có hai cột / hai bảng cùng ghi một thông tin (nếu cố ý lưu bản tóm tắt thì phải ghi rõ "tóm tắt, tính từ …", và có lệnh `check` đối chiếu).
3. **Bản chụp lúc mua**: thứ khách đã mua và đã trả không được đổi theo danh mục (gói, phim, voucher có thể sửa / xóa sau).
4. **Sổ sách tiền không bao giờ mất**: xóa khách, xóa gói, xóa voucher không được kéo theo mất đơn hay giao dịch.
5. **Tiền là số nguyên (VND)**, thời gian là ISO UTC.

## 2. Luồng đặt vé hiện tại — bước nào ghi vào đâu

| Bước | Code | Ghi vào |
|---|---|---|
| Tạo đơn phim / combo | `server/routes/user/booking/create.ts` | giữ lượt voucher (`vouchers.used_count + 1`) → một batch: `bookings` + `booking_items` + `booking_item_movies` |
| Tạo đơn chỉ VR | `server/routes/user/vr-bookings.ts` | như trên (đường riêng, cùng `order-lines.ts`) |
| SePay báo tiền vào, khớp đủ | `server/routes/webhook/sepay.ts` → `updatePaymentImpl` | `bookings` (paid, `paid_at`, `transaction_id`, `booking_code`, `expiry_date`), `voucher_redemption_logs`, `audit_logs` (`sepay_paid` / `sepay_account_mismatch`), gửi email → `email_logs` |
| SePay: thiếu tiền / trễ / trùng | `sepay.ts` | **chỉ** `audit_logs` (`sepay_insufficient`, `sepay_late_payment`, `sepay_duplicate`) |
| SePay: không tìm được đơn | `sepay.ts` | `unmatched_transfers` |
| Nhân viên gán chuyển khoản vào đơn | `admin/unmatched-transfers.ts` | `unmatched_transfers` + `bookings` |
| Nhân viên xác nhận tay | `admin/confirm-booking.ts` → `updatePaymentImpl` | `bookings` (`confirmed_by_staff_id`), `audit_logs` |
| Khách hủy | `booking/update.ts` | `bookings` (cancelled, `updated_at`), trả lượt voucher |
| Quá 10 phút | `scheduled/booking-expiry.ts` (cron) | `bookings` (expired, `updated_at`), trả lượt voucher |
| Soát vé | `booking/query.ts` | `bookings` (`is_used`, `checked_in_at`), `audit_logs` (`check_in`) |

Khung **đơn → dòng gói → phim của dòng** là đúng nghiệp vụ: khách mua **gói** (gói phim cho phép xem các phim trong gói, gói VR là một trải nghiệm), tiền nằm ở dòng gói; đơn không gắn suất chiếu vì khách chọn phim tại rạp.

## 3. Vấn đề tìm thấy

### 3.1 Luồng đặt vé (ưu tiên)
| # | Vấn đề | Hệ quả | Số liệu live |
|---|---|---|---|
| A1 | **Thanh toán rải 3 nơi**: lần khớp ở `bookings.transaction_id`, lần thiếu / trễ / trùng chỉ trong `audit_logs` (JSON), lần không khớp ở `unmatched_transfers` | Không trả lời được "đơn này đã nhận những khoản nào"; đối soát ngân hàng phải đọc nhật ký | 27/53 đơn paid không có mã giao dịch |
| A2 | **Chuyển dư vẫn tự thành paid** (`sepay.ts` nhận số tiền ≥ giá đơn). Đề xuất cộng dồn các lần chuyển trước đây **bỏ** — xem luật ở mục 0 | Tiền dư không ai thấy để hoàn | Đã sửa ở đợt 1 |
| A3 | **Mốc dừng đơn = `updated_at`** | Sửa đơn sau đó (gửi lại email…) làm mất thời điểm hủy / hết hạn thật | — |
| A4 | **Tổng trước giảm thiếu ở đơn cũ** (`original_total_price` NULL) | Không ghi vào cột tiền: đọc bằng `coalesce(original_total_price, total_price + voucher_discount_amount)`. Nếu sau này muốn điền thì làm file SQL riêng để duyệt | 142/210 đơn |
| A5 | **Tiền kiểu REAL** | Có thể lệch lẻ khi cộng / chia giảm giá. Đổi sang INTEGER là **tùy chọn** ở đợt 3 | 0 đơn lệch hiện tại |
| A6 | **`bookings.user_id` ON DELETE CASCADE** | Xóa một khách = mất đơn của khách (mất sổ doanh thu). App chưa có nút xóa khách nên chưa xảy ra | — |
| A7 | **Voucher ghi 3 nơi**: `bookings` (voucher, mã, tiền giảm), từng dòng (phần giảm), `voucher_redemption_logs` (dùng cho thống kê và đếm lượt mỗi khách — cả hai tính lại được từ đơn paid có `voucher_id`) | Ba nguồn có thể lệch | Voucher chưa dùng thật: 2 đơn có voucher trên live là đơn thử → bỏ `voucher_redemption_logs` được, không cần chuyển dữ liệu |
| A8 | Giới hạn lượt mỗi khách (`per_user_limit`) **đang được kiểm tra** trong `validateVoucherForVRImpl` (`server/routes/user/vouchers.ts`): đếm `voucher_redemption_logs` theo `user_id` / email + đơn pending còn hạn. Không phải lỗi; chỉ cần đổi nguồn đếm khi bỏ bảng log | — | — |
| A9 | **`booking_items` dàn trải**: cột riêng VR (`min_players`, `max_players`, `vr_genre`) lẫn cột riêng gói phim (`movie_scope`, `min_group_size`, `max_group_size`); 3 cột cuối ghi mà không ai đọc | Bảng rộng, khó hiểu | — |
| A10 | **`is_used` trùng nghĩa với `checked_in_at`**; `booking_items.branch_id` luôn = `bookings.branch_id` | Hai chỗ cho một sự thật | `check` xác nhận bằng nhau |
| A11 | **Rác mô hình cũ**: 8 cột trong `bookings`, bảng `booking_vr_items` | Gây hiểu nhầm (đã có sơ đồ tô đỏ) | — |

### 3.2 Phần còn lại của hệ thống
| # | Bảng | Đánh giá |
|---|---|---|
| B1 | `movies`, `ticket_packages`, `vouchers`, `posts`, `site_media`, `branches` | Đúng sau đợt bảng nối; còn 14 cột JSON cũ (`branch_ids`, `genres`, `features`, `combo`, `banner_images`…) chờ dọn |
| B2 | 5 bảng nối chi nhánh + `package_movies`, `movie_genres`, `voucher_packages` | Đúng chuẩn (khóa chính kép, xóa theo cha) |
| B3 | `ticket_packages` | Cột riêng VR / phim cùng bảng: chấp nhận được ở danh mục (form sửa trực tiếp, cần kiểu rõ) — giữ |
| B4 | `branches.settings` (JSON) | Chứa cấu hình hiển thị + hạn vé + pháp lý: chấp nhận được; hạn vé đã chuẩn hóa một chỗ (`ticket-expiry.ts`) |
| B5 | `showtimes` | Chỉ để hiển thị lịch và giờ mở cửa; không gắn đơn — đúng nghiệp vụ hiện tại |
| B6 | `users` + `accounts` + `tokens` + `register_pending` | Đúng: hồ sơ / đăng nhập (`login_type` chừa chỗ đăng nhập khác) / phiên / đăng ký chờ OTP |
| B7 | `staffs`, `roles`, `staff_roles`, `permissions`, `role_permissions`, `staff_branches`, `staff_tokens` | Đúng chuẩn RBAC + giới hạn chi nhánh |
| B8 | `audit_logs` | Đúng cho thao tác admin; **không nên** làm sổ thanh toán (A1). `entity_id` từng ghi chữ "null" khi không có bản ghi (ví dụ "Khởi tạo vai trò") — đã sửa ở đợt 1 thành NULL thật. Migration 0014 (đợt C, live 02/12/2026): cột `description` giữ câu mô tả của mọi dòng mới (trước đó câu chỉ nằm trong `old_values` khi dòng không có giá trị trước, dòng có trước / sau bị mất câu); `old_values` giữ cách dùng cũ, dòng cũ có `description` = NULL (`server/lib/audit-logger.ts`). Câu và màn Nhật ký gọi đơn bằng mã đặt vé (chưa có thì `CS…`), không hiện id nội bộ |
| B9 | `email_logs` | Đúng |
| B10 | `toys` | Module ẩn, bảng trống. Giữ nguyên (user chốt 01/12/2026): bảng, code, quyền `toys:*` để dùng sau; module vẫn ẩn. Không sửa, không xóa, không dọn `toys` trong các đợt dọn DB / code cho tới khi user bảo dùng lại. |
| B11 | `d1_migrations` | Hệ thống — giữ |
| B12 | `app_settings` (migration 0013, live 02/12/2026) | Cài đặt của màn Cài đặt admin chuyển từ KV sang D1 (có trong sao lưu và Time Travel): mỗi nhóm một dòng, `value` là JSON (CHECK `json_valid`), `updated_at`, `updated_by_staff_id` → `staffs` SET NULL. Hiện một dòng `global_settings` (OTP khách / nhân viên, 2FA); mỗi lần lưu vẫn chép sang KV để backend cũ đọc được (`server/lib/global-settings.ts`) |

## 4. Mô hình đích cho luồng đặt vé

```
bookings ─┬─< booking_items ─< booking_item_movies
          └─< payments            (mọi khoản tiền vào / xác nhận tay; payments.booking_id có thể trống)
vouchers ──< bookings.voucher_id  (lượt dùng = đếm đơn paid có voucher)
```

### `bookings` — đơn (phần đầu đơn, không chứa nội dung mua)
| Nhóm | Cột |
|---|---|
| Định danh | `id`, `pay_txt_code` (nội dung chuyển khoản, duy nhất), `booking_code` (mã vé, duy nhất, sinh khi paid — quy tắc ở dưới) |
| Khách lúc đặt | `user_id` (**ON DELETE SET NULL**), `name`, `phone`, `email` |
| Phạm vi | `branch_id`, `booking_type` (tóm tắt từ các dòng: movie / vr / combo_vr, ghi lúc tạo), `ticket_count` (tóm tắt = tổng `quantity`) |
| Tiền (INTEGER) | `subtotal` (= original_total_price), `discount_amount`, `total_price` — luôn đủ cả ba, `total = subtotal − discount` |
| Voucher lúc đặt | `voucher_id` (SET NULL), `voucher_code` |
| Trạng thái + mốc | `payment_status`, `created_at`, `payment_expires_at`, `paid_at`, `closed_at` (lúc thành cancelled / expired / failed), `confirmed_by_staff_id` |
| Vé | `expiry_date`, `checked_in_at` (đã dùng ⇔ có giá trị) |
| Hệ thống | `updated_at`, `payment_method` |

Bỏ: 8 cột cũ, `is_used`, `transaction_id` (chuyển sang `payments`).

**Thực tế sau migration 0010 (01/12/2026):** không lưu `subtotal` / `original_total_price`. Giá trước voucher luôn là
`total_price + voucher_discount_amount`; các API vẫn trả trường `original_total_price`, tính bằng `originalTotalOf` /
`originalTotalSql` (`server/lib/booking-utils.ts`). `payment_method` và `confirmed_by_staff_id` giữ lại (tách doanh
thu tiền mặt / VietQR; ai xác nhận hoặc hủy đơn bằng tay).

**Mã đặt vé `booking_code` (đợt C, live 02/12/2026):**
- 8 ký tự lấy ngẫu nhiên từ `BOOKING_CODE_CHARS` = A–Z và 2–9, **không có 0, O, 1, I** (khách đọc mã cho nhân viên ở quầy dễ nhầm); đọc DB đến khi không trùng (`generateBookingCode`, `server/lib/booking-utils.ts`).
- Mã cũ có 0 / O / 1 / I vẫn dùng bình thường: soát vé so khớp nguyên văn (`ticketCodeCandidates`, `server/routes/user/booking/query.ts`), không chỗ nào kiểm bộ ký tự; cột không đổi, không điền lại mã cũ.
- Sinh khi đơn chuyển sang `paid` (`server/routes/user/booking/update.ts`: webhook SePay, khách kiểm tra đơn, nhân viên xác nhận tay, đơn 0đ). Thêm một lớp giữ: ngay trước khi dựng email vé (lần đầu và gửi lại), đơn `paid` mà cột còn trống thì tạo mã, ghi **chỉ khi cột còn trống** (mã do request khác ghi trước thì dùng mã đó), có log cảnh báo (`ensureBookingCode`, `server/routes/user/booking/confirmation-email.ts`). Email vé không còn dùng nội dung CK `CS…` hay id thay mã.
- Mã là vé: không nằm trong tiêu đề email hay dòng xem trước (tiêu đề "Đặt vé thành công – Cinesphere <chi nhánh>"), chỉ trong thân thư.

### `booking_items` — dòng gói (bản chụp lúc mua)
| Nhóm | Cột |
|---|---|
| Liên kết | `id`, `booking_id` (CASCADE), `position`, `package_id` (SET NULL) |
| Bản chụp chung | `package_type` (movie / vr), `package_code`, `package_name` |
| Tiền (INTEGER) | `unit_price`, `quantity`, `discount_amount`, `line_total` (= giá × SL − giảm) |
| Bản chụp hiển thị | `display` (JSON): mô tả, tính năng, ảnh, thời lượng; gói VR thêm số người chơi, thể loại VR |
| Nguồn | `source` (order / migrated), `created_at` |

Bỏ: `discounted_unit_price` (tính được), `branch_id` (= đơn), 3 cột thừa, 9 cột hiển thị gộp vào `display`.

**Thực tế sau migration 0010 (01/12/2026):** không làm cột `display`. Các cột hiển thị không màn hình hay email nào đọc
(`description`, `features`, `movie_scope`, `min/max_group_size`, `min/max_players`, `vr_genre`, `cover_image`) đã
bỏ hẳn, cùng `discounted_unit_price` và `branch_id`. Dòng giữ: `package_code`, `package_name`, `duration_min` (thời
lượng gói VR), `unit_price`, `quantity`, `voucher_discount_amount`, `line_total`, `source`. Muốn hiện lại chi tiết gói
cũ thì phải thêm cột và chụp lại từ lúc đó (đơn cũ không có).

### `booking_item_movies` — phim của dòng gói phim (bản chụp lúc mua)
Sau migration 0010 (01/12/2026): `item_id`, `position`, `movie_id` (SET NULL), `title`, `duration_min` (bỏ `cover_image`, `genres`, `release_date`: không nơi nào hiện). Dòng gói VR không có bản ghi ở đây.

### `payments` — sổ tiền (MỚI, migration 0007; thay dần `unmatched_transfers` + nhật ký SePay trong `audit_logs` + `bookings.transaction_id`)
| Cột | Ý nghĩa |
|---|---|
| `id` | |
| `booking_id` | Đơn của khoản tiền (trống khi chưa khớp đơn nào) |
| `source` | `sepay` (SePay báo) / `manual` (nhân viên xác nhận tay, không có lần chuyển được báo: số tiền = giá đơn) / `free` (đơn 0đ, voucher 100%) / `legacy` (đơn đã thanh toán trước khi có sổ, không có dấu vết số tiền) |
| `sepay_id` (UNIQUE) | Id giao dịch của SePay — webhook gửi lại nhiều lần chỉ ghi một dòng |
| `bank_ref` | Mã giao dịch ngân hàng |
| `gateway`, `account_number`, `sub_account` | Ngân hàng và tài khoản nhận |
| `amount` (INTEGER) | Số tiền của lần chuyển; chỉ trống ở dòng `legacy` (không bịa số) |
| `content` | Nội dung chuyển khoản gốc |
| `transfer_at` | Lúc ngân hàng ghi nhận (ISO UTC) |
| `result` | `matched` (đã trả đơn / nhân viên chấp nhận) / `insufficient` / `overpaid` / `late` / `duplicate` / `unmatched` / `ignored` |
| `note` | Lý do trễ, cảnh báo sai tài khoản nhận, ghi chú của nhân viên |
| `staff_id`, `staff_name`, `resolved_at` | Nhân viên xử lý (gán đơn, bỏ qua, xác nhận tay, đã xử lý) |
| `created_at` | |

Ghi cùng một batch: lệnh đổi đơn sang paid và dòng `matched` của nó nằm trong **một** batch D1 — không có đơn paid mà thiếu dòng tiền, cũng không có dòng `matched` cho đơn không thành paid (thua tranh chấp với hủy / hết hạn thì không ghi gì, lần chuyển thành `late`). Nếu batch lỗi, webhook trả `success: false` để SePay gửi lại. Các dòng không đổi đơn (thiếu, dư, trễ, trùng, chưa khớp) ghi riêng; chưa khớp ghi cùng batch với `unmatched_transfers`.

Xác nhận tay (trang Hóa đơn hoặc "Xác nhận vé" ở Đơn cần xử lý) chấp nhận các khoản `late` / `insufficient` / `overpaid` **chưa xử lý** của đơn thành `matched`; khoản đã "Đã xử lý" (ví dụ đã hoàn tiền) giữ nguyên. Nếu không còn khoản nào thì ghi một dòng `manual` bằng giá đơn. Khi đơn có nhiều khoản chưa xử lý, hiện tại xác nhận tay chấp nhận **tất cả**; đợt 2 cho nhân viên chọn khoản nào được chấp nhận.

Đối soát = một truy vấn trên `payments`; `audit_logs` dần chỉ còn thao tác admin.

### Voucher
- Thông tin lúc đặt: `bookings.voucher_id` + `voucher_code` + `discount_amount`; phần giảm chia ở `booking_items.discount_amount`.
- Lượt dùng: `vouchers.used_count` (giữ chỗ khi đặt, trả khi hủy / hết hạn — như hiện tại).
- Thống kê / giới hạn theo khách: đếm `bookings` paid có `voucher_id` (theo email / `user_id`, cộng đơn pending còn hạn như hiện tại) → **bỏ `voucher_redemption_logs`**. Voucher chưa dùng thật nên không cần chuyển dữ liệu của bảng này.

## 5. Lộ trình

| Đợt | Việc | Ghi DB live |
|---|---|---|
| **1 — chỉ thêm** (lên live 30/11/2026) | Migration 0007: bảng `payments`, cột `bookings.closed_at`. Code ghi `payments` song song với chỗ cũ (SePay, xác nhận tay, gán / bỏ qua chuyển khoản, đã xử lý, đơn 0đ); `closed_at` khi hủy / hết hạn (đơn đóng trước 0007 để trống, không đoán). Luật đúng tiền + kết quả `overpaid` ("Chuyển dư tiền" ở Đơn cần xử lý). `scripts/backfill-payments.sql` chép lịch sử cũ vào `payments` (chỉ thêm dòng `payments`, không sửa cột nào của đơn; đơn cũ không có dấu vết tiền = dòng `legacy`, số tiền trống). `scripts/check-payments.cjs` kiểm tra. | thêm bảng / cột + file SQL chỉ chèn vào `payments` |
| **2+3 gộp** (user chốt 30/11/2026: không giữ đường quay về code cũ, data đã sao lưu) | Đọc và ghi chỉ ở chỗ mới; dọn bảng / cột cũ. Chi tiết ở bảng dưới. | migration 0008 + file điền `issue` + migration 0009 (dựng lại `bookings`) — sao lưu + Time Travel + diễn tập local / preview trước; **chỉ xóa trên live sau khi có ít nhất 1 giao dịch SePay thật đi qua sổ tiền mới** |

### Đợt 2+3 — chi tiết (bắt đầu 30/11/2026)
| # | Việc | Ghi chú |
|---|---|---|
| D1 | Migration 0008 (chỉ thêm): cột `payments.issue` = vì sao khoản tiền cần nhân viên (`insufficient` / `overpaid` / `late` / `duplicate` / `unmatched`), **không đổi** sau khi ghi; trống với khoản tự trả đơn, `manual`, `free`, `legacy`. `result` vẫn là trạng thái hiện tại | Cần vì `result` đổi thành `matched` khi nhân viên chấp nhận, mất lý do ban đầu. `scripts/backfill-payments-issue.sql` điền `issue` cho dòng đã có (chỉ sửa bảng `payments`) |
| D2 | **Đơn cần xử lý** đọc `payments` có `issue` thiếu / dư / trễ / trùng: chưa xử lý = `resolved_at` trống. Mỗi mục = một khoản tiền (id = id dòng `payments`) | Bỏ luật cũ "đơn đã paid thì coi như xong": khách chuyển thiếu rồi chuyển lại đúng tiền thì khoản thiếu vẫn còn để hoàn tiền |
| D3 | **Chuyển khoản chưa khớp** đọc `payments` có `issue = 'unmatched'` (chưa xử lý / đã gán / bỏ qua theo `result`); màn hiện mã đơn (CS…) thay cho id đơn | |
| D4 | Khách thấy "đã nhận tiền, chờ xác nhận" khi đơn đã đóng và còn khoản thiếu / dư / trễ chưa xử lý (trước: đơn đóng có `transaction_id`) | |
| D5 | Mã giao dịch ở màn Giao dịch, chi tiết đơn, Soát vé lấy từ `payments` (khoản `matched`, nếu không có thì khoản chưa xử lý mới nhất). Chi tiết đơn hiện danh sách mọi khoản tiền của đơn (đối soát); dòng `legacy` hiện "Không rõ số tiền", không cộng thành 0 | Tên trường API giữ nguyên `transaction_id` |
| D6 | Xác nhận tay chọn khoản: `confirm-booking` nhận `payment_ids`; màn Soát vé hiện các khoản chưa xử lý của đơn để chọn; "Xác nhận vé" ở Đơn cần xử lý và "Gán" ở Chuyển khoản chưa khớp chấp nhận đúng khoản đó. Không chọn khoản nào → dòng `manual` bằng giá đơn. Khoản vừa bị người khác xử lý → không thanh toán đơn (409) | Thiếu `payment_ids` (bản admin cũ đang mở) → chấp nhận mọi khoản chưa xử lý của đơn |
| D7 | Voucher đọc từ `bookings` (đơn paid có `voucher_id` + đơn pending còn hạn): thống kê lượt dùng / doanh thu, "giảm giá voucher" ở dashboard, lịch sử dùng ở chi tiết voucher, giới hạn lượt mỗi khách | Voucher chưa dùng thật: không chuyển dữ liệu `voucher_redemption_logs` |
| D8 | ~~Ghi song song chỗ cũ~~ — **bỏ** (user chốt 30/11/2026). Code thôi ghi `bookings.transaction_id`, `is_used` (đã dùng = có `checked_in_at`), `unmatched_transfers`, audit `sepay_*` (`audit_logs` chỉ còn thao tác admin), `voucher_redemption_logs`. Webhook không ghi được dòng tiền → trả `success:false` để SePay gửi lại | |
| D9 | Migration 0009 (`worker/migrations/0009_cleanup_old_structures.sql`, chuyển từ `scripts/` vào sau khi live chạy code mới; live 01/12/2026): dựng lại `bookings` (bỏ 8 cột cũ + `is_used` + `transaction_id`; `user_id` → SET NULL; `confirmed_by_staff_id` → staffs SET NULL); bỏ `booking_vr_items`, `unmatched_transfers`, `voucher_redemption_logs`; bỏ 12 cột JSON cũ của danh mục | Xóa bảng cha trong SQLite chạy ON DELETE của bảng con dù bật `defer_foreign_keys` (đã thử): migration chép `booking_items`, `booking_item_movies`, `payments`, `email_logs` ra bảng tạm, xóa, dựng lại `bookings`, tạo lại bảng con cùng định nghĩa và chép về. Diễn tập trên bản sao live 01/12: 13 bảng cùng số dòng, tiền theo trạng thái và liên kết trước = sau, 0 lỗi khóa ngoại |
| D10 | Không làm: `movies.branch_id`, `ticket_packages.branch_id` (khóa ngoại, SQLite không xóa được nếu không dựng lại 2 bảng danh mục và 8 bảng con; cột đã không được đọc / ghi); tiền sang INTEGER và gộp `display` (tùy chọn, 0 đơn lệch tiền); `toys` — Giữ nguyên (user chốt 01/12/2026): bảng, code, quyền `toys:*` để dùng sau; module vẫn ẩn. Không sửa, không xóa, không dọn `toys` trong các đợt dọn DB / code cho tới khi user bảo dùng lại. | |
| D11 | Lệnh kiểm tra: `migrate-order-lines.cjs` và `migrate-branch-links.cjs` chỉ còn `check` (phần chuyển / so cột cũ đã bỏ, còn trong lịch sử git); `check-payments.cjs` bỏ phần so `unmatched_transfers`, đếm riêng dòng không rõ số tiền. Cả 3 nhận `--persist-to <thư mục>` để chạy trên bản sao riêng. `db-prepare-dump.cjs` bỏ qua chú thích `--` khi cắt câu lệnh (DDL của `payments` có chú thích chứa `;`) | |

Thứ tự trên preview / live: sao lưu → migration 0008 + `backfill-payments-issue.sql` → deploy backend + admin (code mới không dùng chỗ cũ) → sao lưu mới → chuyển 0009 vào `worker/migrations/` và chạy → 3 lệnh kiểm tra.

## 6. Ghi chú
- Không có lỗi nghiệp vụ nào cần sửa gấp: các vấn đề trên là về cấu trúc, đơn và tiền trên live đang khớp (`check` 210/210).
- **A6**: sau migration 0009, xóa khách chỉ bỏ liên kết, đơn giữ nguyên.
