# Rà soát câu chữ tiếng Việt ở trang quản trị — 02/12/2026

User hỏi admin đã chuẩn ngữ nghĩa chưa. Trước đó admin mới qua 2 lượt hẹp: C2 (Việt hóa nhãn tiếng Anh) và C8 admin (viết lại câu ghi chú khó hiểu theo bảng đã duyệt). Đây là lượt rà toàn bộ (chỉ đọc, chưa sửa): một agent đọc 2.592 dòng chữ có dấu trong `client/**` (trừ Toys, components/ui) và 392 câu máy chủ trả cho nhân viên (`server/routes/admin`, `worker/src/routes/admin`, `server/lib/staff-auth.ts`, `worker/src/middleware.ts`); câu nghi sai nghĩa đã mở code bên cạnh để kiểm. Trưởng nhóm kiểm lại A14 (không có tự làm mới), A40 ("Vãng lai" khi đơn không có chi nhánh), Q4 ("Tiền mặt" chỉ là giá trị mặc định trong code, web chỉ gửi VietQR): đúng như mô tả.

Bỏ ra khoảng 45 lỗi nhỏ cùng loại: dấu "!" trong câu báo thành công, chữ IN HOA viết cứng, "Vd:/VD:/Ví dụ", "Không thể…/…thất bại", placeholder "-- Chọn … --", vài câu chỉ hiện với bộ phận kỹ thuật.

## Đăng nhập / khởi tạo

| # | Chỗ | Câu hiện tại | Vấn đề | Gợi ý |
|---|---|---|---|---|
| A1 | `client/admin/auth/AdminGate.tsx:206` | Xác thực bảo vệ 2 lớp | Thừa "bảo vệ"; Cấu hình gọi "xác thực 2 lớp" | Xác thực 2 lớp |
| A2 | `AdminGate.tsx:400` | Đang kiểm tra hệ thống... | Thật ra đang kiểm tra phiên đăng nhập | Đang kiểm tra đăng nhập... |
| A3 | `AdminGate.tsx:61-62` | Vui lòng liên hệ với quản trị viên nếu bạn cho rằng đây là một sự nhầm lẫn. | Dịch từng chữ; không có vai "quản trị viên" | Nếu bạn nghĩ đây là nhầm lẫn, hãy nhờ quản lý hoặc siêu quản trị cấp quyền. |
| A4 | `AdminGate.tsx:707` | Tài khoản của bạn vừa được khởi tạo hoặc thiết lập lại. | "thiết lập lại" mơ hồ (thật ra là đặt lại mật khẩu) | Tài khoản của bạn vừa được tạo hoặc vừa được đặt lại mật khẩu. Hãy đặt mật khẩu mới để tiếp tục. |
| A5 | `AdminGate.tsx:252`; `SetupSuperAdmin.tsx:68` | Email quản trị | Nhân viên thường cũng đăng nhập ở ô này | Email đăng nhập |
| A6 | `server/routes/admin/staff-auth.ts:88` | Vui lòng xác thực bảo vệ bằng mã gửi qua Email. | Cứng, viết hoa "Email" | Nhập mã xác thực đã gửi tới email của bạn. |
| A7 | `worker/src/routes/admin/auth.router.ts:151, 167, 172` | Vui lòng xác thực bảo mật hệ thống (Captcha) / Hệ thống bảo vệ từ chối quyền truy cập do hoạt động bất thường / Máy chủ không thể kiểm tra xác thực bảo vệ | Khác câu phía client, cứng, không nói phải làm gì | Vui lòng hoàn tất kiểm tra bảo mật (CAPTCHA). / Không qua được kiểm tra bảo mật, hãy tải lại trang rồi thử lại. / Chưa kiểm tra bảo mật được, vui lòng thử lại sau ít phút. (khớp câu web khách C13) |
| A8 | `SetupSuperAdmin.tsx:64-65, 104`; `server setup.ts:27, 36` | Khởi tạo quản trị viên / … / "Super admin đã tồn tại" / "Thiếu thông tin email, password hoặc fullname" | Lẫn tiếng Anh; "quản trị viên" khác "siêu quản trị" | Tạo tài khoản siêu quản trị / … / Đã có tài khoản siêu quản trị / Vui lòng nhập đủ email, mật khẩu và họ tên |

