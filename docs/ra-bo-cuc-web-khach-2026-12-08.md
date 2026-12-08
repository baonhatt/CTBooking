# Rà bố cục web khách — 08/12/2026

Đo trên local (code `main` = `94afb8a6`) bằng tài khoản thử, ở 1440×900, 1366×768 (laptop) và 375×812 (điện thoại). Số đo là px CSS.

## Làm lại bố cục (nên làm trước)

### 1. Hộp "Chi tiết vé" (trang Đơn hàng của tôi)

- **Số đo:** hộp rộng 448px (`sm:max-w-md`). Nội dung cao 947px, khung hiện được:
  - 828px ở 1440×900 → cuộn thêm 119px;
  - 707px ở 1366×768 → cuộn thêm 240px.
  - Ở 375 là tấm trượt từ dưới lên, cuộn 903/747px (chấp nhận được trên điện thoại).
- **Chỗ tốn chỗ:**
  - Khung mã đặt vé cao khoảng 190px, kể cả khi vé đã dùng (con dấu "ĐÃ DÙNG" che mã).
  - "Gói vé phim" lặp hai lần: tiêu đề khối và nhãn ngay dưới.
  - Danh sách phim trong gói xếp dọc từng chip.
  - Tạm tính / giảm giá / tổng nằm tận đáy.
- **Đề xuất:** từ `lg` trở lên đổi thành hộp 2 cột, rộng khoảng 820px, như hộp đăng nhập.
  - **Cột trái:** "vé" gồm trạng thái, mã đặt vé, chi nhánh, ngày thanh toán / đã dùng lúc / dùng được tới.
  - **Cột phải:** chi tiết đơn gồm các gói, phim trong gói (chip gói gọn, quá 2 dòng thì "+N phim"), tạm tính, giảm giá, tổng.
  - Như vậy hộp vừa 768px, không cần cuộn. Điện thoại giữ tấm trượt một cột, bỏ dòng "Gói vé phim" lặp và thu khung mã khi vé đã dùng.
- **File:** `next-client/src/components/user/account/TicketDetailDialog.tsx`.

### 2. Khoảng trống đầu trang (mọi trang con)

- **Số đo:** header cao 85px ở desktop, 57px ở điện thoại. Mỗi trang lại tự đặt khoảng đệm trên riêng:

| Trang | Khoảng đệm trên | Khoảng trống dưới header (1440) |
|---|---|---|
| Thông tin cá nhân / Đơn hàng | `pt-20 sm:pt-28 md:pt-36` | 67px tới breadcrumb (ảnh user khoanh đỏ) |
| Tin tức | `pt-28 md:pt-36` | 111px tới tiêu đề |
| Xác nhận đơn hàng | `pt-28 sm:pt-36` | 59px |
| QR | `pt-[60px] sm:pt-36` | |
| Checkout / kết quả, đặt lại mật khẩu | `pt-28` / `pt-20 md:pt-28` | |

- **Đề xuất:** một khoảng chung "cao header + 24px": desktop khoảng `pt-28` (112px, còn 27px), điện thoại `pt-20` (80px, còn 23px).
  - Tốt nhất đặt một hằng / lớp chung (vd. `PAGE_TOP`) cho mọi trang con thay cho từng trang tự đặt.
  - Riêng trang Tài khoản tiết kiệm được 32px ngay đầu.
- **File:** `app/account/page.tsx:502`, `app/bai-viet/page.tsx:76`, `app/booking/page.tsx:776`, `app/qr-payment/page.tsx:671`, `app/checkout/page.tsx:578`.

### 3. Trang "Thông tin cá nhân"

- **Số đo:**
  - Trang cao 998px. Ở 900px màn hình nút "Lưu thay đổi" chạm mép dưới; ở 1366×768 nút nằm ở y = 893, phải cuộn mới thấy.
  - Ở 375 trang cao 1178px, nút Lưu ở y = 1037.
- **Đề xuất:**
  - Bỏ khoảng trống đầu trang (mục 2).
  - Gộp breadcrumb và tiêu đề: tiêu đề "Thông tin cá nhân" lặp 2 lần sát nhau.
  - Thanh "Lưu thay đổi" dính ở chân khung khi đang sửa.
  - Hàng "Mật khẩu" thu thành một dòng (nhãn + nút "Đổi mật khẩu"), bỏ câu nhắc phụ.
  - Ở desktop 2 khối "Thông tin chung" và "Tài khoản & bảo mật" có thể đứng cạnh nhau (khung đang `max-w-3xl` = 768px, còn rộng).
  - Như vậy vừa 1366×768 không cuộn.

