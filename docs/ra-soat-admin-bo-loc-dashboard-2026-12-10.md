# Rà soát admin: thanh lọc, nút và dashboard (10/12/2026)

Bản này là **kế hoạch, chưa sửa mã**. Sửa xong mục nào thì ghi lại ở cuối.

**Nguồn**
- Đọc mã của mọi màn trong admin (3 nhóm, đọc song song).
- Xem màn thật trên local ở 1440 và 1366, có đo vị trí.

**Mức ưu tiên**
- **P1**: lỗi hoặc gây hiểu sai, nên sửa trước.
- **P2**: làm cho dễ dùng, đồng bộ giữa các màn.
- **P3**: thêm nếu còn thời gian.

---

## 1. Tóm tắt

1. **Mỗi màn tự viết thanh lọc theo một kiểu riêng.**
   - Có 5 kiểu ô tìm, 2 kiểu nút chọn (pill trong hộp xám và nút xanh rời).
   - Có 3 cách sắp xếp: select kèm nút chiều, bấm tiêu đề cột, mũi tên chữ ↑↓.
   - Nút "Thêm", "Xem đã xóa", "Làm mới" lúc nằm trên đầu trang, lúc nằm lẫn trong thanh lọc.
2. **Thanh lọc bị vỡ thành 2–3 hàng ở 1366**, đẩy bảng xuống thấp. Đo trên màn thật ở 1366 x 768:

   | Màn | Số hàng điều khiển | Bảng bắt đầu cách đầu vùng nội dung |
   |---|---|---|
   | Voucher | 3 | 396 px (gần nửa màn) |
   | Danh sách phim | 3 | 330 px |
   | Nhật ký hoạt động | 3 | 316 px |
   | Đơn hàng | 3 | 293 px |
   | Gói vé | 2 (không có ô tìm) | 288 px |
   | Khách hàng, Bài viết, Nhật ký email | 1 | 220 px |

   Nguyên nhân chính: nút "Thêm…", "Xem đã xóa", "Làm mới" nằm chung hàng với bộ lọc, và select chi nhánh rộng theo tên dài nhất.
3. **Lỗi thật cần sửa trước** (mục 2).
4. **Dashboard:** số liệu đúng, nhưng điều khiển khó hiểu:
   - 3 bộ chọn thời gian riêng rẽ;
   - nửa dưới đi theo một "năm" bị giấu;
   - 2 card màu khác hẳn phần còn lại;
   - vài chỉ số khó đọc.
   Đề xuất bố cục mới ở mục 5.

---

## 2. Lỗi cần sửa trước (P1)

| # | Lỗi | Ở đâu | Hậu quả |
|---|---|---|---|
| 1 | **Tìm nhân viên thiếu ngoặc trong câu SQL** | `server/routes/admin/staff-management.ts:74`: `email LIKE q OR fullname LIKE q` ghép vào `and()`. Đã kiểm tra: drizzle 0.45.1 không bọc ngoặc từng điều kiện. | Khi gõ ô tìm, điều kiện chi nhánh và "ẩn siêu quản trị" bị bỏ qua với những người khớp email. Quản lý chi nhánh A gõ "a" là thấy cả siêu quản trị và nhân viên chi nhánh khác. Lọc vai trò/chi nhánh cũng sai. **Lộ dữ liệu, sửa ngay** bằng `or(like(...), like(...))`. Đã rà: không còn chỗ nào khác viết kiểu này. |
| 2 | **Đổi bộ lọc không về trang 1** | Danh sách phim, Gói vé, Đơn hàng, Voucher, Nhật ký hoạt động, Nhật ký email | Đang ở trang 3 mà đổi chi nhánh hay trạng thái thì ra "Không có … khớp bộ lọc", dù thật ra có. |
| 3 | **Số trang lưu trong localStorage** | Gói vé, Voucher | Mở lại màn rơi đúng vào trang cũ, có thể là trang rỗng. |
| 4 | **Đếm sai tổng** | Gói vé, Voucher: "Đang hiển thị N" là số dòng của trang. Phân trang không có tổng. | Người xem tưởng chỉ có 10 gói, 10 voucher. |
| 5 | **Gói vé không có ô tìm** | `TicketsContent.tsx`. Server đã nhận `q`, chỉ cần thêm tìm theo `code`. | Phải lật từng trang để tìm một gói. |
| 6 | **Tìm không ra mà báo "đã xử lý hết"** | Việc cần xử lý → tab Chuyển khoản | Nhân viên tưởng hết việc. Cần hiện "Không tìm thấy" kèm "Bỏ lọc". |
| 7 | **Bài viết mất bộ lọc sau khi sửa** | Bài viết: sửa mở trang `/posts/:id/edit`, quay lại là mất trang và bộ lọc. | Phải lọc lại sau mỗi lần sửa. |
| 8 | **"Xóa vĩnh viễn" bài viết chỉ một cú bấm** | Nằm cạnh nút "Lưu trữ" trong cùng hộp thoại | Bấm nhầm là mất bài, không hoàn tác được. Tách thành nút riêng, có hỏi lại. |
| 9 | **Đơn hàng: trạng thái chỉ có "Đã thanh toán / Tất cả"** | Công tắc ở `TransactionsContent.tsx` | Không lọc được "Chờ thanh toán", "Đã hủy", "Hết hạn" dù server đã hỗ trợ. Chỉ cần sửa client. |
| 10 | **Voucher: công tắc "Chỉ đang hoạt động" chồng lên select "Tình trạng"** | Công tắc mặc định bật | Voucher đã tắt bị ẩn mà người dùng không để ý. |

