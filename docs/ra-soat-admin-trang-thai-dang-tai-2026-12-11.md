# Rà soát admin: trạng thái đang tải, không hiện giá trị mặc định (11/12/2026)

**Vấn đề.** Nhiều màn và modal hiện giá trị mặc định trước, rồi đổi sang dữ liệu thật khi tải xong. Ví dụ ở "Cấu hình hệ thống": công tắc OTP hiện "Đang bật" rồi nhảy sang "Đang tắt".

**Nguyên tắc sửa.**
- Khi dữ liệu của một màn, thẻ, tiêu đề đếm hay modal chưa về, hiện khung đang tải và khóa nút Lưu.
- Chỉ hiện form thật khi đã có dữ liệu.
- Tải lại sau khi lưu chạy ngầm, giữ nguyên form và vị trí cuộn.

**Cách tìm.**
- Đọc mã mọi trang `client/pages/admin/*` và mọi form trong `client/components/admin/**` (3 nhóm, đọc song song).
- Sửa theo 5 nhóm file tách rời.
- Kiểm bằng `npx tsc --noEmit`, `npx vitest run` và trình duyệt local ở 1440, 1366 và điện thoại.

---

## 1. Phần dùng chung (dùng lại, không tự viết riêng)

| Phần | Ở đâu | Dùng khi |
|---|---|---|
| `FormSkeleton({ fields, columns })` | `components/admin/common/EmptyState.tsx` | Thân form hoặc thẻ khi dữ liệu chưa về (cặp nhãn + ô, xám nhấp nháy) |
| `AdminDialog` prop `loading` (+ `loadingFields`) | `components/admin/common/AdminDialog.tsx` | Modal có dữ liệu tải khi mở: thân hiện `FormSkeleton`, nút Lưu của `AdminDialogFooter` bị khóa |
| `loading_count_text(isLoading, count, text)` | `components/admin/common/adminTokens.ts` | "Tổng cộng N …", "N đơn" ở đầu trang, thanh lọc, phân trang: hiện "Đang tải..." thay cho số 0 giả |
| `use_branch_names_state()` | `lib/branch-names.ts` | Tên chi nhánh kèm cờ đang tải (badge chi nhánh) |
| Có sẵn từ trước | `TableSkeleton`, `InlineLoading`, `EmptyState`, `Skeleton`, prop `isLoading` của `BranchMultiSelect` | |

**Danh sách** bắt đầu với `isLoading = true` (đặt sẵn trong `useState(true)`). Nhờ vậy khung đầu tiên là skeleton, không phải "Chưa có …".

---

## 2. Màn → lỗi → cách sửa

### Cấu hình hệ thống (`Settings.tsx`)
- **Lỗi:** công tắc OTP và 4 ô số hiện mặc định (nhân viên "Đang bật", 5/6/30/5), rồi nhảy sang giá trị thật.
- **Sửa:** khi chưa tải xong, mỗi thẻ hiện khung xám thay cho công tắc và `FormSkeleton` thay cho 4 ô. Nút Lưu bị khóa. Nếu tải lỗi, thẻ vẫn ở khung đang tải và có thanh "Tải lại".

### Danh sách (khung "Chưa có …" hiện trước skeleton)
- **Màn:** Phim, Gói vé, Voucher, Đơn hàng, Khách hàng, Bài viết, và các trang "đã xóa" của Phim / Gói vé / Vai trò / Voucher.
- **Sửa:** `isLoading` bắt đầu bằng `true`.

### Số đếm "0" khi đang tải (đầu trang, thanh lọc, phân trang)
- **Màn:** Phim, Gói vé, Voucher (cả đã xóa), Đơn hàng, Khách hàng, Bài viết, Chi nhánh, Nhân viên, Vai trò, Nhật ký hoạt động, Việc cần xử lý, Chuyển khoản chưa khớp, Nhật ký email, và các trang "đã xóa" của Chi nhánh / Nhân viên / Vai trò / Phim / Gói vé.
- **Sửa:** `loading_count_text(...)`.