## Khung trang & menu

| # | Chỗ | Câu hiện tại | Vấn đề | Gợi ý |
|---|---|---|---|---|
| A9 | `AdminLayout.tsx:172`; `ActionItemsContent.tsx:99` | Đơn cần xử lý | Trang có cả mail gửi lỗi, chuyển khoản chưa khớp; huy hiệu ghi "việc cần xử lý" | Việc cần xử lý (Q11) |
| A10 | `AdminLayout.tsx:174`; `TicketCheckContent.tsx:402` | Soát vé xem phim | Soát cả vé VR | Soát vé |
| A11 | `AdminLayout.tsx:363` | Không gian làm việc | Dịch "Workspace", nhân viên không hiểu | Bỏ |
| A12 | `AdminLayout.tsx:320` | `{tên trang} - Admin Cinesphere` | Chữ "Admin" | `{tên trang} - Quản trị Cinesphere` |
| A13 | MoviesContent:207, TicketsContent:599, UsersContent:527, Staff:521, Roles:209, EmailLogsContent:387, VouchersContent:831, Profile:197 | Quản lý phim / Quản lý gói vé & trải nghiệm VR / Quản lý người dùng / … / Hồ sơ nhân viên | Tiêu đề trang khác tên menu | Tiêu đề trang = tên menu |

## Bảng điều khiển

| # | Chỗ | Câu hiện tại | Vấn đề | Gợi ý |
|---|---|---|---|---|
| A14 | `DashboardContent.tsx:333, 378, 812, 818, 1091`; `AuthShell.tsx:19` | Cập nhật trực tiếp / Dữ liệu trực tiếp / thời gian thực / Theo dõi trực tiếp | **Sai nghĩa**: số liệu chỉ tải khi mở trang / đổi bộ lọc | Số liệu lúc mở trang (bấm Làm mới để cập nhật) |
| A15 | `DashboardContent.tsx:390` | Tổng phim mới ra mắt… | **Sai nghĩa**: đếm phim được thêm vào hệ thống trong năm | Số phim được thêm vào trong năm (đang hoạt động). |
| A16 | `DashboardContent.tsx:429, 1106, 436` | Phân tích thu chi / Phân tích dòng tiền theo tháng | **Sai nghĩa**: không có số liệu chi | Phân tích doanh thu / Doanh thu theo tháng |
| A17 | `DashboardContent.tsx:703` | Ổn định (gói hạng 4–5) | **Sai nghĩa**: không có số liệu xu hướng | TOP 4 / TOP 5 |
| A18 | `DashboardContent.tsx:789, 722` | Doanh thu đạt / Khách hàng VIP {năm} | Là tiền khách đã chi; "VIP" gợi ý hạng thành viên | Đã chi / Khách chi nhiều nhất {năm} |
| A19 | `DashboardContent.tsx:573` | Doanh thu từ vé phim 2D/3D thông thường. | Không chia 2D/3D | Doanh thu từ gói vé xem phim. |
| A20 | `DashboardContent.tsx:893-928` | Thành công / Chờ xử lý / Thất bại vs Đã thanh toán / Chờ / Hủy | Một thẻ hai kiểu gọi | Đã thanh toán / Chờ thanh toán / Hủy hoặc hết hạn |
| A21 | `DashboardContent.tsx:871, 938, 951, 957, 818, 1087` | Sức khỏe thanh toán / Tốc độ tiêu thụ vé / Giữ chân khách hàng / Chỉ số hiệu suất thời gian thực | Dịch từng chữ | Tình trạng thanh toán / Thời gian từ lúc trả tiền đến lúc soát vé / Khách quay lại / Chỉ số vận hành / Doanh thu 7 ngày gần nhất |
| A22 | `DashboardContent.tsx:1038, 1046, 1063` | Lưu lượng khách check-in (Theo Thứ) / {n} quét | "check-in" (cả app gọi soát vé), viết hoa sai | Lượt soát vé theo thứ trong tuần / {n} lượt soát |
| A23 | `DashboardContent.tsx:557, 780` | {n} Giao dịch đã xác thực | Viết hoa giữa câu, "xác thực" sai từ | {n} đơn đã thanh toán / {n} đơn |
| A24 | `DashboardContent.tsx:613, 729, 561` | Văn quảng cáo dài | Cứng | 5 gói được mua nhiều nhất trong kỳ đã chọn. / Khách có tổng chi tiêu cao nhất trong năm. / Tổng tiền đã giảm cho khách |

