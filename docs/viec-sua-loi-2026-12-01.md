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
| A1 | Tải media trùng tên tệp ghi đè tệp cũ trên Cloudinary (use_filename + overwrite) rồi mới bị 403 | Bàn giao (agent) | worker/src/utils.ts, site-media.router.ts, admin-helpers.ts, client upload | đang làm |
| A2 | Đơn gắn tài khoản theo email gõ khi đặt vé, không theo phiên | Trang HTML | booking/*, publicRouter (đặt vé, áp mã), booking/page.tsx, register-otp.ts | đang làm |
| A3 | Trang tài khoản khách chỉ tải 10 đơn (live: 1 tài khoản 34 đơn) | Bàn giao (agent) | next-client/src/app/account/page.tsx, next-client/src/lib/api/users.ts | đang làm |
| A4 | Khóa / xóa nhân viên không thu hồi phiên | Bàn giao (agent) | staff-management.ts, middleware.ts | đang làm |
| A5 | Mật khẩu tạm (bắt đổi lần đầu) vẫn gọi được mọi API | Bàn giao (agent) | middleware.ts, auth.router.ts | đang làm |
| A6 | Đăng nhập khách không giới hạn số lần sai | Bàn giao (agent) | login-throttle.ts, userRouter.ts (login) | đang làm |
| A7 | Email nhân viên không chuẩn hóa, đăng nhập so đúng từng ký tự (live: 1 email) | Bàn giao (agent) | staff-management.ts, staff-auth.ts | đang làm |
| A8 | Khách đổi mật khẩu: báo thành công rồi văng phiên | Bàn giao (agent) | password.ts, userRouter.ts (đổi mật khẩu), ChangePasswordDialog | đang làm |
| A9 | Mail vé lỗi tự "xong" khi mail của đơn khác gửi được | Bàn giao (agent) | action-items.ts | đang làm |
| A10 | Áp mã báo thành công dù khách đã hết lượt | Trang HTML | vouchers.ts (user), booking/page.tsx | đang làm |
| A11 | Mail lỗi chưa xử lý quá 60 ngày biến khỏi danh sách | Bàn giao (agent) | action-items.ts | đang làm |
| A12 | Tải ảnh lỗi thì lưu base64 vào DB / lỗi bị nuốt khi sửa phim | Bàn giao (agent) | admin-helpers.ts, movies.ts | đang làm |
| — | Cài đặt sang D1 (migration 0013) + OTP nhân viên dùng đúng cài đặt | Bàn giao | xong | `632ad1c` (preview xong, chờ live) |

## Đợt B — sửa nhỏ (chưa phân công: trưởng nhóm phân)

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

## C — Không sửa (đã xét, giữ nguyên)

Ảnh bài viết trùng tên bị xóa (không xảy ra: ảnh base64 có tên ngẫu nhiên; A1 sửa xong càng an toàn); hủy đơn hiện "Đã hủy" thay "hết hạn" (hiếm, tải lại là đúng); mail gửi lại đánh dấu xong trước (lỗi thì tự có mục mới); suất phim đang tắt vẫn đổi giờ (có thể cố ý); nhật ký sao chép lịch / 2 dòng khi 2 người cùng xử lý (vô hại); số lượt đặt trang Khách hàng (sẽ khớp hơn sau A2); cột `movies.branch_id` / `ticket_packages.branch_id`, thời gian trên bảng nối (để); 15 mục phiên Trang HTML đã xếp là không phải lỗi.

## Quyết định chờ user

(Trưởng nhóm ghi các quyết định nghiệp vụ đã tạm chọn khi user vắng, để user xem lại.)