---

## 3. Mẫu thanh lọc chung (làm một lần, dùng cho mọi màn)

### 3.1 Bố cục

```
┌ PageHeader ───────────────────────────────────────────────────────────────┐
│ Tiêu đề                                [Làm mới] [Đã xóa] [+ Thêm …]       │
│ 123 phim (tổng thật, không phải số dòng của trang)                         │
└───────────────────────────────────────────────────────────────────────────┘
┌ Thanh lọc (1 card) ───────────────────────────────────────────────────────┐
│ [🔍 Tìm …                 ✕] [Trạng thái ▾] [Chi nhánh ▾] [Lọc phụ ▾]     │
│ (hàng 2 chỉ khi có ngày:) [Lọc ngày theo ▾] [Từ … – Đến …]                 │
│                                                 12 kết quả · [Bỏ lọc (2)] │
└───────────────────────────────────────────────────────────────────────────┘
Bảng: sắp xếp bằng cách bấm tiêu đề cột
Phân trang: "Trang 1/5 · 48 phim" + chọn 10/20/50 dòng
```

**Quy ước**
1. **Mọi nút cấp trang nằm ở `PageHeader`**: Thêm, Đã xóa, Làm mới, Xuất Excel. Thanh lọc chỉ chứa bộ lọc.
   - Riêng việc này đã đủ để Chi nhánh, Nhân viên, Vai trò, Phim, Voucher hết vỡ dòng ở 1366.
2. **Ô tìm**
   - Có icon, nút ✕, tự bỏ dấu cách thừa.
   - Tự tìm khi ngừng gõ khoảng 400 ms, Enter để tìm ngay. Bỏ nút chữ "Tìm kiếm" (tiết kiệm khoảng 120 px).
   - Placeholder ghi rõ tìm được theo những gì, ví dụ "Mã đặt vé, nội dung CK (CS…), SĐT, email, mã voucher".
3. **Công tắc dùng để lọc → đổi thành select "Trạng thái"** có đủ các lựa chọn (Tất cả / Đang hoạt động / Ngừng …).
   - Hiện đang có công tắc mặc định bật ở màn này, tắt ở màn kia.
4. **Select chi nhánh dùng chung**
   - Siêu quản trị: có "Tất cả chi nhánh".
   - Nhân viên nhiều chi nhánh: "Tất cả chi nhánh của tôi".
   - Nhân viên 1 chi nhánh: ẩn select.
   - Dùng tên ngắn, độ rộng cố định.
   - Báo lỗi khi tải hỏng, không quay mãi.
5. **Một cách sắp xếp duy nhất**: bấm tiêu đề cột. Bỏ select sắp xếp, nút đổi chiều, mũi tên chữ ↑↓.
6. **"Bỏ lọc (n)"** luôn ở cuối thanh lọc, chỉ bật khi đang lọc. Hiện nút này chỉ có trong ô "không có dữ liệu".
7. **Bộ lọc nằm trên URL** (`?q=&status=&branch=&page=`) thay cho localStorage.
   - Đổi bất kỳ bộ lọc nào là về trang 1.
   - Bấm Back hay mở lại thì giữ đúng chỗ.
   - Màn khác dẫn link sang được, ví dụ voucher → các đơn dùng mã, khách → đơn của khách.
