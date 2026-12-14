# Luồng đặt vé – thanh toán – voucher – đăng ký (cập nhật 26/11/2026, thêm đợt C, viết lại phần ghi sổ tiền 03/12/2026, cập nhật theo code 08/12/2026 và 14/12/2026)

Tài liệu mô tả cách web **thực sự chạy**. Bản 26/11: **ràng buộc cứng 10 phút** (bỏ tự nhận tiền muộn trong 24 giờ và bỏ việc lấy lại lượt voucher) và **đăng ký mới** (mục 9). Bản 03/12: **đợt sửa lỗi C** (live 02/12/2026 ~15:36, code `f7f8754`) — mã đặt vé và email vé (mục 5c), kiểm SePay khi xác nhận tay (mục 7), bảo trì khi khách đang ở trang QR (mục 6b), OTP đăng ký / đăng nhập tách thư (mục 9). Mục 2, 4, 5, 5b, 7, 8 viết lại 03/12/2026 theo cách ghi **hiện tại** (code `main` = `ccb0d2bd`): mọi khoản tiền vào sổ `payments`; không còn audit `sepay_*`, bảng `unmatched_transfers`, cột `transaction_id`, `voucher_redemption_logs` (bỏ ở migration 0009, 01/12/2026). Bản 08/12/2026 (code `main` = `09adaa79`, không có migration đổi bảng): trang admin "Việc cần xử lý" (tên cũ "Đơn cần xử lý") có cột lệch tiền, gợi ý đơn khi gán chuyển khoản và tiền hoàn điền sẵn (mục 5b); trang kết quả và "Đơn hàng của tôi" của khách (mục 6); chi tiết đơn có "Lịch sử đơn", bảng điều khiển có "Vé sắp hết hạn" (mục 7). Bản 14/12/2026 (live, code `main` = `4336a9d1`, không migration): báo lỗi mã giảm giá ngay dưới ô (mục 3), trả tiền tiếp từ "Đơn hàng của tôi" (mục 6), nhãn "Khách vãng lai" ở admin (mục 7, 9d). Thiết kế bảng: `docs/thiet-ke-database-dat-ve.md` mục 0 và 4.

## 1. Trạng thái đơn (`bookings.payment_status`)

| Trạng thái | Nghĩa | Ai đặt |
|---|---|---|
| `pending` | Đã đặt, đang chờ chuyển khoản (tối đa 10 phút) | Lúc tạo đơn |
| `paid` | Đã thanh toán, có mã vé, đã gửi mail vé | Webhook SePay / nhân viên xác nhận |
| `cancelled` | Khách bấm **Hủy** khi còn trong 10 phút | Khách (trang QR, trang Tài khoản) |
| `expired` | Hết 10 phút mà chưa trả | Cron 2 phút / lúc có người kiểm tra đơn / webhook (tiền về sau hạn) |
| `failed` | Lỗi khi tạo đơn, hoặc nhân viên hủy trong admin | Hệ thống / nhân viên |

Admin hiện cả `failed` và `cancelled` là "Đã hủy", còn `expired` là "Đã hết hạn". Phía khách: trang kết quả ghi "Thanh toán thất bại" cho cả ba; trang Tài khoản (thẻ đơn, `OrderCard.tsx`) ghi `failed`/`cancelled` là "Đơn đã hủy", `expired` (hoặc đơn chờ vừa hết giờ trên màn hình) là "Hết hạn thanh toán".

## 2. Các cột liên quan

| Cột | Ý nghĩa |
|---|---|
| `bookings.payment_expires_at` | Hạn thanh toán = lúc tạo + 10 phút; về trống khi đơn thành `paid` |
| `bookings.paid_at` | Thời điểm thanh toán (giờ máy chủ lúc xử lý, cả khi nhân viên xác nhận tay) |
| `bookings.closed_at` | Lúc đơn thành `cancelled` / `expired` / `failed` (đơn đóng trước migration 0007 để trống) |
| `bookings.booking_code` | Mã vé, chỉ có khi `paid` (quy tắc ở mục 5c) |
| `bookings.confirmed_by_staff_id` | Nhân viên xác nhận / hủy tay; trống khi SePay tự trả |
| `bookings.voucher_id`, `voucher_code_snapshot`, `voucher_discount_amount` | Voucher đã dùng, mã lúc đặt và số tiền giảm |
| `vouchers.used_count` | Số lượt đang bị giữ hoặc đã dùng (gồm cả đơn `pending`) |
| `payments` (sổ tiền, migration 0007) | Một dòng cho mỗi lần chuyển SePay báo, mỗi lần xác nhận tay không kèm khoản chuyển nào, mỗi đơn 0đ. Cột chính: `booking_id` (trống khi chưa khớp đơn), `source` (`sepay` / `manual` / `free` / `legacy`), `sepay_id` (UNIQUE: SePay gửi lại không ghi hai lần), `bank_ref` (mã giao dịch ngân hàng), `amount`, `content` (nội dung CK gốc), `transfer_at` (giờ ngân hàng ghi nhận), `gateway` / `account_number` / `sub_account` (tài khoản nhận) |
| `payments.result`, `payments.issue` | `result` = khoản tiền đang ở đâu: `matched` (đã trả đơn / nhân viên chấp nhận), `insufficient`, `overpaid`, `late`, `duplicate`, `unmatched`, `ignored` (bỏ qua). `issue` = vì sao cần nhân viên, ghi một lần và **không đổi** (cùng các giá trị trên + `wrong_account`); trống với khoản tự trả đơn đúng tài khoản, `manual`, `free`, `legacy` |
| `payments.note`, `staff_id`, `staff_name`, `resolved_at` | Lý do trễ / cảnh báo tài khoản, ghi chú và người xử lý; `resolved_at` có giá trị = đã xử lý |
| `payments.refund_amount`, `refunded_at`, `refund_bank_ref` | Tiền nhân viên đã hoàn tay cho khoản đó (khi ghi) |

