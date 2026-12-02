# Rà soát câu chữ tiếng Việt trên web khách — 02/12/2026

User yêu cầu: chỉ rà, **chưa sửa**. Phạm vi: mọi chữ khách nhìn thấy trên web khách (`next-client/src`) và câu máy chủ trả về cho khách (`server/routes/user`, `worker/src/routes/publicRouter.ts`, `userRouter.ts`, `utils.ts`, `maintenance.ts`). Không gồm admin.

Cách làm: một agent đọc khoảng 980 dòng có chữ tiếng Việt; trưởng nhóm kiểm lại trong code các mục quan trọng (V1, V17, V58 đúng như mô tả). Tiêu đề viết hoa từng chữ mà có CSS `uppercase` thì không tính lỗi. Câu "Lỗi máy chủ nội bộ" không tới được khách (lỗi 5xx đều đổi thành "Hệ thống đang bận, vui lòng thử lại sau ít phút.").

Đã ổn: cả web xưng "bạn" (không còn "quý khách"); chính tả "hủy / hóa / khỏe" thống nhất kiểu mới.

## Đáng sửa trước (sai nghĩa, hứa sai, thiếu)

| # | Chỗ | Câu hiện tại | Vấn đề | Gợi ý |
|---|---|---|---|---|
| V1 | `worker/src/routes/userRouter.ts:79, :394` | "Mã xác thực không hợp lệ" | Báo lỗi bước chống robot (Turnstile), khách lại hiểu là nhập sai mã OTP | "Chưa hoàn tất bước kiểm tra bảo mật, vui lòng thử lại." |
| V2 | `worker/src/utils.ts:96, :112` | "Không xác minh được bạn không phải máy, vui lòng thử lại." | Phủ định kép, "máy" khó hiểu | "Bước kiểm tra bảo mật chưa thành công, vui lòng thử lại." |
| V3 | `worker/src/utils.ts:89, :116` | "Hệ thống chưa cấu hình xác thực bảo mật. Vui lòng liên hệ quản trị viên." / "Lỗi xác minh bảo mật nội bộ." | Từ kỹ thuật; khách không có "quản trị viên" để liên hệ | "Hệ thống đang bận, vui lòng thử lại sau ít phút." |
| V4 | `server/routes/user/booking/validate.ts:99` | "Gói vé phim (ID: …) không tồn tại hoặc đã bị ẩn." | Lộ mã nội bộ; "bị ẩn" là ngôn ngữ admin | "Gói vé phim này hiện không còn bán, vui lòng chọn gói khác." |
| V16 | `next-client/src/app/booking/layout.tsx:10` (mô tả trên Google) | "Chọn phim, chọn loại vé, thanh toán online an toàn. Nhận vé ngay trong vài giây." | Khách chọn gói chứ không chọn phim; chuyển khoản có khi 1–2 phút mới báo nên "vài giây" là hứa quá | "Chọn gói vé, chuyển khoản VietQR, nhận mã đặt vé qua email." |
| V17 | `booking/page.tsx:1371`; `RegisterDialog.tsx:305` | "…đồng ý với điều khoản đặt vé của Cinesphere." / "…Điều khoản dịch vụ và Chính sách bảo mật thông tin…" | Bắt khách đồng ý điều khoản nhưng web **không có trang hay liên kết điều khoản nào** | Cần nội dung điều khoản từ chủ web → làm trang + liên kết; tạm thời nêu ngắn điều khoản chính ngay trong câu |
| V18 | `booking/page.tsx:1412` | "Vui lòng có mặt trước giờ chiếu 10-15 phút." | Vé không gắn giờ chiếu (vào suất nào cũng được) nên "giờ chiếu" mơ hồ | "Vui lòng đến trước suất bạn muốn xem 10–15 phút." |
| V19 | `booking/page.tsx:1339` | "Đã bao gồm VAT & dịch vụ" | "dịch vụ" không rõ là phí gì — cần chủ web xác nhận có phí dịch vụ hay không | "Đã bao gồm VAT" (nếu không có phí dịch vụ) |
| V33 | `app/success-payment/layout.tsx:4` | Tiêu đề tab "Thanh toán thành công" | Trang này chỉ chuyển hướng, kết quả có thể là thất bại | "Kết quả thanh toán" |
| V34 | `app/checkout/layout.tsx:4` | Tiêu đề tab "Xác nhận thanh toán" | Trang hiện kết quả, không phải bước xác nhận | "Kết quả thanh toán" |
| V45 | `components/LoginDialog.tsx:138` | "Đăng nhập vào tài khoản Cinesphere của bạn để tiếp tục đặt vé." | Hộp này cũng mở từ nút Đăng nhập trên đầu trang, khi khách chưa đặt vé | "Đăng nhập để đặt vé nhanh hơn và xem lại vé đã mua." |
| V46 | `components/auth/AuthDialogShell.tsx:13` | "Nhận mã đặt vé qua email" (ghi là lợi ích của tài khoản) | Không đăng nhập cũng nhận mã qua email | "Xem lại mã đặt vé bất cứ lúc nào" |
| V47 | `app/reset-password/page.tsx:262` | "Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email đó…" | Khách đang ở chính trang đặt mật khẩu mới; câu này dành cho email | Bỏ khỏi trang (giữ trong email) |
| V58 | `components/user/Header.tsx:471–474` | "Xác nhận chuyển chi nhánh?" … "tiến trình đặt vé hiện tại sẽ bị hủy bỏ." | Nói quá: thực tế chỉ đưa về trang chủ, giỏ hàng vẫn giữ, đơn đang chờ ở trang QR không bị hủy | "Đổi chi nhánh?" / "Bạn sẽ rời trang đặt vé hiện tại và quay về trang chủ." |
| V68 | `MaintenanceScreen.tsx:49` | "…vé sẽ gửi qua email khi hệ thống mở lại." | Thiếu "được" | "…vé sẽ được gửi qua email khi hệ thống hoạt động lại." |