8. **Ở 1024** thanh lọc xuống dòng theo nhóm (tìm + trạng thái | chi nhánh + lọc phụ | ngày), không vỡ từng ô.
9. **Nút trên dòng khi không có quyền**: luôn hiện ở dạng khóa kèm giải thích, không ẩn.
   - Hiện màn Phim ẩn nút xóa nhưng chỉ khóa nút sửa.

### 3.2 Bộ phận dùng chung cần làm

| Bộ phận | Thay cho |
|---|---|
| `useListFilters()` (hook): bộ lọc trên URL, tự về trang 1, trả `isFiltered`, `activeCount`, `clear()` | localStorage tự viết ở Phim, Gói vé, Đơn hàng, Voucher, Chi nhánh. Sửa luôn lỗi P1 #2, #3, #7. |
| `AdminFilterBar` (card, khe tìm / lọc / tóm tắt + Bỏ lọc) | 4 kiểu toolbar khác nhau |
| `FilterSearch` | 5 kiểu ô tìm |
| `FilterSelect` (độ rộng cố định, cắt chữ dài) | Class select chép ở nhiều nơi (`text-xs` / `text-sm` / `font-semibold`) |
| `FilterSegment` (nút chọn kiểu pill) | Pill hộp xám và nút xanh rời ở Việc cần xử lý |
| `BranchFilterSelect` + `useBranchFilter()` | Logic chọn chi nhánh chép 6 lần |
| `DateRangeFilter` (Từ–Đến + nút nhanh Hôm nay / 7 ngày / 30 ngày) | Đơn hàng, Nhật ký hoạt động, và chỗ cần thêm ở Nhật ký email |
| `SortableHead` | Select sắp xếp, nút chiều, mũi tên ↑↓ |
| `AdminPagination`: thêm chọn số dòng, `totalLabel` bắt buộc | 10 hoặc 20 dòng cố định tùy màn |
| `DeletedListPage` (một trang thùng rác cấu hình được) | 5 trang "đã xóa" gần như chép y nhau |
| `RowActionButton`: thêm kiểu `archive` | Bài viết dùng icon thùng rác cho việc lưu trữ |

---

## 4. Từng màn

Ghi chú: **(S)** = cần sửa server, còn lại chỉ sửa client.

### 4.1 Vận hành rạp

**Danh sách phim**
- **P1:** đổi bộ lọc về trang 1 (qua `useListFilters`).
- **P2:** thứ tự lọc: Tìm (tên, mô tả) | Chi nhánh | Trạng thái (Tất cả / Đang hoạt động / Ngừng; server đã hỗ trợ `inactive`) | Gói vé (Tất cả / Chưa có gói) **(S)**.
- **P2:** "Thêm phim", "Phim đã xóa", "Làm mới" lên đầu trang.
- **P2:** nút "Sửa ở trang Gói vé" trong chi tiết phim mở `/tickets?movie_id=…`, lọc sẵn theo phim.
- **P3:** ô trạng thái chỉ giữ công tắc hoặc nhãn, không cả hai. Nút xóa khóa thay vì ẩn.
- **Bỏ:** select sắp xếp và nút đổi chiều; câu "Tổng cộng N phim" đang lặp hai chỗ.

**Lịch chiếu**
- **P2:** thêm thanh lọc trên danh sách chi nhánh, chỉ sửa client vì dữ liệu đã có:
  - tìm "Chi nhánh hoặc phim" (trả lời được "chi nhánh nào đang chiếu phim X");
  - chip "Chưa có lịch (n)" và "Có suất của phim đã xóa (n)".
- **P2:** nút "Làm mới" cùng kiểu với các màn khác.
- **P3:** chip "Có suất của phim đang ngừng" **(S)**.

**Gói vé & bảng giá**
- **P1:** thêm ô tìm "Tên hoặc mã gói" (**(S)**, một dòng: thêm `code` vào điều kiện tìm). Đếm tổng thật. Về trang 1. Bỏ lưu số trang.
- **P2:** thứ tự lọc: Tìm | Loại (Tất cả / Vé phim / Gói VR) | Chi nhánh | Phim (chỉ khi loại không phải VR) **(S)** | Trạng thái (Đang bán / Ngừng bán / Tất cả) **(S)**.
- **P2:** chỉ sắp xếp bằng tiêu đề cột. Thêm cách sắp mặc định "Như khách thấy" (`display_order`).
- **P2:** "Thêm gói", "Gói đã xóa", "Làm mới" lên đầu trang.
- **P3:** lọc "Chỉ thành viên", "Bị ẩn ở chi nhánh" **(S)**; xuất bảng giá CSV.