Đã bỏ ở migration 0009 (01/12/2026): `bookings.transaction_id` (mã giao dịch nay đọc từ `payments.bank_ref`; API vẫn trả tên trường `transaction_id`), `voucher_redemption_logs` (lượt dùng mỗi khách đếm từ đơn `paid` có `voucher_id`), bảng `unmatched_transfers`. Webhook SePay không ghi `audit_logs`.

## 3. Luồng đặt vé

```
Khách chọn gói → trang Đặt vé
  │
  ├─ [Áp dụng voucher]  → CHỈ KIỂM TRA (còn hạn, đúng chi nhánh/gói, còn tổng lượt, còn lượt của khách)
  │                        Không trừ lượt. Bỏ đi lúc này thì không ảnh hưởng gì.
  │
  └─ [Xác nhận & thanh toán]
        → server kiểm tra lại voucher (như trên)
        → TRỪ 1 LƯỢT voucher (used_count + 1, câu UPDATE có điều kiện: hết lượt thì báo lỗi, không tạo đơn)
        → tạo đơn: pending, payment_expires_at = bây giờ + 10 phút, mã chuyển khoản CS…
        → sang trang QR (đếm ngược 10 phút)
```

**Trên trang xác nhận đơn** (14/12/2026): mã bị từ chối hoặc để trống thì báo ngay dưới ô mã giảm giá (viền cam, "Mã không hợp lệ: <lý do từ server>"), không còn báo bằng thông báo nổi ở góc màn hình; gõ lại thì báo lỗi tự mất. Áp mã thành công vẫn có thông báo nổi "Áp mã thành công".

**Lượt voucher mỗi khách** = số lần đã dùng ở đơn đã thanh toán **+ số đơn `pending` còn hạn** có cùng voucher (theo tài khoản, hoặc theo email nếu là khách vãng lai). Nhờ vậy khách không mở được nhiều đơn chờ cùng lúc để lách giới hạn.

## 4. Trong 10 phút chờ thanh toán

| Việc xảy ra | Kết quả |
|---|---|
| Khách chuyển khoản **đúng** số tiền | SePay gọi webhook → `paid`, cấp mã vé, gửi mail vé; một dòng `payments` `matched` ghi **cùng batch** với lệnh đổi đơn (mục 5) |
| Khách chuyển **thiếu** / **dư** | Đơn giữ nguyên (vẫn chờ, vẫn hết hạn sau 10 phút như thường); một dòng `payments` `insufficient` / `overpaid`, chờ nhân viên ở "Việc cần xử lý". Các lần chuyển **không cộng dồn** |
| Khách bấm **Hủy** | `cancelled` + `closed_at`, trả lại 1 lượt voucher |
| Hết giờ đếm ngược trên trang QR (15 giây trước hạn thật) | Trang **không hủy đơn** (`cancelled` chỉ dành cho khách tự bấm Hủy). Trang hỏi trạng thái lần cuối: đã trả thì sang trang kết quả, chưa thì hiện popup hết hạn. Đơn được server đóng thành `expired` đúng hạn (mục dưới) |
| Khách đóng trang, không trả | Đơn hết hạn bằng một trong hai cách: **(1)** có ai kiểm tra trạng thái đơn (trang QR / checkout) thì chuyển `expired` **ngay**; **(2)** nếu không, cron mỗi 2 phút chuyển `expired`. Cả hai đều ghi `closed_at` và trả lượt voucher |

Mọi việc chuyển trạng thái đều dùng câu UPDATE có điều kiện (chỉ khi đơn còn `pending`), nên cron, webhook và thao tác của khách không ghi đè lên nhau, và lượt voucher không bị trả hai lần. Riêng webhook chuyển `paid` còn thêm điều kiện **`payment_expires_at` chưa qua** (`only_open_pending` trong `update.ts`): tiền về đúng lúc đơn vừa hết hạn hoặc vừa bị hủy thì thua: khoản tiền ghi `late` và đi sang nhân viên.

## 5. Tiền về: chỉ tự xác nhận khi NGÂN HÀNG ghi nhận chuyển khoản trong 10 phút

Quy tắc: "trong hạn" tính theo **giờ ngân hàng ghi nhận giao dịch** (`transactionDate` của SePay, giờ Việt Nam), không theo lúc SePay báo về. Thiếu hoặc sai giờ ngân hàng thì dùng giờ nhận webhook. Mọi trường hợp ngoài quy tắc, dù chuyển đủ tiền, đều để nhân viên kiểm tra và xác nhận tay.