## Câu từ máy chủ trả cho khách

| # | Chỗ | Câu hiện tại | Vấn đề | Gợi ý |
|---|---|---|---|---|
| V5 | `validate.ts:56, :129` | "Mỗi lượt chỉ đặt tối đa … vé." | "lượt" trùng nghĩa lượt chơi VR | "Mỗi đơn chỉ đặt tối đa … vé." |
| V6 | `register-otp.ts:87` | "Vui lòng đợi … giây rồi bấm Đăng ký lại" | Hai nghĩa (bấm lại nút / đăng ký lại từ đầu) | "Vui lòng đợi … giây rồi bấm "Đăng ký" lần nữa." |
| V7 | `register-otp.ts:134, :164, :216`; `userRouter.ts:202, :247` | "Đăng ký đã quá thời gian chờ mã, vui lòng đăng ký lại." | Vụng | "Phiên đăng ký đã hết hạn, vui lòng đăng ký lại." |
| V8 | `userRouter.ts:266` | "Mã xác thực đã quá thời gian, vui lòng đăng nhập lại." | Vụng, dễ lẫn | "Mã OTP đã hết hạn, vui lòng đăng nhập lại." |
| V9 | `auth.ts:24, :189, :350`; `password.ts:151, :181` | "Email hoặc mật khẩu không đúng!", "Tài khoản không tồn tại!"… | Dấu "!" ở câu lỗi nghe gắt, chỗ khác không có | Bỏ "!" |
| V10 | `password.ts:13, :16` | "…gửi link đặt lại mật khẩu…" / "Chưa có cấu hình gửi email cho link đặt lại mật khẩu." | "link" (giao diện ghi "liên kết"); câu sau là từ kỹ thuật | "liên kết"; "Chưa gửi được email, vui lòng gọi hotline để được hỗ trợ." |
| V11 | `vouchers.ts:249` | "Đơn hàng tối thiểu …đ để áp mã" | Cụt | "Mã này áp dụng cho đơn từ …đ trở lên." |
| V12 | `vouchers.ts:160` | "Mã giảm giá đã đạt giới hạn sử dụng (… lần/khách hàng)" | Văn hành chính | "Bạn đã dùng hết lượt của mã này (tối đa … lần mỗi khách)." |
| V13 | `vouchers.ts:368` | "Mã giảm giá này không dùng được vì giảm hết giá trị đơn hàng" | Khó hiểu | "Mã này không áp dụng cho đơn có giá trị bằng hoặc thấp hơn mức giảm." |
| V14 | `publicRouter.ts:367, :407`; `booking/create.ts:131` | "Không tìm thấy đặt vé" / "Không thể tạo đặt vé" | "đặt vé" dùng như danh từ (dịch máy) | "Không tìm thấy đơn" / "Chưa tạo được đơn, vui lòng thử lại." |
| V15 | `vr-bookings.ts:50` | "Số lượng phải là số nguyên" | Từ kỹ thuật | "Số lượng không hợp lệ." |