## Phim, lịch chiếu, gói vé, bài viết

| # | Chỗ | Câu hiện tại | Vấn đề | Gợi ý |
|---|---|---|---|---|
| A25 | `MovieEditModal.tsx:428` | …được nhập số lẻ: 8.5 = 8 phút 30 giây | "số lẻ" dễ hiểu là 1, 3, 5 | …nhập được số thập phân… |
| A26 | `MovieEditModal.tsx:287` | Khởi tạo phim chiếu rạp mới | Cứng | Thêm phim mới |
| A27 | `MoviesContent.tsx:231` | Chỉ hiện đang chiếu | Thật ra lọc phim đang hoạt động | Chỉ hiện phim đang hoạt động |
| A28 | `MoviesContent.tsx:615, 624, 663` | Phân loại gói vé áp dụng / nút "Cấu hình" / Thông tin hệ thống | Nút không nói dẫn đi đâu | Gói vé áp dụng / Sửa ở trang Gói vé / Thông tin thêm |
| A29 | `ShowtimesContent.tsx:766` | Điền giờ suất tiếp | Mơ hồ | Thêm suất tiếp theo (tự điền giờ) |
| A30 | `server showtimes.ts:389` | Cơ sở dữ liệu không hỗ trợ ghi gộp… | Từ kỹ thuật | Chưa sao chép được lịch chiếu, vui lòng báo bộ phận kỹ thuật. |
| A31 | `TicketsContent.tsx:1643` | Mọi phim chiếu ở chi nhánh của đơn | **Sai nghĩa**: màn chi tiết gói, không có đơn | Mọi phim chiếu ở chi nhánh bán gói (gồm cả phim thêm sau này) |
| A32 | `TicketsContent.tsx:472, 1730, 1738`; `Tickets.tsx:287` | Đã ẩn gói vé / Đồng ý ẩn vs "Ngừng hoạt động" | Một công tắc hai tên | Ngừng hoạt động / Kích hoạt |
| A33 | `TicketsContent.tsx:935-936` | …thực tế ảo VR… / …cho các cụm rạp | Lặp nghĩa, "cụm rạp" | Thông tin gói VR / Thông tin gói vé xem phim |
| A34 | `TicketsContent.tsx:1765` | …trên giao diện đặt vé. | Từ kỹ thuật | Giá mới áp dụng ngay cho các đơn đặt sau khi lưu. |
| A35 | `server tickets.ts:577` | …có {n} booking đang sử dụng | "booking" | Không xóa được gói vì đã có {n} đơn đặt gói này. |
| A36 | `PostCreate.tsx:596`; `PostEdit.tsx:780` | Sao chép URL bài viết (title nút) | **Sai nghĩa**: nút điền địa chỉ vào ô | Điền địa chỉ bài này |
| A37 | `server posts.ts:20` | Slug này đang được bài viết khác sử dụng, hãy đổi slug. | "slug" | Đường dẫn này đã có bài khác dùng, hãy sửa ô Đường dẫn URL. |
| A38 | `PostCreate.tsx:341, 319`; `PostEdit.tsx:461`; `audit-diff.ts:175` | Tạo nháp / Nháp mới / "Nháp – Đã đăng" | Danh sách dùng "Bản nháp / Đã xuất bản" | Lưu nháp / Bản nháp / Đã xuất bản |
| A39 | `PostCreate.tsx:294`; `PostEdit.tsx:365` | Có lỗi xảy ra | Không nói việc gì | Không lưu được bài viết |