```
SePay báo một lần chuyển (POST /api/webhooks/sepay, header Apikey)
 ├─ Tiền RA (transferType = out) → bỏ qua, không ghi
 ├─ sepay_id đã có trong payments (SePay gửi lại) → bỏ qua, không ghi lần hai
 ├─ Không có nội dung / không có mã CS… đủ 12 số / không có đơn mang mã đó / nêu hai đơn khác nhau
 │    → payments: booking_id trống, result = issue = unmatched → tab "Chuyển khoản chưa khớp"
 └─ Khớp một đơn
     ├─ Đơn đã paid → payments duplicate → nhân viên hoàn tiền nếu cần
     ├─ Số tiền khác giá đơn (làm tròn đồng) → đơn giữ nguyên;
     │    payments insufficient (ít hơn, hoặc không đọc được số tiền) / overpaid (nhiều hơn)
     └─ Đúng số tiền
         ├─ Đơn cancelled (khách bấm Hủy) / failed → KHÔNG paid; payments late, note "đơn đã bị hủy"
         ├─ Đơn expired + giờ ngân hàng SAU hạn → payments late, note "đơn đã hết hạn thanh toán"
         ├─ Đơn pending + giờ ngân hàng SAU hạn (payment_expires_at)
         │    → chuyển expired (closed_at, trả lượt voucher 1 lần, không gửi mail);
         │      payments late, note "ngân hàng ghi nhận chuyển khoản sau 10 phút thanh toán"
         ├─ Đơn expired (hệ thống đóng lúc hết hạn) + giờ ngân hàng TRONG hạn
         │    ├─ không dùng voucher → paid như nhánh dưới (ngân hàng báo chậm, khách không sai)
         │    └─ có voucher → payments late, note "đơn đã hết hạn và có dùng voucher" (lượt đã trả khi đơn đóng)
         └─ Đơn pending + giờ ngân hàng trong hạn → paid
              (một batch: UPDATE đơn có điều kiện — còn pending / expired-hệ-thống + payment_expires_at >= giờ ngân hàng —
               và INSERT payments matched, chỉ có hiệu lực khi UPDATE đó thắng)
              ├─ Thành công → paid_at, booking_code, expiry_date, payment_expires_at = trống; gửi mail vé
              │    Tiền vào tài khoản KHÁC tài khoản chi nhánh: vẫn paid, dòng tiền có note cảnh báo + issue wrong_account
              ├─ Thua cuộc đua (khách vừa bấm Hủy / đơn vừa hết hạn đúng lúc) → payments late
              ├─ Một lần chuyển khác vừa trả đơn trước → payments duplicate
              └─ Batch lỗi (không ghi được) → trả success:false để SePay gửi lại
```

- Không ghi được dòng `payments` nào ở trên → webhook trả `success: false`, SePay gửi lại (sổ tiền là nơi duy nhất giữ lần chuyển).
- Khoản `late` / `insufficient` / `overpaid` / `duplicate` / `wrong_account` chưa xử lý (`resolved_at` trống) → tab **Đơn chưa xác nhận** của trang "Việc cần xử lý". Đơn đã đóng mà còn khoản trễ / thiếu / dư chưa xử lý → khách thấy nhãn vàng "Đã nhận tiền – chờ xác nhận" (`server/routes/user/booking/access.ts`, chỉ báo có / không, không lộ số tiền).
- Nhân viên **Xác nhận vé** → `paid` như xác nhận tay: chấp nhận đúng khoản đó (`result` → `matched`, có `staff_*`, `resolved_at`), cấp mã vé, mail vé, cố lấy lại lượt voucher (hết lượt vẫn xác nhận và báo); ghi chú bắt buộc; khoản chuyển dư thì ghi luôn phần đã hoàn (từ 07/12/2026: tích ô hoàn tiền thì tự điền phần dư, sửa được). Hoặc **Đã xử lý + ghi chú** (kèm tiền hoàn nếu có): khoản giữ `result`, có `resolved_at`.
- Webhook không bao giờ tự lấy lại lượt voucher (đơn có voucher đã đóng luôn đi sang nhân viên), nên không còn chuyện voucher 5 lượt bị dùng quá.
- Webhook phải có header `Apikey` đúng; client không thể tự đánh dấu đơn đã thanh toán.

## 5b. Trang "Việc cần xử lý" (admin)

Menu "Kinh doanh & vé" › "Việc cần xử lý" (trước 07/12/2026 tên "Đơn cần xử lý"). Một trang (`/action-items`, mở thẳng một tab bằng `?tab=`; đường dẫn cũ `/unmatched-transfers` vẫn mở trang này), một cảnh báo đỏ trên sidebar ("N việc cần xử lý", tự cập nhật mỗi 60 giây và ngay sau mỗi lần xử lý). Ba tab, đọc từ sổ tiền `payments` và `email_logs` (không có bảng riêng):

| Tab | Gồm | Nút |
|---|---|---|
| Chuyển khoản chưa khớp | Dòng `payments` có `issue = unmatched` (xem bên dưới) | Gán vào đơn · Bỏ qua |
| Đơn chưa xác nhận | Dòng `payments` của đơn có `issue` = `late` ("Tiền về sau hạn"), `insufficient` ("Chuyển thiếu tiền"), `overpaid` ("Chuyển dư tiền"), `duplicate` ("Chuyển trùng"), `wrong_account` ("Sai tài khoản chi nhánh"). Mỗi mục là **một khoản tiền**; cột tiền so với giá đơn: "Thiếu …" (đỏ) / "Dư …" (cam) / "Đủ tiền" (xanh); lý do ghi ngắn, chi tiết trong hộp xử lý | Xác nhận vé (đơn chưa `paid`) · Đã xử lý + ghi chú (+ tiền hoàn) |
| Email gửi lỗi | `email_logs` có `status = failed` | Gửi lại email vé (chỉ email vé) · Đã xử lý + ghi chú |

- Khoản tiền chưa xử lý = `payments.resolved_at` trống; mục chưa xử lý hiện dù cũ bao lâu, mục đã xử lý hiện thêm 60 ngày. Đơn đã `paid` bằng đường khác **không** tự đóng khoản thiếu / trễ / dư của nó (khoản đó vẫn cần quyết định, ví dụ hoàn tiền).
- "Đã xử lý" một khoản tiền: nối ghi chú vào `payments.note`, ghi người xử lý, `resolved_at`, tiền hoàn (nếu có; khoản `wrong_account` đã trả đơn nên không ghi tiền hoàn), và một dòng audit `action_item_resolved`.
- Email: "Đã xử lý" là một dòng audit `action_item_resolved`; tự tính là đã xử lý khi một email cùng loại sau đó gửi được (cùng đơn với email vé, cùng người nhận với loại khác). Chỉ email vé gửi lại được.
- Tiền hoàn điền sẵn (07/12/2026): tích ô hoàn tiền thì ô số tiền tự điền phần dư của khoản chuyển dư, các khoản khác điền cả số tiền nhận; nhân viên sửa được.
- Code: `server/routes/admin/action-items.ts`, `server/routes/admin/unmatched-transfers.ts`, `client/components/admin/content/ActionItemsContent.tsx`.