## Đặt vé, thanh toán, kết quả

| # | Chỗ | Câu hiện tại | Vấn đề | Gợi ý |
|---|---|---|---|---|
| V20 | `booking/page.tsx:525` | "Vui lòng đánh dấu tick đồng ý điều khoản đặt vé" | Lặp nghĩa, lẫn tiếng Anh | "Vui lòng đánh dấu ô đồng ý điều khoản đặt vé" |
| V21 | `booking/page.tsx:491` | "tích đồng ý điều khoản đặt vé" | Văn nói | "đánh dấu đồng ý điều khoản" |
| V22 | `booking/page.tsx:563, :578, :599` | "Không thể xác thực thông tin đặt vé VR" / "Không thể tạo đặt vé VR" | Từ kỹ thuật, "đặt vé" làm danh từ | "Thông tin đặt vé chưa hợp lệ, vui lòng kiểm tra lại." / "Chưa tạo được đơn VR, vui lòng thử lại." |
| V23 | `booking/page.tsx:1468` | "…để không bỏ lỡ mã vé." | Dòng trên gọi "mã đặt vé" | "…mã đặt vé." |
| V24 | `booking/page.tsx:310, :451, :756, :807, :817, :1432`; giỏ hàng | "dịch vụ đã chọn" / "Tổng (n mục)" / "n gói đã chọn" | Một thứ ba tên | Thống nhất "gói" |
| V25 | `booking/page.tsx:1307` | "Vé xem phim 8K (n gói)" | Trộn "vé" và "gói" | "Gói vé phim 8K (n gói)" |
| V26 | `booking/page.tsx:1267` | "Đã hủy áp dụng mã giảm giá" | Vụng | "Đã bỏ mã giảm giá" |
| V27 | `booking/page.tsx:1387, :1442, :1496` | "Đang tạo đơn…" | Chỉ 3 chỗ dùng "…", còn lại "..." | Thống nhất một kiểu |
| V28 | `booking/page.tsx:1182` / `:474` | "Email không đúng định dạng" / "Email không hợp lệ" | Một lỗi hai câu | "Email không hợp lệ" |
| V29 | `qr-payment/page.tsx:909` / `account/page.tsx:1009` | "…chọn "Đóng"…" / "…chọn "Giữ đơn"…" | Hai hộp hủy đơn giống nhau, nút khác tên | "Giữ đơn" |
| V30 | `qr-payment/page.tsx:624` | "Trả bằng app ngân hàng trên cùng điện thoại: sao chép từng dòng rồi dán vào app." | "app", "Trả bằng" | "Nếu bạn chuyển khoản bằng ứng dụng ngân hàng trên chính điện thoại này: sao chép từng dòng rồi dán vào ứng dụng." |
| V31 | `qr-payment/page.tsx:501` | "Đơn này đã được thanh toán nên không hủy được." | Hiện kiểu thông báo "thành công" (xanh) cho tin không hủy được | Đổi sang kiểu thông tin, giữ câu |
| V32 | `qr-payment/page.tsx:786` / `:753` | "Hủy" / "Hủy đơn" | Điện thoại và máy tính khác chữ | "Hủy đơn" |
| V35 | `checkout/page.tsx:358` | "Chưa tải được mã. Mã đã được gửi tới email của bạn, hoặc bạn bấm thử lại." | Hai vế lệch | "Chưa hiển thị được mã. Bạn xem mã trong email hoặc bấm "Thử lại"." |
| V36 | `checkout/page.tsx:378` | "Việc xác nhận lâu hơn bình thường." | Dịch sát | "Xác nhận đang lâu hơn bình thường." |

## Tài khoản, đăng nhập, đăng ký, OTP

