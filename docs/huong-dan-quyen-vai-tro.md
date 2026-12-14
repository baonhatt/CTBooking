# Hướng dẫn bảng quyền của vai trò (admin Cinesphere)

Viết ngày 11/12/2026 cho chủ quản trị. Mỗi dòng dưới đây đã được đối chiếu với cách máy chủ thật sự kiểm tra quyền, không chỉ chép mô tả có sẵn.

## 1. Cách đọc bảng

1. **Mỗi hàng** là một phần của trang quản trị (Phim, Gói vé, Đơn hàng...). **Mỗi cột** là một việc chung: Xem, Thêm, Sửa, Xóa, Bật/tắt, Xem đã xóa, Khôi phục.
2. **Dấu gạch "-"** trong một ô: việc đó không có ở phần này (ví dụ Lịch chiếu không có "Khôi phục"), nên không có gì để tick.
3. **Quyền riêng**: những việc chỉ phần đó có (Đặt lại mật khẩu, Xem doanh thu, Xuất dữ liệu, Tra cứu vé...), mỗi việc một ô tick kèm tên.
4. **Cả hàng** tick hoặc bỏ mọi ô của một hàng. **Cả cột** (hàng cuối) tick hoặc bỏ một cột cho mọi phần.
5. **Super Admin (siêu quản trị)** không phải là một vai trò: đó là một dấu trên tài khoản. Tài khoản Super Admin làm được mọi việc, ở mọi chi nhánh, bất kể bảng này tick gì.

## 2. Những điều luôn đúng

- **Chỉ trong chi nhánh của mình.** Mọi vai trò chỉ làm việc với dữ liệu của các chi nhánh được gán cho nhân viên đó (ở màn Tài khoản nhân viên). Nhân viên chưa được gán chi nhánh nào thì không vào được màn nào.
- **Ngoại lệ không giới hạn chi nhánh:** Tài khoản khách hàng (thấy khách của mọi chi nhánh), Quyền & vai trò (vai trò dùng chung), Cấu hình hệ thống (một cấu hình cho cả hệ thống).
- **Nội dung "Tất cả chi nhánh"** (phim, gói vé, voucher, bài viết, ảnh/video dùng chung): nhân viên chi nhánh xem được nhưng không sửa, xóa được; chỉ Super Admin.
- **Tick kèm tự động.** Tick bất kỳ việc nào thì ô "Xem" của hàng đó tự tick theo; bỏ "Xem" thì các ô khác của hàng cũng bỏ theo. "Khôi phục" tự tick kèm "Xem đã xóa" (danh sách đã xóa là nơi có nút Khôi phục). Ở Soát vé, "Xác nhận vé" tự tick kèm "Tra cứu vé". Máy chủ cũng tự thêm các ô này khi lưu.
- **Nhiều vai trò thì quyền được cộng lại.** Vai trò đã xóa không cho quyền nào.
- **Cấp độ** của vai trò (Nhân viên rạp / Quản lý rạp / Quản trị chi nhánh) chỉ là nhãn để sắp xếp, không thêm hay bớt quyền.
- **Hiệu lực:** máy chủ áp dụng ngay ở thao tác kế tiếp; nhân viên tải lại trang (F5) để menu cập nhật.

## 3. Câu hỏi: "Xem" và "Xem doanh thu" ở hàng Bảng điều khiển khác nhau thế nào?

**Chỉ tick "Xem"** thì nhân viên mở được Bảng điều khiển và thấy các con số **đếm**, không thấy **tiền**:
- Đơn hôm nay (đã thanh toán, chờ thanh toán, số vé), Vé sắp hết hạn, Lịch chiếu hôm nay.
- Top 5 gói vé: chỉ thấy số vé của mỗi gói, không có số tiền.
- Vé & đơn (đã trả, khách bỏ dở, đã hủy), Khi nào khách đến (giờ đặt vé, thứ soát vé).
- Thẻ "Việc cần xử lý" chỉ hiện nếu có thêm Đơn hàng: Xem.

**Tick thêm "Xem doanh thu"** thì hiện thêm phần tiền:
- Thẻ **Doanh thu hôm nay**, so với hôm qua.
- Thẻ **Doanh thu** (biểu đồ theo ngày / tháng / năm, chia theo chi nhánh).
- Số tiền cạnh từng gói trong Top 5 gói vé.
- Thẻ **Khách chi nhiều nhất** (tên, email, số tiền khách đã chi).

Không có "Xem doanh thu", các thẻ đó ghi "Không có quyền xem doanh thu"; máy chủ cũng không gửi các số tiền này về.