### Tiền về không khớp đơn nào

Khi SePay báo tiền **vào** mà nội dung chuyển khoản trống, không có mã `CS…` đủ 12 số, có mã nhưng không đơn nào mang mã đó, hoặc nêu hai đơn khác nhau, webhook ghi một dòng `payments`: `booking_id` trống, `result` = `issue` = `unmatched`, kèm số tiền, nội dung gốc, mã giao dịch ngân hàng, giờ ngân hàng và tài khoản nhận (SePay gửi lại cùng giao dịch thì không ghi trùng, nhờ `sepay_id` UNIQUE).

Lưu ý: SePay báo **mọi** khoản tiền vào tài khoản, nên danh sách có thể có cả tiền không phải tiền vé.

**Ai thấy:** Super Admin thấy mọi khoản; nhân viên chi nhánh chỉ thấy tiền vào tài khoản ngân hàng của chi nhánh mình (`branch_payment_accounts`, so số tài khoản chính hoặc tài khoản ảo); tiền vào tài khoản không thuộc chi nhánh nào, hoặc SePay không báo số tài khoản, chỉ Super Admin xử lý. Quyền: xem cần `transactions.view`; Gán / Bỏ qua cần `ticket_check.validate`. Tab có 3 trạng thái: Chưa xử lý (`result = unmatched`) / Đã gán vào đơn (`matched`) / Đã bỏ qua (`ignored`).

**Xử lý**
| Nút | Điều kiện | Kết quả |
|---|---|---|
| Gán vào đơn | Nhân viên chọn đơn trong mục "Đơn có thể khớp" (hoặc "Không thấy? Tìm đơn khác") và ghi chú (bắt buộc). Nút "Gán vào <mã>" chỉ bấm được khi đã tra ra đơn và đơn chưa thanh toán. Khoản còn chưa xử lý; đơn chưa thanh toán, thuộc chi nhánh của nhân viên. Số tiền **không** cần đúng giá: thiếu / dư thì nhân viên quyết; chuyển dư thì tích hoàn tiền sẽ tự điền phần dư | Như "Xác nhận vé" chấp nhận đúng khoản này: đơn `paid` (cấp mã vé, mail vé, cố lấy lại lượt voucher), dòng tiền thành của đơn, `matched`, có người xử lý. Tiền vào tài khoản khác tài khoản chi nhánh của đơn → vẫn gán, kèm cảnh báo. Khoản vừa bị người khác xử lý → 409, không thanh toán đơn. Audit `unmatched_transfer_matched` |
| Bỏ qua | Bắt buộc ghi chú; tiền hoàn (nếu có) không quá số tiền nhận | Dòng thành `result = ignored`, lưu ghi chú, tiền hoàn, người xử lý và thời điểm. Tích hoàn tiền thì tự điền cả số tiền nhận. Audit `unmatched_transfer_ignored` |

**Gợi ý đơn khi gán** (07/12/2026, `GET /api/admin/unmatched-transfers/:id/suggestions`, quyền như nút Gán; `suggestOrdersForTransferImpl` trong `unmatched-transfers.ts`): server xét các đơn **chưa thanh toán** (`pending` / `expired` / `failed`) tạo từ 3 ngày trước đến 60 phút sau giờ ngân hàng (khi nhân viên tìm: 30 ngày trước), trong các chi nhánh nhân viên được xem; chấm điểm rồi trả tối đa 5 đơn. Mỗi đơn kèm nhãn lý do: "Đúng mã đơn", "Mã gần giống (…)" (lệch tối đa 2 chữ số), "Nội dung có SĐT khách", "Cùng số tiền" hoặc "Lệch tiền: thiếu / dư …", "Cùng chi nhánh" / "Khác chi nhánh", "Đặt N phút trước khi chuyển" (trong 120 phút), "Đặt sau lúc chuyển". Đơn chỉ gần giờ, đúng chi nhánh mà không trùng mã / SĐT thì chỉ được gợi ý khi số tiền lệch không quá một nửa giá đơn. Không có gợi ý thì hộp vẫn cho tìm.

## 5c. Mã đặt vé và email vé (đợt C, 02/12/2026)

- **Mã đặt vé mới** 8 ký tự A–Z, 2–9, **không có 0 / O / 1 / I** (`BOOKING_CODE_CHARS`, `server/lib/booking-utils.ts`). Mã cũ có các ký tự đó vẫn tra / soát vé bình thường (so khớp nguyên văn).
- **Tạo mã trước khi gửi email:** đơn `paid` nào cũng có mã từ lúc chuyển `paid` (`update.ts`). Ngay trước khi dựng email vé — lần đầu và khi nhân viên bấm gửi lại — nếu đơn `paid` vẫn thiếu mã thì tạo mã, ghi vào `bookings.booking_code` **chỉ khi cột còn trống** (mã do request khác ghi trước thì dùng mã đó), ghi log cảnh báo, rồi gửi với mã thật (`ensureBookingCode`, `server/routes/user/booking/confirmation-email.ts`). Không còn email dùng nội dung CK `CS…` hay id thay mã. Không lưu được mã → thư không gửi, `email_logs` = `failed`.
- **Email vé mới:**
  - Tiêu đề "Đặt vé thành công – Cinesphere <tên chi nhánh>" (bỏ chữ "Cinesphere" ở đầu tên chi nhánh), **không có mã**; lần đầu và gửi lại cùng tiêu đề. Dòng xem trước "Dùng được đến dd/mm/yyyy HH:mm · Mở thư để xem mã đặt vé". Mã chỉ nằm trong hộp mã ở thân thư (mã là vé, tiêu đề hiện trên màn hình khóa).
  - Thân thư: hộp mã + "Đưa mã đặt vé cho nhân viên tại quầy để nhận vé và vào xem." + "Dùng được đến …" (giờ VN) + một dòng xám "Vé đã thanh toán không hủy được và không hoàn tiền."; chi nhánh (địa chỉ, giờ mở cửa lấy từ lịch chiếu, hotline theo thứ tự như web: hotline trong cài đặt chi nhánh → SĐT chi nhánh → 036 643 1179); mỗi gói một dòng kèm phim; tạm tính / mã giảm giá / tổng cộng "300.000 ₫"; "Đặt lúc … · Thanh toán qua VietQR".
  - Nút "Xem vé của tôi" chỉ khi đơn thuộc tài khoản (`bookings.user_id`); đơn khách vãng lai có câu mời tạo tài khoản bằng email đó (link `/?register=1`, đơn cũ cùng email được gắn vào tài khoản khi đăng ký).
  - Chân thư: hotline + email hỗ trợ, lý do nhận thư, tên + địa chỉ công ty (cài đặt chi nhánh, như chân trang web).