**Bài viết & bảng tin**
- **P1:** bộ lọc trên URL để quay lại từ trang sửa giữ đúng chỗ. Tách "Xóa vĩnh viễn" thành nút riêng có hỏi lại.
- **P2:** khóa nút lưu trữ với bài đang xuất bản (kèm "Gỡ xuất bản trước"), đổi icon thành Archive.
- **P2:** lọc Chi nhánh **(S)**, việc nhỏ vì đã có hàm dùng chung.
- **P3:** lọc "Nổi bật", sắp theo lượt xem **(S)**; tìm theo tiêu đề và tóm tắt thay cho toàn bộ HTML.

### 4.2 Kinh doanh & vé

**Đơn hàng**
- **P1:**
  - Select Trạng thái: Tất cả / Chờ thanh toán / Đã thanh toán / Đã hủy / Hết hạn thanh toán. Bỏ công tắc.
  - Placeholder ô tìm nói rõ tìm được nội dung CK và mã voucher. Bỏ dấu cách thừa ở cả client và server.
  - Về trang 1 khi đổi lọc.
- **P2:**
  - Hàng 1: Tìm | Trạng thái | Loại (Tất cả / Phim / VR / Combo; "VR" khớp cả combo) **(S)** | Chi nhánh.
  - Hàng 2: "Lọc ngày theo: Ngày tạo | Ngày thanh toán" **(S)** | Từ–Đến | Bỏ lọc.
    - Hiện cách lọc ngày bị ẩn: đơn đã trả lọc theo ngày trả, đơn khác theo ngày tạo.
    - Select "Thời gian tạo / thanh toán" trông như chọn mốc lọc nhưng thật ra chỉ để sắp xếp.
- **P2:** lọc "Tình trạng vé": Chưa dùng / Đã dùng / Hết hạn **(S)**.
- **P2:** nút soát vé nhanh trên đơn chờ thanh toán đổi tên thành "Xác nhận thanh toán". Không hiện với mã dạng `BK…`.
- **P2:** chi tiết đơn có "Xem khách hàng", dẫn sang Khách hàng đã lọc theo email.
- **P3:** "Gửi lại email vé" trong chi tiết đơn (API đã có). Chọn số dòng 10/20/50.
- **Bỏ:** select "Phương thức" (chỉ có VietQR), nút icon đổi chiều sắp xếp.

**Việc cần xử lý**
- **P1:** tab Chuyển khoản: tìm không ra thì hiện "Không tìm thấy" và "Bỏ lọc".
- **P2:**
  - Dùng chung `FilterSegment` cho trạng thái ở cả 3 tab.
  - Tab Đơn và Email có ô tìm **(S)**, rẻ vì server đã lọc trong bộ nhớ.
  - Tìm số tiền chấp nhận "120.000", "120k".
  - Mã CS bấm được để mở đơn.
  - Trạng thái, từ khóa, trang lên URL.
- **P3:** tab Chuyển khoản lọc theo khoảng ngày **(S)**.

**Mã giảm giá (Voucher)**
- **P1:**
  - "Thêm voucher" (nhãn cố định), "Voucher đã xóa", "Làm mới" lên đầu trang.
  - Gộp công tắc vào select "Tình trạng": Tất cả / Đang bật / Đã tắt / Chưa bắt đầu / Hết hạn / Sắp hết lượt / Hết lượt.
  - Đếm tổng thật.
- **P2:**
  - Thứ tự lọc: Tìm | Tình trạng | Phạm vi (Phim / VR, cùng thứ tự với Đơn hàng) | Chi nhánh | Nhân viên bán | Bỏ lọc.
  - Thêm tình trạng "Khách dùng được" **(S)**.
  - Chi tiết voucher có "Xem các đơn dùng mã", dẫn sang Đơn hàng.
  - Màn đã xóa luôn tải danh sách chi nhánh. Nút "Về danh sách" dùng mũi tên quay lại, không dùng icon khôi phục.

**Soát vé**
- **P2:** "Xóa kết quả" đổi icon thành ✕ (hiện trông như Làm mới). Tra mã mới thì ghi `?code=` lên URL để Back hoặc tải lại không mất.
- **P3:** placeholder nhắc cả nội dung CK. Link "Tìm theo SĐT ở Đơn hàng" khi khách mất mã.

**Tài khoản khách hàng**
- **P2:**
  - Sắp xếp theo Tổng chi / Lượt đặt / Đặt gần nhất **(S)**; dữ liệu đã có sẵn trong truy vấn.
  - Lọc "Đã đặt / Chưa đặt" **(S)**.
  - Đơn gần nhất trong chi tiết bấm được.
  - Bộ lọc lên URL.