## Hóa đơn & đơn hàng, đơn cần xử lý, voucher

| # | Chỗ | Câu hiện tại | Vấn đề | Gợi ý |
|---|---|---|---|---|
| A40 | `TransactionsContent.tsx:999`; `server payments.ts:429` | "Vãng lai" (đơn không có chi nhánh) | **Sai nghĩa**: vãng lai là khách không tài khoản | Chưa có chi nhánh |
| A41 | `client/lib/exportUtils.ts:305` | Tất cả chi nhánh (Excel, đơn không có chi nhánh) | **Sai nghĩa** | Chưa có chi nhánh |
| A42 | `server payments.ts:422` | Tên mặc định | Tưởng khách tên "Tên mặc định" | Chưa có tên |
| A43 | `exportUtils.ts:276` | Mã GD (ID) | Số nội bộ, file chưa có mã đặt vé | Thêm cột "Mã đặt vé"; cột này đổi "Số đơn (nội bộ)" hoặc bỏ |
| A44 | `TransactionsContent.tsx:887, 892` | Thời gian Dừng / Thời gian Tạo | "Dừng" khó hiểu, viết hoa | Hủy hoặc hết hạn lúc / Tạo lúc / Thanh toán lúc |
| A45 | `TransactionsContent.tsx:170-171, 540-541`; `exportUtils.ts:378-379` | "Đã quá hạn" / "Đang đợi dùng" cạnh "Đã hết hạn" | Gần nghĩa cho 2 việc khác | Vé hết hạn / Chưa dùng; "Hết hạn thanh toán" cho đơn quá 10 phút |
| A46 | `TransactionsContent.tsx:562, 957, 1083` | {n} giao dịch… / Chi tiết giao dịch | Trang là "đơn" | {n} đơn. Tra cứu, đối soát và xuất Excel. / Chi tiết đơn |
| A47 | `TransactionsContent.tsx:777, 988, 998, 992, 642`; `exportUtils.ts:401, 338` | Người dùng / Họ và Tên / Chi Nhánh / VÃNG LAI / Báo Cáo Giao Dịch | Viết hoa kiểu Anh | Khách hàng / Họ và tên / Chi nhánh / Khách vãng lai / Báo cáo đơn hàng |
| A48 | `ActionItemsContent.tsx:309, 457`; `UnmatchedTransfersContent.tsx:210` | Cần quyền xác nhận thanh toán | Không có quyền tên này | Cần quyền "Soát vé – Xác nhận vé" |
| A49 | `ActionItemsContent.tsx:399-400` | Mail hệ thống gửi không thành công… | Rối, sót email nhân viên | Các email gửi không thành công. Email vé: bấm "Gửi lại email vé". Email mã OTP hoặc đặt lại mật khẩu: người nhận tự yêu cầu lại được, bạn chỉ cần bấm "Đã xử lý". |
| A50 | `ActionItemsContent.tsx:48-53` / `EmailLogsContent.tsx:39-44` | Tên loại email khác nhau ở 2 trang | Không thống nhất | Một bảng tên chung: Email vé / Đặt lại mật khẩu / Mã OTP khách hàng / Mã OTP nhân viên / Tài khoản nhân viên mới |
| A51 | `UnmatchedTransfersContent.tsx:243, 414`; `server unmatched-transfers.ts:168, 279` | {n} giao dịch / Đã bỏ qua giao dịch | Tab gọi "chuyển khoản" | {n} khoản chuyển / Đã bỏ qua khoản chuyển |
| A52 | `VouchersContent.tsx:2251` | …ở mục Giao dịch | Không có menu "Giao dịch" | …ở trang Hóa đơn & đơn hàng |
| A53 | `VouchersContent.tsx:2234` | MÃ VÉ | Nút cạnh gọi "mã đặt chỗ" | MÃ ĐẶT VÉ |
| A54 | `VouchersContent.tsx` (8 chỗ); `audit-diff.ts:172` | voucher tổng hợp / Mọi dịch vụ / Toàn bộ hóa đơn / Toàn đơn / Chỉ Phim… | Một phạm vi 6 tên | Cả phim và VR / Chỉ phim / Chỉ VR |
| A55 | `VouchersContent.tsx` (6 chỗ) | Hết hiệu lực / Đã hết hạn / Vĩnh viễn / Không hết hạn | Nhiều tên | Đã hết hạn / Không thời hạn |
| A56 | `VouchersContent.tsx:553, 2344, 2360, 2367` | bật / ẩn / kích hoạt; "Voucher sẽ hiển thị công khai" | Lẫn lộn; "công khai" sai (web không liệt kê voucher) | Kích hoạt / Ngừng hoạt động; "Khách dùng được mã này." |
| A57 | `VouchersContent.tsx:1765, 1773, 2141, 2149` | Chỉ áp {n} gói / Áp tất cả | Cụt | Chỉ áp dụng {n} gói / Áp dụng mọi gói |
| A58 | `VouchersContent.tsx:1570, 1163, 2108` | lượt/người dùng / 1 NGƯỜI DÙNG | "người dùng" khác "khách" | Số lượt mỗi khách |
| A59 | `VouchersContent.tsx` (5 chỗ) | Hồ sơ voucher / THIẾT LẬP TÀI CHÍNH / voucher trong thùng rác | Cứng; "thùng rác" khác "đã xóa" | Chi tiết voucher / MỨC GIẢM & ĐIỀU KIỆN / voucher đã xóa |

