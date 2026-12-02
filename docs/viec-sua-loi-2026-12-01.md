# Việc sửa lỗi — 01/12/2026

File theo dõi dùng chung cho 3 phiên. User vắng mặt và đã giao (01/12/2026): sửa **hết** các lỗi dưới đây, test local + review, lên **preview**; **không lên live** (user về sẽ chốt live). Phiên trưởng nhóm (review) chốt cách làm, phân việc và duyệt từng phần.

Các phiên:
- **Trưởng nhóm / review**: phiên mới tạo 01/12 (xem tên trong sidebar nhóm Cinesphere).
- **Bàn giao lên live** (`local_42bbf77f-d082-4579-9cd2-d7192bd5c532`): đợt A (4 agent song song), commit giữ `632ad1c`.
- **Trang HTML luồng dữ liệu** (`local_a303b903-3b0e-46f7-8a5e-b983e4c98be7`): luồng đặt vé / áp mã, trang `docs/luong-du-lieu.html`.

Quy tắc chung:
- Không ghi gì vào DB live, không deploy live, **không push `main`** (push `main` = web khách live tự build). Preview được phép: sao lưu preview trước migration, đơn thử dùng email `@example.com`, dọn sau khi thử.
- Mỗi sửa: test (vitest; SQLite helper `server/test-utils/sqlite-db.ts`), `npx tsc` (root) + `cd next-client && npx tsc --noEmit` khi đụng web khách; file CRLF; không chạy prettier cho file có sẵn.
- Hai phiên không sửa cùng một file cùng lúc: báo nhau trước (danh sách file ở cột "File").
- Commit trên `main` ở local, chỉ commit file của mình; ghi mã commit vào cột Trạng thái.
- Quyết định nghiệp vụ cần user: trưởng nhóm chọn phương án an toàn nhất, ghi vào mục "Quyết định chờ user" ở cuối file.

## Đợt A — nên sửa sớm