**Lưu ý quan trọng:** "Xem doanh thu" chỉ che tiền **trên Bảng điều khiển**. Ai có **Đơn hàng: Xem** vẫn thấy số tiền của từng đơn (Tổng tiền, giá từng gói, tiền giảm voucher) ở màn Đơn hàng, và có **Đơn hàng: Xuất dữ liệu** thì tải được file có số tiền. Vai trò Nhân viên rạp mặc định có Đơn hàng: Xem, nên thấy tiền từng đơn dù không có "Xem doanh thu". Muốn che tiền hẳn thì phải bỏ cả Đơn hàng: Xem.

## 4. Từng hàng, từng ô

"Chỉ SA" = máy chủ chỉ cho Super Admin làm. Trong bảng quyền các ô này hiện khóa (biểu tượng ổ khóa "SA"), không tick được; "Cả hàng" / "Cả cột" cũng bỏ qua chúng.

### Nhân viên (màn Tài khoản nhân viên)

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Xem | Mở danh sách nhân viên, xem chi tiết | Chỉ thấy nhân viên cùng chi nhánh; không thấy tài khoản Super Admin |
| Thêm | Nút "Thêm nhân viên" | Chỉ gán chi nhánh của mình. Không giao được vai trò (chỉ SA), nên người mới chưa có quyền gì đến khi SA giao vai trò. Mật khẩu gửi qua email. Tạo lại người đã bị xóa (cùng email): chỉ SA |
| Sửa | Sửa họ tên, số điện thoại, chi nhánh, khóa / mở tài khoản | Chỉ người mà mọi chi nhánh của họ đều thuộc mình. Không đổi được vai trò, email, dấu Super Admin. Không tự khóa mình |
| Xóa | Xóa nhân viên (vào danh sách đã xóa) | Cùng giới hạn chi nhánh như Sửa; không xóa được Super Admin hay chính mình |
| Xem đã xóa | Nút mở danh sách nhân viên đã xóa | Chỉ thấy người của chi nhánh mình |
| Khôi phục | Nút Khôi phục trong danh sách đã xóa | Cần Xem đã xóa (tự tick kèm) |
| Quyền riêng: Đặt lại mật khẩu | Khóa trong bảng | **Chỉ SA** |

### Vai trò (màn Quyền & vai trò)

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Xem | Mở danh sách vai trò và bảng quyền của từng vai trò (chỉ xem) | Không giới hạn chi nhánh |
| Thêm, Sửa, Xóa, Khôi phục | Không có tác dụng | **Chỉ SA** (nút bị mờ, máy chủ từ chối). Vai trò mặc định không đổi tên, không xóa được; vai trò đang giao cho nhân viên không xóa được |
| Xem đã xóa | Nút mở danh sách vai trò đã xóa | Không giới hạn chi nhánh |

### Bảng điều khiển

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Xem | Mở Bảng điều khiển với các con số đếm (xem mục 3) | |
| Quyền riêng: Xem doanh thu | Thêm phần tiền trên Bảng điều khiển (xem mục 3) | Không che tiền ở màn Đơn hàng |

### Tài khoản khách hàng

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Xem | Mở danh sách khách | **Khách của mọi chi nhánh**, không giới hạn |
| Quyền riêng: Xem chi tiết | Nút xem chi tiết một khách | Mọi chi nhánh |
| Quyền riêng: Khóa / mở khóa tài khoản | Nút khóa / mở khóa: khách bị khóa không đăng nhập được | Mọi chi nhánh |

### Phim (màn Danh sách phim)

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Xem | Mở danh sách phim | Phim của chi nhánh mình và phim chung |
| Thêm | Nút "Thêm phim" (kèm tải poster) | Chỉ chọn chi nhánh của mình; phim "Tất cả chi nhánh": chỉ SA |
| Sửa | Nút sửa phim | Chỉ phim mà mọi chi nhánh đều thuộc mình. Công tắc "Hiển thị" trong form sửa bị mờ nếu thiếu ô Bật/tắt |
| Xóa | Nút xóa (phim vào danh sách đã xóa) | |
| Bật/tắt | Công tắc trạng thái ở cột của danh sách, và công tắc trong form sửa | Thiếu ô này thì bấm Lưu form sửa cũng không đổi được trạng thái |
| Xem đã xóa | Nút mở danh sách phim đã xóa | |
| Khôi phục | Nút Khôi phục trong danh sách đã xóa | Cần Xem đã xóa |

### Lịch chiếu

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Xem | Mở màn Lịch chiếu phim của chi nhánh mình; nút "Xuất Excel" | |
| Thêm | Thêm suất chiếu | |
| Sửa | Nút sửa một suất | |
| Xóa | Nút xóa một suất | Xóa hẳn, không có danh sách đã xóa |
| (Thêm + Xóa) | Nút "Sao chép lịch" sang chi nhánh khác | Cần cả hai ô, vì sao chép thay lịch cũ của chi nhánh đích |
| (Thêm + Xóa) | Nút "Nhập từ Excel" | Cần cả hai ô, vì nhập thay toàn bộ lịch của chi nhánh (có bước xem trước) |

