# Kế hoạch đưa toàn bộ web khách theo giao diện trang chủ mới (11/12)

Trang chủ mới (Mẫu 1, tông navy) đã chốt ở local. Kế hoạch này đưa mọi trang và phần dùng chung còn lại của web khách
(`next-client`) về cùng một giao diện. Được phép làm lại bố cục, nhưng phải giữ nguyên chức năng.

## Nguyên tắc

- **Không push, không deploy** cho tới khi xong hết mọi đợt. Lên preview rồi live một lần duy nhất, ở đợt 6.
- **Giữ đủ chữ** của mọi trang (khách yêu cầu). Chỉ được đổi cách trình bày: sắp xếp lại, gom dòng, rút gọn kèm "Xem thêm".
  Không thêm câu quảng cáo hay con số do web tự tính (bài học từ nhãn "Tiết kiệm nhất").
- **Chỉ đổi giao diện**: giữ nguyên API, dữ liệu, các bước đặt vé và thanh toán, chi nhánh, giỏ hàng, đăng nhập, mã đơn và
  mọi chữ hệ thống gửi cho khách.
- **Dùng chung một bộ class và màu** (`home-ui.ts`, sau đợt 0 là `components/user/ui-kit.ts`): nền trang #0B1430, dải sâu #070D22, thẻ #18264F → #121E42, viền white/10.
  Nút phim xanh cyan; nút VR viền tím. Tiêu đề dùng font Space Grotesk, chữ thường dùng Inter.
- **Nhẹ máy**: không blur lớn, không hiệu ứng theo chuột, không animation chạy liên tục; video không tự phát.
- **Kiểm sau mỗi đợt**: đo ở 1440 / 1366 / 1024 / 390 (không tràn ngang, nút không xuống dòng, vùng bấm ≥ 44px), chạy
  tsc và vitest, giữ CRLF. Thử từng luồng bằng dữ liệu thử (@example.com hoặc tiền tố ZZ), không gửi email/SMS thật.
- **Bản cũ để lùi lại**: tag `backup/home-truoc-thiet-ke-moi-20261211`.

## Các đợt

Đợt 0 phải làm trước vì sửa các file mà mọi trang đều dùng. Các đợt 1–5 sửa những file tách biệt nhau, nên chạy song song
được (mỗi đợt một người/agent).

### Đợt 0 — Nền chung (làm trước, một người)

| Việc | File |
|---|---|
| Chuyển bộ class `home-ui.ts` thành bộ dùng chung cho cả web (thêm khung trang dưới header, tiêu đề trang, ô nhập) | `components/user/home/home-ui.ts` → `components/user/ui-kit.ts` |
| Thêm tên màu vào Tailwind (cs-navy, cs-deep, cs-card…) để khỏi rải mã màu | `tailwind.config.ts` |
| Nền khung chung: bỏ gradient xanh sáng dần `bg-gradient-dark`, thay bằng navy | `layouts/UserLayout.tsx`, `app/globals.css` |
| Header: nền và menu theo tông mới, chọn chi nhánh, menu tài khoản | `Header.tsx`, `header/*`, `MobileMenu.tsx`, `UserMenu.tsx`, `NavItem.tsx` |
| Footer làm lại: dải navy sâu, ô "Vị trí rạp" đang là hộp xám trống | `Footer.tsx` |
| Nút nổi: nút "lên đầu trang" đang đè nút đặt vé trên điện thoại | `FloatingActions.tsx`, `home/MobileBookBar.tsx` |
| Toast theo mẫu đã duyệt: nền đặc #111A2E, chữ trắng, màu chỉ ở biểu tượng, có nút đóng; góc phải dưới trên PC, dưới header trên điện thoại | `app/providers.tsx` |
| Hộp thoại, nút, ô nhập gốc theo tông mới | `components/ui/dialog`, `alert-dialog`, `button`, `input`, `checkbox` |

### Đợt 1 — Luồng đặt vé và thanh toán (quan trọng nhất)

| Trang / phần | File | Hướng làm lại |
|---|---|---|
| Thanh các bước | `BookingSteps.tsx` | Gọn, rõ đang ở bước nào |
| Xác nhận đơn `/booking` (1.546 dòng) | `app/booking/page.tsx` | PC 2 cột: bên trái gói và thông tin khách, bên phải tóm tắt đơn và nút thanh toán dính khi cuộn; điện thoại 1 cột, nút thanh toán dính dưới |
| Giỏ hàng | `CartDrawer.tsx`, `OrderLines.tsx` | Cùng kiểu thẻ với gói vé ở trang chủ |
| Thanh toán QR `/qr-payment` (1.037 dòng) | `app/qr-payment/page.tsx` | Một thẻ chính: QR to, số tiền, nội dung chuyển khoản (font mã), đếm giờ; hướng dẫn gập lại |
| Kết quả `/checkout` | `app/checkout/page.tsx`, `CheckoutOrderLines.tsx` | Trạng thái rõ (thành công / chờ / lỗi), mã đặt vé to |
| Màn chuyển trang | `success-payment`, `vr-booking` | Cùng nền và kiểu "đang tải" |