## Soát vé, khách hàng, chi nhánh, nhân viên, vai trò, nhật ký

| # | Chỗ | Câu hiện tại | Vấn đề | Gợi ý |
|---|---|---|---|---|
| A60 | `TicketCheckContent.tsx:472, 719, 981` | Hướng dẫn đối soát nhanh / Email đối soát / "Bạn đã đối soát thành công số tiền…?" | "Đối soát" sai nghĩa, câu hỏi lạ | Cách tra cứu nhanh / Email / Bạn đã xem sao kê và nhận đủ X đ cho đơn Y? |
| A61 | `TicketCheckContent.tsx:309, 833, 967, 978` | Đã duyệt du di cho vé quá hạn vào cổng thành công! | Khẩu ngữ, rối | Đã cho khách vào dù vé đã hết hạn. / Vẫn cho vào (vé hết hạn) / Cho vé đã hết hạn vào? |
| A62 | `TicketCheckContent.tsx:403, 277, 451, 474, 758` | 5 tên cho cùng một mã | Không thống nhất | mã đặt vé |
| A63 | `TicketCheckContent.tsx:638, 653` | Vô thời hạn / Không giới hạn | Hai chữ | Không thời hạn |
| A64 | `TicketCheckContent.tsx:791, 793` | Giao dịch đã hủy… | Là đơn | Đơn đã hủy / Đơn này đã hủy, vé không dùng được. |
| A65 | `TicketCheckContent.tsx:520, 664` | Bạn vẫn có thể thực hiện xác nhận vé nếu đồng ý. / Tổng gốc | Cứng | Bạn vẫn xác nhận được nếu khách đúng là chủ vé. / Giá gốc |
| A66 | `UsersContent.tsx:324` | Đăng nhập (cột EMAIL/GOOGLE) | Dễ hiểu là lần đăng nhập cuối | Cách đăng nhập |
| A67 | `worker logs.router.ts:129, 133` | …(is_active) | Tên cột trong code | Không tìm thấy khách hàng / Thiếu trạng thái khóa hay mở |
| A68 | `server branches.ts:443` | …thử lại sau 15 phút… "ẩn chi nhánh" | Client nói 10 phút; giao diện gọi "ngừng hoạt động" | Chưa ngừng hoạt động được: còn {n} đơn đang chờ khách thanh toán. Hãy thử lại sau ít phút. |
| A69 | `Branches.tsx:385, 522, 660, 1228` | Cửa hàng / Thay đổi trạng thái cửa hàng / "các trường báo lỗi" | Không phải cửa hàng; "trường" kỹ thuật | Mở cửa / Mở hoặc đóng cửa chi nhánh / các ô báo lỗi |
| A70 | `EditProfileDialog.tsx:113` / `Staff.tsx:836` | "…chỉ siêu quản trị đổi được…" vs "…không thể thay đổi." | **Mâu thuẫn** (máy chủ cho siêu quản trị đổi, ô bị khóa với mọi người) | Theo Q3 |
| A71 | `Staff.tsx:805` | …chỉ hiển thị một lần… Hãy ghi lại và chuyển cho nhân viên. | **Thiếu ý**: hệ thống đã tự gửi mật khẩu vào email | Mật khẩu được tạo tự động và gửi vào email của nhân viên. Mật khẩu cũng hiện một lần sau khi tạo, phòng khi thư chưa tới. |
| A72 | `Staff.tsx:917-918, 684, 1032`; `audit-diff.ts:126` | Người dùng chưa đổi mật khẩu… / Chờ / Yêu cầu / Bắt đổi mật khẩu | "Người dùng" cho nhân viên; 3 tên | Nhân viên chưa/đã đổi mật khẩu lần đầu / Chờ đổi mật khẩu |
| A73 | ~25 câu máy chủ (staff-management, confirm-booking, branches, posts, site-media, logs, auth, roles, vouchers) | "Chỉ Super Admin mới…", "gán role" | Client đã đổi, máy chủ còn tiếng Anh | siêu quản trị, vai trò |
| A74 | `pages/admin/roleConstants.ts:45-58` | Người dùng / Vé / Kiểm tra vé / Tải lên & media / Nhật ký hệ thống / Cài đặt / Giao dịch | Tên quyền khác tên menu | Theo tên menu: Tài khoản khách hàng / Gói vé / Soát vé / Tệp media / Nhật ký hoạt động / Cấu hình hệ thống / Hóa đơn & đơn hàng |
| A75 | `roleConstants.ts:77, 69`; `RoleDetailPage.tsx:537` | Lịch sử check-in / Quản lý / "không tick được" | Lẫn tiếng Anh, mơ hồ | Xem lịch sử soát vé / (ghi rõ việc) / không đánh dấu được |
| A76 | `RoleDetailPage.tsx`, `Roles.tsx`, `audit-diff.ts`, `server roles.ts` | Vai trò hệ thống / "system role" | Màn gọi "vai trò mặc định" | Vai trò mặc định |
| A77 | `server roles.ts` (6 chỗ) | Role name đã tồn tại / Đã restore role… | Tiếng Anh trong toast | Tên vai trò đã có / Đã khôi phục vai trò / Vai trò đang được giao cho nhân viên nên chưa xóa được |
| A78 | Ghi chú nhật ký do máy chủ viết (~18 chỗ) | "Staff đăng nhập… (KHÔNG QUA 2FA)" / "Restore…" / "Reset mật khẩu" / "…(trạng thái trước: paid)" / "#123" | Tiếng Anh, mã thô, số nội bộ, "huỷ" | Nhân viên đăng nhập (không qua xác thực 2 lớp) / Khôi phục… / Đặt lại mật khẩu… / hủy thanh toán đơn {mã đặt vé} (trước đó: Đã thanh toán) |
| A79 | `AuditLogs.tsx:69, 70, 82, 85-86` | force_logout → "Đăng xuất" / "Cho vào cổng" / "Gửi lại email vé" | "Đăng xuất" sai (bị buộc); khác tên ở Hóa đơn | Buộc đăng xuất / Soát vé / Gửi lại email vé / Chuyển thiếu |