### Đồ chơi

Phần này **đang ẩn**: không có trong menu, không có màn nào. Tick các ô ở hàng này **hiện không có tác dụng** gì với nhân viên.

### Gói vé (màn Gói vé & bảng giá: gói vé phim và gói VR)

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Xem | Mở danh sách gói, nút "Xuất bảng giá" (file CSV) | |
| Thêm | Nút "Thêm gói" (kèm tải ảnh bìa gói VR) | Chỉ chi nhánh của mình |
| Sửa | Nút sửa gói (kèm tải ảnh bìa gói VR) | Công tắc "Hoạt động" trong form sửa bị mờ nếu thiếu ô Bật/tắt |
| Xóa | Nút xóa (vào danh sách đã xóa) | |
| Bật/tắt | Công tắc "Đang bán / Ẩn" trong danh sách, và công tắc trong form sửa | Thiếu ô này thì bấm Lưu form sửa cũng không đổi được trạng thái |
| Xem đã xóa | Nút "Gói đã xóa", mở danh sách gói đã xóa | |
| Khôi phục | Nút Khôi phục trong danh sách đã xóa | Cần Xem đã xóa |

### Mã giảm giá (Voucher)

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Xem | Mở danh sách voucher | |
| Thêm | Nút tạo voucher | Voucher giảm 100% (dùng để test) và voucher "Tất cả chi nhánh": chỉ SA |
| Sửa | Nút sửa voucher | Công tắc "Hoạt động" trong form sửa bị mờ nếu thiếu ô Bật/tắt |
| Xóa | Nút xóa (vào danh sách đã xóa) | |
| Bật/tắt | Công tắc trạng thái trong danh sách, và công tắc trong form sửa | Thiếu ô này thì bấm Lưu form sửa cũng không đổi được trạng thái |
| Xem đã xóa | Nút mở danh sách voucher đã xóa | |
| Khôi phục | Nút Khôi phục trong danh sách đã xóa | Cần Xem đã xóa |

### Bài viết (màn Bài viết & bảng tin)

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Xem | Mở danh sách bài viết | Bài của chi nhánh mình và bài chung |
| Thêm | Nút viết bài mới | Chỉ chi nhánh của mình; bài "Tất cả chi nhánh": chỉ SA. Chèn ảnh vào bài được luôn, không cần ô Tệp media |
| Sửa | Sửa bài, đăng / gỡ đăng | Chỉ bài của chi nhánh mình |
| Xóa | Đưa bài vào "Lưu trữ" (không mất hẳn) | Bài đang đăng phải gỡ đăng trước. Xóa hẳn: chỉ SA |

### Soát vé

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Quyền riêng: Tra cứu vé | Mở màn Soát vé, tra mã vé / quét QR | Chỉ vé của chi nhánh mình |
| Quyền riêng: Xác nhận vé | Bấm xác nhận vé đã dùng; xác nhận thanh toán tay; kiểm tra chuyển khoản SePay; gửi lại email vé; xử lý mục ở "Việc cần xử lý"; gán hoặc bỏ qua "Chuyển khoản chưa khớp" | Một ô này mở nhiều nút thao tác tiền và đơn. Tự tick kèm Tra cứu vé |

### Chi nhánh (màn Quản lý chi nhánh)

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Xem | Mở danh sách và chi tiết chi nhánh của mình | |
| Sửa | Sửa thông tin hiển thị: tên, địa chỉ, hotline, email, banner, bản đồ | Tài khoản ngân hàng, mã, chi nhánh mặc định, đóng / mở cửa, hạn dùng vé, thông tin pháp lý: chỉ SA. Tải ảnh banner được luôn, không cần ô Tệp media |
| Thêm, Xóa, Bật/tắt (ẩn / hiện), Xem đã xóa, Khôi phục | Khóa trong bảng | **Chỉ SA**. Ở trang Chi nhánh, nút Thêm, nút Xóa mờ đi và công tắc chỉ hiện trạng thái với người không phải SA |

### Tệp media (màn Quản lý tệp media: ảnh / video trang chủ)

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Xem | Mở màn Quản lý tệp media | Tệp của chi nhánh mình và tệp chung |
| Quyền riêng: Tải lên | Tải lên hoặc thay ảnh / video | Tệp dùng chung cho mọi chi nhánh: chỉ SA. Tải ảnh trong Bài viết, ảnh bìa gói VR, banner chi nhánh đi theo quyền Thêm / Sửa của mục đó, không cần ô này |
| Xóa | Xóa ảnh / video | Chỉ tệp của chi nhánh mình |