### Voucher (`VouchersContent.tsx`)
| Chỗ | Lỗi | Sửa |
|---|---|---|
| Form sửa: danh sách gói | Mở lần 2 hiện gói của voucher trước, rồi "không có gói", rồi mới ra danh sách thật | Cờ `isLoadingPackages`, xóa danh sách khi mở, hiện "Đang tải danh sách gói..." |
| Form sửa: khóa chi nhánh (nhân viên thường) | Lần mở đầu hiện chữ đỏ "Chỉ siêu quản trị sửa được…" và khóa Lưu, rồi mới mở khóa | Chưa xét khóa khi chi nhánh đang tải. Dùng danh sách chi nhánh của trang trong lúc chờ. `BranchMultiSelect` nhận `isLoading` |
| Form sửa: NV bán | Ô chọn trống rồi mới hiện tên | Khóa ô và ghi "Đang tải..." đến khi có danh sách nhân viên. Bộ lọc "Nhân viên bán" cũng vậy |
| Chi tiết: tên gói | "Gói không còn khả dụng" hoặc gói của voucher trước | Xóa danh sách khi mở, cờ đang tải, hiện "Đang tải danh sách gói vé..." |
| Chi tiết: người tạo / người sửa | "Hệ thống" rồi mới ra tên thật | Skeleton khi đang tải |
| Chi tiết: đơn dùng mã gần đây | Khung đầu hiện "Chưa có đơn nào dùng mã này" | Bật cờ tải ngay khi bấm mở |

### Gói vé, Phim, Lịch chiếu
| Chỗ | Lỗi | Sửa |
|---|---|---|
| Chi tiết gói vé: người tạo / người sửa | "—" rồi mới ra tên | Cờ `detailLoading` và skeleton. Một phản hồi cũ không tắt được cờ tải của lần mở mới |
| Form gói vé: danh sách phim | "Chi nhánh đã chọn chưa có phim nào…" trước khi phim về | Cờ `moviesLoading` và "Đang tải phim..." (giữ nguyên logic tự tick phim) |
| Form sửa phim: mô tả | Ô mô tả trống, "0 ký tự", rồi mới ra nội dung | Skeleton cho ô mô tả và khóa Lưu đến khi tải xong. **Sửa thêm lỗi:** chữ gõ trong lúc chờ bị ghi đè; giờ chỉ điền chỗ còn trống. Tải lỗi thì báo "Không tải được mô tả phim" |
| Chi tiết phim | Khung đầu trống trơn | Bật cờ tải khi bấm xem |
| Lịch chiếu: mở lại form | "Chi nhánh này chưa có phim đang hoạt động." chớp lên | Đặt lại trạng thái "đang tải" khi đóng hoặc đổi chi nhánh |
| Lịch chiếu: sửa suất khi phim chưa về | "… - không còn trong danh sách đang chiếu" rồi đổi | Khi đang tải chỉ hiện tên phim |
| Cảnh báo chi nhánh ẩn của gói | Hiện chậm 400 ms sau khi mở form | Lần kiểm đầu tiên gửi ngay; các lần sau vẫn chờ 400 ms |

### Hồ sơ, Vai trò, Nhân viên, Nhật ký
| Chỗ | Lỗi | Sửa |
|---|---|---|
| Hồ sơ: thẻ thông tin | "Nhân viên", "Chưa cập nhật" rồi mới ra vai trò, chi nhánh, ngày tạo thật | Skeleton cho các giá trị lấy từ máy chủ khi đang tải |
| Hồ sơ: đổi mật khẩu (OTP) | 6 ô và "5 phút" mặc định rồi đổi theo cấu hình | Modal hiện khung tải đến khi biết độ dài mã |
| Sửa thông tin cá nhân | Ô trống một khung hình. Dữ liệu về muộn ghi đè chữ đang gõ | Điền một lần mỗi lần mở, không ghi đè. Modal có `loading` |
| Chi tiết vai trò | Ô quyền bỏ tick hoặc bị khóa "thiếu" một khung hình | Skeleton đến khi vai trò đã chép vào form và danh sách quyền đã về. Tải lại sau khi lưu không đổi cả trang sang skeleton |
| Nhân viên: modal tạo / sửa | Danh sách vai trò và chi nhánh trống rồi mới có. Form tạo chưa tick chi nhánh, đóng lại bị hỏi "chưa lưu" | Modal có `loading`. Chi nhánh mặc định được tick khi danh sách về, form chưa sửa không bị coi là đã đổi |
| Nhân viên: bộ lọc "Vai trò" | Hiện muộn, đẩy thanh lọc | Giữ chỗ bằng ô bị khóa "Đang tải vai trò…" |