## A80 — media, nhật ký email, mẫu email, phiên làm việc, câu máy chủ

- **Media**: `uploads.ts:173` "Lỗi ký gửi signature từ Server…", `uploads.ts:92` "Thiếu VITE_CLOUDINARY_CLOUD_NAME", `site-media.router.ts:63, 215`, `site-media.ts:196` → "Chưa tải ảnh lên được. Vui lòng thử lại hoặc báo bộ phận kỹ thuật."; `UploadsContent.tsx:1200` "Hoạt động hệ thống" → "Nhật ký tải lên"; `:1325, 1380` → "Vị trí trên website"; `:469` → "Tải lên sẽ thay nội dung cũ."; `:500` "Đã thêm vào hàng đợi..." → "Đang chờ tải lên..."; `:550, 1242, 1256` → "Tất cả tệp", "tên tệp".
- **Nhật ký email** `EmailLogsContent.tsx:387` "Ghi lại tất cả thông báo gửi tới khách hàng" (có cả email nhân viên) → "Mọi email hệ thống đã gửi cho khách hàng và nhân viên"; `:362` "Khởi tạo lúc" → "Tạo lúc".
- **Mẫu email** `server email-preview.ts:141, 180, 40, 64` → "Mã OTP đăng nhập nhân viên", "Đặt lại mật khẩu nhân viên", "Đặt vé (chỉ gói phim)", "(chỉ gói VR)".
- **Phiên làm việc** `SessionTimeoutModal.tsx:78` "…đã được cộng thêm 24 giờ" (thật ra hạn mới = 24 giờ từ lúc bấm) → "Phiên làm việc được gia hạn thêm 24 giờ kể từ bây giờ."; `:120` → "Để bảo mật, phiên đăng nhập của bạn sắp hết hạn."
- **Câu máy chủ** "Lỗi máy chủ nội bộ" (~35 chỗ trong các router admin) → "Máy chủ đang gặp lỗi, vui lòng thử lại sau."; "Không tìm thấy" cụt (`payments.router.ts:200, 371, 421`; `logs.router.ts:116`) → "Không tìm thấy đơn" / "Không tìm thấy dữ liệu".
- **SePay** `server sepay.ts:14, 29, 87` (chữ kỹ thuật, tiếng Anh chèn thẳng vào hộp xác nhận Soát vé) → "SePay chưa được cài đặt, báo bộ phận kỹ thuật" / "Không kết nối được SePay"; `:77` "Thực nhận / Yêu cầu" → "đã nhận …, cần …".
- **Đơn hàng** `confirm-booking.ts:76` "Chỉ nhận paid hoặc failed." → bỏ tiếng Anh; `confirm-booking.ts:92`, `resend-booking-email.ts:37` "Không tìm thấy đặt vé." → "Không tìm thấy đơn."; `middleware.ts:151`, `ShowtimesContent.tsx:483` "Liên hệ quản trị viên" → "Hãy nhờ quản lý hoặc siêu quản trị gán chi nhánh."