| # | Chỗ | Câu hiện tại | Vấn đề | Gợi ý |
|---|---|---|---|---|
| V37 | `account/page.tsx:791`; `TicketDetailDialog.tsx:85, :121` | "Đã sử dụng" / "Đã dùng" / "ĐÃ DÙNG" | Một trạng thái ba cách ghi | "Đã dùng" |
| V38 | `account/page.tsx:804`; `TicketDetailDialog.tsx:85` | "Sẵn sàng sử dụng (còn 3 ngày)" / "Còn hiệu lực" | Hai tên | "Còn hiệu lực (còn 3 ngày)" |
| V39 | `account/page.tsx:724`; `TicketDetailDialog.tsx:255` | "Combo Phim + VR" / "Phim + VR" | Hai tên, "Phim" viết hoa giữa câu | "Combo phim + VR" |
| V40 | `ChangePasswordDialog.tsx:78`; `account/page.tsx:627` | "Thay đổi mật khẩu" / nút "Đổi mật khẩu" | Khác chữ | "Đổi mật khẩu" |
| V41 | `ChangePasswordDialog.tsx:118`; `reset-password:243`; `RegisterDialog:265` | "Xác nhận mật khẩu mới" / "Nhập lại mật khẩu mới" / "Nhập lại mật khẩu" | Không thống nhất | "Nhập lại mật khẩu mới" |
| V42 | `TicketDetailDialog.tsx:211, :224`; `OrderLines.tsx:279`; `checkout/page.tsx:534, :555` | "Tổng tiền chưa giảm" / "Tạm tính (giá gốc)"; "Số tiền thanh toán" / "Tổng cộng" / "Tổng thanh toán" | Nhiều tên | "Tạm tính" và "Tổng thanh toán" |
| V43 | `account/page.tsx:438`; `users.ts:55` | "Tên không được để trống" / "Tên tối đa 100 ký tự" | Ô ghi "Họ và tên" | "Vui lòng nhập họ và tên" / "Họ và tên tối đa 100 ký tự" |
| V44 | `TicketDetailDialog.tsx:341`; `booking:1032` | "Danh sách phim:" / "Phim trong gói" | Hai tên | "Phim trong gói" |
| V48 | `OTPDialog.tsx:303, :359`; `register-otp.ts` | "Xác thực 2 lớp", nút "Xác thực" / "Xác minh email", "Mã xác minh" | "xác thực" / "xác minh" lẫn lộn | Đăng ký dùng "Xác minh", đăng nhập dùng "Xác thực"; nút "Xác nhận mã" |
| V49 | `OTPDialog.tsx:220` | "OTP không hợp lệ" | Cụt | "Mã OTP không đúng, vui lòng kiểm tra lại." |
| V50 | `OTPDialog.tsx:191` | "Vui lòng nhập đầy đủ … số OTP" | Vụng | "Vui lòng nhập đủ … số của mã OTP" |
| V51 | `OTPDialog.tsx:310` | "…giúp chỉ bạn mới đăng nhập được tài khoản." | Vụng | "…để chắc chắn chỉ bạn mới đăng nhập được tài khoản." |
| V52 | `OTPDialog.tsx:254, :321` | Ngoặc cong “…” / chỗ khác ngoặc thẳng "…" | Không thống nhất | Chọn một kiểu |
| V53 | `RegisterDialog.tsx:85` / `:253` | Hai câu khác nhau cho cùng lỗi mật khẩu | Không thống nhất | Dùng "Mật khẩu chưa hợp lệ. Ít nhất 8 ký tự…" |
| V54 | `RegisterDialog.tsx:192` | "Đăng ký tài khoản để trải nghiệm đặt vé phim đa chiều tại Cinesphere." | Vụng | "Tạo tài khoản để đặt vé nhanh hơn và xem lại vé đã mua." |
| V55 | `ForgetPasswordDialog.tsx:81` | "Lấy lại quyền truy cập" | Dịch sát "Regain access" | "Lấy lại mật khẩu" |
| V56 | `reset-password/page.tsx:187` | "Đang chuyển tới đăng nhập, bạn hãy dùng mật khẩu mới." | Thiếu "trang" | "Đang chuyển tới trang đăng nhập. Bạn hãy dùng mật khẩu mới." |

## Trang chủ, tin tức, khác