- **P3:** "Làm mới" lên đầu trang. Xuất CSV, cần quyết định quyền nào được xuất.

### 4.3 Quản trị & nhân sự

**Chi nhánh**
- **P1:** "Thêm chi nhánh", "Xem đã xóa" lên đầu trang.
- **P2:**
  - Select Trạng thái thay công tắc.
  - Lọc Mở cửa / Đóng cửa **(S)**; hàm xử lý đã hỗ trợ, router chưa đọc tham số.
  - "Xem đã xóa" chỉ hiện cho siêu quản trị, cho khớp server (hiện người khác bấm vào bị 403).

**Nhân viên**
- **P1:**
  - Sửa lỗi SQL tìm kiếm (mục 2 #1).
  - Thêm lọc Trạng thái: Đang hoạt động / Ngừng / Chưa đổi mật khẩu **(S)**.
  - Nút trang lên đầu trang.
- **P2:**
  - Tìm thêm theo SĐT **(S)**.
  - Select vai trò và chi nhánh độ rộng cố định, ẩn khi không có lựa chọn.
  - Nút Khóa / Mở khóa ngay trên dòng.
  - Trong chi tiết có nút "Xem nhật ký", mở Nhật ký hoạt động lọc theo người đó.
- **P3:** sắp xếp theo "Đăng nhập cuối".

**Quyền & vai trò**
- **P2:**
  - Tìm theo tên tiếng Việt, lọc trên client; hiện gõ "Quản lý rạp" không ra vai trò mặc định.
  - Chip Loại: Mặc định / Tùy chỉnh. Xóa đoạn code chết.
  - Bấm cả dòng mở ở chế độ xem; hiện đang vào thẳng chế độ sửa.
  - "Khởi tạo vai trò mặc định" vào menu "⋯".
  - Hộp xóa hiện tên đã dịch.
- **P3:** nút xóa khóa kèm giải thích khi vai trò còn nhân viên.

**Nhật ký hoạt động**
- **P1:** về trang 1 khi đổi lọc. Bộ lọc lên URL.
- **P2:**
  - Thứ tự: Tìm | Nhân viên (tìm được, gồm cả người đã khóa) | Đối tượng | Hành động (nhóm lại) | Từ–Đến kèm nút nhanh | Bỏ lọc.
  - Sửa placeholder: gõ "Cập nhật" hiện không khớp `update`.
- **P3:** lọc theo chi nhánh (cần thêm cột vào bảng nhật ký); xuất CSV.

**Nhật ký email**
- **P1:** về trang 1 khi đổi lọc.
- **P2:**
  - Tìm thêm theo mã đặt vé và tiêu đề **(S)**; khi khách hỏi, nhân viên thường có mã vé.
  - Lọc Người nhận (Khách / Nhân viên) **(S)** và Từ–Đến **(S)**.
  - Lối tắt "Chỉ email lỗi". Bộ lọc lên URL.
- **P3:** nút "Gửi lại" ngay trên dòng email vé bị lỗi. Chữ trạng thái giống chữ trên nhãn.
- **Lưu ý:** nhân viên chi nhánh hiện thấy email của mọi chi nhánh. Cần quyết định có giới hạn hay không.

**Tệp media**
- **P2:** nút "Xóa hàng chờ" đổi icon (hiện dùng icon làm mới). Thư viện lọc theo chi nhánh, trên client.
- **P3:** gộp "Xem trực tiếp" và "Mở tab mới" thành một nút. Lọc trạng thái. Chân trang ghi "N / tổng".

**Mẫu email**
- **P2:** thêm tiêu đề trang. Rút các nút chuyển chế độ thành icon kèm tooltip; "Gửi thử" đặt riêng một hàng (hiện ở 1366 vỡ 2 hàng).
- **P3:** "Chưa gửi" đổi thành "Chưa dùng". Đổi icon một trong hai mục menu email (đang trùng).

**Cấu hình hệ thống**
- **P3:** nút "Hoàn tác" khi có thay đổi chưa lưu.

**Các trang "đã xóa"**
- **P2:**
  - Gộp thành một `DeletedListPage`, dùng chung thanh lọc với trang chính.
  - Thêm lọc chi nhánh (server đã nhận ở phim, gói).
  - Placeholder chi nhánh đã xóa nói "tên, mã, địa chỉ" nhưng chỉ tìm theo tên.
  - Nhân viên đã xóa hiện tên vai trò thô (`manager`).
- **P3:** hộp khôi phục nêu tên mục. Tô sáng mục menu tương ứng.
- **Không thêm "Xóa vĩnh viễn":** chưa có nhu cầu.

---

## 5. Dashboard

### 5.1 Hiện nay (đo trên màn thật ở 1440 x 900)

```
Tiêu đề + [Tất cả chi nhánh ▾] [Làm mới]
5 card hôm nay: Doanh thu hôm nay | Doanh thu tháng | Đơn hôm nay | Việc cần xử lý | Vé sắp hết hạn
┌ Phân tích doanh thu (2/3) ─ [Ngày|Tháng|Năm] [bộ chọn] ┐ ┌ Top 5 gói vé ─ [Tuần|Tháng|Năm] ┐
└────────────────────────────────────────────────────────┘ └──────────────────────────────────┘
┌ Khách chi nhiều nhất 2026 (dải XANH) ┐ ┌ Hệ thống & vận hành (dải ĐEN) ┐   ← bắt đầu ở y = 866, dưới mép màn
```

**Vấn đề**
1. **Ba bộ chọn thời gian riêng, một cái bị giấu.**
   - Doanh thu có Ngày / Tháng / Năm.
   - Top 5 có Tuần / Tháng / Năm (7 hoặc 30 ngày gần nhất, hoặc cả năm đang chọn).
   - Nửa dưới đi theo "năm đang chọn", mà năm chỉ đổi được khi biểu đồ doanh thu đang ở chế độ Năm.
   - Người xem không biết "Hệ thống & vận hành" là số của năm nào.
2. **Hai card nửa dưới tô màu đậm** (xanh, đen) trong khi cả trang là card trắng; hai tab màu cam ở Top 5 cũng khác tab xám của doanh thu. Mắt bị kéo xuống chỗ ít quan trọng nhất.
3. **Hơn 8 icon (i)** và chữ in hoa 11px dày đặc: khó quét.
4. **Chỉ số khó đọc hoặc gây hiểu sai.**
   - "Tình trạng thanh toán" cả năm: thanh đỏ chiếm gần hết (51 đã trả, 157 hủy hoặc hết hạn). Phần lớn là đơn QR khách bỏ dở, không phải sự cố, nhưng nhìn như báo động. Cột "hủy" lại gộp hủy với hết hạn.
   - "Thời gian từ lúc trả tiền đến lúc soát vé" (30,4 giờ): ít ai cần, không biết dùng làm gì.
   - "Khách quay lại 17%": định nghĩa lạ, "khách mới" là tài khoản tạo trong năm đã chọn.
5. **Server tính thừa:** tổng phim, tổng toys, tổng khách, tổng giao dịch, doanh thu theo phương thức, thống kê thanh toán, cơ cấu doanh thu, tiền giảm voucher. Màn hình không dùng, chỉ còn trong khai báo kiểu. Đây là truy vấn chạy uổng mỗi lần mở dashboard.
6. **Select chi nhánh** là select gốc của trình duyệt, khác select chi nhánh ở các màn khác.

**Giữ nguyên (đang tốt)**
- 5 card "hôm nay", có so sánh với hôm qua và tháng trước.
- Biểu đồ doanh thu có cột xám của kỳ trước, có tách doanh thu phim / VR, có bảng doanh thu theo chi nhánh khi xem tất cả.
- Top 5 gói vé.
- Khách chi nhiều nhất.
- Khung giờ đặt vé, lượt soát vé theo thứ.
- Ẩn số tiền với người không có quyền xem doanh thu.

### 5.2 Bố cục mới đề xuất

```
┌ Bảng điều khiển ───────────────────────────────────────────────────────────────────┐
│ [Chi nhánh ▾ (dùng chung)]   Kỳ xem: [Ngày | Tháng | Năm] [10/12/2026 ▾]   [Làm mới] │
│ "Đang xem: Tháng 12/2026 · Tất cả chi nhánh"  (một dòng nói rõ kỳ đang xem)         │
└───────────────────────────────────────────────────────────────────────────────────┘
HÔM NAY (không theo Kỳ xem; nhãn ghi rõ "Hôm nay")
[Doanh thu hôm nay] [Đơn hôm nay] [Việc cần xử lý →] [Vé sắp hết hạn →]
                                                    (Doanh thu tháng chuyển xuống biểu đồ)
THEO KỲ XEM
┌ Doanh thu (2/3) ────────────────────────────┐ ┌ Top 5 gói vé (1/3) ─────────┐
│ Tổng · so kỳ trước · số đơn · phim/VR        │ │ cùng Kỳ xem, bỏ tab riêng    │
│ Cột theo ngày/tháng + cột xám kỳ trước       │ │                              │
│ Doanh thu theo chi nhánh (khi Tất cả)        │ │                              │
└──────────────────────────────────────────────┘ └──────────────────────────────┘
┌ Khách chi nhiều nhất ┐ ┌ Vé & soát vé ─────────┐ ┌ Khi nào khách đến ──────────┐
│ (card trắng,         │ │ Tỷ lệ vé đã dùng      │ │ [Giờ đặt vé | Thứ soát vé]  │
│  bấm tên → khách)    │ │ Đơn: đã trả / bỏ dở / │ │ một biểu đồ, đổi bằng tab   │
│                      │ │ đã hủy (số rõ ràng)   │ │                             │
└──────────────────────┘ └───────────────────────┘ └─────────────────────────────┘
```

**Điểm chính**
1. **Một bộ chọn kỳ ở đầu trang**, cùng với chi nhánh, điều khiển mọi thứ bên dưới trừ 4 card "Hôm nay".
   - Bỏ tab riêng của Top 5. Bỏ bộ chọn trong card doanh thu.
   - Có một dòng chữ "Đang xem: …" để không ai phải đoán.
2. **Mọi card nền trắng, cùng kiểu tiêu đề.** Bỏ dải xanh và dải đen; tab cùng một kiểu.
   - Chỉ giữ 1 icon (i) cho mỗi card, khi thật cần.
   - Nhãn chữ thường, đậm vừa, thay cho chữ in hoa 11px.
3. **"Doanh thu tháng"** bỏ khỏi hàng "Hôm nay", vì biểu đồ ở kỳ Tháng đã có tổng và so sánh. Hàng "Hôm nay" còn 4 card, rộng hơn, dễ đọc ở 1024.
4. **Thay "Tình trạng thanh toán"** bằng 3 con số tách bạch:
   - Đã trả.
   - Khách bỏ dở (hết hạn QR, chưa trả).
   - Đã hủy.
   Màu trung tính, không dùng thanh đỏ lớn.
5. **Bỏ** "Thời gian từ lúc trả tiền đến lúc soát vé" và "Khách quay lại". Nếu muốn giữ "Khách quay lại", đổi định nghĩa thành "khách có từ 2 đơn trở lên trong kỳ".
6. **Gộp** "Khung giờ đặt vé" và "Lượt soát vé theo thứ" vào một card có 2 tab, để hai biểu đồ nhỏ không nằm chồng nhau.
7. **Bấm được để đi tiếp:**
   - Khách VIP → Khách hàng đã lọc.
   - "Vé sắp hết hạn" → Đơn hàng lọc vé sắp hết hạn.
   - Gói trong Top 5 → Gói vé.
   - Cần các màn đó đọc bộ lọc trên URL (mục 3).
8. **Server:** bỏ các số liệu tính thừa (mục 5.1 #5). Top 5 và các chỉ số tính theo cùng một kỳ.
9. **P3:**
   - Card "Lịch chiếu hôm nay" (số suất theo chi nhánh).
   - Tự làm mới 4 card "Hôm nay" mỗi vài phút.

---

## 6. Thứ tự làm đề xuất

| Đợt | Nội dung | Ghi chú |
|---|---|---|
| 0 | Sửa lỗi SQL tìm nhân viên | Nhỏ, nên lên live sớm (lộ dữ liệu giữa chi nhánh) |
| 1 | Bộ phận chung (mục 3.2) + áp cho 4 màn nặng nhất: Đơn hàng, Voucher, Gói vé, Phim | Sửa luôn phần lớn lỗi P1 |
| 2 | Áp cho các màn còn lại + các trang "đã xóa" | Phần lớn chỉ sửa client |
| 3 | Dashboard bố cục mới | Có bỏ số liệu thừa ở server |
| 4 | Các tham số server **(S)** cấp P2 | Gom theo route |
| 5 | Mục P3 | Tùy thời gian |

Mỗi đợt: chạy `tsc`, xem màn thật ở 1440 / 1366 / 1024 và trên điện thoại, đưa lên preview trước, live sau khi được đồng ý.

## 7. Quyết định (10/12, đã chốt hết: làm theo đề xuất)

1. **Ô tìm: tự tìm khi ngừng gõ.** Đã chốt.
   - Tìm sau khoảng 400 ms kể từ lúc ngừng gõ; Enter tìm ngay; có nút ✕. Bỏ nút chữ "Tìm kiếm".
   - Các trang quản trị phổ biến cũng làm vậy với ô tìm trong danh sách.
   - Ngoại lệ: Soát vé giữ Enter, vì máy quét mã gửi Enter sau mỗi mã.
2. **Bộ lọc: lưu trên URL và nhớ lần trước.** Đã chốt.
   - URL là nơi giữ bộ lọc: bấm Back, tải lại hay gửi link cho đồng nghiệp đều giữ đúng chỗ.
   - Khi mở màn từ menu (URL trống), lấy lại bộ lọc lần trước của màn đó (chi nhánh, trạng thái, loại).
   - Không nhớ số trang và từ khóa tìm, để không mở ra trang rỗng hay kết quả lạ.
   - Nút "Bỏ lọc (n)" luôn cho thấy đang lọc mấy điều kiện.
3. **Dashboard: một bộ chọn kỳ chung ở đầu trang.** Đã chốt.
4. **Bỏ 2 chỉ số** "Thời gian từ lúc trả tiền đến lúc soát vé" và "Khách quay lại"; thay thanh "Tình trạng thanh toán" bằng 3 con số. Đã chốt.
5. **Nhật ký email: giới hạn theo chi nhánh.** Đã chốt.
   - Email gắn với đơn (email vé, nhắc hạn) → chỉ người phụ trách chi nhánh của đơn thấy.
   - Email gửi nhân viên → chỉ người quản lý chi nhánh của nhân viên đó thấy.
   - Email tài khoản khách (OTP, đặt lại mật khẩu) không thuộc chi nhánh nào → ai có quyền xem nhật ký email đều thấy, giống màn Khách hàng đang dùng chung cả chuỗi.
   - Siêu quản trị thấy tất cả.
   - Làm được: bảng `email_logs` đã có `booking_id` và `staff_id`. Cần sửa server **(S)**.
6. **Xuất CSV khách hàng:** tạm bỏ qua.

## 8. Tiến độ (10/12)

Đã làm xong trên máy local, đã commit vào main (fccc64ae, 0a402b90, 4b93a796, b3471815). **Chưa push, chưa lên preview/live.**

- Mọi màn danh sách dùng thanh lọc chung: lọc nằm trên địa chỉ trang, tự tìm khi ngừng gõ, đổi lọc là về trang 1, nút "Bỏ lọc (n)", chọn số dòng mỗi trang, tổng số thật từ server.
- Nút của trang (Làm mới, Thùng rác, Thêm, Xuất Excel) đưa lên đầu trang. Sắp xếp bằng tiêu đề cột.
- Liên kết giữa các màn: đơn ↔ khách, voucher → đơn dùng nó, phim → gói của phim, nhân viên → nhật ký của họ, việc cần xử lý → đơn.
- Nhật ký email giới hạn theo chi nhánh như mục 7.5.
- Dashboard: một thanh chọn kỳ (ngày / tháng / năm) cho mọi thẻ dưới hàng "Hôm nay"; bỏ 2 chỉ số ít dùng; tình trạng đơn thành 3 con số.
- Đã đo: không màn nào tràn ngang ở 1440 / 1366 / 1024 và điện thoại 375; ở 1366 mọi bảng vừa khung.
- Kiểm tra: `tsc` sạch, vitest 1741 test đạt.

Vòng 2 (10/12, làm nốt các mục còn lại, đã commit, chưa push):
- Việc cần xử lý: tab "Email gửi lỗi" theo quy tắc 7.5, số trên menu khớp tab; tab chuyển khoản lọc theo ngày tiền về.
- Gói vé: lọc "Chỉ thành viên" / "Bị ẩn ở chi nhánh"; nút "Xuất bảng giá" (CSV).
- Dashboard: thẻ "Lịch chiếu hôm nay"; hàng "Hôm nay" tự làm mới 3 phút một lần; bỏ route doanh thu cũ và code không dùng.
- Nhật ký hoạt động: lọc theo chi nhánh của nhân viên; người không phải siêu quản trị chỉ thấy nhật ký của nhân viên chi nhánh mình và của chính mình; nút "Xuất CSV" (tối đa 10 000 dòng).
- Dùng chung: nút bị khóa hiện lý do khi di chuột; FilterSelect có nhóm; Tệp media một nút "Mở trong tab mới"; trang "… đã xóa" tô sáng mục menu cha.
- Kiểm tra: tsc sạch, vitest 1773 test đạt; đo trên trình duyệt ở 1366 / 1024 / 375.

Còn để sau: xuất CSV khách hàng (người dùng chọn tạm bỏ qua).