- File: `server/lib/email-layout.ts`, `server/lib/email-templates.ts`, `server/routes/user/booking/confirmation-email.ts`; mẫu xem trước ở admin "Mẫu email" (`server/routes/admin/email-preview.ts`).

## 6. Khách thấy gì

| Nơi | `pending` | `paid` | `cancelled` / `failed` | `expired` | Tiền về muộn chờ nhân viên |
|---|---|---|---|---|---|
| Trang QR | QR + đếm ngược | Chuyển sang trang kết quả | Popup "Đơn hàng không còn hiệu lực" | Popup "Hết thời gian thanh toán" | — |
| Trang kết quả (checkout) | "Đang xử lý" | Mã vé + "Dùng được tới …"; nút "Xem vé của tôi" (đơn của tài khoản) hoặc mời "Tạo tài khoản" (khách vãng lai) | "Thanh toán thất bại" | "Thanh toán thất bại" | Vàng: "Đã nhận tiền – chờ xác nhận" |
| Tài khoản → "Đơn hàng của tôi" | "Chờ thanh toán · còn mm:ss" (hết giờ trên màn hình: "Hết hạn thanh toán") | "Còn hiệu lực (còn …)" / "Đã dùng" / "Vé đã hết hạn" | Không hiện | Không hiện | Vàng: "Đã nhận tiền – chờ xác nhận" |

- Trang kết quả (08/12/2026, `d0c028c3`): API trạng thái đơn (`/api/bookings/:id`, `bookingStatusPayload` trong `server/routes/user/booking/access.ts`) trả thêm `has_account` (đơn có gắn tài khoản, cùng quy tắc với nút trong email vé) và `expiry_date` (chỉ khi đơn `paid`). Trang dùng `has_account` để chọn "Xem vé của tôi" hay "Tạo tài khoản"; khi API chưa trả lời thì tạm theo việc trình duyệt đang đăng nhập. "Dùng được tới …" lấy `expiry_date` (đã lưu ở trình duyệt hoặc từ API).
- "Đơn hàng của tôi" (trang Tài khoản không còn thanh tab: hai phần theo địa chỉ `#history` / `#profile`; từ 07/12/2026, `9f11d80d`): lọc Tất cả / Còn hiệu lực / Đang chờ / Đã dùng / Vé hết hạn / Đã hủy, 10 đơn một trang. Danh sách gồm đơn `paid`, đơn `pending` trong 10 phút, và đơn đã đóng còn khoản tiền chờ nhân viên. API đơn của khách trả thêm `checked_in_at`: hộp chi tiết vé ghi "Đã dùng lúc …" (vé đã soát) hoặc "Dùng được tới …" (vé chưa dùng). Từ `09adaa79` (08/12/2026) đơn đã đóng mà có tiền về muộn luôn hiện "Đã nhận tiền – chờ xác nhận" trước nhãn hết hạn / hủy. Từ 14/12/2026: bấm thanh toán tiếp một đơn đang chờ ở đây thì trang QR nhận đủ số đơn, họ tên, email, số điện thoại của tài khoản, nên sau khi trả tiền trang kết quả hiện mã đặt vé và người nhận (trước đây đứng ở "Đang lấy mã đặt vé..." và "---"). Hộp chi tiết vé ghi số lượng "× n" ở từng dòng gói; dòng "Số lượng" chung chỉ hiện khi đơn có từ 2 gói.
- **Phim của các gói phim trong đơn** (14/12/2026): trang QR, trang kết quả và hộp chi tiết vé đọc phim đã lưu theo từng dòng gói (`booking_item_movies`). Khi đơn có từ 2 gói phim và mọi gói có cùng các phim (không kể thứ tự), danh sách phim hiện một lần dưới các gói ("Phim trong các gói · N phim"); gói khác phim (hoặc có gói không còn lưu phim, đơn cũ) thì mỗi gói giữ danh sách riêng ("Phim trong từng gói" ở hộp chi tiết vé). Hàm so: `sharedMoviesOfItems` trong `next-client/src/lib/order-items.ts`. Trang xác nhận đơn (`/booking`) vẫn gộp phim của các gói đã chọn, bỏ trùng.

Popup hết hạn ghi rõ: đơn đã hết hạn, hệ thống **không tự xác nhận** nữa; nếu khách đã lỡ chuyển tiền thì nhân viên sẽ đối chiếu và xác nhận vé hoặc hoàn tiền; cần gấp thì gọi hotline.

## 6b. Bảo trì khi khách đang ở trang QR (đợt C, 02/12/2026)

