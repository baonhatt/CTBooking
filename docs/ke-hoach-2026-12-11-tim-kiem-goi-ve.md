# Kế hoạch 11/12: tìm kiếm không phân biệt hoa thường, gói vé tự chọn phim theo chi nhánh

Lên plan ngày 10/12; làm ngày 11/12. Làm xong: test, rồi lên preview và live (cùng cách deploy ngày 10/12).

## 1. Tìm kiếm ở mọi màn admin: không phân biệt hoa thường, cắt khoảng trắng 2 đầu

**Lỗi đang có.** SQLite (D1) chỉ đổi hoa/thường cho chữ không dấu. `LOWER('NGƯỜI')` ra `ngƯỜi`, nên tìm "1 người" không ra gói "VÉ XEM PHIM 1 NGƯỜI" (mã 6X310). Hai gói khác ra được chỉ vì mô tả có "vé 1 người" viết thường.

**Cách sửa.** Một hàm chung ở `server/lib` (ví dụ `text_search_condition(columns, raw)`):
- Cắt khoảng trắng 2 đầu; chữ rỗng thì bỏ điều kiện tìm.
- Thoát `%` và `_` trong chữ người dùng gõ.
- Khớp nếu cột chứa một trong các dạng: chữ thường, CHỮ HOA, Viết Hoa Đầu Từ (đổi bằng JS, JS đổi đúng chữ có dấu).
- Dùng `or()` của Drizzle, không viết `OR` thô trong `and()`.

**Thay vào các chỗ đang tìm:**

| File | Màn |
|---|---|
| server/routes/admin/tickets.ts (2 chỗ) | Gói vé, gói đã xóa |
| server/routes/admin/movies.ts (2 chỗ) | Phim, ô chọn phim trong form gói |
| server/routes/admin/posts.ts | Bài viết |
| server/routes/admin/vouchers.ts (2 chỗ) | Voucher |
| server/routes/admin/users.ts | Khách hàng |
| server/routes/admin/staff-management.ts (2 chỗ) | Nhân viên |
| server/routes/admin/branches.ts (2 chỗ) | Chi nhánh |
| server/routes/admin/roles.ts (2 chỗ) | Vai trò |
| server/routes/admin/payments.ts | Đơn hàng |
| server/routes/admin/email-logs.ts | Nhật ký email |
| server/routes/admin/unmatched-transfers.ts (2 chỗ) | Chuyển khoản chưa khớp |
| server/routes/admin/action-items.ts | Việc cần xử lý |
| server/lib/audit-logger.ts | Nhật ký hoạt động |

- Phía máy chủ đa số đã cắt khoảng trắng; `users.ts` và `audit-logger.ts` cần xem lại.
- Các màn lọc ngay trên trình duyệt (Lịch chiếu, Media, Vai trò, Voucher, ô chọn nhân viên ở Nhật ký) dùng JS `toLowerCase()` nên đã đúng; chỉ kiểm thêm `trim()`.
- Ô tìm chung `AdminFilterBar` đã cắt khoảng trắng trước khi gửi; kiểm các ô tìm không dùng nó.
- Không đổi: tìm không dấu ("nguoi" ra "người"). Nếu muốn thì làm riêng (cần thêm cột chữ không dấu).

**Test:** mỗi màn một test "gõ thường tìm ra tên viết HOA có dấu, và ngược lại", "khoảng trắng 2 đầu vẫn ra", "gõ `%` không ra mọi dòng".

## 2. Form gói vé: tick chi nhánh thì tự tick phim của chi nhánh đó

File: client/components/admin/content/TicketPackageForm.tsx (`PackageBranchSection`, `MoviePicker`).

- Chỉ áp dụng khi "Phim áp dụng" là **Chọn phim**. Kiểu "Mọi phim ở chi nhánh" đã tự gồm mọi phim, kể cả phim thêm sau.
- **Tick một chi nhánh:** thêm mọi phim đang hoạt động chiếu ở chi nhánh đó (phim chọn mọi chi nhánh hoặc có chi nhánh đó). Phim đã chọn giữ nguyên.
- **Bỏ tick một chi nhánh:** bỏ các phim chỉ chiếu ở chi nhánh đó, mà không còn chiếu ở chi nhánh nào khác đang tick. Phim còn chiếu ở chi nhánh khác của gói giữ nguyên.
- **"Chọn tất cả" chi nhánh:** như tick từng chi nhánh.
- **Mở gói có sẵn để sửa:** không tự đổi phim; chỉ đổi khi người dùng tick/bỏ tick.
- Báo ngắn sau khi tự tick, ví dụ "Đã chọn thêm 6 phim của CN Vạn Hạnh Mall". Người dùng vẫn bỏ tick từng phim được.
- Danh sách phim lấy từ danh sách đang có trong ô chọn (tối đa 100 phim đang hoạt động, đã có chi nhánh của từng phim). Quá 100 phim thì gọi máy chủ theo chi nhánh.
- Sau khi tự tick, dòng vàng "Ẩn ở…" của chi nhánh vừa tick sẽ tự hết (vì đã có phim).

**Cần chốt khi làm:** phim "Sắp chiếu" có tick theo không? Đề xuất: có, nếu phim đang hoạt động và gắn chi nhánh đó.

## 3. Các việc đã đề xuất hôm 10/12 (màn Gói vé)

1. Gói vé, Voucher, Chi nhánh mở ra mặc định "Đang bán / Đang hoạt động" như trước đợt bộ lọc.
2. Hiện tên thật của chi nhánh thay cho "Chi nhánh #1" khi người xem không phụ trách chi nhánh đó.
3. Dòng vàng "Ẩn ở…" chỉ nêu chi nhánh của người đang xem (siêu quản trị thấy hết).
4. Dòng vàng viết thành câu rõ nghĩa, ví dụ "Khách không thấy gói ở Vạn Hạnh Mall: không chiếu phim nào của gói".

## 4. Thứ tự làm và kiểm

1. Mục 1 (backend + test), rồi mục 3, rồi mục 2.
2. `npx tsc --noEmit`, toàn bộ vitest.
3. Kiểm trên trình duyệt ở 1366: tìm "1 người" ra gói 6X310; tìm có khoảng trắng 2 đầu; tick/bỏ tick chi nhánh trong form gói; đăng nhập quản lý HCM xem lại màn Gói vé.
4. Commit, lên preview rồi live, ghi sổ vào docs/viec-con-lai-2026-12-03.md, push main và preview.