### Bài viết, Chi nhánh, Dashboard
| Chỗ | Lỗi | Sửa |
|---|---|---|
| Tạo / sửa bài: chọn chi nhánh | "Không có chi nhánh" rồi mới ra danh sách | Truyền `isLoading` cho `BranchMultiSelect` |
| Sửa bài bị khóa với nhân viên | Ô sửa và nút Lưu / Đăng hiện một khung hình rồi chuyển sang chỉ xem | Chế độ sửa được tính ngay trong lần vẽ có bài |
| Sửa bài: sau khi lưu | Cả trang thành "Đang tải...", mất vị trí cuộn | Tải lại chạy ngầm |
| Chi tiết chi nhánh: "Bởi" | "Hệ thống" rồi mới ra tên | Skeleton khi đang tải |
| Modal sửa chi nhánh | Một khung hình form trống, bị coi là "đã đổi" | Khởi tạo thẳng từ dữ liệu dòng. **Sửa thêm lỗi:** effect cũ chạy lại khi số chi nhánh đổi và xóa chữ đang gõ; đã bỏ |
| Modal sửa chi nhánh: "Từ: <chi nhánh mặc định>" | Hiện muộn | Giữ chỗ bằng skeleton |
| Dashboard "Hôm nay" | Lưới 3 cột rồi thành 4 khi thẻ "Việc cần xử lý" về. Nhãn "(3 ngày)" mặc định | Thẻ skeleton giữ chỗ. Nhãn chưa ghi số ngày khi chưa có dữ liệu |
| Dashboard "Đang xem" | "Tất cả chi nhánh" rồi mới ra tên chi nhánh | Skeleton khi chi nhánh đang tải |

### Khung admin, Đơn hàng, Tệp media, Soát vé, Việc cần xử lý
| Chỗ | Lỗi | Sửa |
|---|---|---|
| Thanh đỏ "N việc cần xử lý" và badge menu | Mỗi lần chuyển trang đều hiện muộn và đẩy menu xuống | Nhớ số đếm gần nhất giữa các trang (lần tải đầu vẫn như cũ) |
| Chip vai trò dưới tên | "NHÂN VIÊN" rồi mới ra vai trò thật | Skeleton khi `/me` đang tải |
| Đơn hàng: cột chi nhánh | "Chi nhánh đã xóa" ở mọi dòng trước khi tên chi nhánh về | Skeleton khi đang tải |
| Đơn hàng: chi tiết | Khung đầu là đơn trước. Tiêu đề "Chi tiết đơn" rồi đổi | Xóa dữ liệu cũ khi mở. Tiêu đề dùng mã đơn của dòng ngay từ đầu |
| Khách hàng: chi tiết | Khung đầu "Không tìm thấy khách hàng" | Bật cờ tải khi bấm xem |
| Chuyển khoản chưa khớp: gán đơn | "Không thuộc chi nhánh nào", "Không có đơn nào khớp…" trước khi có gợi ý | Trạng thái đang tải ngay từ khung đầu, skeleton cho "TK nhận" |
| Tệp media: chọn chi nhánh hiển thị | "Không có chi nhánh" | Truyền `isLoading` |
| Tệp media: quy tắc vị trí, nút tải lên | Chữ quy tắc đổi và nút đổi trạng thái sau khi danh sách tệp về | "Đang tải..." và khóa nút khi danh sách đang tải |
| Soát vé: ô "Chi nhánh soát vé" | Hiện muộn, đẩy nút "Xóa kết quả" | Skeleton giữ chỗ |
| Soát vé: mở bằng link `?code=` | Ô mã trống rồi mới có mã. Cảnh báo "khác chi nhánh" hiện muộn | Ô mã lấy từ URL ngay. Kết quả chờ chi nhánh tải xong ("Đang tải chi nhánh...") |
| Soát vé: ghi chú thanh toán | Ghi chú cũ chớp lên khi mở lại | Xóa trước khi mở |
| Việc cần xử lý: badge các tab | Hiện muộn, tab giãn ra | Skeleton badge khi đang tải |
| Việc cần xử lý: ghi chú | Ghi chú cũ chớp lên khi mở lại | Xóa ngay khi mở |
| Bộ lọc chi nhánh (Đơn hàng, Bài viết) | Nhân viên 1 chi nhánh thấy ô "Đang tải chi nhánh…" rồi ô biến mất | Không hiện ô khi biết trước nhân viên chỉ có ≤ 1 chi nhánh |
| Badge chi nhánh (Bài viết, Tệp media) | "Chi nhánh #3" rồi mới ra tên | Chip skeleton khi tên đang tải (tải lỗi thì vẫn ghi "Chi nhánh #3") |