- Bật bảo trì web khách = biến Worker `MAINTENANCE_SITE = 1` (dashboard Cloudflare; `keep_vars = true` nên deploy không tắt). Mọi API web khách trả **503** `{ status: 'maintenance' }`; web khách chuyển sang trang "Cinesphere đang bảo trì" (middleware trước khi gửi trang, và `MaintenanceGate` khi trang đang mở nhận 503) — `worker/src/maintenance.ts`, `next-client/src/middleware.ts`, `next-client/src/components/MaintenanceGate.tsx`.
- Mã trả về của trang (D2, live 03/12/2026, `4e780c6e`): Cloudflare Pages biến rewrite của middleware thành **200**, nên khi tải trang đầy đủ middleware tự lấy HTML của trang `/maintenance` và gửi với **503 thật** (`Retry-After: 60`, `Cache-Control: no-store`, `X-Robots-Tag: noindex`) — máy tìm kiếm hiểu là "quay lại sau", không gỡ trang. Điều hướng trong app (request RSC) và khi lấy HTML lỗi thì vẫn rewrite sang `/maintenance` (đo trên preview 03/12: request có header `RSC: 1` nhận 503; ca lấy HTML lỗi chưa đo được). Thanh địa chỉ giữ nguyên địa chỉ khách mở, nên trang QR vẫn có câu riêng ở dưới.
- Khách đang ở **trang QR** thấy thêm câu: "Nếu bạn đã chuyển khoản, tiền vẫn được ghi nhận; vé sẽ được gửi qua email khi hệ thống hoạt động lại." (`MaintenanceScreen.tsx`). Trang tự hỏi lại mỗi phút (hoặc bấm "Thử lại") và tải lại đúng trang QR khi hết bảo trì.
- Trong lúc bảo trì **vẫn chạy**: webhook SePay `/api/webhooks/*` (tiền vào vẫn được ghi, đơn đúng tiền trong 10 phút vẫn tự `paid` và gửi email vé) và cron hết hạn 2 phút. Hệ quả: đơn có thể hết hạn trong lúc khách không vào được trang; khách chuyển muộn thì khoản tiền thành `late`, sang nhân viên như mục 5.
- Admin có biến riêng `MAINTENANCE_ADMIN` (đóng `/api/admin/*`, kể cả đăng nhập).

## 7. Nhân viên (admin)

- Trang "Đơn hàng" (menu "Kinh doanh & vé", tên cũ "Giao dịch" / "Hóa đơn & đơn hàng"): lọc theo trạng thái; `failed`/`cancelled` hiện "Đã hủy", `expired` hiện "Đã hết hạn".
- **Khách vãng lai** (14/12/2026): đơn không có tài khoản đăng nhập (không có `user_id`, hoặc người dùng không có dòng `accounts`) có nhãn vàng "Khách vãng lai" ở danh sách Đơn hàng, chi tiết đơn và Soát vé. API danh sách đơn trả `has_account` (`server/routes/admin/payments.ts`); cột khách hiện họ tên khách đã nhập lúc đặt (`bookings.name`), file Excel ghi "<tên> (khách vãng lai)". Chi tiết đơn vãng lai không có nút "Xem khách hàng" (không có tài khoản để mở).
- Trường hợp cần xử lý tay: trang "Việc cần xử lý" (mục 5b), đọc từ `payments`. Đơn đóng mà có khoản `payments` chưa xử lý (trễ / thiếu / dư) là đơn đã nhận tiền. Hộp chi tiết đơn (bấm một đơn ở trang "Đơn hàng") liệt kê mọi khoản tiền của đơn (dòng `legacy` hiện "Không rõ số tiền").
- **Lịch sử đơn** (08/12/2026, `d0c028c3`): hộp chi tiết đơn có thêm khung "Lịch sử đơn", server dựng theo thứ tự thời gian (`buildOrderHistory`, `server/routes/admin/payments.ts`) từ đơn (Tạo đơn, Đã hủy đơn / Hết hạn thanh toán), sổ `payments` (Đã thanh toán … / Khoản tiền cần xử lý, kèm loại: Chuyển thiếu, Chuyển dư, Tiền về sau hạn, Chuyển trùng…), `email_logs` (Gửi email vé / Gửi lại email vé, đã gửi / gửi lỗi) và `audit_logs` của đơn (Xác nhận thanh toán, Hủy thanh toán, Soát vé, Xử lý khoản tiền, Gán chuyển khoản vào đơn…); bước tiếp theo đang chờ hiện chấm rỗng. Không hiện mã nội bộ.
- **Bảng điều khiển** (08/12/2026, `cfe1a6bc`; `GET /api/admin/dashboard/today` cần `dashboard.view`, số tiền chỉ trả khi có `dashboard.view_revenue`; `GET /api/admin/dashboard/revenue-series` cần `dashboard.view_revenue`; `server/routes/admin/dashboard-daily.ts`): thẻ "Đơn hôm nay" (đơn `paid` hôm nay theo giờ thanh toán + đơn `pending` tạo hôm nay), "Việc cần xử lý" (mở mục 5b), "Vé sắp hết hạn (3 ngày)" = đơn `paid`, chưa soát (`checked_in_at` trống), `expiry_date` trong 3 ngày tới. Doanh thu chỉ tính đơn `paid`.
- Xác nhận tay (chuyển sang `paid`, `server/routes/admin/confirm-booking.ts`): ghi chú bắt buộc (3–300 ký tự); nhân viên chọn các khoản tiền chưa xử lý của đơn để chấp nhận (`payment_ids`), không chọn khoản nào thì chính lần xác nhận là một dòng `payments` `source = manual` bằng giá đơn. Gửi mail vé, cố lấy lại lượt voucher; hết lượt thì vẫn xác nhận và báo cho nhân viên. Khoản đã chọn vừa bị người khác xử lý → 409, đơn không đổi.
- Chưa có trạng thái "Đã hoàn tiền" riêng: hoàn tiền ghi bằng "Đã xử lý + ghi chú".
- **Kiểm SePay trước khi xác nhận tay** (màn Soát vé, nút "Kiểm tra SePay" → `GET /api/admin/sepay/check`, quyền `ticket_check.validate`; `server/routes/admin/sepay.ts`, đợt C): server đọc giờ tạo đơn mang mã đó rồi hỏi danh sách giao dịch SePay theo **khoảng ngày** — từ 1 giờ trước đến 1 ngày sau lúc tạo đơn, tối đa 5000 giao dịch, mọi tài khoản nhận, không lọc số tiền (bỏ tham số `keyword`: SePay không lọc theo chữ, trước đây chỉ trả 5000 giao dịch mới nhất của cả tài khoản). Đạt khi có giao dịch nội dung chứa mã và tiền vào ≥ giá đơn; thiếu tiền thì báo "đã nhận X, cần Y". Chỉ để tham khảo, không đổi đơn.
  - Lỗi: 401 / 403 → "SePay từ chối kiểm tra (khóa kết nối sai hoặc hết hạn), báo bộ phận kỹ thuật."; 4xx khác → "SePay chưa kiểm tra được khoản chuyển này, vui lòng thử lại sau."; mạng / 5xx / quá 10 giây → "Không kết nối được SePay."
  - **429 Too Many Requests**: SePay giới hạn khoảng 2 lần / giây / IP; trên preview đã gặp 429 khi gọi từ Worker. Từ đợt D1 (live 03/12/2026, `2f1d6e72`): gặp 429 thì chờ 1 giây hỏi lại một lần (vẫn trong hạn 10 giây); vẫn 429 → "SePay đang bận, vui lòng thử lại sau ít giây."