### Đợt 2 — Tài khoản và đăng nhập

| Trang / phần | File |
|---|---|
| Tài khoản `/account` (đơn hàng, thông tin, đổi mật khẩu); PC có cột thẻ bên trái | `app/account/page.tsx`, `account/OrderCard.tsx`, `TicketDetailDialog.tsx`, `ChangePasswordDialog.tsx`, `DobSelect.tsx` |
| Đăng nhập, đăng ký, OTP, quên mật khẩu | `LoginDialog.tsx`, `RegisterDialog.tsx`, `OTPDialog.tsx`, `ForgetPasswordDialog.tsx`, `auth/AuthDialogShell.tsx`, `auth/AuthParts.tsx`, `AuthField.tsx`, `PhoneInput.tsx` |
| Đặt lại mật khẩu | `app/reset-password/page.tsx` |

### Đợt 3 — Tin tức

| Trang | File |
|---|---|
| Danh sách `/bai-viet` (đã gần với tông mới) | `app/bai-viet/page.tsx` |
| Bài viết `/bai-viet/[slug]`: cột đọc ~720px, ảnh bìa, chữ dễ đọc | `app/bai-viet/[slug]/page.tsx`, `posts/BranchScoped.tsx` |

### Đợt 4 — Hộp thoại còn lại của trang chủ

Chi tiết phim (trong `FilmCarousel.tsx`), chi tiết gói VR (`VRShowcase.tsx`, nút +/- đang chỉ 28px), video đầu trang,
hộp xác nhận chi nhánh (Hero, Gói vé), bảng lịch chiếu ở trang khác (`MovieSchedulePanel.tsx`).

### Đợt 5 — Màn hình hệ thống

404 (`app/not-found.tsx`), lỗi (`app/error.tsx`, `app/global-error.tsx`), đang tải (`app/loading.tsx`, `PageLoading.tsx`),
bảo trì (`app/maintenance`, `MaintenanceScreen.tsx`, `MaintenanceGate.tsx`), `ErrorModal.tsx`.

### Đợt 6 — Kiểm tổng và lên một lần

1. Duyệt toàn trang ở 4 kích thước, cuộn hết từng trang (cả chiều dọc lẫn ngang).
2. Chạy hết các luồng bằng dữ liệu thử: đặt gói phim, đặt VR, giỏ hàng, QR, kết quả, đăng ký/đăng nhập/OTP, tài khoản, tin tức.
3. Bạn duyệt ở local, sau đó commit.
4. Lên preview, bạn duyệt lần nữa, rồi lên live và ghi lại vào docs.

## Kết quả (14/12/2026)

- Xong cả 6 đợt. Lên preview và live 14/12 (user duyệt local rồi preview), không migration, không ghi DB preview / live.
- Commit: `2f1a74a1` (toàn bộ giao diện), `c69cb093` (lỗi mã giảm giá dưới ô, vùng bấm tên gói VR 33 px, thông báo nổi
  tránh menu liên hệ), `4336a9d1` (nút liên hệ không còn hiện thoáng qua khi mở trang). Cùng đợt có `19c26784` (admin:
  nhãn "Khách vãng lai").
- Sửa thêm khi review: trả tiền tiếp từ trang tài khoản hiện đúng mã vé ở trang kết quả; bảng lịch chiếu đóng bằng Esc;
  chi tiết vé một số lượng mỗi dòng; ô email trống báo "Vui lòng nhập email"; giỏ hàng và bảng lịch chiếu có vai trò hộp
  thoại cho trình đọc màn hình.
- Mã bản deploy và cách quay lại: `docs/viec-con-lai-2026-12-03.md`, mục "Lên preview và live, 14/12".
- Chưa thấy tận mắt: hộp nhập OTP thật (2FA đang tắt). Live / preview đang tắt nút Zalo / gọi điện ở mọi chi nhánh.
- Dữ liệu thử chỉ ở DB local: `scripts/seed-review-local.cjs` (`remove` để dọn).
- Banner chi nhánh (14/12, khách yêu cầu): bản đầu đặt banner trong khung bên phải chữ hero; đã đưa lại thành dải ngang
  hết bề rộng ngay dưới header như trước, chữ hero và khung video 8K nằm dưới (`HeroSection.tsx`). Chi nhánh không có
  banner giữ ảnh phim mới nhất làm nền như cũ.

## Không nằm trong kế hoạch này

- Trang admin (`client/`).
- Email vé và mọi chữ hệ thống gửi đi.
- Module đồ chơi (vẫn ẩn).