### Nhật ký email

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Xem | Mở Nhật ký email và màn Mẫu email (xem trước) | Thấy email của chi nhánh mình và email gửi khách. Gửi email thử: chỉ SA. Nút gửi lại email cần Soát vé: Xác nhận vé |

### Nhật ký hoạt động

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Xem | Mở Nhật ký hoạt động, xem chi tiết, xuất file | Thấy thao tác của nhân viên chi nhánh mình và của chính mình |

### Cấu hình hệ thống

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Xem | Mở màn Cấu hình hệ thống (chỉ xem) | |
| Quyền riêng: Sửa cấu hình | Đổi cài đặt mã OTP khi đăng nhập của nhân viên và của khách | Áp dụng cho **cả hệ thống**, không riêng chi nhánh, và không cần Super Admin. Nên chỉ giao cho người tin cậy |

### Đơn hàng

| Ô tick | Tác dụng | Ghi chú |
|---|---|---|
| Xem | Mở Đơn hàng (danh sách, chi tiết, **có số tiền**), Việc cần xử lý, Chuyển khoản chưa khớp; thẻ Việc cần xử lý trên Bảng điều khiển | Chỉ xem. Các nút xử lý cần Soát vé: Xác nhận vé |
| Quyền riêng: Xuất dữ liệu | Nút xuất file đơn hàng (Excel / CSV) | File có số tiền |

## 5. Ba vai trò mặc định

"x" = có tick. Hàng không ghi thì cả ba vai trò đều không có (Tài khoản khách hàng, Vai trò, Đồ chơi, Nhật ký email, Nhật ký hoạt động, Cấu hình hệ thống).

| Hàng | Nhân viên rạp | Quản lý rạp | Quản trị chi nhánh |
|---|---|---|---|
| Bảng điều khiển | Xem | Xem, Xem doanh thu | Xem, Xem doanh thu |
| Đơn hàng | Xem | Xem, Xuất dữ liệu | Xem, Xuất dữ liệu |
| Soát vé | cả 2 ô | cả 2 ô | cả 2 ô |
| Phim | | Xem, Thêm, Sửa, Bật/tắt | như Quản lý + Xóa, Xem đã xóa, Khôi phục |
| Lịch chiếu | | Xem, Thêm, Sửa | như Quản lý + Xóa (nên sao chép lịch được) |
| Gói vé | | Xem, Thêm, Sửa, Bật/tắt | như Quản lý + Xóa, Xem đã xóa, Khôi phục |
| Voucher | | Xem, Thêm, Sửa, Bật/tắt | như Quản lý + Xóa, Xem đã xóa, Khôi phục |
| Bài viết | | Xem, Thêm, Sửa | như Quản lý + Xóa |
| Tệp media | | Xem, Tải lên | như Quản lý + Xóa |
| Nhân viên | | Xem | Xem |
| Chi nhánh | | Xem | Xem, Sửa |

Tóm lại: Nhân viên rạp làm quầy (soát vé, xác nhận thanh toán tay, gửi lại email, xem đơn). Quản lý rạp lo nội dung và báo cáo của chi nhánh nhưng không xóa. Quản trị chi nhánh thêm được việc xóa / khôi phục và sửa thông tin hiển thị của chi nhánh. Tài khoản nhân viên, vai trò, khách hàng, nhật ký và cấu hình do Super Admin giữ.

## 6. Nút "Khởi tạo vai trò mặc định"

- Ở màn Quyền & vai trò, trong menu ba chấm; chỉ Super Admin thấy và dùng được.
- Bấm xong sẽ hiện trước danh sách thay đổi; xác nhận thì **ba vai trò mặc định được đặt lại đúng như bảng ở mục 5**: ô thiếu được tick lại, ô thừa (do ai đó tick thêm) bị bỏ.
- Vai trò tự tạo không bị đổi; nhân viên vẫn giữ vai trò đang được giao.
- Muốn một nhóm nhân viên có quyền khác mặc định, nên **tạo vai trò mới** thay vì sửa ba vai trò mặc định, vì lần khởi tạo sau sẽ đặt lại chúng.

## 7. Những ô khóa trong bảng (chỉ Super Admin) và phần đang ẩn

- Nhân viên: Đặt lại mật khẩu (chỉ SA).
- Vai trò: Thêm, Sửa, Xóa, Khôi phục (chỉ SA).
- Chi nhánh: Thêm, Xóa, Bật/tắt, Xem đã xóa, Khôi phục (chỉ SA).
- Cả hàng Đồ chơi (phần đang ẩn).