### 4. Trang "Đơn hàng của tôi" — phần đầu quá cao

- **Số đo:**
  - Đơn đầu tiên bắt đầu ở y = 433 (1440), 469 (1366).
  - Ở 375 là y = 832: màn đầu tiên trên điện thoại **không thấy đơn nào**.
  - Phía trên có: khoảng trống, breadcrumb, tiêu đề, câu "N đơn hàng, gồm cả vé…", đoạn luật chuyển khoản dài 3–4 dòng (khi có đơn chờ), hàng lọc, nhãn tháng.
- **Đề xuất:**
  - Thu khoảng trống (mục 2).
  - Gộp câu đếm đơn vào hàng lọc ("Tất cả 5" đã nói số đơn).
  - Đoạn luật chuyển khoản chỉ hiện **trong thẻ đơn đang chờ**, thành một dòng gợi ý kèm nút "Xem lưu ý" thay vì đoạn văn trên đầu trang.
  - Ở điện thoại hàng lọc cuộn ngang một dòng.
  - Mục tiêu: đơn đầu tiên ở khoảng y = 250 trên desktop, khoảng y = 300 trên điện thoại.
- Thẻ đơn cao 113–165px ở desktop là ổn; 10 đơn mỗi trang khoảng 1.700px, cuộn dọc là bình thường với danh sách. Không cần đổi phân trang.

### 5. Trang chủ — mục "Trải nghiệm VR"

- **Số đo:**
  - Mục cao 1736px (1440) / 1926px (375): 7 thẻ, mỗi thẻ 324×680px (ảnh 4:5 cao 403px + thân 276px). Mỗi hàng chỉ 4 thẻ.
  - Các thẻ "1 / 2 / 3 / 4 người" của cùng một trò lặp nguyên ảnh và mô tả (đã ghi ở báo cáo 07/12).
- **Đề xuất:**
  - Gom mỗi trò thành 1 thẻ, chọn số người ngay trong thẻ.
  - Ảnh tỉ lệ 16:10 thay 4:5.
  - Mục còn khoảng 800–900px.
- Cả trang chủ hiện 7.087px (1440) / 7.261px (375). Mục "Công nghệ" 1716px là nội dung giới thiệu, để sau.

## Ổn, không cần làm lại

| Trang | 1440×900 | 375×812 |
|---|---|---|
| Xác nhận đơn hàng (đặt vé) | 2 cột; nút "Xác nhận & thanh toán" trong màn đầu | Nút thanh toán dính chân màn; trang 2.603px |
| Thanh toán QR | Mã QR hết ở y = 820, trong màn đầu | QR ở y = 246–478 |
| Đăng nhập / Đăng ký | 820×475 / 820×658, không cuộn (1366×768) | Tấm trượt 727px, không cuộn |
| Tin tức, chi tiết bài viết | Bố cục tạp chí, ảnh đầu khoảng 650px | — |
| Đặt lại mật khẩu, kết quả thanh toán | Một khối giữa màn | Vừa một màn |

Không trang nào tràn ngang ở 375.

## Còn lại từ báo cáo 07/12 (đã kiểm lại 08/12)

- **Giỏ hàng (375):** đã ổn từ commit `9f11d80d`. Giá cao 20px (một dòng), dòng "200.000 ₫ × 2" cao 14px; tên gói xuống 2 dòng, không bị cắt.
- **Thẻ "Giá vé" trang chủ:** thẻ không có mô tả vẫn hở 52px (1440) / 35px (375) giữa giá và nút. Đã sửa (xem dưới).

## Đã làm 08/12 (mục 1–4 và thẻ "Giá vé")