## 8. File chính

| Việc | File |
|---|---|
| Tạo đơn, trừ lượt voucher | `server/routes/user/booking/create.ts`, `server/routes/user/vr-bookings.ts` |
| Kiểm tra voucher (gồm lượt mỗi khách) | `server/routes/user/vouchers.ts` |
| Đổi trạng thái thanh toán | `server/routes/user/booking/update.ts` |
| Cron hết hạn + hết hạn ngay khi kiểm tra | `server/routes/scheduled/booking-expiry.ts` (cron `*/2 * * * *` trong `worker/wrangler.toml`, index migration 0004) |
| API trạng thái / hủy đơn | `worker/src/routes/publicRouter.ts` (`/api/bookings/:id`, `/api/cancel-booking`) |
| Webhook SePay | `server/routes/webhook/sepay.ts` |
| Sổ tiền `payments` (ghi mọi khoản) | `server/lib/payment-ledger.ts`, migration `worker/migrations/0007_payments_ledger.sql` (bảng), 0008 (`issue`), 0011 (tiền hoàn), 0012 (`wrong_account`) |
| Việc cần xử lý / Chuyển khoản chưa khớp (gồm gợi ý đơn) | `server/routes/admin/action-items.ts`, `server/routes/admin/unmatched-transfers.ts`, `server/routes/admin/confirm-booking.ts`, `client/components/admin/content/ActionItemsContent.tsx`, `client/components/admin/content/UnmatchedTransfersContent.tsx` |
| Nhận biết tiền về muộn | `server/routes/user/booking/access.ts` (`isPaymentReceivedLate`) |
| Trang QR / kết quả / tài khoản | `next-client/src/app/qr-payment`, `checkout`, `account`; thẻ đơn và hộp chi tiết vé `next-client/src/components/user/account/OrderCard.tsx`, `TicketDetailDialog.tsx` |
| Chi tiết đơn admin, "Lịch sử đơn" | `server/routes/admin/payments.ts`, `client/components/admin/content/TransactionsContent.tsx` |
| Bảng điều khiển | `server/routes/admin/dashboard-daily.ts`, `worker/src/routes/admin/dashboard.router.ts`, `client/pages/admin/Dashboard.tsx` |
| Đăng ký (mục 9) | `server/routes/user/register-otp.ts`, `server/lib/otp-challenge.ts`, `worker/src/routes/userRouter.ts`, `next-client/src/components/RegisterDialog.tsx`, migration `worker/migrations/0003_register_pending.sql` |

## 9. Đăng ký tài khoản (bản 26/11)

Chưa nhập đúng mã gửi về email thì **chưa có tài khoản**. Form chờ xác minh nằm trong bảng D1 **`register_pending`** (không còn lưu trong KV).

```
[Bước 1] Khách điền form → POST /api/register (Turnstile, bỏ qua trên localhost; khóa TURNSTILE_SECRET là
         Cloudflare Secret trên live + preview từ D3 03/12/2026, không còn trong worker/wrangler.toml; local: worker/.dev.vars)
  → email viết thường; email đã có tài khoản → 400
  → email này vừa gửi mã < 30 giây → 429 "Vui lòng đợi N giây rồi bấm Đăng ký lại" (form mới KHÔNG bị âm thầm bỏ)
  → xóa các dòng register_pending đã hết hạn
  → tạo registration_id MỚI (32 ký tự hex ngẫu nhiên)
  → lưu/ghi đè dòng của email: password_hash (bcrypt), code_hash = sha256(email:registration_id:mã),
     code_expires_at (mặc định 5 phút), sent_at, fails = 0, expires_at = +15 phút
  → gửi mã qua email
  → trả otp_challenge = chữ ký HMAC của {email, registration_id, hạn 15 phút}
     (tiền tố "register:", không đổi lẫn được với challenge đăng nhập)

[Bước 2] Khách nhập mã → POST /api/register/verify {otp_challenge, otp}
  → challenge sai / hết hạn → 401
  → dòng pending không còn, hoặc registration_id khác (đã có người đăng ký lại email này) → 410 "Phiên đăng ký đã hết hạn"
  → đếm lượt thử bằng 1 câu UPDATE ... SET fails = fails + 1 WHERE fails < giới hạn RETURNING
       không cập nhật được (đã quá giới hạn) → 429, kể cả khi mã đúng; đoán song song cũng không lách được
  → mã hết hạn → 400 ; mã sai → 400
  → mã đúng: "giành" dòng bằng DELETE ... RETURNING (chỉ 1 request thắng) → tạo account + user với password_hash
       email vừa bị lấy → 400 kèm thông báo ; lỗi khác → 500 "Không tạo được tài khoản, vui lòng thử lại" (không lộ lỗi DB)
  → tạo token phiên 30 ngày → khách đăng nhập luôn, gửi mail chào mừng

[Gửi lại mã] POST /api/register/resend {otp_challenge}
  → cần đúng registration_id hiện tại; cách lần gửi trước ≥ 30 giây (không thì 429 + seconds_remaining)
  → mã mới, fails về 0, gửi lại mail
```