## Không thống nhất — nên dùng

| Thuật ngữ | Đang có | Nên dùng |
|---|---|---|
| Mã khách đưa ở quầy (8 ký tự) | mã đặt chỗ / mã đặt vé / mã vé / mã đơn / mã đơn hàng | **mã đặt vé** (khách thấy chữ này); "nội dung chuyển khoản (CS…)" riêng |
| Đơn của khách | đơn / đơn hàng / giao dịch / hóa đơn / đặt vé / booking | **đơn**; "chuyển khoản" chỉ cho tiền về ngân hàng |
| Khách | khách hàng / người dùng / khách | **khách hàng** (ngắn: khách) |
| Người có mọi quyền | siêu quản trị / Super Admin / quản trị viên | **siêu quản trị** |
| Bật / tắt | kích hoạt – ngừng hoạt động / ẩn / bật / tắt / vô hiệu hóa | **Kích hoạt / Ngừng hoạt động** |
| Công tắc lọc | Chỉ hiện khả dụng / Chỉ hiện đang chiếu | **Chỉ hiện đang hoạt động** |
| Email | email / mail / thư | **email** |
| Soát vé | soát vé / kiểm tra vé / quét vé / check-in / cho vào cổng | **soát vé**; quyền: "Tra cứu vé", "Xác nhận vé" |
| Hết hạn | hết hạn / quá hạn / hết hiệu lực; vĩnh viễn / vô thời hạn / không giới hạn | **hết hạn** (ghi rõ thanh toán hay vé); **không thời hạn** |
| Nút tạo / lưu | Thêm mới / Tạo mới…; Lưu / Cập nhật / Xác nhận lưu… | **Thêm …**; **Lưu** (bài viết: **Lưu nháp**) |
| Hướng dẫn bấm, ví dụ | Bấm / Nhấn / Ấn; VD / Vd | **Bấm**, **chọn**; **Ví dụ:** |
| Tiền | X đ / Xđ / X ₫ / (VNĐ) | **X đ** (có dấu cách) |
| Thành viên | thành viên / hội viên | **thành viên** |
| Vai trò có sẵn | mặc định / hệ thống | **vai trò mặc định** |
| Đơn vị | chi nhánh / rạp / cụm rạp / cửa hàng | **chi nhánh** |
| Media, cài đặt, nhật ký | tệp media / site media…; Cài đặt; Nhật ký hệ thống | **tệp media**, **Cấu hình hệ thống**, **Nhật ký hoạt động** |
| Chi nhánh của nhân viên | Chi nhánh / Chi nhánh quản lý / phụ trách | **Chi nhánh phụ trách** |
| Câu báo lỗi | Không thể X / X thất bại / Lỗi khi X / Có lỗi xảy ra | **Không X được** |
| Dấu ba chấm | ... / … | **...** |