| # | Lỗi | Phụ trách | File | Trạng thái |
|---|---|---|---|---|
| A1 | Tải media trùng tên tệp ghi đè tệp cũ trên Cloudinary (use_filename + overwrite) rồi mới bị 403 | Bàn giao (agent) | worker/src/utils.ts, site-media.router.ts, admin-helpers.ts, client upload | xong `e0cc882` — trưởng nhóm duyệt |
| A2 | Đơn gắn tài khoản theo email gõ khi đặt vé, không theo phiên | Trang HTML | booking/*, publicRouter (đặt vé, áp mã), booking/page.tsx, register-otp.ts | xong `9108bcf` + `90b8407` — trưởng nhóm duyệt |
| A3 | Trang tài khoản khách chỉ tải 10 đơn (live: 1 tài khoản 34 đơn) | Bàn giao (agent) | next-client/src/app/account/page.tsx, next-client/src/lib/api/users.ts | xong `c383fab` — trưởng nhóm duyệt |
| A4 | Khóa / xóa nhân viên không thu hồi phiên | Bàn giao (agent) | staff-management.ts, middleware.ts | xong `3b77056` — trưởng nhóm duyệt |
| A5 | Mật khẩu tạm (bắt đổi lần đầu) vẫn gọi được mọi API | Bàn giao (agent) | middleware.ts, auth.router.ts | xong `3b77056` — trưởng nhóm duyệt |
| A6 | Đăng nhập khách không giới hạn số lần sai | Bàn giao (agent) | login-throttle.ts, userRouter.ts (login) | xong `50c0e42` — trưởng nhóm duyệt |
| A7 | Email nhân viên không chuẩn hóa, đăng nhập so đúng từng ký tự (live: 1 email) | Bàn giao (agent) | staff-management.ts, staff-auth.ts | xong `3b77056` — trưởng nhóm duyệt |
| A8 | Khách đổi mật khẩu: báo thành công rồi văng phiên | Bàn giao (agent) | password.ts, userRouter.ts (đổi mật khẩu), ChangePasswordDialog | xong `50c0e42` — trưởng nhóm duyệt |
| A9 | Mail vé lỗi tự "xong" khi mail của đơn khác gửi được | Bàn giao (agent) | action-items.ts | xong `c383fab` — trưởng nhóm duyệt |
| A10 | Áp mã báo thành công dù khách đã hết lượt | Trang HTML | vouchers.ts (user), booking/page.tsx | xong `9108bcf` — trưởng nhóm duyệt |
| A11 | Mail lỗi chưa xử lý quá 60 ngày biến khỏi danh sách | Bàn giao (agent) | action-items.ts | xong `c383fab` — trưởng nhóm duyệt |
| A12 | Tải ảnh lỗi thì lưu base64 vào DB / lỗi bị nuốt khi sửa phim | Bàn giao (agent) | admin-helpers.ts, movies.ts | xong `e0cc882` — trưởng nhóm duyệt |
| — | Cài đặt sang D1 (migration 0013) + OTP nhân viên dùng đúng cài đặt | Bàn giao | xong | `632ad1c` (preview xong, chờ live) |

## Đợt B — sửa nhỏ (trưởng nhóm phân 01/12)

Chia theo file để hai phiên không đụng nhau. Mỗi phiên làm phần của mình **sau khi** xong đợt A của mình (Bàn giao gộp xong 4 worktree vào `main`; Trang HTML commit xong A2 + A10). Mỗi nhóm một commit (hoặc vài commit nhỏ), báo trưởng nhóm review trước khi sang nhóm sau. Cần đụng file ngoài danh sách của mình thì nhắn trưởng nhóm trước.

| Nhóm | Mục | Phụ trách | File được sửa | Trạng thái |
|---|---|---|---|---|
| B-nv | B7, B10, B11, B19, B24, B29, B31 | Bàn giao | `server/routes/user/password.ts`, `client/pages/admin/Staff.tsx`, `Roles.tsx`, `RoleDetailPage.tsx`, `server/routes/admin/roles.ts`, `staff-management.ts` (+ router tương ứng) | B7 + B31 xong `6dcad4a` (duyệt); B10, B11, B19, B24, B29 xong `652f096` (duyệt); B35 xong `d9a13f7` + `785b548` + `22ecf20` — trưởng nhóm duyệt |
| B-phim | B1, B2, B3, B12, B16 | Bàn giao | `TicketsContent.tsx`, `server/routes/admin/tickets.ts`, `movies.ts`, `MoviesContent.tsx`, `client/pages/admin/Movies.tsx` | xong `d701869` — trưởng nhóm duyệt |
| B-bai | B23, B25, B26, B27 | Bàn giao | `server/routes/admin/showtimes.ts`, `site-media.ts`, `posts.ts` | xong `aa9e92a` — trưởng nhóm duyệt |
| B-otp | B5, B6, B8, B21, B22, B30 | Trang HTML | `next-client/src/components/OTPDialog.tsx`, `register-otp.ts`, `server/routes/user/auth.ts`, `otp-utils.ts` (phần khách), `server/lib/order-lines.ts`, `server/routes/admin/vouchers.ts`, `server/routes/user/vouchers.ts`, `client/pages/admin/Settings.tsx` (nếu khóa độ dài OTP khách) | B6, B8, B9, B21, B22, B30 + mail 2FA tới email đã lưu: xong `2316eaf` (duyệt); B5 xong `7becff3` (GET /api/otp/settings 3 số OTP khách, OTPDialog 4–8 ô, chờ gửi lại theo cài đặt; userRouter không có kiểm cứng 6 số) — trưởng nhóm duyệt |
| B-cn | B4, B9, B20, B28 | Trang HTML | `server/routes/admin/branches.ts`, `branches.router.ts`, `server/lib/catalog-lists.ts`, `client/pages/admin/Branches.tsx` | B4, B20, B28 xong `ee80696` — trưởng nhóm duyệt; B9 đã sửa từ trước (kiểm slug trùng trên live: user) |
| B-tien | B13, B14, B17, B18, B15, B32, B33, B34 | Trang HTML | `exportUtils.ts`, `TransactionsContent.tsx`, `server/routes/admin/payments.ts`, `payment-ledger.ts`, `check-payments.cjs`, `webhook/sepay.ts`, `confirm-booking.ts`, `unmatched-transfers.ts`, `UnmatchedTransfersContent.tsx`, `ActionItemsContent.tsx` (phần hiện tài khoản; `action-items.ts` server là của Bàn giao — đợt A đã xong, nhắn trước khi đụng), chú thích router bài viết / chi nhánh, `docs/so-do-database-live.html`, `server/routes/admin/action-items.ts` (ngày tiền về + tài khoản nhận, được duyệt), `client/lib/api/admin.ts` (chỉ type) | B13, B14, B15, B17, B18, B32 (trừ dòng action-items), B33, B34 xong `0a48861` — trưởng nhóm duyệt; action-items.ts (ngày tiền về + tài khoản nhận) xong `ef728b3` — trưởng nhóm duyệt |

**Trả lời của trưởng nhóm cho phiên Trang HTML** (tin nhắn có thể đến trễ, nên ghi cả ở đây):
- B5: làm theo cách GET `/api/otp/settings` ở `publicRouter.ts` (chỉ trả 3 số của OTP khách); `OTPDialog` tự đọc (lỗi thì 6 / 300 / 30), nhận đúng `otp_length` ô (4–8); `register-otp.ts:28` lấy thời gian chờ gửi lại từ cài đặt. Không sửa `userRouter.ts`, `LoginDialog`, `RegisterDialog`; nếu đường kiểm mã khách cứng 6 số nằm trong `userRouter.ts` thì báo trưởng nhóm. Test độ dài 4 và 8.
- `action-items.ts`: ĐƯỢC sửa — `readRefund` thêm ngày tiền về (`transfer_at || created_at`, như `unmatched-transfers`) và trả `receiving_account` cho mọi dòng tiền ở "Đơn cần xử lý" (chỉ API admin). Một commit riêng.
- `client/lib/api/admin.ts`: được sửa phần type nếu cần.
- Preview: phiên Bàn giao làm cho toàn bộ khi trưởng nhóm báo "GO preview". Phiên Trang HTML làm mới `docs/luong-du-lieu.html` theo các commit mới (chỉ docs), sau khi xong B5 + action-items.

**Preview:**
- Đợt 1 `22ecf20` (phiên Bàn giao, 01/12 ~16:16): sao lưu `db_backup/preview-20261201-1616-before-batchAB.sql`; không migration mới (0013 đã có); backend `c3e2bdcc`, admin `0c16930a`, deploy từ cây sạch; nhánh `preview` `632ad1c..22ecf20`; `check-payments` 0 lỗi, dòng đơn khớp, `branch-links` 0; đơn thử #248 (`Preview-AB-Test@Example.com`, `user_id` NULL đúng A2) đã hủy. Biên bản: shared notes `bien-ban-preview-dot1.md`. Trưởng nhóm kiểm thêm trên admin preview (Chrome đã đăng nhập sẵn, chỉ đọc): ký upload trả `unique_filename=true`, `overwrite=false` (A1); "Đơn cần xử lý" tab mail hiện mail lỗi chưa xử lý từ 30/11 (A11); ô tìm phim "Tìm tên hoặc mô tả phim..." và "Tổng cộng 19 phim" (B12/B16). Phiên Bàn giao gọi API trên cùng trang admin đã đăng nhập: Cài đặt đọc từ D1; B3 giá 0 → 400; B1 gói thử #42 xóa trắng mô tả / mã → NULL; A7 nhân viên thử lưu email chuẩn hóa, trùng khác hoa → 400; B35 vai trò 99999 → 400. Dọn: nhân viên thử #6 và gói #42 xóa mềm, đơn #248 hủy, `check-payments` 0 lỗi. Lưu ý: gói thử #42 ("ZZ THU B1") và nhân viên thử #6 được tạo bằng phiên Super Admin của user đang mở trên Chrome (trước khi trưởng nhóm dặn chỉ đọc), nên nhật ký thao tác preview ghi các thao tác này dưới tài khoản đó; mail cấp mật khẩu chỉ gửi tới địa chỉ @example.com. Còn chờ user xem trên màn hình / tài khoản thử: A3, A4, A5, A6, A8, B31, B10/B11, B19, B24, B25, B26/B27, B29; B23 dựa vào test (preview không có chi nhánh đã xóa).
- Đợt 2 `7becff3` (phiên Bàn giao, 01/12 ~16:25): sao lưu `db_backup/preview-20261201-1625-before-batch2.sql`; không migration; cây sạch (tsc root + web khách sạch, vitest 1445 đạt); backend `8b083d6d`, admin `aada957f`; nhánh `preview` `22ecf20..7becff3`; 3 script 0 lỗi; GET `/api/otp/settings` chỉ trả `otp_length` 6 / `otp_expiry_minutes` 5 / `otp_resend_cooldown_seconds` 30 (+ `status`); "Đơn cần xử lý" không phiên → 401. Không tạo dữ liệu thử. Trưởng nhóm kiểm (chỉ đọc, admin preview): danh sách "Đơn cần xử lý" có `receiving_account`, không lộ `money_at`. Biên bản: shared notes `bien-ban-preview-dot2.md`. Hộp OTP trên web khách preview chưa ai xem bằng mắt (cần Turnstile + tài khoản thử).
- Đợt 3 `279a2b4` (phiên Bàn giao, 01/12 ~17:17; thêm `67c89ce` N1–N3 + docs): cây sạch (tsc root + web khách sạch, vitest 1445 đạt); sao lưu `db_backup/preview-20261201-1717-before-batch3.sql`; không migration; backend `b41416ef`, admin `e5446e9c` (liền nhau); nhánh `preview` `7becff3..279a2b4`; 3 script 0 lỗi / khớp / 0; API khách + `/api/otp/settings` 200, "Đơn cần xử lý" không phiên 401. Không tạo dữ liệu thử. Biên bản: shared notes `bien-ban-preview-dot3.md`. Trưởng nhóm review kỹ trên preview: để 02/12 (việc 1).

Ghi chú cách sửa (trưởng nhóm):
- B5 (review 632ad1c; cách sửa sau đó đổi sang GET `/api/otp/settings`, xem đoạn "Trả lời" ở trên): server đã cho chỉnh độ dài 4–8 / hạn 1–30 phút / chờ gửi lại 10–300 giây cho OTP khách (`register-otp.ts:50`, `auth.ts:89,270`), hộp OTP cố định 6 ô / 300 giây / 30 giây → đặt 4 hoặc 8 là không ai đăng ký được. Sửa: phản hồi gửi mã (đăng ký, 2FA đăng nhập, gửi lại) trả `otp_length`, `expires_in_seconds`, `resend_after_seconds`; `OTPDialog` dùng các số đó (không có thì 6 / 300 / 30); `register-otp.ts:28` lấy thời gian chờ gửi lại từ cài đặt thay hằng 30 giây. Test: đặt độ dài 4 và 8 vẫn đăng ký được.
- B31 (mới, review 3e7379b, nhóm B-nv): quên mật khẩu gửi mail tới email khách gõ (có thể có khoảng trắng) thay vì `account.email` (`password.ts:63`; tương tự `auth.ts:96` — phần này giao Trang HTML vì đang giữ `auth.ts`); không có mailer thì nhật ký email vẫn ghi "sent" — ghi `failed` như OTP nhân viên.
- B32 (mới, review 13a0a7d / 47e3587, nhóm B-tien): `readRefund` trong `server/lib/payment-ledger.ts` xóa dấu chấm trước khi đọc số → gọi API `refund_amount: 50000.5` thành 500.005; chỉ nhận số nguyên dương (chuỗi chỉ chữ số, hoặc có dấu chấm / phẩy ngăn nghìn đúng 3 chữ số). Chặn ngày hoàn trước ngày tiền về. `scripts/check-payments.cjs` thêm 2 kiểm: tiền hoàn trên dòng `matched` ≤ phần dư (tiền nhận − giá đơn), dòng `wrong_account` không có tiền hoàn.
- B33 (mới, nhóm B-tien): `wrong_account` chỉ gắn khi đúng tiền + đúng hạn (`sepay.ts:275`). Sửa: (a) tra tài khoản chi nhánh lỗi (`sepay.ts:279` đang nuốt lỗi) → coi như sai tài khoản (đơn vẫn thanh toán, nhân viên xem lại), không im lặng; (b) màn "Chuyển khoản chưa khớp" / "Gán vào đơn" và "Đơn cần xử lý" hiện tài khoản nhận và cảnh báo khi khác tài khoản chi nhánh của đơn. Không đổi luật tự thanh toán.
- B34 (mới, nhóm B-tien): `confirm-booking.ts:151-156` trả 200 `already_processed` khi đơn vừa được người khác / SePay thanh toán; `unmatched-transfers.ts:152` vẫn ghi audit "Gán chuyển khoản" và báo "Đã gán" dù khoản tiền vẫn chưa khớp; "Xác nhận vé" ở Đơn cần xử lý cũng báo thành công giả. Sửa: đường gán / xác nhận gặp `already_processed` trả 409 với câu rõ ("Đơn đã được xử lý trước đó"), không ghi audit thao tác.
- `scripts/migrate-branch-links.cjs` còn đọc `booking_items.branch_id` (đã bỏ ở 0010) → `check` hỏng: trưởng nhóm sửa, commit `d9f62ff`, chạy `check --remote --env preview` OK.
- B35 (mới, review 652f096, nhóm B-nv, Bàn giao): bộ nạp quyền `server/lib/staff-auth.ts` không bỏ qua vai trò đã xóa (`roles.deleted_at`), và sửa / tạo nhân viên vẫn nhận id vai trò đã xóa (chỉ Super Admin, qua API). Sửa: bộ nạp quyền bỏ vai trò đã xóa; tạo / sửa nhân viên từ chối (400) id vai trò không tồn tại hoặc đã xóa. Nhớ xóa cache quyền (`invalidateStaffPermissionCache`) nếu cần.
- Không sửa (ghi lại): `logAuditAction` lưu câu mô tả vào `old_values` chỉ khi không có giá trị cũ (bảng `audit_logs` không có cột mô tả) → các câu như "Gỡ quyền Super Admin" mất khi có old/new values; thay đổi vẫn thấy trong old/new values. Muốn giữ câu thì cần thêm cột (migration) — để user quyết.
- A7 (thêm): `staff-management.ts:235,454` kiểm email trùng bằng so đúng từng ký tự → tạo được nhân viên `an@gmail.com` khi đã có `An@Gmail.com`; dùng `accountEmailIs`.
- A2 (thêm): `server/routes/user/users.ts:166` và `booking/access.ts:34` so email chỉ hạ chữ thường, không trim — dùng `normalizeAccountEmail` cho đồng bộ (mức thấp).
- B6: không đổi cấu trúc bảng nếu tránh được (ví dụ token lưu kèm tiền tố tài khoản, hoặc thử lại khi trùng); nếu cần migration thì báo trưởng nhóm trước.
- B8: phần dư 1đ dồn vào một dòng để tổng dòng = giảm giá đơn; bỏ nhãn KNOWN BUG trong test.
- B9: slug thể loại so không phân biệt hoa thường; dữ liệu live có cặp trùng thì chỉ báo, không gộp dữ liệu.
- B2: chỉ chặn khi đổi phim từ bật sang tắt (hoặc đổi danh sách gói), không chặn mỗi lần lưu phim vốn đã tắt.
- B3: chặn lưu gói giá ≤ 0 ở server (và báo ở form).
- B4: ẩn chi nhánh kiểm đơn chờ thanh toán giống đóng cửa (dùng chung hàm).

Dữ liệu / luật:
- B1. Sửa gói vé: xóa trắng ô (mô tả, mã, ảnh, thời lượng, thể loại VR) không xóa được — `client/components/admin/content/TicketsContent.tsx` gửi `undefined` (~dòng 504-518).
- B2. Sửa phim đang tắt mà có gói chọn riêng phim đó → luôn 400 (`server/routes/admin/movies.ts` kiểm `is_active === false` mỗi lần lưu).
- B3. Gói giá 0đ lưu được nhưng không đặt được — chặn lúc lưu.
- B4. Ẩn chi nhánh không kiểm đơn đang chờ thanh toán (đóng cửa thì có kiểm).
- B5. Hộp OTP khách cố định 6 ô / 5 phút / 30 giây (`next-client/src/components/OTPDialog.tsx`) — sửa theo cài đặt, hoặc khóa độ dài OTP khách = 6 trên màn Cài đặt.
- B6. Mã OTP khách trùng mã cũ (token UNIQUE toàn bảng) → 500 khi bật 2FA khách.
- B7. Nhật ký email "quên mật khẩu" ghi `user_id` = account id (`server/routes/user/password.ts:81`).
- B8. Chia giảm giá voucher có thể dư 1đ (`server/lib/order-lines.test.ts:161`, KNOWN BUG).
- B9. Thể loại phim chỉ khác hoa thường trùng slug (`server/lib/catalog-lists.db.test.ts:95`, KNOWN BUG).

Chữ / nhãn:
- B10. Hộp mật khẩu nhân viên ghi "không gửi qua email" (`client/pages/admin/Staff.tsx:974`).
- B11. Hộp xóa nhân viên / vai trò ghi "không thể hoàn tác" (xóa mềm) (`Staff.tsx:929`, `Roles.tsx:446`).
- B12. Ô tìm phim ghi "tên phim" nhưng tìm cả mô tả (`MoviesContent.tsx:217`).
- B13. Nút "Xuất Excel / CSV" luôn ra `.xls` (`exportUtils.ts:272`).
- B14. Ô "Nhân viên xác nhận" đặt ở hàng "đã dùng" (chi tiết giao dịch).
- B15. Ghi chú lọc chi nhánh của bài viết lỗi thời; chú thích code sai ở router bài viết / chi nhánh; sơ đồ DB mô tả `paid_at` sai (giờ máy chủ, không phải giờ ngân hàng).

Hiển thị:
- B16. "Tổng phim" sai khi bật lọc đang chiếu (`client/pages/admin/Movies.tsx:127-129`).
- B17. "Tạo bởi / Cập nhật bởi" của đơn luôn "-" (`server/routes/admin/payments.ts:348-372`).
- B18. Chi nhánh đã xóa hiện "Tất cả" (`TransactionsContent.tsx:799-803`).
- B19. Vai trò hiện 0 nhân viên mà không xóa được (đếm cả nhân viên đã xóa) (`roles.ts:22`, `:469-476`).
- B20. Đóng / mở chi nhánh bị từ chối trả 500 thay vì 400 (`branches.router.ts:275`).

Chặn ở server (chỉ gặp khi gọi API trực tiếp):
- B21. Sửa / bật voucher đã xóa (`vouchers.ts:664,783`).
- B22. `per_user_limit = null`: sửa = không giới hạn, tạo = 1 (`vouchers.ts:582,731`).
- B23. Thêm suất ở chi nhánh đã xóa (`showtimes.ts:144-149`).
- B24. Super Admin không bỏ quyền được và không tự sửa tên / SĐT (`staff-management.ts:399-401`).
- B25. Giới hạn số tệp media chỉ kiểm ở màn hình (`site-media.ts`).

Lặt vặt:
- B26. "Tạo nháp" làm mất ngày đăng đã nhập, không báo (`posts.ts:334,474`).
- B27. Gỡ ảnh bài viết không xóa ảnh trên Cloudinary (`posts.ts:513-518`).
- B28. Thêm chi nhánh mà chạm ô cài đặt tạo dòng tài khoản ngân hàng rỗng (`Branches.tsx:1058`, `catalog-lists.ts:226`).
- B29. Ô mô tả vai trò không xóa trắng được (`RoleDetailPage.tsx:148`).
- B30. Phản hồi API áp mã chứa tên Sale (`server/routes/user/vouchers.ts:374`) — nằm trong file của Trang HTML.

## Việc còn lại — làm tiếp 02/12/2026 (user dặn 01/12 tối: ghi kỹ, hôm nay chỉ đưa code lên preview)

**Trạng thái cuối ngày 01/12:**
- Code: `main` ở local tới `67c89ce` (code) + các commit docs sau đó; **chưa push `main`**. `origin/main` (= live web khách) vẫn `3e7379b`.
- Live: backend / admin / DB như sau `3e7379b`; **migration 0013 chưa chạy trên live**. Không ai ghi gì vào live hôm nay.
- Preview: nhánh `preview` = `279a2b4`, đợt 3 đã lên xong 17:17 (backend `b41416ef`, admin `e5446e9c`), biên bản `bien-ban-preview-dot3.md` trong shared notes.
- Local: DB local dựng từ bản sao preview 16:25 (có dữ liệu thử `ZZ…` / `@example.com`); 3 server local (worker 8787, admin 8080, web 3000) chạy từ phiên trưởng nhóm — tắt máy là mất, mai chạy lại bằng `.claude/launch.json` (api / admin / web).
- Không còn gì sửa dở: `docs/luong-du-lieu.html` theo `67c89ce` đã commit `b67c34e` (phiên Trang HTML làm xong trước khi nhận tin tạm hoãn).

**Việc theo thứ tự:**
1. **Review toàn bộ trên preview đợt 3** (trưởng nhóm). Mở `https://admin-preview.cinesphere.com.vn` trên Chrome user đã đăng nhập (chrome-devtools `--browser-url=http://127.0.0.1:9222`). Chỉ đọc trên phiên của user; cần tạo dữ liệu thử thì hỏi user trước. Kiểm tối thiểu:
   - `GET https://api-preview.cinesphere.com.vn/api/otp/settings` chỉ trả 3 số; ký upload `unique_filename=true`, `overwrite=false` (A1).
   - "Đơn cần xử lý": có "TK nhận"; hộp "Xác nhận vé" đơn dư báo "phần tiền dư" (N1); chi tiết đơn có "Cập nhật bởi" (B17, N2).
   - Phim: ô tìm + tổng (B12, B16); Cài đặt đọc / lưu từ D1.
   - Web khách preview (bản Cloudflare Pages build từ nhánh `preview`, dự án `cinema-next` — hỏi user địa chỉ nếu chưa rõ): hộp OTP đăng ký đúng số ô theo cài đặt (B5), trang tài khoản tải `pageSize=100` (A3).
   - 3 script (chỉ đọc): `node scripts/check-payments.cjs --remote --env preview`, `node scripts/migrate-order-lines.cjs check --remote --env preview`, `node scripts/migrate-branch-links.cjs check --remote --env preview`.
   - Ghi kết quả vào mục "Preview" + dòng "Preview" của báo cáo cuối.
2. **`docs/luong-du-lieu.html` theo `67c89ce`** — phiên Trang HTML đã làm tối 01/12, commit `b67c34e` (chỉ file đó, CRLF đúng); mai trưởng nhóm đọc lại 3 thao tác cho đúng code. Nội dung (phiên Trang HTML): 3 thao tác — giới hạn tiền hoàn khi nhận tiền dư ghi "phần tiền dư" (`RefundFields.tsx` prop `cap`, `ActionItemsContent.tsx`, `UnmatchedTransfersContent.tsx`); "Cập nhật bởi" của chi tiết đơn đọc cả audit dòng tiền (`server/routes/admin/payments.ts` `getTransactionByIdImpl`, nhãn trong `TransactionsContent.tsx`); hộp tạo nhân viên (`Staff.tsx`) và hộp OTP (`OTPDialog.tsx`) hiện email đã chuẩn hóa. Chạy script kiểm nhãn, commit riêng file đó; trưởng nhóm duyệt.
3. **Biên bản 12.20** trong `docs/ke-hoach-tai-cau-truc-chi-nhanh.md` (trưởng nhóm): đợt sửa lỗi A / B 01/12 — bảng commit (lấy từ "Báo cáo cuối"), 0013 vẫn chờ live, 3 đợt preview (bản deploy, sao lưu), kết quả thử giao diện local, cách khôi phục. Theo khuôn 12.16–12.19.
4. **Thử nốt trên giao diện** (local hoặc preview): A1 + B27 (cần Cloudinary — thử trên preview, hỏi user trước vì tạo / xóa tệp thật trên Cloudinary), A9 (mail gắn đơn gửi lỗi — có thể tạm để mailer local lỗi), B13 (bấm "Xuất Excel" — tải tệp, hỏi user), B18 + B23 (cần chi nhánh đã xóa — tạo chi nhánh thử ở local rồi xóa).
5. **Hỏi user các quyết định** (mục "Quyết định chờ user"): 1 A2 (khách đăng nhập gõ email khác), 3 khôi phục voucher bật lại, 4 "Bỏ qua" chuyển khoản chưa khớp theo chi nhánh, 6 cột mô tả nhật ký (migration), 7 user tự chạy lệnh kiểm thể loại trùng trên live (B9), 8 các mục cần đăng nhập trên preview.
6. **Lên live khi user chốt** — làm đúng "Các bước lên live đề xuất" ở báo cáo cuối (sao lưu → 0013 → `copy-settings-to-d1.cjs --remote` → backend + admin cùng lúc từ cây sạch → push `main` → 3 check live → sơ đồ DB thêm `app_settings`). Mỗi bước ghi / đẩy live phải hỏi user.
7. **Sửa hình thức nhỏ**: `client/components/admin/content/UnmatchedTransfersContent.tsx:25` thụt dư 2 khoảng trước `type RefundInput` (từ `67c89ce`) — sửa khi có đợt code tiếp theo (không cần deploy riêng).
8. **Dọn**: dữ liệu thử ở DB local (chỉ local; dựng lại từ bản sao nếu cần); nhánh cục bộ `worktree-agent-*` (chỉ xóa khi user đồng ý — `git branch -D`); cây `.claude/worktrees/preview-deploy` sau khi lên live (gỡ junction `node_modules`, `next-client/node_modules` bằng `cmd /c rmdir` **trước** khi `git worktree remove`, rồi kiểm `node_modules/.bin` của checkout chính); worktree `agent-ac721bc75c912f491` đang bị khóa.

## Làm tiếp 02/12/2026 (trưởng nhóm)

| Việc | Kết quả |
|---|---|
| 1. Review preview đợt 3 (`279a2b4`) | API khách 200; `/api/otp/settings` chỉ 3 số; admin không phiên 401; webhook không khóa 401; 3 script (chỉ đọc) 0 lỗi / 213 đơn khớp / 0 đơn thiếu chi nhánh. Admin preview (Chrome đã đăng nhập, chỉ đọc): ký upload `unique_filename=true`, `overwrite=false` (A1); ô tìm phim + tổng 19 / đang chiếu 18 (B12, B16); Cài đặt 200; chi tiết giao dịch có "Tạo bởi / Cập nhật bởi / Xác nhận thanh toán tay"; bản admin có chữ "phần tiền dư" và "xử lý khoản tiền" (N1, N2). Web khách preview (`https://preview.cinesphere.com.vn` — `*.pages.dev` bị API preview chặn CORS là cố ý, `worker/src/origin-policy.ts`): có `/api/otp/settings` (B5), hộp OTP hiện email `trim().toLowerCase()` (N3), trang tài khoản tải theo `pageSize` (A3) ✅. Ghi chú: đơn #236 hiện "Cập nhật bởi: SePay webhook" là nhật ký cũ 26/11 ghi cho đơn, không do N2. |
| 2. `docs/luong-du-lieu.html` `b67c34e` | Duyệt: ghim nhãn sang `67c89ce`, có câu "phần tiền dư", nhãn "xử lý khoản tiền" / "gán chuyển khoản", email hộp mật khẩu đã chuẩn hóa ✅ |
| 4. Thử nốt ở local | B23: thêm suất vào chi nhánh đã xóa → 400 "Chi nhánh đã bị xóa, không thể thêm suất chiếu" ✅. B18: đơn của chi nhánh đã xóa → danh sách ghi "Chi nhánh đã xóa", chi tiết hiện tên chi nhánh ✅ (chi nhánh còn đơn thì không xóa được, nên chỉ gặp ở dữ liệu cũ; thử bằng cách gán tạm đơn thử ở DB local). |
| Lỗi mới khi thử | N4: từ chối xóa chi nhánh (mặc định / còn mục gắn / có lịch sử đơn) trả 500 → sửa thành 400 kèm lý do. N5: hộp xóa chi nhánh ghi "không thể hoàn tác" dù xóa mềm, có khôi phục → "Bạn có thể khôi phục lại từ mục "Xem đã xóa"". N6: B11 còn sót hộp xóa vai trò ở trang chi tiết vai trò (`RoleDetailPage.tsx`). Cùng commit sửa thụt dòng `UnmatchedTransfersContent.tsx`. Commit `59a64c7`; 2 test mới (`branch-close.db.test.ts`); tsc sạch, vitest 1447/1447; thử lại trên admin local ✅ (xóa chi nhánh mặc định → 400; hộp xóa ghi có thể khôi phục). |

**B36 xong `54f0f65` — trưởng nhóm duyệt (02/12):** tsc sạch, vitest 1451/1451, CRLF; thử trên admin local với nhân viên thử chi nhánh Vạn Hạnh: SePay giả 3 khoản không mã (tài khoản Vạn Hạnh / Bình Dương / tài khoản lạ) → nhân viên chỉ thấy khoản Vạn Hạnh (danh sách + số đếm thanh bên = 1); "Bỏ qua" khoản Bình Dương và "Gán vào đơn" khoản tài khoản lạ → 404 "Không tìm thấy giao dịch."; Super Admin thấy đủ 3 ✅ (nhân viên thử đã xóa mềm).

**B27 trên preview (02/12):** sau khi admin preview build lại đủ env, tạo bài thử #4 có ảnh → ảnh lên Cloudinary với tên có hậu tố ngẫu nhiên `zz-a12_vr4nqw.png` (A1 ✅ trên giao diện); gỡ ảnh + Lưu → `featured_image` rỗng nhưng ảnh **vẫn còn** trên Cloudinary (biến thể mới chưa từng tạo vẫn 200). Nguyên nhân: lời gọi xóa chạy nền không được giữ (`delete_post_image` không await, deleter không dùng `waitUntil`) → Worker dừng nó sau khi trả response (test đơn vị không bắt được vì không chạy trong Worker). Sửa: `getCloudHelpers().deleter` tự đăng ký `executionCtx.waitUntil` — commit `9e97d50` (2 test); áp cho mọi chỗ xóa tệp cũ (bài viết, phim, media). Thử lại sau preview đợt 5. Ảnh thử `zz-a12_vr4nqw.png` (70 byte) còn trên Cloudinary preview — xóa khi thử lại.

**Preview đợt 5 / 5b / 6 (02/12, phiên Bàn giao):** đợt 5 `1630a4f` (B36 + admin build lại đủ `.env`): backend `2ec617fb`, admin `bcaca649`, sao lưu `db_backup/preview-20261202-0836-before-batch5.sql`; đợt 5b `9e97d50` (sửa xóa Cloudinary): backend `c8c06052`, admin `8dcd8ad9`, sao lưu `db_backup/preview-20261202-0841-before-batch5b.sql`; nhánh `preview` = `9e97d50`; 3 script 0 lỗi / khớp / 0. Biên bản: shared notes `bien-ban-preview-dot5.md`.

**B27 thử lại trên preview sau `9e97d50`:** gắn lại ảnh thử còn sót `zz-a12_vr4nqw.png` vào bài thử #4, gỡ ảnh + Lưu trên giao diện → `featured_image` rỗng và ảnh đã bị xóa trên Cloudinary (biến thể mới → 404) ✅. Bài thử #4 đã xóa hẳn (`hardDelete`). B13 thử trên preview ✅ ("Xuất Excel" → tệp `.xls`, thông báo "ra file Excel"; tệp nằm trong Downloads của user).

**Lỗi quy trình deploy (trưởng nhóm phát hiện 02/12 khi thử B27):** admin preview đợt 1–4 build trong cây sạch `.claude/worktrees/preview-deploy`, cây này không có `.env` / `.env.preview` (git-ignored) → bản admin thiếu mọi biến `VITE_*` (tên Cloudinary, preset upload, `VITE_API_URL`, backdrop…); tải ảnh / video từ admin preview báo "Thiếu VITE_CLOUDINARY_CLOUD_NAME". Backend (secrets wrangler) và web khách (build trên Cloudflare) không bị. Sửa: copy `.env` + `.env.preview` vào cây deploy (không commit) rồi deploy lại admin preview (phiên Bàn giao). **Lên live: trước `npm run pages:deploy:prod` trong cây sạch phải copy `.env`** (build production đọc `.env` + `.env.production`; `.env.production` có trong git nhưng không có biến Cloudinary). Sau deploy kiểm thử tải 1 ảnh.

**B36 (user chốt 02/12, phiên Trang HTML làm):** "Chuyển khoản chưa khớp" theo chi nhánh. Nhân viên có giới hạn chi nhánh (`restrictToBranchIds`) chỉ thấy, đếm, "Gán vào đơn", "Bỏ qua" (kể cả ghi tiền hoàn) các khoản `unmatched` mà tài khoản nhận (`payments.account_number` / `sub_account`, so như `receivingAccountMismatch` trong `server/routes/webhook/sepay.ts`) là tài khoản ngân hàng của một chi nhánh của họ (`branch_payment_accounts`). Khoản vào tài khoản không thuộc chi nhánh nào, hoặc SePay không gửi số tài khoản: chỉ Super Admin. Gán vào đơn: thêm điều kiện đơn thuộc chi nhánh của nhân viên (nếu chưa có). File: `server/routes/admin/unmatched-transfers.ts` (list, count, assign, ignore), `worker/src/routes/admin/payments.router.ts` (truyền `restrictToBranchIds`), `server/routes/admin/action-items.ts` (số đếm trên thanh bên dùng `countOpenUnmatchedTransfersImpl`). Test: nhân viên CN A không thấy / không bỏ qua được khoản vào tài khoản CN B (404 hoặc 403), không thấy khoản tài khoản lạ; Super Admin thấy hết; số đếm khớp.

Còn lại sau 02/12 sáng:
- Preview đợt 4 cho `59a64c7` (backend + admin; không migration) rồi kiểm lại.
- `docs/luong-du-lieu.html` theo `59a64c7` (xóa chi nhánh 400, 2 câu hộp xóa).
- Chưa thử trên giao diện: B27 (gỡ ảnh bài viết xóa trên Cloudinary — cần tải ảnh thật lên Cloudinary preview rồi xóa, hỏi user), B13 (bấm "Xuất Excel" tải tệp về máy, hỏi user), A9 (cần mail gắn đơn gửi lỗi; dựa vào test tự động).
- Biên bản 12.20, các quyết định chờ user, lên live (như trên).

## Đợt C — sau khi lên live (user chốt 02/12/2026)

User chọn làm hết việc còn lại; sửa code xong thì preview rồi live (mỗi bước live hỏi user); push kèm 3 commit tài liệu.

| # | Việc | Phụ trách | File được sửa | Trạng thái |
|---|---|---|---|---|
| C1 | Quên mật khẩu **nhân viên** trả "Email không tồn tại" → dò được email nhân viên. Kiểm lại: route `/api/admin/auth/forgot-password` và `/reset-password` đã tắt (luôn 404 cho mọi email, từ `bb3c741`), hàm `staffForgotPasswordImpl` / `staffResetPasswordImpl` không còn ai gọi → không khai thác được. Chốt: xóa hẳn 2 hàm chết (để không ai bật lại bản lộ email) + test router: email có thật và email lạ cùng 404 cùng nội dung | Bàn giao | `server/routes/admin/staff-auth.ts`, test router | xong `9139103` — trưởng nhóm duyệt (xóa 2 hàm, 110 dòng; test: email có thật và email lạ cùng 404 cùng nội dung) |
| C2 | Việt hóa nhãn tiếng Anh còn sót trong màn admin / hộp thoại (theo `docs/ADMIN_UI_SYNC_TODO.md`: "Metadata" đã đổi, còn rà tiếp) — chỉ chữ hiển thị, không đổi khóa API / tên trường | Bàn giao | `client/**` trừ `client/pages/admin/AuditLogs.tsx` | xong `3989382` — trưởng nhóm duyệt (39 nhãn trong 11 file; giữ tên riêng và từ mượn quen dùng) |
| C3 | Test: khách bị khóa không đăng nhập (`loginWithSessionImpl`), không xác minh OTP (`validateOTPImpl`), không gửi lại OTP (`resendOTPImpl`) — code đã chặn, chỉ thiếu test | Bàn giao | file test mới / test của `server/routes/user/auth.ts` (không sửa code trừ khi test lộ lỗi — báo trưởng nhóm trước) | xong `9d9ac93` — trưởng nhóm duyệt (4 test; bỏ chỗ kiểm `is_active` thì cả 4 đỏ; code không đổi) |
| C4 | Cột mô tả nhật ký: migration **0014** chỉ thêm cột `audit_logs.description` (text, null được); `logAuditAction` luôn ghi câu mô tả vào cột này (giữ cách ghi `old_values` cũ cho tương thích); màn Nhật ký hiện câu mô tả (dòng cũ không có thì lấy như hiện nay); schema; test | Trang HTML | `worker/migrations/0014_*.sql`, `shared/schema.ts`, `server/lib/audit-logger.ts` (+ test), `client/pages/admin/AuditLogs.tsx`, chỗ đọc nhật ký ở server (nếu cần) | xong `877bc6f` — trưởng nhóm duyệt; thử local: 0014 chạy, dòng "Super Admin tự cập nhật thông tin…" có cả bảng trước / sau và câu mô tả ở ô "Ghi chú" ✅ |
| C6 | Nhân viên tự đổi mật khẩu — **user chốt lại 02/12: giữ OTP, đổi giao diện**. Màn Hồ sơ hiện sẵn: mật khẩu cũ, mật khẩu mới, nhập lại, và ô mã OTP dạng N ô vuông mờ (N = độ dài OTP nhân viên trong cài đặt, 4–8, mặc định 6; server cho người đăng nhập biết N); cạnh đó nút "Gửi OTP" (kiểm mật khẩu cũ rồi gửi mã về email nhân viên, đếm ngược gửi lại); đủ ô + đúng OTP → "Đổi mật khẩu". Server giữ phiên hiện tại, thu hồi các phiên khác. Route `/change-password` không OTP để nguyên, màn không dùng. Chữ dưới ô OTP (user góp ý): trước khi gửi "Bấm Gửi OTP để nhận mã qua email"; sau khi gửi "Đã gửi mã OTP tới email của bạn. Mã có hiệu lực trong X phút." — không nhắc "độ dài / cài đặt". Lưu ý: OTP gửi về email nhân viên — email phải là hộp thư thật mới nhận được | Bàn giao | `server/routes/admin/staff-auth.ts`, `worker/src/routes/admin/auth.router.ts`, `client/pages/admin/Profile.tsx`, `client/lib/api/admin.ts`, test | `36e5ddc` (bản không OTP, thay bằng) `813558f`: thử local đạt phần chính (hiện sẵn đủ ô, 6 ô OTP, đếm ngược gửi lại, dán mã điền đủ ô, đổi xong vẫn ở lại phiên). Câu chữ: `f86d117` — thử lại đạt ("Bấm "Gửi OTP" để nhận mã qua email." / "Đã gửi mã OTP tới email của bạn. Mã có hiệu lực trong 5 phút."). Chặn gửi lại ở server: `23dad58` — thử local: gửi lần 1 → 200, gửi lại ngay → 400 "Vui lòng chờ 30 giây rồi gửi lại." ✅. **C6 xong — trưởng nhóm duyệt** |
| C6b, C10 | (user 02/12) Đổi mật khẩu vào hộp thoại (trang Hồ sơ chỉ còn nút); bấm tên / ảnh ở thanh trên → menu "Hồ sơ" + "Đăng xuất" (bỏ nút đăng xuất rời, điện thoại cũng có); Hồ sơ: vai trò tên tiếng Việt, "Lần đăng nhập cuối" đúng giờ | Bàn giao | `Profile.tsx`, `AdminLayout.tsx`, `/me` | xong `9b46204` — trưởng nhóm duyệt, thử local ✅ |
| C7 | (xong `5554c32` + `0b07528` menu điện thoại — trưởng nhóm duyệt) Web khách: menu biểu tượng tài khoản tách thành 3 mục — "Đơn hàng của tôi" (`/account`, tab Lịch sử giao dịch), "Thông tin cá nhân" (`/account#profile`), "Đăng xuất". Bấm khi đang ở `/account` thì chuyển đúng tab (trang đã nghe `hashchange`) | Trang HTML | `next-client/src/components/UserMenu.tsx` (+ `next-client/src/app/account/page.tsx` nếu cần) | xong `5554c32` + `0b07528` — trưởng nhóm duyệt |
| C8 | (user 02/12) Rà các dòng chú thích / ghi chú / câu trong hộp thoại, câu nào khó hiểu thì viết lại cho người dùng đọc là hiểu: câu ngắn, nói rõ cần làm gì, không dùng từ kỹ thuật (API, KV, D1, slug, JSON, webhook, "theo cài đặt", "độ dài", id nội bộ); giữ nghĩa và luật, không đổi hành vi. Mỗi phần lập bảng "câu cũ → câu mới" để trưởng nhóm duyệt trước khi sửa | Bàn giao (admin `client/**`, cùng lượt C2) · Trang HTML (web khách `next-client/**`) | như cột trên | Web khách: `8a154b1` — trưởng nhóm duyệt (73 câu; giữ nguyên câu chờ user: vé cứng, tên tab "Lịch sử giao dịch", Haptic 9D, VAT, 24/7). Admin: `ee203b4` + `abdccf1` + `f56a97b` (câu Soát vé sót) — trưởng nhóm duyệt, xem trên admin local ✅ |
| C8b | User trả lời câu hỏi thực tế (02/12): **có phát vé giấy** → "Đưa mã đặt vé cho nhân viên tại quầy để nhận vé và vào xem." ở trang đặt vé và trang kết quả; **VAT đã gồm** → giữ câu; **hỗ trợ** → "Hỗ trợ trong giờ mở cửa của rạp" (kèm giờ mở cửa chi nhánh nếu trang có dữ liệu) thay "24/7"; tab "Lịch Sử Giao Dịch" → **"Đơn hàng của tôi"**; **giữ "Haptic 9D"** | Trang HTML | `next-client/**` | xong `a05aa76` — trưởng nhóm duyệt |
| C9 | (02/12) Lỗi web khách: câu lỗi tiếng Việt dễ hiểu thay câu kỹ thuật / "Lỗi máy chủ nội bộ" (server không lộ chi tiết lỗi, mã trạng thái giữ nguyên), trang lỗi error / global-error tiếng Việt, đăng nhập sai báo 1 lần, 1 luật mật khẩu chung với server, hotline theo chi nhánh của đơn, giờ voucher theo giờ Việt Nam | Trang HTML | `next-client/**`, `server/routes/user/*`, `worker/src/routes/publicRouter.ts`, `userRouter.ts`, `worker/src/utils.ts` + test | xong `7422d8d` — trưởng nhóm duyệt (rà diff: mã trạng thái không đổi, câu nghiệp vụ 4xx giữ, không lộ lỗi gốc); thử local: hotline trang QR theo chi nhánh đơn, câu hộp kiểm email đúng ✅ |
| C11 | (user 02/12) Chế độ bảo trì: 2 biến Worker riêng `MAINTENANCE_SITE` (web khách) và `MAINTENANCE_ADMIN` (admin), "1" = bật, đổi trên Cloudflare có tác dụng ngay không cần build lại. Bật thì API của phần đó trả 503 `{status:'maintenance'}`; luôn chạy: webhook SePay, cron, `GET /api/maintenance` (trả `{site, admin}`). Trang bảo trì riêng cho web khách (nền tối, nút "Thử lại", tự kiểm mỗi 60 giây, tự vào lại khi tắt; khách đang ở trang QR được báo tiền chuyển vẫn được ghi nhận) và cho admin (giao diện sáng) | Trang HTML (Worker + web khách) · Bàn giao (admin) | `worker/src/**`, `worker/wrangler.toml`, `next-client/**` · `client/**` | Admin: `b553ffd` — trưởng nhóm duyệt (thử trên server riêng: 503 maintenance → trang bảo trì, "Thử lại" về lại). Worker + web khách: `8c9619e` — rà diff thấy cổng đọc đường chưa giải mã % (`/api/%61dmin/...` lọt khi bảo trì admin) và `wrangler.toml` ghi "0" làm mỗi lần deploy tắt bảo trì → giao sửa (`c.req.path` + test, bỏ 2 biến khỏi toml + `keep_vars`), cùng nit trang /maintenance kiểm ngay khi mở → sửa xong `ab81ea9`, trưởng nhóm duyệt (test đường mã hóa % trả 503; `keep_vars = true` cấp trên cùng, không còn biến bảo trì trong toml — bật / tắt trên dashboard, deploy không đổi; dry-run live + preview đạt). Còn: thử bật thật 1 lần trên preview |
| C12 | (user 02/12) Hồ sơ nhân viên hiện "Số điện thoại: Chưa cập nhật" dù đã đặt SĐT ở Tài khoản nhân viên — do Hồ sơ đọc họ tên / email / SĐT từ bản lưu lúc đăng nhập (trả lời đăng nhập không có SĐT, `/me` không trả 3 trường này). Sửa: `/me` trả họ tên / email / SĐT mới từ DB. Thêm: nhân viên tự sửa **họ tên + SĐT** của mình ở Hồ sơ (hộp thoại "Sửa thông tin", route `PATCH /api/admin/auth/me`, không cần quyền xem danh sách nhân viên, chỉ đổi 2 trường đó, kiểm SĐT như màn nhân viên, ghi nhật ký); **email không tự đổi** (là email đăng nhập + nhận OTP, chỉ siêu quản trị đổi ở Tài khoản nhân viên) | Bàn giao | `server/routes/admin/staff-auth.ts`, `worker/src/routes/admin/auth.router.ts`, `client/pages/admin/Profile.tsx`, `client/lib/api/admin.ts`, test | xong `8ecb238` — trưởng nhóm duyệt; thử admin local: Hồ sơ hiện SĐT user đã đặt, hộp "Sửa thông tin" (email mờ + câu giải thích, "Lưu" khóa khi chưa đổi), SĐT sai → báo lỗi tiếng Việt; test gồm nhân viên không có quyền nhân viên vẫn tự sửa được, CSRF, 401. Giao thêm: lúc bị buộc đổi mật khẩu chỉ cho GET /me (PATCH đang lọt), câu "Staff not found" → tiếng Việt |
| C11b | (user 02/12, khi thử bật bảo trì thật ở local) Trang hiện layout thường rồi mới nhảy sang trang bảo trì → kiểm trước lần vẽ đầu, mọi URL: web khách bằng middleware Next (gọi `/api/maintenance` có timeout + nhớ ngắn, lỗi API thì cho qua, giữ câu chuyển khoản ở trang QR); admin chờ `/api/maintenance` trước khi vẽ layout / đăng nhập (quá ~1,5 giây hoặc lỗi thì vẽ như thường) | Trang HTML (web khách) · Bàn giao (admin) | `next-client/**` · `client/**` | xong `880961b` (admin: chờ `/api/maintenance` tối đa 1,5 giây, lúc chờ chỉ nền trống) + `94ebe65` (web khách: middleware Next trả trang bảo trì 503 từ máy chủ) — trưởng nhóm duyệt; thử local bật bảo trì thật: HTML thô của `/`, `/booking`, `/qr-payment`, `/account`, `/bai-viet`, bài viết, URL không có đều là trang bảo trì (503, `Retry-After: 60`, `noindex`), file tĩnh đi qua; trình duyệt mở thẳng `/qr-payment` (375) không thấy layout trang thường, có câu chuyển khoản; admin mở thẳng `/`, `/login`, `/movies` không thấy layout (máy dò bắt được layout ở ~1 giây khi tắt bảo trì → máy dò chạy đúng); tắt bảo trì → cả 2 tự vào lại; tắt hẳn API → admin vẽ sau ~1,6 giây, trang khách có middleware vẫn trả nhanh. Ghi nhận: tắt hẳn API ở local thì trang chủ chờ rất lâu (gọi API tuần tự, không có thời hạn; trên Windows mỗi lần nối cổng đóng mất ~2 giây) — không do đợt C, trên Cloudflare Worker lỗi trả ngay; có thể thêm thời hạn cho lệnh gọi phía máy chủ sau |
| C13 | (user 02/12) Sửa hết câu chữ web khách V1–V71 (`docs/ra-soat-cau-chu-web-khach-2026-12-02.md`). User trả lời: V17 không làm trang điều khoản — nêu ngắn ngay ô tick đặt vé (không hủy / không hoàn tiền, mã dùng trong 10 ngày, đưa mã cho nhân viên tại quầy), hộp Đăng ký bỏ "Điều khoản dịch vụ và Chính sách bảo mật"; V19 "Đã bao gồm VAT" (không có phí dịch vụ); V69 ngày bài viết dd/mm/yyyy. Kèm 2 việc sót từ U: tiêu đề nhóm VR đếm theo số lượng; thời lượng trên ảnh phim nhỏ ghi "5:20" | Trang HTML | `next-client/**`, `server/routes/user/**`, `worker/src/routes/publicRouter.ts`, `userRouter.ts`, `worker/src/utils.ts`, `worker/src/maintenance.ts` | xong `b12abd9` (máy chủ), `97e0817` (đặt vé–thanh toán), `637c335` (tài khoản–đăng nhập), `92c9f1c` (trang chủ–tin tức), `12ca749` (2 việc sót) — trưởng nhóm duyệt; xem local 375: ô tick ghi điều khoản ngắn (hạn ngày lấy theo chi nhánh, mặc định 10), "Đã bao gồm VAT", "Gói vé phim 8K (1 gói)", "1 gói đã chọn". Giao thêm khổ 320 → `371a4f1`: dưới 360px nút chi nhánh chỉ còn biểu tượng; đo lại: 320 header kết thúc 308px, 360 → 349px (vẫn hiện tên chi nhánh), 375 → 359px; nút "Đặt vé ngay" vừa ở cả 3 khổ ✅ |
| C14 | (user 02/12) Bảng điều khiển "Top 5 gói vé": gói cùng tên ở 2 chi nhánh hiện 2 dòng giống nhau → thêm tên chi nhánh dưới tên gói | Bàn giao | dashboard admin + truy vấn top gói | xong `14699ac` — trưởng nhóm duyệt (truy vấn chỉ đọc thêm chi nhánh, tổng không đổi); xem admin local: 2 dòng "VÉ XEM PHIM 1 NGƯỜI" ghi "HCM \| CN Vạn Hạnh Mall" và "BD \| CN AEON MALL Bình Dương Canary" ✅ |
| C15 | (user 02/12) Sửa hết câu chữ admin A1–A80 (`docs/ra-soat-cau-chu-admin-2026-12-02.md`) + thống nhất từ; đổi 3 tên menu ("Đơn hàng", "Việc cần xử lý", "Soát vé"); email nhân viên khóa hẳn (máy chủ chặn đổi, cần email khác thì tạo nhân viên mới); bỏ "Tiền mặt"; câu captcha nhân viên khớp web khách | Bàn giao | `client/**`, `server/routes/admin/**`, `worker/src/routes/admin/**`, `server/lib/staff-auth.ts`, `worker/src/middleware.ts` | 5 nhóm xong: `5bb937f`, `8cb127f`, `6ad7797`, `41f52ff`, `b5ddb62` (1517 test). Trưởng nhóm xem admin local 1440: 19 màn tên menu = tiêu đề trang = tab ("… - Quản trị Cinesphere"), không cuộn ngang; bộ lọc chỉ "Tất cả phương thức" + "VietQR"; ô email khóa với câu đã chốt. Rà diff: 5bb937f, b5ddb62 sạch; 255 test liên quan xanh; giao sửa: nhật ký xác nhận thanh toán ghi mã đặt vé đọc trước khi có mã, câu lỗi SePay gộp hết thành "Không kết nối được" (khóa sai cũng vậy), email trống xử lý khác nhau 2 đường, mã trạng thái gói vé 403 → 500 do dò chữ, cột Excel "Mã đặt vé" ra CS… với đơn chưa thanh toán, "Tạo mới" ở Vai trò. Giao thêm: câu sót (movies.ts, posts.router.ts, "Lỗi máy chủ nội bộ" ở 2 file chung), tên tiếng Việt cho 3 vai trò mặc định (đang hiện "admin / manager / staff" ở Quyền & vai trò và form nhân viên) |
| C16–C18 | (user chọn chiều 02/12, cả 3) C16 ô ngày dd/mm/yyyy (và ngày-giờ dd/mm/yyyy HH:mm) khắp admin; C17 hotline theo chi nhánh ở chân trang, nút gọi nổi (trang bảo trì giữ số mặc định); C18 trang chủ giữ bản cũ khi API lỗi lúc dựng lại + thời hạn chờ lệnh gọi API phía máy chủ | Bàn giao (C16) · Trang HTML (C17, C18) | `client/**` · `next-client/**` | C17 `2250311` — trưởng nhóm duyệt (1 thứ tự chung: hotline chi nhánh → SĐT chi nhánh → số mặc định; liên kết gọi đúng `tel:0366431179`; dữ liệu local 4 chi nhánh cùng số nên không thấy khác khi đổi chi nhánh — dựa vào test). C18 — trưởng nhóm duyệt: trang chủ / tin tức vốn render mỗi lượt (không có bản cũ để giữ, Next chỉ lưu trả lời 200) nên chỉ thêm thời hạn 3 giây cho lệnh gọi API phía máy chủ; thử tắt hẳn API ở local: `/` 0,2 giây, `/bai-viet` 2,9 giây, `/booking` 3,5 giây (trước đó trang chủ chờ hơn 45 giây); bật lại → trang chủ có phim ngay. C16 `37706a0` — trưởng nhóm duyệt (4 kiểu ô dùng chung: ngày, tháng, ngày-giờ, giờ; thay ở hoàn tiền, Nhật ký, Bảng điều khiển, voucher, phim, bài viết, lịch chiếu; giá trị gửi API giữ định dạng cũ; test 4 múi giờ); thử admin local: bài viết gõ `011220260930` → "01/12/2026 09:30" (gửi `2026-12-01T09:30`), giờ tương lai → "Không được sau 02/12/2026 13:41" ✅. Thêm: `820e9f4` câu sót C15 (lỗi cơ sở dữ liệu: admin "Máy chủ đang gặp lỗi…", khách "Hệ thống đang bận…"), `8bfded7` tên tiếng Việt 3 vai trò mặc định, `9a4eefb` "Họ và tên" — duyệt |
| C19 | (user 02/12) Menu tài khoản đã có 2 mục riêng nên trang Tài khoản bỏ thanh tab "Đơn hàng của tôi \| Thông tin cá nhân": `/account` chỉ hiện danh sách đơn (tiêu đề "Đơn hàng của tôi"), `/account#profile` chỉ hiện thông tin cá nhân (tiêu đề "Thông tin cá nhân") | Trang HTML | `next-client/**` | xong `8172f23` + `fd073ef` (mục con "Thông tin chung") — trưởng nhóm duyệt, kiểm 1440 + 375 ✅ |
| C20 | (trưởng nhóm tự rà lại web khách sau khi user nhắc phải tự tìm) Nhãn chuyên mục bài viết thống nhất "Tin tức"; 404: tên tab "Không tìm thấy trang", 3 nút gợi ý cùng cao; giỏ hàng: đơn giá chỉ hiện khi số lượng > 1, bỏ "N gói đã chọn" lặp ở đáy; hộp đăng nhập / đăng ký: 2 lợi ích (bỏ dòng trùng), câu bên phải không lặp cột trái, hộp quên mật khẩu không hiện lợi ích | Trang HTML | `next-client/**` | xong `ed45e46` — trưởng nhóm duyệt (kiểm 375 + 1440) ✅ |
| C21 | (trưởng nhóm tự rà lại admin + user chỉ 2 chỗ: khung Soát vé màu mè, font lẫn lộn) Lỗi: tổng thời lượng "33.120000000000005p" và thời lượng số lẻ ở chi tiết khách + Soát vé; nhật ký "Soát vé — Đơn hàng" thiếu mã đặt vé; Voucher lọc ra rỗng lại ghi "Chưa có voucher nào". Lặp / khó đọc: chi tiết đơn (trạng thái 2 lần, "Tổng lượt chơi" 2 lần, số tổng to xanh, "Email tài khoản" đỏ, nhãn chi nhánh thừa), chi tiết khách ("Hoạt động" 2 lần, "EMAIL"), nhật ký email (2 giờ giống nhau), nhật ký hoạt động (2 ô ngày không nhãn, cột IP luôn "-"), Việc cần xử lý ("Tải lại", giờ kiểu khác), Soát vé (hết hạn 9 ngày tô đỏ, giá gốc gạch dù không giảm, ô nền màu); font: 54 chỗ `font-mono` → chỉ giữ cho mã / số tài khoản / nội dung CK. Khung "Phương thức / Tổng thanh toán" Soát vé làm lại kiểu thẻ trắng: xong, duyệt | Bàn giao | `client/**` | phần lớn xong: `62fa8ff` (thẻ Soát vé), `b068c7b` (thời lượng dùng chung + chi tiết khách), `f98408f` (chi tiết đơn), `ad2cdff` (nhật ký: mã đặt vé, khung "Từ — Đến", cột IP), `fcb1714` ("Không có … khớp bộ lọc" + "Bỏ lọc" nhiều màn), `ef93512` (nhật ký email, Việc cần xử lý); 1589 test. Trưởng nhóm kiểm admin local: chi tiết khách "6 phim · 33 phút 7 giây", "Hoạt động" 1 lần, "Email", SĐT font thường; nhật ký "Đơn hàng: YSV2WESC", không còn cột IP; voucher lọc rỗng → "Không có voucher khớp bộ lọc" + "Bỏ lọc" ✅. Còn: font (C24), "Bỏ lọc" ở Đơn hàng / Khách hàng / Nhật ký email, nút "Làm mới" đang xóa bộ lọc ở vài màn |
| C22 | (phiên hỏi đáp phát hiện) Kiểm SePay ở Soát vé gửi `keyword` mà API SePay không có tham số này → có thể kéo về tới 5.000 giao dịch rồi tự lọc. Sửa `002df08`: bỏ keyword, khung ngày lúc tạo đơn −1 giờ / +24 giờ (giờ VN), limit 5000; giữ lọc "chứa mã" + ≥ tiền đơn. Giao thêm: bỏ `account_number` (khách chuyển nhầm sang tài khoản chi nhánh khác sẽ không thấy). Lên preview bấm "Kiểm tra SePay" 1 đơn thật | Bàn giao | `server/routes/admin/sepay.ts` + test | làm |
| C23 | (user 02/12) Rà kỹ mẫu email (bố cục, dữ liệu, thiết kế — email xác nhận đặt vé nhiều màu cho số) — chỉ rà, báo user chọn | Phiên "Rà kỹ mẫu email" | chỉ đọc | đang rà |
| C24 | (user 02/12) Thống nhất font toàn bộ admin và web khách: chữ thường một font (Inter); mục đặc thù (mã đặt vé, nội dung chuyển khoản CS…, số tài khoản, mã giao dịch, mã voucher) giữ font riêng nhưng một kiểu chung ở mọi nơi. Web khách sửa tận gốc: Tailwind / globals.css gọi "Inter" theo tên trong khi Next tải Inter dưới tên nội bộ → chữ `font-sans` rơi về font máy; admin dọn 54 chỗ `font-mono`, web khách 10 chỗ. Mỗi bên kèm đoạn kiểm font trên các trang chính | Bàn giao (admin, sau C21) · Trang HTML (web khách) | `client/**` · `next-client/**` | Web khách xong `36789d5` + `3b5fd09`: Inter qua biến `--font-inter`, mã dùng 1 kiểu `.code-text` (Roboto Mono tải sẵn, đậm 700, giãn 0.15em) — trưởng nhóm chạy đoạn kiểm font: trang chủ 127 phần tử, đặt vé 25, tài khoản + hộp vé 108, bài viết 65, 404 + hộp đăng nhập 50 — 0 sai ✅. Admin: đang làm |
| C5 | Kiểm B9 trên live (chỉ đọc), xóa tệp `.xls` thử B13, thử A9 + hộp hết phiên ở local, dọn server / DB local | Trưởng nhóm | — | B9 live: 4 thể loại / 4 slug, **không trùng** ✅. Tệp `.xls` đã xóa ✅. A9 local: mail vé lỗi đơn #249 vẫn mở dù cùng email nhận mail đơn #250 sau đó; "Gửi lại mail vé" → mục đóng ✅. Hộp hết phiên local: phiên còn 4 phút → hộp "Phiên làm việc sắp hết hạn" đếm ngược; "Gia hạn phiên (+24h)" → báo đã gia hạn, giờ hết hạn ở trình duyệt = DB ✅ (cảnh báo chỉ có mốc 5 phút, không có mốc 1 phút riêng). Mail live: 5 mail gần nhất (từ 25/11) đều gửi được; preview có khóa Brevo bị tắt ("API Key is not enabled") — chỉ ảnh hưởng mail ở preview. Dọn server / DB local: cuối đợt |

Lên live C4: migration 0014 (chỉ thêm cột) chạy **trước** backend (code mới ghi cột mới); code cũ không biết cột nên chạy trước là vô hại.

## Rà bố cục admin (trưởng nhóm, 02/12) — user duyệt làm tất cả L1–L11, giao phiên Bàn giao

Kết quả: xong cả 11 — L1 `8fecab8`, L2–L4 `5d53c34`, L5–L6 `b487f35`, L7–L8 `4e42518`, L9–L10 `9babf4e`, L11 `28f0fe4`; trưởng nhóm rà diff và xem trên admin local khổ 1440 + 375 (7 màn không cuộn ngang trang; ô ngày gõ 02122026 → 02/12/2026 lọc đúng, 31/02 bị từ chối) ✅. L6: nhóm nút xuống hàng 2 bên phải ở 1440 khi mở thanh bên — chấp nhận. Còn thấy: Top 5 gói vé ở bảng điều khiển hiện 2 dòng cùng tên "VÉ XEM PHIM 1 NGƯỜI" (gói cùng tên ở 2 chi nhánh) — nên kèm tên chi nhánh, chưa giao.

Xem trên admin local khổ 1440px, tài khoản Super Admin và nhân viên thử. Đã giao làm luôn (user yêu cầu): C6b đổi mật khẩu vào hộp thoại; C10 bấm tên / ảnh ở thanh trên → menu "Hồ sơ" + "Đăng xuất"; Hồ sơ hiện vai trò bằng tên tiếng Việt và đúng "Lần đăng nhập cuối".

| # | Màn | Thấy gì | Đề xuất |
|---|---|---|---|
| L1 | Mọi màn | Ô đỏ "N việc cần xử lý" ở đầu thanh bên chiếm chỗ cố định, trùng với số đỏ cạnh mục "Đơn cần xử lý" | Bỏ ô lớn, giữ số đỏ cạnh menu (hoặc thu ô thành 1 dòng gọn) |
| L2 | Bảng điều khiển | Khung "Phân tích thu chi" ghi "CỔNG SỐ 1 / TỔNG THU CỔNG 1 / GIAO DỊCH CỔNG 1" trong khi chỉ có 1 cách thanh toán (VietQR) | Đổi thành "Doanh thu" / "Số đơn", bỏ chữ "cổng" |
| L3 | Bảng điều khiển | Vòng tròn ghi "TỔNG 25717k" | Ghi "25,7 triệu" |
| L4 | Bảng điều khiển | Nút thời gian xếp "Năm · Ngày · Tháng"; khung Top 5 xếp "Tuần · Tháng · Năm" | Cùng một thứ tự: Ngày · Tuần · Tháng · Năm |
| L5 | Danh sách phim | Thời lượng hiện "8.36'" (số lẻ phút); web khách lại ghi "5 phút 30 giây" | Hiện "8 phút 22 giây" như web khách; ô nhập thời lượng nói rõ đơn vị |
| L6 | Danh sách phim | Thanh lọc tách 2 hàng, nút "Làm mới" lẻ một mình ở hàng 2 | Gom vào 1 hàng (hoặc đưa "Làm mới" lên đầu trang như các màn khác) |
| L7 | Hóa đơn & đơn hàng | Tên menu "Hóa đơn & đơn hàng" nhưng tiêu đề trang "Lịch sử giao dịch" | Thống nhất một tên |
| L8 | Hóa đơn & đơn hàng | Ô ngày hiện "mm/dd/yyyy" (kiểu Mỹ) | Ngày kiểu Việt Nam dd/mm/yyyy |
| L9 | Soát vé | Ô tìm và hộp hướng dẫn hẹp hơn hàng tiêu đề (nút "Làm mới" lệch xa bên phải) | Cùng một bề rộng |
| L10 | Cấu hình hệ thống | Khi tắt 2FA nhân viên thì các ô "Hết hạn sau / Độ dài mã" mờ không sửa được, nhưng từ C6 mã đổi mật khẩu dùng chính các số này; thẻ nhân viên cũng không có ô "Chờ giữa 2 lần gửi" (C6 đang dùng) | Luôn cho sửa; thêm ô "Chờ giữa 2 lần gửi" ở thẻ nhân viên; đơn vị "ký tự" → "số" |
| L11 | Quản lý tệp media | Thư viện tệp đang có phải bấm "Thư viện media của website" mới thấy; nửa phải trống lớn khi chưa chọn tệp | Khi chưa chọn tệp, nửa phải hiện danh sách tệp của vị trí đang chọn |

Ghi chú: mục chữ khó hiểu (ví dụ "Áp dụng cho file mới; file thay thế giữ chi nhánh của file cũ" ở màn media, "Nếu khách thanh toán qua Ngân hàng, tìm nội dung có mã CS…" ở Soát vé) nằm trong C8.

## Rà giao diện web khách (trưởng nhóm, 02/12) — user duyệt làm tất cả U1–U14 (U10: viết hoa chữ đầu kiểu tiếng Việt), giao phiên Trang HTML

Kết quả: xong cả 14 — `ef12d6c` (luồng đặt vé: U2 U4 U5 U7 U8 U11 U12 U14, U10 các trang này), `0d911fe` (Tài khoản: U3 U9 U10), `4919a7a` (trang chủ / tin tức: U1 U6 U13 U10). Trưởng nhóm thử lại trên web local (đơn thử #255 `@example.com`, chuyển khoản SePay giả), đo bằng script: 375px — nút "ĐẶT NGAY" nằm trong thẻ, giá dưới nhãn; dòng bản quyền nằm trên thanh "Đặt vé ngay"; thanh bước không dính số; "(1 gói)" / "1 GÓI"; chữ mờ voucher phông thường; hotline 1 dòng (nowrap); bấm xác nhận → 2 nút hộp khóa tới khi sang trang QR; giỏ trống không còn thanh bước / "0 dịch vụ" / "Chỉnh sửa giỏ hàng"; trang thành công "5 phút 20 giây", "Bạn vui lòng…"; hộp "Xem vé" không chữ nào xuống dòng / đè, "MÃ ĐẶT VÉ" + 1 dòng, "Trải nghiệm VR"; ghi chú Tài khoản bỏ "*", dòng luật ẩn khi không có đơn chờ. 1440px — "TICKET" không đè nhãn (nhãn xuống dưới); tiêu đề tin tức dùng phông của web. Không trang nào cuộn ngang ✅. Còn để lại (phiên Trang HTML báo): nhãn "{n}'" trên ảnh nhỏ ở trang đặt vé (quá nhỏ cho "5 phút 20 giây"); tiêu đề nhóm VR đếm số dòng, không đếm số lượng.

Xem web khách local (code `main` sau C9 / C8b), chụp cả trang (cuộn dọc hết, kiểm cuộn ngang) ở khổ máy tính 1440px và điện thoại 375px: trang chủ, tin tức + bài viết, giỏ hàng trống, đặt vé, hộp kiểm email, trang QR, trang thanh toán thành công, đăng nhập, Tài khoản (2 tab, hộp "Xem vé"), menu tài khoản. Đơn thử local #252–#254 (`@example.com`, chuyển khoản SePay giả). Khổ 375px không có trang nào bị cuộn ngang.

| # | Màn | Thấy gì | Đề xuất |
|---|---|---|---|
| U1 | Trang chủ, khối VR (điện thoại) | Nút "ĐẶT NGAY" tràn ra ngoài thẻ 26px, bị cắt chữ; "GIÁ 1 LƯỢT" dính sát giá ("GIÁ 1 LƯỢT100.000đ") hoặc xuống 2 dòng | Thu nút / bỏ chữ thừa cho vừa thẻ; nhãn giá và số giá xếp 2 dòng rõ ràng |
| U2 | Đặt vé → QR (điện thoại) | Thanh bước: chữ bước đang ở chạm vào vòng số bước sau ("Thanh toán4", "Thông tin 3") | Chừa khoảng cách / rút chữ trên điện thoại |
| U3 | Tài khoản → "Xem vé" | Máy tính: chữ "TICKET" đè lên nhãn "Còn hiệu lực". Điện thoại: tiêu đề, nhãn và giá xuống dòng ("Còn hiệu / lực", "72.000 / đ"). Nhãn "MÃ ĐẶT VÉ: ĐƯA MÃ NÀY CHO NHÂN VIÊN…" chữ hoa giãn rộng 3 dòng, lặp ý với dòng dưới; mục "CHI TIẾT ĐƠN" chỉ ghi "VR" | Sửa chỗ đè / xuống dòng; nhãn chỉ "MÃ ĐẶT VÉ", một dòng hướng dẫn bên dưới; "CHI TIẾT ĐƠN" ghi "Trải nghiệm VR" / "Gói vé phim" |
| U4 | Thanh toán thành công | Thời lượng phim ghi số lẻ phút "(5.34p)", "(4.53p)" | Ghi "5 phút 20 giây" như các chỗ khác (cùng ý L5) |
| U5 | Đặt vé, thành công | Gói "Vé xem phim nhóm 2 người" lại ghi "Vé xem phim 8K (1 vé)" / "1 VÉ" | Ghi "1 gói" |
| U6 | Trang chủ (điện thoại) | Thanh "Đặt vé ngay" dính đáy che dòng bản quyền cuối trang | Chừa khoảng trống cuối trang bằng chiều cao thanh |
| U7 | Trang QR (điện thoại) | Số hotline bị bẻ đôi "036 643 / 1179" | Giữ số trên một dòng |
| U8 | Đặt vé | Chữ mờ "NHẬP MÃ GIẢM GIÁ" dùng phông chữ máy đánh chữ, dấu tiếng Việt hoa bị vỡ | Chữ mờ dùng phông thường (mã gõ vào vẫn phông cũ) |
| U9 | Tài khoản | 2 dòng ghi chú bắt đầu bằng "*", chữ nghiêng nhỏ; dòng luật tự xác nhận chuyển khoản hiện cả khi không có đơn chờ thanh toán | Bỏ "*"; dòng luật chỉ hiện khi có đơn đang chờ thanh toán |
| U10 | Nhiều màn | Viết hoa kiểu tiếng Anh: "Xác Nhận Đơn Hàng", "Thông Tin Nhận Vé", "Số Điện Thoại", "Thông Tin Cá Nhân" (menu lại ghi "Thông tin cá nhân") | Viết hoa chữ đầu câu kiểu tiếng Việt cho thống nhất (cần user chọn) |
| U11 | Thanh toán thành công | "Quý khách vui lòng…" trong khi cả web xưng "bạn" | Đổi thành "bạn" |
| U12 | Giỏ hàng trống (`/booking`) | Thanh bước vẫn đánh dấu "Giỏ hàng" xong, "0 dịch vụ đã chọn", 2 nút "Chỉnh sửa giỏ hàng" / "Mở giỏ hàng" cùng ý | Giỏ trống thì ẩn thanh bước, nhãn số dịch vụ và nút "Chỉnh sửa giỏ hàng" |
| U13 | Tin tức, bài viết | Tiêu đề trang tin dùng phông khác phần còn lại (gọi tên phông "Inter" không được tải); bài viết gắn nhãn "BÀI VIẾT" trong khi danh sách ghi chuyên mục "Cinesphere News" | Dùng đúng phông của web; nhãn theo chuyên mục |
| U14 | Đặt vé → QR | Bấm "Đúng, tiến hành thanh toán" xong vài giây mới sang trang QR, không có dấu hiệu đang chạy (ở local có thể do biên dịch lần đầu) | Kiểm lại trên preview; nếu vẫn chậm thì nút hiện "Đang tạo đơn…" |

Nội dung (sửa trong admin, không phải code): gói "Vé xem phim 1 người" có mô tả "vé 1 người" viết thường; trong 7 gói VR chỉ "VR ATTACK" có mô tả. Đã xem và ổn: thanh menu đổi mục khi cuộn, hộp đăng nhập, hộp kiểm email trước khi tạo đơn, menu tài khoản 3 mục, tab Thông tin cá nhân, trang 404.

## Thử toàn đợt C ở local (trưởng nhóm, 02/12/2026)

Code `main` tới `53c442f`: tsc gốc + web khách sạch; vitest 1500 đạt / 1 bỏ qua; CRLF đủ. Kiểm dữ liệu local: `check-payments` không lỗi, dòng đơn khớp (220 đơn), chi nhánh chưa gắn 0. Bảo trì thật: chạy worker local với `MAINTENANCE_SITE=1`, `MAINTENANCE_ADMIN=1` → `/api/maintenance` trả `{site:true, admin:true}`; API khách, API admin và đường mã hóa `/api/%61dmin/...` đều 503; webhook SePay vẫn ghi tiền (dòng thử chưa khớp, local); trang bảo trì web khách (1440 + 375, gọn 1 màn) và admin hiện đúng; tắt bảo trì → cả 2 tự vào lại. Thấy giật layout trước khi hiện trang bảo trì → C11b. Email trên trang bảo trì là email mặc định của web (API đóng nên không đọc được email chi nhánh) — giữ.

## Kiểm toàn bộ lần cuối ở local (trưởng nhóm, 02/12/2026 chiều)

Code `main` tới `82a28ca` (đủ C1–C18, L1–L11, U1–U14, V1–V71, A1–A80, các sửa sau rà code): tsc gốc + web khách sạch; vitest 1566 đạt / 1 bỏ qua; CRLF (1 tệp chỉ lệch ở bản làm việc, Git lưu đúng); kiểm dữ liệu local: `check-payments` không lỗi, dòng đơn khớp, chi nhánh chưa gắn 0. Trình duyệt: web khách 1440 — trang chủ → gói VR → đặt vé (ô tick có điều khoản ngắn, "Đã bao gồm VAT") → QR (hotline chi nhánh) → chuyển khoản SePay giả → "Kết quả thanh toán" mã `YSV2WESC`, "1 LƯỢT"; 375 — Tài khoản "Còn hiệu lực (còn 10 ngày)"; admin — Đơn hàng có đơn mới trạng thái "Chưa dùng", Soát vé tra mã → "Cho khách vào" (hộp xác nhận) → "Vé đã dùng"; 18 màn admin ở 375 không cuộn ngang. Còn sửa nhỏ cuối: tiền ở admin chưa thống nhất "X đ" (Soát vé "80.000₫" / "80.000đ", hoàn tiền, Excel), "Phương thức vietqr" chữ thô → giao Bàn giao. Đơn thử local mới: #255, #256 (`@example.com`).

## Thử trên giao diện ở local (trưởng nhóm, 01/12/2026 chiều, sau khi user về)

User giao: thử kỹ trên trình duyệt ở local trước, xong hết mới đưa preview và review lại toàn bộ. Cách làm: DB local dựng lại từ bản sao preview `db_backup/preview-20261201-1625-before-batch2.sql` (đã có 0013; DB local cũ để ở `worker/.wrangler/state-backup-2026-12-01T09-40-08-018Z`); code `main` = `7becff3`; worker / admin / web khách local; thao tác trên Chrome của user (cửa sổ admin local đăng nhập Super Admin local, các cửa sổ khách / nhân viên thử tách riêng). Dữ liệu thử đều `ZZ…` / `@example.com` (mail local gửi thật, chỉ tới `example.com`). Mã OTP thử đọc / dò từ DB local. Không đụng preview / live.

| Mục | Kết quả trên giao diện local |
|---|---|
| B3 | Form gói: giá 0đ → "Giá niêm yết của gói phải lớn hơn 0đ", không lưu ✅ |
| B1 | Gói thử: xóa trắng mô tả / thể loại VR / thời lượng → đọc lại NULL ✅ (gói thử xóa mềm) |
| B2 | Phim đang tắt có gói chọn: sửa tên lưu được ✅; tắt phim đang bật có gói chọn vẫn bị chặn, nêu tên gói ✅ |
| B12, B16 | Ô tìm "Tìm tên hoặc mô tả phim..." (tìm cả mô tả) ✅; bật "Chỉ hiện đang chiếu" → 18, tắt → 19 ✅ |
| B10, A7 | Tạo nhân viên email "  ZZ-Local-Staff@Example.COM " → lưu `zz-local-staff@example.com`, trùng khác hoa → 400 ✅; hộp mật khẩu ghi "đã được gửi vào email" ✅ |
| A5 | Đăng nhập mật khẩu tạm (gõ email HOA) → chỉ màn "Đổi mật khẩu lần đầu"; API khác 403 `force_password_change` ✅; đổi xong dùng bình thường ✅ |
| A4 | Khóa nhân viên → phiên đang mở 401 ngay; mở khóa → phiên cũ vẫn 401 ✅ |
| B11 | Hộp xóa nhân viên / vai trò ghi "có thể khôi phục" ✅ |
| B24 | Super Admin tự đổi tên ✅; kèm vai trò / tự gỡ cờ → 400 ✅ (chỉ qua API, chưa có màn) |
| B29, B19, B35 | Xóa trắng mô tả vai trò → NULL ✅; vai trò chỉ còn nhân viên đã xóa → xóa được ✅; khôi phục nhân viên bỏ vai trò đã xóa, gán vai trò đã xóa → 400 ✅ |
| B5, B6 | Cài đặt OTP khách 4 số / 10 phút / 60 giây: hộp đăng ký và hộp 2FA đăng nhập đều 4 ô, đếm 10:00, gửi lại 60 giây ✅; mã OTP lưu `customer-otp:<tài khoản>:<mã>` ✅; mail 2FA tới email đã lưu ✅ (cài đặt đã trả về 6 / 5 / 30, tắt 2FA) |
| A2 | Đã đăng nhập, ô email ghi email khác → đơn #249 thuộc tài khoản đang đăng nhập ✅; chưa đăng nhập, gõ email tài khoản viết HOA → đơn #250 gắn tài khoản đó ✅ |
| A10, B30 | Voucher thử 1 lượt / khách: đơn 1 áp được ("Áp mã thành công…", không tên Sale); đơn 2 (đăng nhập) và đơn khách vãng lai cùng email → từ chối ngay lúc áp ✅ |
| B4, B20 | Ẩn / đóng chi nhánh Bình Dương khi có đơn chờ thanh toán → thông báo "Có 1 khách hàng đang thực hiện thanh toán", API 400 ✅ |
| B33, `ef728b3` | SePay giả: đúng tiền vào tài khoản lạ → đơn trả tiền + "Sai tài khoản chi nhánh" kèm "TK nhận"; chuyển dư → "Chuyển dư tiền" + "TK nhận"; khoản không mã → "Chuyển khoản chưa khớp" có "TK nhận" ✅ |
| B32 | Ngày hoàn trước ngày tiền về → "Ngày hoàn không được trước ngày nhận tiền (01/12/2026)." ✅; API `refund_amount: "20000.5"` → "Số tiền hoàn phải là số nguyên lớn hơn 0." ✅; hoàn 28.000đ hợp lệ lưu được ✅ |
| B34 | Gán khoản chưa khớp vào đơn đã thanh toán → báo lỗi (409), không "Đã gán" ✅ |
| Bỏ qua / Đã xử lý | Bỏ qua kèm hoàn 50.000đ ✅; dòng sai tài khoản chỉ ghi chú, không có ô hoàn ✅ |
| B14, B17 | Chi tiết đơn #249: "Tạo bởi: Khách (đặt trên web)", "Cập nhật bởi: Super Admin Cinesphere (xác nhận thanh toán)", "Xác nhận thanh toán tay: Super Admin Cinesphere", dòng tiền có "Đã hoàn 28.000 ₫" ✅ |
| A3 | Trang tài khoản gọi `pageSize=100`, hiện đủ 2 đơn (cả đơn đặt khi chưa đăng nhập) ✅ |
| A8 | Đổi mật khẩu: "Các thiết bị khác đã được đăng xuất.", phiên hiện tại vẫn dùng được ✅ |
| A6 | 5 lần sai → lần sau (kể cả đúng mật khẩu) "Bạn đã nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút." ✅ |
| B7, B31 | Quên mật khẩu gõ "ZZ-KHACH-LOCAL@Example.COM" → mail tới `zz-khach-local@example.com`, nhật ký `user_id` = users.id (67, không phải account 66) ✅ |
| B26 | Bài nháp giữ ngày đăng 20/11 09:30, form sửa hiện lại đúng ✅ (bài thử xóa) |
| B25 | Thêm banner thứ 2 vào "Banner trang chủ" → 400 "Mục Banner trang chủ đã có dữ liệu…" ✅ |
| A12 | Local không có Cloudinary: lưu phim kèm ảnh mới → "Chưa cấu hình nơi lưu ảnh (Cloudinary)…", ảnh cũ giữ nguyên, không lưu base64 ✅ |
| A11 | Tab mail lỗi hiện cả mail lỗi chưa xử lý từ 30/11 ✅ |

Chưa thử được ở local (dựa vào test tự động / preview): A1 và B27 (local tắt Cloudinary; A1 đã kiểm trên preview: ký upload `unique_filename=true`, `overwrite=false`), A9 (cần mail gắn đơn gửi lỗi), B13 (bấm xuất tải tệp về máy — chưa tải), B18 và B23 (không có chi nhánh đã xóa).

Điểm nhỏ thấy khi thử — **user chọn sửa (01/12)**, trưởng nhóm sửa ở `67c89ce`, thử lại trên giao diện local đạt: N1 hộp xác nhận đơn chuyển dư báo "Không được lớn hơn phần tiền dư (20.000 ₫)."; N2 chi tiết đơn #250 sau "Đã xử lý" dòng tiền hiện "Cập nhật bởi: Super Admin Cinesphere (xử lý khoản tiền)" (`audit_logs.entity_id` trên D1 lưu dạng chữ — so cả số lẫn chữ); N3 hộp OTP hiện "zz-khach2@example.com" khi gõ "ZZ-KHACH2@Example.COM", hộp tạo nhân viên hiện email đã chuẩn hóa. Thêm khi thử lại: khách vãng lai đặt đơn #251 bằng email chữ hoa rồi đăng ký → đơn tự gắn vào tài khoản mới (A2, nhận đơn cũ) ✅. Mô tả ban đầu:
- N1. Hộp "Xác nhận vé" đơn chuyển dư: nhập hoàn lớn hơn phần dư thì báo "Không được lớn hơn số tiền đã nhận (28.000 ₫)" — 28.000 là **phần dư**, câu nên là "phần dư".
- N2. Chi tiết đơn #250: "Đã xử lý" ở dòng tiền sai tài khoản không hiện ở "Cập nhật bởi" (nhật ký ghi cho khoản tiền, không ghi cho đơn); ghi chú vẫn hiện ở dòng tiền.
- N3. Hộp "Tài khoản nhân viên đã được tạo" và hộp OTP khách hiện email như người dùng gõ (hoa / khoảng trắng), dù hệ thống lưu và gửi tới email đã chuẩn hóa — chỉ là chữ hiển thị.
- Môi trường: `node_modules/.bin` ở checkout chính bị mất (gói vẫn đủ) — nhiều khả năng do lúc dọn worktree agent; trưởng nhóm tạo lại bằng `npm rebuild --ignore-scripts` (không cài thêm gói).

Dữ liệu thử còn trong DB local (chỉ local): tài khoản khách `zz-khach-local@example.com` (mật khẩu thử), đơn #249 / #250, 3 dòng tiền SePay giả, nhân viên thử #7 / #8 (đã xóa mềm), vai trò thử #4 (đã xóa), gói #43 / bài #4 / voucher `I5655Y` (đã xóa). Muốn sạch thì dựng lại DB local từ bản sao như trên.

## C — Không sửa (đã xét, giữ nguyên)

Ảnh bài viết trùng tên bị xóa (không xảy ra: ảnh base64 có tên ngẫu nhiên; A1 sửa xong càng an toàn); hủy đơn hiện "Đã hủy" thay "hết hạn" (hiếm, tải lại là đúng); mail gửi lại đánh dấu xong trước (lỗi thì tự có mục mới); suất phim đang tắt vẫn đổi giờ (có thể cố ý); nhật ký sao chép lịch / 2 dòng khi 2 người cùng xử lý (vô hại); số lượt đặt trang Khách hàng (sẽ khớp hơn sau A2); cột `movies.branch_id` / `ticket_packages.branch_id`, thời gian trên bảng nối (để); 15 mục phiên Trang HTML đã xếp là không phải lỗi.

## Quyết định chờ user

(Trưởng nhóm ghi các quyết định nghiệp vụ đã tạm chọn khi user vắng, để user xem lại.)

**User chốt 02/12/2026:** (1) A2 — giữ: đơn thuộc tài khoản đang đăng nhập; (3) khôi phục voucher — giữ: bật lại; (4) "Chuyển khoản chưa khớp" — **chỉ chi nhánh mình** (mục mới B36, sửa code); thử B13 và B27 trên preview — cho phép. (6) cột mô tả nhật ký — **để sau** (không làm trong đợt này). Còn chờ: (7) user chạy lệnh kiểm thể loại trùng trên live, lên live.

1. **A2 — đơn của khách chưa đăng nhập gắn tài khoản nào** (tạm chọn 01/12):
   - Khách đã đăng nhập: đơn thuộc tài khoản của phiên, dù ô email gõ email khác (ô email chỉ là nơi nhận vé).
   - Khách chưa đăng nhập: đơn thuộc tài khoản có email trùng email gõ (không phân biệt hoa thường / khoảng trắng); không có thì đơn không gắn tài khoản.
   - Khi khách đăng ký (đã qua mã OTP gửi về email đó), các đơn cũ cùng email chưa gắn tài khoản được gắn vào tài khoản mới.
   - Lý do: vé và mail đơn vốn đã gửi tới email gõ, nên gắn đơn vào tài khoản của chính email đó không cho ai thấy thêm gì; không gắn theo email cho người đang đăng nhập bằng tài khoản khác (tránh lộ đơn sang tài khoản người khác); gắn đơn cũ chỉ sau khi email đã xác minh bằng OTP (người lạ không đăng ký email của người khác để xem đơn được); không xóa / tách đơn nào nên không mất đơn của khách. `user_id` trình duyệt gửi lên bị bỏ qua.
   - User xem lại: có muốn khách đăng nhập mà gõ email khác vẫn thấy đơn trong tài khoản của email đó không (hiện: không).
2. **Thứ tự lên live của `632ad1c`**: migration 0013 chạy **trước** backend (review: code mới chạy khi chưa có bảng thì đọc vẫn lùi về KV, nhưng bấm Lưu cài đặt trả 500 `no such table: app_settings` và không ghi KV; code cũ không đụng bảng mới nên chạy 0013 trước là vô hại), rồi `node scripts/copy-settings-to-d1.cjs --remote` (chạy lại được, không ghi đè dòng đã có).
3. **Khôi phục voucher luôn bật lại** (`3e7379b`, giữ như đã làm): voucher bị tắt rồi mới xóa, khôi phục xong dùng được ngay — giống phim, gói, chi nhánh. User xem lại nếu muốn khôi phục giữ trạng thái tắt.
4. **"Bỏ qua" chuyển khoản chưa khớp không giới hạn chi nhánh** (`unmatched-transfers.ts:173`, có từ trước; từ 13a0a7d nhân viên chi nhánh nào cũng ghi được tiền hoàn cho mọi khoản): tạm giữ nguyên — khoản chưa khớp chưa thuộc đơn nào nên chưa có chi nhánh; giới hạn theo tài khoản nhận là đổi thiết kế. User chọn: (a) giữ, (b) nhân viên chi nhánh chỉ thấy / bỏ qua khoản vào tài khoản của chi nhánh mình, khoản vào tài khoản lạ chỉ Super Admin.
5. **Không sửa (ghi lại)**: các bảng dựng lại ở 0010 / 0012 có AUTOINCREMENT nên `sqlite_sequence` về max(id) — id của dòng đã xóa ở cuối có thể dùng lại (đã chạy trên live, vô hại với dữ liệu hiện có); `audit_logs.ip_address` không giới hạn độ dài (header do Cloudflare đặt).
6. **Câu mô tả trong nhật ký thao tác** (review `652f096`): `audit_logs` không có cột mô tả; khi có giá trị cũ / mới thì câu như "Gỡ quyền Super Admin" không được lưu (thay đổi vẫn thấy trong old/new values). Muốn giữ câu cần migration thêm cột — chưa làm, user quyết.
7. **B9 trên live — kiểm thể loại trùng tên** (trưởng nhóm không đọc được DB live: hệ thống chặn lệnh): code đã gộp tên chỉ khác hoa / thường từ trước; dữ liệu cũ có cặp trùng hay không thì user chạy (chỉ đọc): `npx wrangler d1 execute cinema-db --remote --command "SELECT lower(trim(name)) AS ten, COUNT(*) AS so FROM genres GROUP BY ten HAVING so > 1"` (trong thư mục `worker`). Có cặp trùng thì chỉ báo, không gộp tự động.
8. **Các mục kiểm trên preview cần đăng nhập / tạo dữ liệu thử** (nhân viên thử, gói thử, bài thử, tài khoản khách thử, đăng nhập sai 5 lần…): các phiên không làm bằng phiên đăng nhập của user. Danh sách + tiêu chí đạt: shared notes `preview-checklist.md` (mục [NV] / [KH]).

## Báo cáo cuối cho user (trưởng nhóm, 01/12/2026)

> **ĐÃ LÊN LIVE 02/12/2026 ~09:00** (user duyệt từng bước): sao lưu `db_backup/live-20261202-0847-before-batchAB.sql` + bookmark → migration 0013 → backend `bae68738` → admin `93e28ec0` (build có `.env`) → `copy-settings-to-d1.cjs --remote` → push `main` `3e7379b..9d2e0b9` → web khách `bec49adf`. Kiểm: API 200 / 401 đúng chỗ, 3 script live sạch (212 đơn). Biên bản: `docs/ke-hoach-tai-cau-truc-chi-nhanh.md` 12.21. Các bước "lên live đề xuất" bên dưới đã làm xong. Dọn máy (user duyệt 02/12): gỡ cây `.claude/worktrees/preview-deploy` (gỡ junction `node_modules` trước; bản sao `.env` trong cây đi theo) và worktree `agent-ac721bc75c912f491`; xóa 7 nhánh cục bộ `worktree-agent-*` (chưa từng push; nội dung đã vào `main` — đầu nhánh lúc xóa: `89baeb9`, `d00c78b`, `119265a`, `ac21169`, `4117594`, `924bc0a`, `25a932c`, lấy lại được bằng `git branch <tên> <mã>` khi git chưa dọn); `node_modules/.bin` của checkout chính còn nguyên.

**Đã sửa** (tất cả trên `main` ở local, chưa push `main`; mỗi commit trưởng nhóm đọc diff + chạy `tsc` root / web khách + `vitest --exclude ".claude/**"` + kiểm CRLF):

| Commit | Nội dung |
|---|---|
| `e0cc882` | A1 tải lên Cloudinary không ghi đè tệp trùng tên; A12 tải ảnh lỗi thì báo lỗi, không lưu base64 |
| `c383fab` | A9 mail lỗi chỉ "xong" khi đúng đơn gửi lại được; A11 mail lỗi chưa xử lý không bị cắt 60 ngày; A3 trang tài khoản tải đủ đơn |
| `9108bcf`, `90b8407` | A2 đơn gắn tài khoản của phiên / email không phân biệt hoa thường / đăng ký nhận đơn cũ; A10 áp mã kiểm lượt ngay lúc áp |
| `50c0e42` | A6 giới hạn đăng nhập sai của khách; A8 đổi mật khẩu giữ thiết bị hiện tại |
| `6dcad4a` | B7, B31 quên mật khẩu gửi tới email đã lưu, nhật ký đúng người, không mailer thì ghi lỗi |
| `3b77056` | A4 khóa / xóa nhân viên thu hồi phiên; A5 mật khẩu tạm chỉ gọi được API đổi mật khẩu; A7 email nhân viên không phân biệt hoa thường |
| `d9f62ff` | script `migrate-branch-links.cjs check` hết đọc cột đã bỏ ở 0010 (trưởng nhóm sửa) |
| `2316eaf` | B6 mã OTP khách theo tài khoản (hết 500 khi trùng mã); mail 2FA tới email đã lưu; B21 voucher đã xóa không sửa / bật được; B22; B30 bỏ tên Sale khỏi phản hồi áp mã (B8, B9 đã sửa từ trước) |
| `d701869` | B1 xóa trắng ô gói vé; B2 lưu phim đang tắt; B3 chặn giá ≤ 0; B12, B16 |
| `aa9e92a` | B23 suất ở chi nhánh đã xóa; B25 giới hạn media ở server; B26 nháp giữ ngày đăng; B27 gỡ ảnh bài viết xóa trên Cloudinary |
| `652f096` | B10, B11 chữ hộp thoại; B19 xóa vai trò chỉ đếm nhân viên chưa xóa; B24 Super Admin tự sửa tên / SĐT, gỡ cờ Super Admin người khác (giữ ≥ 1); B29 |
| `0a48861` | B13, B14, B15, B17, B18; B32 số tiền hoàn chỉ số nguyên, ngày hoàn không trước ngày tiền về; B33 tra tài khoản lỗi không im lặng + hiện tài khoản nhận; B34 hết báo "đã gán / đã xác nhận" giả |
| `d9a13f7`, `785b548`, `22ecf20` | B35 vai trò đã xóa không cho quyền; tạo / sửa nhân viên từ chối vai trò không tồn tại / đã xóa |
| `ee80696` | B4 ẩn chi nhánh kiểm khách đang thanh toán; B20 lỗi 400 / 404 thay 500; B28 không tạo dòng tài khoản ngân hàng rỗng |
| `ef728b3` | "Đơn cần xử lý": tài khoản nhận mỗi dòng tiền; ngày hoàn không trước ngày tiền về |
| `7becff3` | B5 hộp OTP khách theo cài đặt (4–8 số, hạn, chờ gửi lại) qua GET `/api/otp/settings` |
| `67c89ce` | Sau khi thử trên giao diện local: N1 câu giới hạn tiền hoàn ghi "phần tiền dư"; N2 "Cập nhật bởi" tính cả thao tác trên dòng tiền của đơn; N3 hộp tạo nhân viên / hộp OTP hiện email đã chuẩn hóa |
| `eb202c0`, `1134347`, `570a9bf`, `b67c34e` | Tài liệu `docs/luong-du-lieu.html` theo `67c89ce`, `59a64c7`, `54f0f65`, `9e97d50` (phiên Trang HTML; trưởng nhóm duyệt) |
| `9e97d50` | (02/12) Xóa tệp trên Cloudinary chạy hết sau khi trả response (`waitUntil`): B27 gỡ ảnh bài viết thật sự xóa ảnh; áp cho mọi chỗ xóa tệp cũ |
| `54f0f65` | (02/12) B36 "Chuyển khoản chưa khớp" theo chi nhánh (user chốt): nhân viên chỉ thấy / đếm / gán / bỏ qua khoản vào tài khoản chi nhánh mình; tài khoản lạ chỉ Super Admin |
| `59a64c7` | (02/12) N4 từ chối xóa chi nhánh trả 400 thay 500; N5, N6 hộp xóa chi nhánh / vai trò (trang chi tiết) ghi "có thể khôi phục"; thụt dòng import |
| `4c0b028` | Tài liệu: `docs/luong-du-lieu.html` ghim nhãn vào `7becff3` (5.268 nhãn), viết lại 292 câu theo các sửa đợt A / B (chỉ docs) |

Kèm từ trước, cũng chờ live: `632ad1c` (cài đặt sang bảng D1 `app_settings`, migration 0013; OTP nhân viên theo cài đặt).

**Preview:** đợt 1 `22ecf20` đạt (xem mục "Preview" ở trên); đợt 2 `7becff3` đạt (backend `8b083d6d`, admin `aada957f`); đợt 3 `279a2b4` lên xong (backend `b41416ef`, admin `e5446e9c`, 3 script 0 lỗi), review kỹ để 02/12. Nhánh `preview` = `279a2b4`; `main` ở local = `67c89ce` (+ docs), **chưa push**; live vẫn ở `3e7379b` + chờ 0013.

**Còn lại / chưa làm:** mục 4, 6, 7, 8 ở "Quyết định chờ user"; các mục C (đã xét, không sửa). Dọn máy: worktree agent đã gộp đã gỡ (trừ `agent-ac721bc75c912f491` đang bị khóa bởi công cụ agent); cây `.claude/worktrees/preview-deploy` (tại `7becff3`) giữ để deploy live từ cây sạch; các nhánh cục bộ `worktree-agent-*` (chưa từng push, đã gộp vào `main` bằng cherry-pick nên chỉ xóa được bằng `git branch -D`) để user quyết xóa.

**Các bước lên live đề xuất** (mỗi bước user đồng ý trước; web vắng thì làm lúc nào cũng được):
1. Sao lưu live (chỉ đọc): export `cinema-db` → `db_backup/live-<ngày-giờ>-before-batchAB.sql` + bookmark Time Travel; nạp thử vào DB local, so số dòng / tiền; kiểm 0 đơn `pending`.
2. Migration **0013** (chỉ tạo bảng `app_settings`): `npx wrangler d1 migrations apply cinema-db --remote` (trong `worker`); `migrations list` không còn gì chờ.
3. Chép cài đặt: `node scripts/copy-settings-to-d1.cjs --remote` (đọc KV, ghi đúng 1 dòng, chạy lại không ghi đè).
4. Từ một cây sạch đúng commit sẽ push (`git status` sạch; **copy `.env` của checkout chính vào cây trước khi build admin** — thiếu thì admin live hỏng tải ảnh): backend `npm run deploy:prod` rồi **ngay** admin `npm run pages:deploy:prod` (bắt buộc cùng lúc vì chữ ký tải ảnh của `e0cc882`; ai đang mở admin cần tải lại trang).
5. Push `main` (fast-forward, không force) → web khách live tự build (trang tài khoản, áp mã, hộp OTP).
6. Kiểm: `node scripts/check-payments.cjs --remote`, `node scripts/migrate-order-lines.cjs check --remote`, `node scripts/migrate-branch-links.cjs check --remote`; API khách 200; webhook không khóa 401; GET `/api/otp/settings` đúng 3 số; màn Cài đặt lưu được.
7. Sơ đồ DB: thêm bảng `app_settings`.
Khôi phục nếu cần: deploy lại backend / admin của `3e7379b` (code cũ không đọc `app_settings`, nên không cần quay DB); chỉ Time Travel về bookmark bước 1 khi dữ liệu sai.