---

## 3. Màn đã kiểm, không cần sửa
- **Dashboard:** các thẻ kỳ, phân tích doanh thu, suất chiếu hôm nay. Đều có skeleton sẵn.
- **Lịch chiếu:** danh sách chi nhánh (trạng thái tải bắt đầu là "loading").
- **Xem trước email:** có trạng thái tải.
- **Nhật ký email:** danh sách và chi tiết (chỉ sửa số đếm).
- **Chi tiết nhật ký hoạt động**, **bảng Vai trò**: có skeleton.
- **Trang "đã xóa"** của Chi nhánh và Nhân viên: bắt đầu bằng đang tải (chỉ sửa số đếm).
- **Modal hết phiên đăng nhập**, **thanh lọc chung**, **đồng hồ đếm ngược của đơn**: không tải dữ liệu.
- **Form tạo voucher:** ngày đã điền sẵn từ lúc bấm.
- **Modal sửa đồ chơi / Đồ chơi:** để nguyên theo quy ước (không đụng).
- **Tạo siêu quản trị:** form tạo, không tải dữ liệu.

## 4. Còn lại, không sửa
- **Thanh đỏ "việc cần xử lý" ở lần tải đầu tiên của phiên:** vẫn hiện sau khi đếm xong, không giữ chỗ (để không có dải trống khi số là 0).
- **Cảnh báo chi nhánh ẩn của gói:** vẫn hiện sau thời gian của request.

## 5. Kiểm tra (11/12)
- `npx tsc --noEmit`: qua.
- `npx vitest run`: 3633 test qua. Chỉ 1 file lỗi, nằm trong worktree deploy `.claude/worktrees/deploy-1112b` (thiếu gói `next/server`), không liên quan.
- **Trình duyệt local**, tài khoản quản lý HCM, mạng làm chậm 2,5 giây:
  - Voucher, Danh sách phim, Đơn hàng: bảng hiện skeleton, số đếm ghi "Đang tải...", bộ lọc NV bán bị khóa, rồi mới ra dữ liệu.
  - Form sửa phim: ô mô tả là skeleton và nút Lưu bị khóa, rồi mới có nội dung.
  - Đã xem ở 1440 và 1366. Ở điện thoại (375) không tràn ngang.
- **Chưa xem trên trình duyệt:**
  - Cấu hình hệ thống và modal tạo nhân viên: tài khoản quản lý không có quyền vào.
  - Cần xem lại bằng tài khoản siêu quản trị.