## Câu cần chủ web trả lời

User trả lời (02/12): **sửa hết A1–A80**; đổi 3 tên menu "Hóa đơn & đơn hàng" → "Đơn hàng", "Đơn cần xử lý" → "Việc cần xử lý", "Soát vé xem phim" → "Soát vé"; **email nhân viên không ai đổi được** (kể cả siêu quản trị; cần email khác thì tạo nhân viên mới); **bỏ "Tiền mặt"** (chỉ VietQR). Trưởng nhóm tự chọn mặc định cho các câu còn lại (user đổi được):

- Q2 "Nhân viên Sale phụ trách — Ghi nhận hoa hồng / doanh số" (voucher): code chỉ lưu người bán, không tính hoa hồng → "Nhân viên bán hàng phụ trách — Ghi nhận doanh số theo nhân viên".
- Q5 tên 3 cấp vai trò: giữ nguyên.
- Q6 tên thương hiệu: **Cinesphere** (như web khách, tab trình duyệt, email).
- Q7 loại phim: bỏ "2D/3D" → "Doanh thu từ gói vé xem phim."
- Q8 web không liệt kê voucher (khách tự nhập mã) → "Khách dùng được mã này."
- Q9 không có hạng VIP → "Khách chi nhiều nhất".
- Q10 "vào cổng" → "cho khách vào".
