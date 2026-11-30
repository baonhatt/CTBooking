# Thiết kế database — review lần cuối và mô hình đích (ưu tiên luồng đặt vé)

> Soạn 30/11/2026 từ cấu trúc DB live (chỉ đọc) và code hiện tại (`main` = `0354599`).
> Sơ đồ hiện trạng: `docs/so-do-database-live.html`.
> Mỗi đợt thay đổi đi theo quy trình cũ: bản sao live ở local → preview → live, hỏi trước mỗi bước ghi.
> Đợt 1 (bảng `payments`, `closed_at`, luật đúng tiền) đã viết code: migration `0007_payments_ledger.sql`, `server/lib/payment-ledger.ts`, `scripts/backfill-payments.sql`, `scripts/check-payments.cjs`. Làm và review trên preview trước, chưa đụng live.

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
| B8 | `audit_logs` | Đúng cho thao tác admin; **không nên** làm sổ thanh toán (A1). `entity_id` từng ghi chữ "null" khi không có bản ghi (ví dụ "Khởi tạo vai trò") — đã sửa ở đợt 1 thành NULL thật |
| B9 | `email_logs` | Đúng |
| B10 | `toys` | Module ẩn, bảng trống: bỏ cả bảng lẫn code, hoặc giữ nếu sẽ mở bán |
| B11 | `d1_migrations` | Hệ thống — giữ |

## 4. Mô hình đích cho luồng đặt vé

```
bookings ─┬─< booking_items ─< booking_item_movies
          └─< payments            (mọi khoản tiền vào / xác nhận tay; payments.booking_id có thể trống)
vouchers ──< bookings.voucher_id  (lượt dùng = đếm đơn paid có voucher)
```

### `bookings` — đơn (phần đầu đơn, không chứa nội dung mua)
| Nhóm | Cột |
|---|---|
| Định danh | `id`, `pay_txt_code` (nội dung chuyển khoản, duy nhất), `booking_code` (mã vé, duy nhất, sinh khi paid) |
| Khách lúc đặt | `user_id` (**ON DELETE SET NULL**), `name`, `phone`, `email` |
| Phạm vi | `branch_id`, `booking_type` (tóm tắt từ các dòng: movie / vr / combo_vr, ghi lúc tạo), `ticket_count` (tóm tắt = tổng `quantity`) |
| Tiền (INTEGER) | `subtotal` (= original_total_price), `discount_amount`, `total_price` — luôn đủ cả ba, `total = subtotal − discount` |
| Voucher lúc đặt | `voucher_id` (SET NULL), `voucher_code` |
| Trạng thái + mốc | `payment_status`, `created_at`, `payment_expires_at`, `paid_at`, `closed_at` (lúc thành cancelled / expired / failed), `confirmed_by_staff_id` |
| Vé | `expiry_date`, `checked_in_at` (đã dùng ⇔ có giá trị) |
| Hệ thống | `updated_at`, `payment_method` |

Bỏ: 8 cột cũ, `is_used`, `transaction_id` (chuyển sang `payments`).

### `booking_items` — dòng gói (bản chụp lúc mua)
| Nhóm | Cột |
|---|---|
| Liên kết | `id`, `booking_id` (CASCADE), `position`, `package_id` (SET NULL) |
| Bản chụp chung | `package_type` (movie / vr), `package_code`, `package_name` |
| Tiền (INTEGER) | `unit_price`, `quantity`, `discount_amount`, `line_total` (= giá × SL − giảm) |
| Bản chụp hiển thị | `display` (JSON): mô tả, tính năng, ảnh, thời lượng; gói VR thêm số người chơi, thể loại VR |
| Nguồn | `source` (order / migrated), `created_at` |

Bỏ: `discounted_unit_price` (tính được), `branch_id` (= đơn), 3 cột thừa, 9 cột hiển thị gộp vào `display`.

### `booking_item_movies` — phim của dòng gói phim (bản chụp lúc mua)
Giữ như hiện tại: `item_id`, `position`, `movie_id` (SET NULL), `title`, `cover_image`, `duration_min`, `genres`, `release_date`. Dòng gói VR không có bản ghi ở đây.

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

## 5. Lộ trình (không làm mất dữ liệu)

| Đợt | Việc | Ghi DB live |
|---|---|---|
| **1 — chỉ thêm** | Migration 0007: bảng `payments`, cột `bookings.closed_at`. Code ghi `payments` song song với chỗ cũ (SePay, xác nhận tay, gán / bỏ qua chuyển khoản, đã xử lý, đơn 0đ); `closed_at` khi hủy / hết hạn (đơn đóng trước 0007 để trống, không đoán). Luật đúng tiền + kết quả `overpaid` ("Chuyển dư tiền" ở Đơn cần xử lý). `scripts/backfill-payments.sql` chép lịch sử cũ vào `payments` (chỉ thêm dòng `payments`, không sửa cột nào của đơn; đơn cũ không có dấu vết tiền = dòng `legacy`, số tiền trống). `scripts/check-payments.cjs` kiểm tra. | thêm bảng / cột + file SQL chỉ chèn vào `payments` (duyệt trước khi chạy) |
| **2 — đổi chỗ đọc** | Màn giao dịch, đối soát, chuyển khoản chưa khớp, Đơn cần xử lý, dashboard đọc từ `payments`; thống kê voucher và đếm lượt mỗi khách đọc từ `bookings`. `check-payments` thành kiểm tra hằng tuần. | chỉ deploy code |
| **3 — dọn (cần duyệt riêng)** | Dựng lại `bookings` một lần: bỏ 8 cột cũ + `is_used` + `transaction_id`, `user_id` SET NULL. Bỏ `booking_vr_items`, `unmatched_transfers`, `voucher_redemption_logs`, 14 cột JSON cũ ở danh mục, (tùy chọn) `toys`. **Tùy chọn**, chỉ làm nếu tiện khi đã phải dựng lại bảng vì lý do khác: tiền sang INTEGER (hiện 0 đơn lệch), gộp 9 cột hiển thị của `booking_items` vào `display`. | rebuild bảng — sao lưu + Time Travel + thử local / preview trước |

Đường lui: đợt 1–2 không xóa gì (code cũ vẫn chạy được). Đợt 3 chỉ làm khi đã chạy ổn định ít nhất vài tuần sau đợt 2 và hết nhu cầu quay về code trước tháng 12/2026.

## 6. Ghi chú
- Không có lỗi nghiệp vụ nào cần sửa gấp: các vấn đề trên là về cấu trúc, đơn và tiền trên live đang khớp (`check` 210/210).
- **A6**: chưa có nút xóa khách → không có rủi ro trước mắt; đừng thêm chức năng xóa khách trước đợt 3.