| Mục | Đã sửa | Đo lại |
|---|---|---|
| 1. Hộp "Chi tiết vé" | Từ `lg`: hộp 860px, 2 cột (trái: mã + chi nhánh/ngày; phải: các gói + tổng). Nhãn "Gói vé phim" chỉ hiện khi đơn có cả trò VR. Điện thoại giữ một cột | 860×543 ở 1366×768, không cuộn; 463px ở 1024. 375: cuộn nhẹ 871/747 |
| 2. Khoảng trống đầu trang | Hằng chung `PAGE_TOP` (`next-client/src/lib/page-layout.ts`) = `pt-20 sm:pt-24 lg:pt-28`, dùng ở Tài khoản, Tin tức, Đặt vé, QR, Checkout | Breadcrumb cách header 27px (trước 67px) |
| 3. Thông tin cá nhân | Desktop 2 khối cạnh nhau (khung `lg:max-w-5xl`), hàng Mật khẩu một dòng, bỏ câu nhắc phụ | 1366×768: trang 768px, nút Lưu đáy ở y = 656, không cuộn. 375: trang 1022px (trước 1178) |
| 4. Đơn hàng của tôi | Bỏ câu đếm đơn và đoạn luật chuyển khoản đầu trang; luật thành một dòng trong thẻ đơn đang chờ; hàng lọc cuộn ngang một dòng trên điện thoại; câu "Gồm cả vé mua bằng email này…" ở cuối hàng lọc (từ `sm`) | Đơn đầu ở y = 325 (1366), 289 (375; trước 832) |
| Thẻ "Giá vé" | Giá và nút gom xuống đáy thẻ; tên, mô tả, tính năng ở trên. Khoảng hở dồn lên giữa tên và giá | Giá → nút 16px (1440) / 12px (375) ở mọi thẻ; giá thẳng hàng trong một hàng; thẻ 294px (trước 314) |

Mục 5 (VR trang chủ) chưa làm.

## Mới thấy khi đo 08/12

- **Header ở 1024px:** menu xuống dòng ("GIÁ VÉ" 2 dòng, "TRẢI NGHIỆM VR" 3 dòng). Sáu mục cần khoảng 607px trên một dòng, ở 1024 chỉ còn 435px. **Đã sửa:** menu đầy đủ chỉ hiện từ `xl` (1280), dưới đó nằm trong nút ☰; chữ menu không xuống dòng. Đo: 1024 không tràn, ☰ đủ 6 mục; 1280 menu một dòng, cách logo và cụm nút bên phải 58px. File: `next-client/src/components/user/Header.tsx`, `next-client/src/components/NavItem.tsx`.

## Giỏ hàng theo chi nhánh (08/12, sau đợt bố cục)

- **Trước:** một giỏ chung cho mọi chi nhánh. Ô giỏ và số trên header đếm và cộng tiền cả gói của chi nhánh cũ; trang đặt vé lại loại các gói đó ra, nên tổng hai chỗ lệch nhau.
- **Giờ:** vẫn lưu trong localStorage, mỗi chi nhánh một khoá `cinesphere_cart_items_<mã chi nhánh>` (`next-client/src/store/cartStore.ts`).
  - Ô giỏ, số trên header, tổng tiền và trang đặt vé chỉ dùng giỏ của chi nhánh đang chọn. Tiêu đề phụ ghi "Giỏ của chi nhánh …".
  - Gói của chi nhánh khác được giữ lại, đổi lại chi nhánh là thấy. Ô giỏ không nhắc tới giỏ của chi nhánh khác: dòng "Còn N gói trong giỏ ở … · Chuyển sang" (bản đầu, `bb4f3254`) đã bỏ theo ý user, vì có 3 chi nhánh khác là 3 dòng trên tổng tiền và nút chọn chi nhánh trên header đã làm việc đó.
  - Giỏ cũ (khoá `cinesphere_cart_items`) tự chia một lần theo chi nhánh lưu ở từng gói; gói không ghi chi nhánh vào chi nhánh đang chọn; gói trùng giữ bản trong giỏ mới.
- **Đã thử (local):** chia giỏ cũ có 2 chi nhánh; đổi chi nhánh bằng "Chuyển sang"; thêm gói khi xem BD vào đúng giỏ BD; trang đặt vé chỉ lấy giỏ của chi nhánh, xoá gói chỉ xoá ở giỏ đó; 375 không tràn ngang.

## Dữ liệu thử dùng khi đo (DB local)

Tài khoản `zz-ux-khach@example.com` (user / account 70), các đơn 301–305 chép từ đơn có sẵn, và 1 đơn chờ tạo qua trang đặt vé (email zz, tự hết hạn). Đã xoá 08/12 sau khi đo xong.