| # | Chỗ | Câu hiện tại | Vấn đề | Gợi ý |
|---|---|---|---|---|
| V57 | `HeroSection.tsx:581`; `PromotionShowcase.tsx:231` | "…hãy chọn ở dropdown trên header trước khi đặt vé." | Tiếng Anh | "…hãy chọn lại chi nhánh ở đầu trang trước khi đặt vé." |
| V59 | `VRShowcase.tsx:487` | "Thêm giỏ hàng" | Thiếu "vào" | "Thêm vào giỏ hàng" |
| V60 | `MovieScheduleSection.tsx:553`; `MovieSchedulePanel.tsx:291` | "Suất kế tiếp" / "Suất kế" | Không thống nhất, cụt | "Suất tiếp theo" |
| V61 | `MovieScheduleSection.tsx:300` | "Đang nạp đồng hồ lịch chiếu..." | Dịch máy "loading" | "Đang tải lịch chiếu..." |
| V62 | `HeroSection.tsx:442` | "Dùng không gian nhỏ mô phỏng thế giới vô biên." | Cụt, vụng | "Từ một không gian nhỏ, mở ra cả thế giới vô biên." |
| V63 | `TechnologyBanner.tsx:404` | "Tại sao bạn không nên bỏ lỡ?" | Dịch sát, đọc ngược nghĩa | "Vì sao bạn không thể bỏ lỡ?" |
| V64 | `VRShowcase.tsx:33` / `:191` | "Bộ rung phản hồi xúc giác Haptic Vest" / "áo xúc giác Haptic Vest" | Một thiết bị hai tên | "Áo rung xúc giác (Haptic Vest)" |
| V65 | `PromotionShowcase.tsx:212`; `VRShowcase.tsx:314`, `:499` | "Đặt ngay" / "ĐẶT NGAY" / "Đặt vé ngay" | Không thống nhất | "Đặt vé ngay" |
| V66 | `bai-viet/page.tsx:83`; `bai-viet/[slug]/page.tsx:202` | "Cinesphere Editorial" / "Cinesphere News" | Tiếng Anh hiện trên trang | "Biên tập Cinesphere" / "Tin tức Cinesphere" |
| V67 | `bai-viet/page.tsx:17, :21, :38` (mô tả trên Google) | "review đánh giá các siêu phẩm…", "độc quyền", "đội ngũ chuyên gia" | Lặp nghĩa, có thể nói quá | "Tin tức phim ảnh, đánh giá phim mới và xu hướng công nghệ chiếu rạp tại Cinesphere." |
| V69 | `next-client/src/lib/utils.ts:70` | "12 Tháng 5, 2026" | Trật tự kiểu tiếng Anh, "Tháng" viết hoa | "12/05/2026" hoặc "12 tháng 5 năm 2026" |
| V70 | `Footer.tsx:324` | "Tên đại diện:" | Không đúng thuật ngữ | "Người đại diện:" |
| V71 | `Footer.tsx:343` | "Tất cả quyền được bảo lưu." | Dịch sát "All rights reserved" | "Bản quyền thuộc về Cinesphere." |

Còn khoảng 15 câu nhỏ thuần văn phong chưa đưa vào bảng (ví dụ "photon", "CG" trong lời quảng cáo; "Kính thực tế ảo thế hệ mới Ultra HD độ phân giải cao" lặp ý).

## Không thống nhất (tóm tắt)

- **Mã của khách:** "mã đặt vé" (đa số), "mã vé", "mã xác nhận", "mã" → dùng "mã đặt vé".
- **Thứ khách đặt:** "gói", "dịch vụ", "mục", "vé" → dùng "gói".
- **Tên gói phim:** "Gói vé phim", "Gói vé chiếu phim", "Gói Phim", "Gói vé" → "Gói vé phim".
- **Đơn:** "đơn" / "đơn hàng", "đặt vé" làm danh từ, "giao dịch" → "đơn".
- **Nút không hủy:** "Hủy bỏ", "Đóng", "Giữ đơn".
- **OTP:** "OTP", "Mã OTP", "mã xác minh", "Mã xác thực" (chỗ này thật ra là bước chống robot).
- **Liên kết:** "liên kết" (web) và "link" (máy chủ).
- **Email sai:** "Email không hợp lệ", "Email không đúng định dạng", "Vui lòng nhập email hợp lệ".
- **Lỗi chung:** "Đã có lỗi xảy ra, vui lòng thử lại.", "Có lỗi xảy ra. Vui lòng thử lại.", "Đã xảy ra lỗi, vui lòng thử lại sau.", "Hệ thống đang bận, vui lòng thử lại sau ít phút."
- **Họ tên:** "Họ và tên", "Họ tên", "Tên".
- **Đơn vị tiền:** "₫" và "đ".
- **Dấu chấm lửng:** "…" và "...". **Dấu "!"** chỉ có ở vài câu của máy chủ.
- **"Đổi chi nhánh"** và **"chuyển chi nhánh"**.

## Cần chủ web trả lời trước khi sửa

1. V17: có văn bản điều khoản đặt vé / chính sách bảo mật chưa? (để làm trang và liên kết)
2. V19: giá có thu "phí dịch vụ" không, hay chỉ "đã gồm VAT"?
3. V69: ngày bài viết hiện "12/05/2026" hay "12 tháng 5 năm 2026"?