Vì sao có `registration_id`: nếu người khác đăng ký cùng email (với mật khẩu của họ), dòng pending đổi sang id mới nên challenge cũ trong hộp thoại của chủ email vô hiệu. Người kia không thấy mã (mã gửi vào email), còn chủ email không thể vô tình xác minh một form do người khác điền.

Lần đăng nhập đầu sau khi đăng ký không cần OTP (đã xác minh email lúc đăng ký).

Thư mã (đợt C, 02/12/2026): đăng ký và đăng nhập 2 lớp dùng hai thư khác nhau (`sendOTPEmail(…, 'register')` ở `register-otp.ts`, mặc định `login`): tiêu đề "Mã xác nhận đăng ký Cinesphere" / "Mã đăng nhập Cinesphere", câu "Nhập mã này để hoàn tất đăng ký tài khoản." / "Nhập mã này để đăng nhập.". Mã **không** nằm trong tiêu đề hay dòng xem trước (dòng xem trước: "Mã có hiệu lực N phút. Không đưa mã cho ai."). Cả hai vẫn ghi `email_logs.email_type` = `otp`.

## 9b. Đơn 0đ (voucher 100% để test)

- Voucher giảm 100% (`percent` = 100) chỉ **Super Admin** được tạo/sửa, và mục **Sales** của voucher phải là một Super Admin.
- Lúc khách dùng: kiểm tra lại Sales vẫn là Super Admin (đã bị hạ quyền / khóa thì mã không hợp lệ).
- Chỉ voucher 100% như vậy mới đưa đơn về 0đ. Voucher khác (ví dụ giảm cố định 500k cho đơn 300k) mà giảm hết giá trị đơn thì bị từ chối: "Mã giảm giá này không dùng được vì giảm hết giá trị đơn hàng".
- Gói giá 0đ (cấu hình sai) không tạo được đơn: "Giá vé không hợp lệ".
- Bấm **Đặt vé** với đơn 0đ: server tạo đơn rồi xác nhận **ngay** (giống SePay trả tiền: cấp mã vé, gửi mail vé; một dòng `payments` `source = free`, `amount` = 0, `matched`; audit `free_order_paid` gọi đơn bằng mã đặt vé). Lượt voucher đã giữ lúc tạo đơn (`used_count`), đơn `paid` có `voucher_id` là một lượt dùng. Trang đặt vé chuyển thẳng sang trang kết quả, không qua trang QR.
- File: `server/lib/free-voucher.ts`, `server/routes/user/booking/free-order.ts`, `worker/src/routes/publicRouter.ts` (`payIfFree`).

## 9c. Mã chuyển khoản trong nội dung ngân hàng

Ngân hàng hay chèn thêm chữ/số quanh nội dung. Webhook tìm **mọi** chuỗi `CS` + đúng 12 số ở bất kỳ đâu trong nội dung (không phân biệt hoa thường). Chỉ cần có **một mã đầy đủ** là khớp đơn; mã thiếu số không khớp đơn nào (vào "Chuyển khoản chưa khớp"). Nếu nội dung có hai mã của hai đơn khác nhau thì không đoán, để nhân viên xử lý.

## 9d. Soát vé

Nhân viên nhập/quét: mã vé (8 ký tự), mã thanh toán `CS…` (hoặc chỉ 12 số), hoặc `BK<số đơn>` của vé in cũ. So **khớp chính xác**, không còn tìm theo chuỗi con. Mã `CS…` nằm trong chuỗi quét dài vẫn được nhận. Chỉ tìm trong chi nhánh của nhân viên (Super Admin: mọi chi nhánh). Khớp nhiều đơn → báo "Mã khớp với nhiều đơn…".

Từ 14/12/2026: API tra vé trả `has_account` (`server/routes/user/booking/query.ts`; `false` = khách vãng lai, `null` = không đọc được) và màn Soát vé hiện nhãn "Khách vãng lai" cạnh tên. Dòng hạn dùng "còn N ngày" làm tròn lên như chi tiết đơn và trang khách (vé hết hạn sau 8 ngày 23 giờ là "còn 9 ngày"); còn dưới 24 giờ thì "còn dưới 1 ngày".

## 10. Khi triển khai lên live (lần lên live 26/11/2026, giữ để tra lại)

1. `npm run db:migrate:prod` để chạy migration `0002_unmatched_transfers.sql` và `0003_register_pending.sql`.
2. Deploy worker (server) và next-client **cùng lúc** (challenge đăng ký đổi định dạng: hộp thoại cũ đang mở sẽ phải đăng ký lại).
3. Kiểm tra `ORDER_TOKEN_SECRET` đã đặt trên worker, và domain CORS.
4. Deploy admin (client) cùng worker: bước nhập OTP 2FA của nhân viên đổi từ `staffId` sang `otpChallenge`.
5. Trước khi deploy: nhân viên (không phải Super Admin) nào chưa có chi nhánh sẽ bị chặn mọi trang admin, chỉ còn đăng xuất / đổi mật khẩu. Gán chi nhánh cho họ trước (local hiện không có ai như vậy).
