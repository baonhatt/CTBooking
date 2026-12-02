# Kế hoạch tái cấu trúc dữ liệu chi nhánh — bản cuối

Ngày lập: 27/11/2026. Cập nhật: 27/11/2026 theo các quyết định đã chốt (mục 9).
Trạng thái: **code đã làm xong ở local, đã diễn tập trên bản sao live ở local; chưa commit, chưa chạy gì trên preview/live.**
Mọi số liệu lấy từ DB live bằng truy vấn **chỉ đọc** ngày 27/11/2026.

---

## 0. Mục tiêu và nguyên tắc

1. **Một logic duy nhất.** Toàn hệ thống (API, admin, web khách, cron, webhook) chỉ đọc/ghi theo mô hình mới.
2. **Dữ liệu cũ được sửa cho khớp mô hình mới** bằng SQL do script sinh ra (đọc lại được trước khi chạy).
3. **Không mất dữ liệu, không mất đơn, không lệch tiền.** Không `DELETE`/`DROP` trên bảng đang có. Chỉ tạo bảng mới, thêm cột mới,
   ghi vào bảng/cột mới và điền các ô `branch_id` đang trống của đơn cũ (đã duyệt). Số đơn và tổng tiền trước–sau phải khớp tuyệt đối.
4. **Diễn tập trên bản sao live ở local trước**, rồi preview, cuối cùng live.
5. **Nhiều chi nhánh không phải sửa code:** quan hệ bằng bảng nối có chỉ mục.
6. **Rỗng hay thiếu không bao giờ nghĩa là "mọi chi nhánh".** "Mọi chi nhánh" chỉ khi ghi rõ `all_branches = 1`.

---

## 1. Hiện trạng và vì sao rối

### 1.1 Cách lưu cũ

| Bảng | Cột chi nhánh | Ý nghĩa ngầm | Quan hệ khác lưu bằng JSON |
|---|---|---|---|
| `movies` | `branch_ids` (chuỗi JSON) + `branch_id` | NULL = mọi chi nhánh; `"[]"` = chưa cấu hình; `branch_id` = chi nhánh **đầu tiên** | — |
| `ticket_packages` (gói phim và VR) | như trên | như trên | `combo` = id phim; **combo rỗng = mọi phim của chi nhánh** |
| `vouchers` | `branch_ids` | NULL **hoặc `"[]"`** = mọi chi nhánh (khác các bảng kia) | `applicable_ticket_package_ids` (NULL/`[]` = mọi gói); `excluded_ticket_package_ids`, `applicable_user_ids` (không chỗ nào dùng) |
| `posts`, `site_media` | `branch_ids` | NULL = mọi chi nhánh | — |
| `bookings` | `branch_id` | 143 đơn cũ để trống | — |

### 1.2 Nguyên nhân gốc
Hai nguồn sự thật (`branch_ids` và `branch_id`); quan hệ lưu bằng chuỗi JSON (không khóa ngoại, không chỉ mục, ~45 file tự parse);
ý nghĩa ngầm khác nhau giữa các bảng; API trả dữ liệu thô để admin/web khách tự lọc.

### 1.3 Lỗi đã tìm thấy (đều hết khi chuyển)
| # | Lỗi | Vị trí cũ |
|---|---|---|
| L1 | Trang đặt vé loại phim dùng chung vì so chi nhánh đầu tiên | `next-client/src/app/booking/page.tsx:333` |
| L2 | Phim của gói lọc theo chi nhánh đầu tiên của gói; hết phim thì tự lấy mọi phim chi nhánh | `server/routes/user/tickets.ts:135`, `:141` |
| L3 | Xóa chi nhánh chỉ kiểm tra cột cũ | `server/routes/admin/branches.ts:493-504` |
| L4 | Lịch chiếu công khai hiện suất của phim đã ẩn / không còn ở chi nhánh | `server/routes/user/showtimes.ts:21` |
| L5 | Server cho tạo suất chiếu với phim không thuộc chi nhánh | `server/routes/admin/showtimes.ts:151` |

---

## 2. Dữ liệu live (kiểm tra chỉ đọc 27/11/2026)

### 2.1 Danh mục
| Kiểm tra | Kết quả |
|---|---|
| Phim / gói | 19 / 40 (12 gói phim "mọi phim của chi nhánh", 10 gói phim có danh sách phim, còn lại gói VR) |
| `branch_id` khác chi nhánh đầu tiên / id chi nhánh không tồn tại / combo có phim lỗi / suất chiếu sai chi nhánh | 0 / 0 / 0 / 0 |
| Gói "mọi chi nhánh" | 2 (gói #4, #5; combo viết kiểu cũ `[4, 5, 1, 2, 3]`, script đọc được) |
| Voucher | 2, đều đã xóa |
| Bài viết / media | 3 / 6, tất cả "mọi chi nhánh" |
| Bản ghi chưa gắn chi nhánh (`"[]"`) | **0** (đếm bằng lệnh `generate` trên bản sao live 27/11; script liệt kê tên/mã nếu có) |

### 2.2 Đơn hàng
| Nhóm | Số lượng | Cách xử lý |
|---|---|---|
| Đơn không có chi nhánh | **143**, tạo 23/12/2025–27/08/2026, trước khi có chi nhánh đầu tiên (27/08/2026 14:36); 114 đơn mua gói chỉ bán ở Vạn Hạnh, 29 đơn gói "mọi chi nhánh" | Gán Vạn Hạnh (id 2) — **đã duyệt** |
| Dòng VR không có chi nhánh | 1 | Lấy theo chi nhánh của đơn — **đã duyệt** |
| Đơn HN mua gói #3/#7 (nay chỉ HCM) | 10 | Giữ nguyên: đơn là bản chụp lúc mua |
| Vé đã dùng | 33 | Không đổi gì: vé vẫn dùng `is_used` + `checked_in_at` như cũ |

---

## 3. Mô hình mới

### 3.1 Quyết định thiết kế
- Mỗi quan hệ nhiều–nhiều là một **bảng nối** có khóa ngoại và chỉ mục. **Có dòng = đang chiếu/bán ở chi nhánh đó**; ngưng ở chi nhánh nào thì xóa dòng đó.
- **"Mọi chi nhánh" = `all_branches = 1`** (chi nhánh mở sau tự có). `all_branches = 0` và không có dòng nối = **chưa gắn chi nhánh**:
  không hiện ở đâu, chỉ Super Admin sửa được, admin tự vào gắn rồi lưu (không sửa bằng SQL).
- "Gói dùng mọi phim của chi nhánh" là **`movie_scope = 'all_at_branch'`**; `'selected'` = danh sách trong `package_movies`.
- **Một giá, một thứ tự chung** cho gói bán nhiều chi nhánh (lấy từ `ticket_packages`). Muốn giá khác ở chi nhánh B: tạo gói mới cho B rồi gỡ B
  khỏi gói cũ (Super Admin hoặc nhân viên quản lý mọi chi nhánh của gói làm).
- **Vé giữ đúng cơ chế cũ**: mỗi vé quét một lần (`is_used` + `checked_in_at`), gói hội viên cũng vậy. Lịch sử ai quét lấy từ `audit_logs`
  (`check_in` / `force_checkin`). Không có vé nhiều lượt.
- Hạn dùng vé theo `ticket_expiry_days` của chi nhánh như hiện nay.
- Đơn hàng là bản chụp, không bị đánh giá lại theo cấu hình hiện tại.

### 3.2 Bảng mới (migration `worker/migrations/0005_branch_links.sql`)
`movie_branches(movie_id, branch_id)`, `package_branches(package_id, branch_id)`, `package_movies(package_id, movie_id)`,
`voucher_branches(voucher_id, branch_id)`, `voucher_packages(voucher_id, package_id)`, `post_branches(post_id, branch_id)`,
`site_media_branches(media_id, branch_id)`. Khóa chính là cặp cột; xóa bản ghi thì xóa theo (CASCADE); chi nhánh `RESTRICT`.
Chỉ mục theo `branch_id` cho mọi bảng nối của phim/gói, theo `movie_id` cho `package_movies`.

### 3.3 Cột mới
`movies.all_branches`, `ticket_packages.all_branches`, `ticket_packages.movie_scope`, `vouchers.all_branches`, `vouchers.all_packages`,
`posts.all_branches`, `site_media.all_branches` (mặc định 0 / `'selected'`). Chỉ mục `bookings(branch_id, created_at)`, `showtimes(branch_id, start_time)`.

Voucher **không** có bảng khách hàng hay danh sách gói loại trừ: hai cột JSON cũ đó chưa từng được logic nào dùng; dữ liệu cũ giữ nguyên trong DB.

### 3.4 Cột cũ sau khi chuyển
`movies.branch_id / branch_ids`, `ticket_packages.branch_id / branch_ids / combo`, các cột JSON của `vouchers`, `posts.branch_ids`, `site_media.branch_ids`:
- **Không xóa khỏi DB, giữ nguyên giá trị** (để đối chiếu và để quay lại được).
- **Gỡ khỏi `shared/schema.ts`** nên code không đọc/ghi được nữa. `server/lib/branch-ids.ts`, `client/lib/branch-ids.ts` đã xóa.
- `bookings.checked_in_at`, `bookings.is_used`, `bookings.combo` (bản chụp phim của đơn) **giữ nguyên trong schema và code**.

### 3.5 Quy tắc (viết một lần trong `server/lib/catalog-scope.ts`)

| Câu hỏi | Quy tắc |
|---|---|
| Phim X chiếu ở chi nhánh B? | phim đang hoạt động, chưa xóa **và** (`all_branches = 1` **hoặc** có dòng `movie_branches(X,B)`) |
| Gói P bán ở B? | gói đang hoạt động, chưa xóa **và** (`all_branches = 1` **hoặc** có dòng `package_branches(P,B)`) |
| Phim của P khi xem ở B | `all_at_branch` → mọi phim chiếu ở B; `selected` → phim đã chọn ∩ phim chiếu ở B. Gói phim không còn phim nào chiếu ở B thì **không bán ở B** (ẩn khỏi danh sách, đặt vé bị từ chối) |
| Suất chiếu | chỉ tạo/sửa/sao chép với phim chiếu ở chi nhánh đó; bỏ chi nhánh khỏi phim khi còn suất chiếu ở đó thì bị chặn |
| Voucher V cho đơn ở B | chi nhánh: `all_branches` hoặc có dòng `voucher_branches`; gói: `all_packages` hoặc có trong `voucher_packages`; voucher giới hạn gói phải có ít nhất một gói (QĐ 16) |
| Form admin gửi lên | **tạo**: bắt buộc ghi rõ `all_branches: true` hoặc `all_branches: false` + `branch_ids` (rỗng được = chưa gắn); thiếu → **400**, kể cả Super Admin. Gói phim bắt buộc `movie_scope`, và "Chọn phim" phải có ít nhất một phim (form và server đều chặn, 400; gói VR không áp dụng); voucher bắt buộc `all_packages` (trừ voucher loại "all") và danh sách gói không được rỗng (QĐ 16). **sửa**: không gửi trường nào = giữ nguyên (ví dụ nút "Gỡ xuất bản" chỉ gửi trạng thái), gửi thiếu/sai → 400 |
| Nhân viên chi nhánh gán chi nhánh | chỉ chi nhánh của mình, ít nhất một; không được "mọi chi nhánh" hay "chưa gắn" (403) |
| Nhân viên chi nhánh sửa bản ghi | chỉ khi mọi chi nhánh của bản ghi thuộc mình; bản ghi mọi chi nhánh hoặc chưa gắn → chỉ Super Admin |
| Quét vé | nhân viên chỉ quét đơn có `branch_id` thuộc chi nhánh của mình; Super Admin quét mọi đơn; không quét chéo. Chống quét trùng: `UPDATE ... WHERE is_used = 0`, không đổi được dòng nào thì báo "vừa được quét" |
| Đơn mới | luôn có `branch_id` (chi nhánh khách chọn, không có thì chi nhánh mặc định); đơn phim và đơn VR đều chỉ nhận chi nhánh còn tồn tại, đang hoạt động và mở cửa |
| Yêu cầu của khách cho một chi nhánh không tồn tại / đã xóa / ngừng hoạt động | không trả danh mục nào |
| Xóa chi nhánh | chặn nếu còn phim/gói/voucher/bài viết/media gắn riêng với chi nhánh đó, còn giao dịch hoặc nhân viên |
| Yêu cầu của khách không có chi nhánh | trả lời theo chi nhánh mặc định |
| Ảnh/video trang chủ (media) | nhân viên chi nhánh được tải lên cho chi nhánh của mình (QĐ 15); quyền được kiểm tra **trước** khi gửi file lên cloud (`POST /api/admin/site-media/check`); thay file của media cũ giữ nguyên chi nhánh của media đó; web khách lấy media theo chi nhánh đang chọn |
| Bài viết công khai | API danh sách và chi tiết loại luôn bài chưa gắn chi nhánh ở server (tổng số trang đúng) |

---

## 4. Code đã sửa

- **Module chung** `server/lib/catalog-scope.ts`: bộ lọc SQL (chạy được cả trong `db.query.x.findMany`), đọc/ghi bảng nối trong một batch,
  kiểm tra form, quyền nhân viên, danh mục cho khách (`moviesAtBranch`, `packagesAtBranch`, `packageAtBranch`), voucher, số liệu chi nhánh.
- **Server**: `admin/tickets.ts`, `movies.ts`, `vouchers.ts`, `posts.ts`, `site-media.ts`, `branches.ts`, `showtimes.ts`, `dashboard.ts`, `payments.ts`;
  `user/tickets.ts`, `movies.ts`, `showtimes.ts`, `vr-bookings.ts`, `vouchers.ts`, `users.ts`, `public-catalog.ts`, `public-posts.ts`,
  `booking/validate.ts`, `create.ts`, `query.ts` (chỉ đổi chỗ đọc gói của voucher), `confirmation-email.ts`; router `posts`, `site-media`, `publicRouter`.
- **API khách** trả dữ liệu **đã lọc theo chi nhánh** (gói kèm đúng phim của gói tại chi nhánh đó); web khách không tự lọc nữa.
- **Admin**: form phim/gói/voucher/bài viết/media dùng `all_branches` + `branch_ids` (rỗng = "Chưa chọn CN"), gói có lựa chọn
  "Mọi phim chiếu ở chi nhánh" / "Chọn phim", voucher có "Tất cả gói" / danh sách.
- **Web khách**: trang đặt vé dùng phim server gửi; bài viết chưa gắn chi nhánh không hiện ở đâu (danh sách, tìm kiếm, trang bài, sitemap).
- **Script** `scripts/migrate-branch-links.cjs` (mục 5).

## 5. Sửa dữ liệu cũ

`node scripts/migrate-branch-links.cjs generate <nơi> --out file.sql` đọc DB và sinh file SQL để đọc lại trước khi chạy:

| Bước | Nội dung | Đụng dữ liệu cũ? |
|---|---|---|
| A–F | Điền bảng nối và cờ mới từ cột cũ (phim, gói, phim của gói, voucher + gói của voucher, bài viết, media), theo đúng quy tắc cũ ở mục 1.1 | Không (chỉ bảng/cột mới) |
| G | `UPDATE bookings SET branch_id = 2 WHERE branch_id IS NULL AND created_at < <ngày tạo chi nhánh đầu tiên>` | Có — điền ô trống, **đã duyệt** |
| H | Dòng VR không có chi nhánh lấy chi nhánh của đơn | Có — điền ô trống, **đã duyệt** |

- Script **từ chối** sinh SQL khi bảng nối đã có dữ liệu (code mới có thể đã chạy, sinh lại sẽ xóa thay đổi trong admin). `--force` làm rỗng
  bảng nối rồi nạp lại — chỉ dùng trước khi deploy (diễn tập, hoặc giữa lúc chạy migration và deploy).
- Script **liệt kê bản ghi chưa gắn chi nhánh** (tên/mã) để bạn tự vào admin gắn; không sửa chúng bằng SQL.
- `verify`: bảng nối khớp 100% cột cũ, không còn đơn/dòng VR thiếu chi nhánh, liệt kê bản ghi chưa gắn (cảnh báo).
- `snapshot` + `compare`: chụp từng đơn (tiền, giá gốc, giảm giá, trạng thái, đã dùng, giờ quét, mã vé), từng dòng VR, từng voucher log và
  id cuối của các bảng chính. `compare` chỉ so dữ liệu **có từ trước lần chụp đầu**: tiền của đơn cũ đổi → lỗi; trạng thái/đã dùng đổi mà
  `updated_at` không đổi → lỗi; dòng cũ biến mất → lỗi. Đơn mới, đơn được cron đóng, vé được quét giữa hai lần chụp được **liệt kê riêng**
  (không báo động giả, A6).
- `check`: kiểm tra định kỳ sau khi chuyển: đơn và dòng VR thiếu chi nhánh phải = 0; bản ghi chưa gắn chỉ cảnh báo.
- `reverse`: **chỉ dùng khi quay lại code cũ** — sinh SQL ghi ngược bảng nối vào cột cũ cho mọi bản ghi (kể cả bản ghi tạo bằng code mới),
  gồm `branch_ids`, `branch_id` (chi nhánh đầu tiên), `combo`, danh sách gói voucher. Voucher/gói "không có chi nhánh/gói" ghi `[0]` vì code cũ
  hiểu `[]` của voucher là "mọi".

### 5.1 Dòng đơn và danh sách riêng (QĐ 20–23, script `scripts/migrate-order-lines.cjs`)

`generate <nơi> --out order-lines.sql` đọc DB và sinh SQL (chạy **sau** migration 0006 và script chi nhánh):

| Nguồn cũ | Bảng mới | Ghi chú |
|---|---|---|
| `ticket_package_name` (JSON `[{package_id,name,quantity,price}]` hoặc tên) + `ticket_unit_price` × `ticket_count` | `booking_items` (dòng gói phim) | Tên gói lấy đúng chữ đã lưu trên đơn |
| `booking_vr_items` | `booking_items` (dòng VR) | Giữ nguyên tiền đã lưu trên dòng (giá, giảm giá, thành tiền) |
| `booking_vr_items` của đơn `movie` (#173–#190) | `booking_items` (dòng gói phim) | Các dòng này **chính là** dòng gói phim: thay cho dòng tính từ cột, không đếm 2 lần |
| `movie_title` / `movie_poster` / `movie_duration`, `combo` | `booking_item_movies` của dòng phim đầu tiên | `movie_id` chỉ điền khi chắc chắn (1 tên, 1 id); thiếu thì để trống |
| Giảm giá của đơn chưa nằm trên dòng nào | chia cho các dòng còn lại theo tỷ lệ giá, dòng cuối nhận phần dư | Tổng giảm giá các dòng = giảm giá của đơn |
| `movies.genres` | `genres` + `movie_genres` | Một thể loại mỗi slug: "Phiêu Lưu" và "Phiêu lưu" là một (giữ cách viết gặp trước) |
| `ticket_packages.features` | `package_features` | |
| `branches.banner_images` | `branch_banners` | |
| `branches.settings.payment_config` | `branch_payment_accounts` | Trang QR và webhook SePay đọc từ đây |

- Thông tin cũ không có (mã gói, mô tả, tính năng, thông tin VR, thể loại, ngày phát hành của dòng đơn) **để trống**, không lấy từ gói/phim
  hiện tại. Dòng tách ra có `source = 'migrated'`; thời gian lấy theo đơn (dòng đơn) hoặc theo bản ghi gốc (danh sách).
- Cột cũ và `booking_vr_items` **không bị đổi**. Code mới không đọc/ghi chúng nữa (QĐ 20, không ghi kép).
- Từ chối khi bảng mới đã có dòng `migrated` hoặc danh sách; `--force` xóa dòng `migrated` + 5 bảng danh sách rồi nạp lại (dòng do code
  mới ghi, `source = 'order'`, không bao giờ bị xóa). Cùng một DB luôn sinh cùng một file SQL.
- `check` (B7, phần đơn — chạy sau khi chuyển và **hằng tuần**): với từng đơn, tổng `line_total` = `total_price`, tổng giảm giá các dòng =
  giảm giá của đơn, tổng `quantity` = `ticket_count`; mỗi dòng `giá × số lượng − giảm giá = thành tiền`; in tài khoản ngân hàng từng chi nhánh
  (bảng `branch_payment_accounts`). Đơn lệch thì liệt kê, không tự sửa.
- `check-lists` (phần danh mục — **chỉ ngay sau khi chuyển, trước khi deploy code mới**): mọi danh sách cũ (thể loại, tính năng gói, banner,
  tài khoản trong `settings`) = bảng mới. Sau lần sửa đầu tiên trên admin mới, lệnh này báo khác biệt mà không phải lỗi (code mới chỉ ghi bảng
  mới, QĐ 20; lưu chi nhánh bỏ `payment_config` khỏi `settings`), nên không chạy định kỳ.

## 6. Quy trình

### 6.0 Sao lưu live — bắt buộc trước bất kỳ lệnh ghi nào
1. `npx wrangler d1 export cinema-db --remote --config worker/wrangler.toml --output db_backup/live-<yyyymmdd-hhmm>.sql`.
2. Nạp thử bản export vào một DB local trống; đếm số dòng các bảng chính và tổng tiền theo trạng thái — phải bằng số đọc trên live.
3. `npx wrangler d1 time-travel info cinema-db --config worker/wrangler.toml` → ghi bookmark và giờ.
4. Lưu trong `db_backup/` ở máy local (đã có trong .gitignore, không commit). Giữ ít nhất 30 ngày.
5. Sao lưu lần 2 sau khi chạy SQL dữ liệu, trước khi deploy.

Khôi phục (chỉ khi bạn đồng ý): lỗi code → deploy lại bản code trước + chạy SQL `reverse`; lỗi dữ liệu → `time-travel restore` về bookmark
rồi nhập lại đơn phát sinh sau mốc; dự phòng cuối → tạo DB mới từ file export.

### 6.1 Diễn tập trên bản sao live ở local (được phép làm ngay)
`npm run db:clone-prod-local` (export live chỉ đọc; DB local cũ được sao lưu trong `worker/.wrangler/state-backup-*`) → `snapshot` →
`npx wrangler d1 migrations apply cinema-db --local` (0005 + 0006) → `migrate-branch-links generate` → đọc SQL → chạy → `verify` →
`migrate-order-lines generate` → đọc SQL → chạy → `migrate-order-lines check` + `check-lists` → `snapshot` → `compare` →
so sánh API khách từng chi nhánh với logic cũ → test tự động → thử trên trình duyệt. Biên bản ghi ở cuối tài liệu.

### 6.2 Preview
Clone live → preview (quy trình đã có), lặp lại 6.1 trên preview với code mới deploy lên preview.

### 6.3 Live (làm lúc nào cũng được vì web đang vắng khách; trong lúc chạy migration/SQL không sửa danh mục)
1. Sao lưu theo 6.0. 2. `snapshot`. 3. `migrations apply --remote` (0005 + 0006, chỉ thêm bảng/cột/chỉ mục).
4. `migrate-branch-links generate --remote` → đọc → chạy; `verify`. 5. `migrate-order-lines generate --remote` → đọc → chạy; `check` + `check-lists`.
6. `snapshot` + `compare`, sao lưu lần 2. 7. Deploy backend → admin → web khách. Đơn tạo bằng code cũ giữa bước 5 và 7 chưa có dòng:
chạy lại `migrate-order-lines generate --force` **trước khi deploy** để thêm (`check` sẽ báo "no line" nếu còn sót).
8. `check` của hai script; theo dõi đơn mới, SePay (nhật ký có tài khoản nhận), cron, soát vé. 9. Vào admin gắn chi nhánh cho các bản ghi chưa gắn.

### 6.4 Quay lại nếu có sự cố
Dữ liệu cũ (cột cũ, tiền, trạng thái) không bị đổi ngoài các ô `branch_id` trống được điền, nên quay lại = deploy bản code trước,
sau đó chạy SQL `reverse` (đọc trước) để thay đổi danh mục làm trên code mới không bị mất. Time Travel chỉ là phương án cuối.
Theo QĐ 20 (đã chấp nhận): đơn tạo bằng code mới không có cột cũ, nên sau khi quay lại, màn hình cũ hiện trống tên gói/phim của các đơn
đó; tiền, trạng thái, mã vé vẫn đúng. Thể loại, tính năng, banner, tài khoản ngân hàng sửa trên code mới không tự về cột cũ.

## 7. Kiểm thử
- Unit test `catalog-scope.ts` và các route (SQLite trong bộ nhớ): mọi chi nhánh / một / nhiều / chưa gắn; gói `selected` / `all_at_branch`;
  voucher có/không giới hạn gói; form thiếu phạm vi → 400; quyền nhân viên; chi nhánh mới mở; xóa chi nhánh còn dữ liệu.
- Diễn tập 6.1 với các kiểm tra 5; so sánh API khách từng chi nhánh trước/sau.
- Thử trên trình duyệt: trang chủ, đặt vé, thanh toán, voucher, tài khoản, soát vé, form phim/gói/voucher/bài viết/media.

## 8. Việc sau phát hành (không đụng dữ liệu)
- Test quét mã nguồn bảo đảm không còn tên cột cũ (`ticket_packages.combo`, `branch_ids`, …), phân biệt với `bookings.combo` là bản chụp đơn.
- Chạy hằng tuần: `node scripts/migrate-order-lines.cjs check --remote` (chỉ phần đơn) và `node scripts/migrate-branch-links.cjs check --remote`.
  Không chạy `check-lists` định kỳ (xem mục 5: sau khi admin sửa danh mục trên code mới nó luôn báo khác biệt).

## 9. Quyết định đã chốt (27/11/2026)
1. Bản ghi chưa gắn chi nhánh: để nguyên, không sửa bằng SQL, form không bắt buộc; script liệt kê; chỉ Super Admin sửa.
2. Duyệt bước G, H (143 đơn + 1 dòng VR → Vạn Hạnh).
3. Không thêm trigger chặn `branch_id` NULL; code bắt buộc chi nhánh khi tạo đơn; `check` đếm NULL = 0.
4. Quét vé chỉ trong chi nhánh của nhân viên, Super Admin quét mọi đơn.
5. Chuyển live lúc nào cũng được; không sửa danh mục trong lúc chạy migration/SQL.
6. Sao lưu live chỉ lưu trong `db_backup/` ở local.
7. Diễn tập 6.1 được làm ngay.
8. Gói hội viên = gói thường, quét 1 lần.
9. Bỏ vé nhiều lượt (không có `uses_*`, `ticket_checkins`).
10. Một giá chung; giá khác thì tạo gói mới.
11. Bỏ `redeem_scope`, `valid_days`.
12. Bảng nối không có cờ bật/tắt riêng: có dòng = đang bán/chiếu.
13. Form phải ghi rõ phạm vi chi nhánh (và gói của voucher); thiếu → 400, không bao giờ ngầm hiểu "mọi chi nhánh".
14. Gói phim "Chọn phim" không có phim nào → không cho lưu (form và server trả 400, khi tạo và khi sửa phim của gói). Gói VR không áp dụng.
15. Nhân viên chi nhánh được tạo ảnh/video (media) cho chi nhánh của mình; kiểm tra quyền trước khi tải file lên cloud; thay file giữ nguyên chi nhánh của media cũ.
16. Voucher giới hạn gói (`all_packages = false`) mà danh sách gói rỗng → chặn hẳn: form không cho lưu, server trả 400 khi tạo hoặc sửa.
17. Công tắc "Tất cả chi nhánh" trong form admin chỉ hiện cho Super Admin. Nhân viên chi nhánh (kể cả nhân viên chưa có chi nhánh) chỉ chọn trong chi nhánh của mình.

---

## 10. Biên bản diễn tập 6.1 (local, bản sao live export lúc 11:25 ngày 27/11/2026)

| Bước | Kết quả |
|---|---|
| Migration `0005` | áp dụng thành công trên bản sao |
| `generate` | phim 19 (24 liên kết), gói 40 (2 mọi chi nhánh, 41 liên kết), voucher 2, bài viết 3 và media 6 (mọi chi nhánh); 12 gói "mọi phim của chi nhánh", 60 liên kết phim đã chọn; 143 đơn → Vạn Hạnh |
| Bản ghi chưa gắn chi nhánh cần bạn gắn trong admin | **không có** (0) |
| `verify` | OK: bảng nối khớp 100% cột cũ; 0 đơn và 0 dòng VR thiếu chi nhánh |
| `snapshot` + `compare` | OK: số đơn từng trạng thái, mọi tổng tiền, số vé đã dùng, số có giờ quét, số có mã, dòng VR, voucher log, số dòng các bảng khớp từng con số |
| Chạy `generate` lần 2 | bị chặn đúng (bảng nối đã có 129 dòng) |
| `check` | 0 đơn / 0 dòng VR thiếu chi nhánh; 0 cảnh báo |
| `reverse` | sinh được SQL ghi ngược (110 dòng), không chạy |
| API khách so với logic cũ, 4 chi nhánh | **0 khác biệt** (gói, phim trong từng gói, phim đang chiếu, gói VR); media trả theo chi nhánh; bài viết công khai đếm đúng |
| Test tự động | server/worker 1008/1008 (gồm test quét tên cột cũ), admin 114/114; typecheck toàn repo và web khách 0 lỗi |
| Trình duyệt (lượt trước, cùng code trừ các sửa nhỏ của mục A) | gói không chi nhánh lưu được và khách không thấy; gắn Vạn Hạnh thì khách thấy đúng 6 phim, HN không thấy; đặt vé đúng chi nhánh/giá; soát vé lần 1 thành công, lần 2 bị chặn; form thiếu lựa chọn → 400 |

## 11. Sửa 4 lỗ hổng sau khi rà toàn bộ trường hợp (30/11/2026)

| # | Lỗ hổng | Cách sửa |
|---|---|---|
| 1 | Gói phim không còn phim nào ở một chi nhánh vẫn được bán | Gói đó không bán ở chi nhánh ấy (theo đề xuất của bản rà soát; không quay lại kiểu cũ "tự lấy mọi phim") |
| 2 | Đơn VR không kiểm tra chi nhánh có tồn tại / hoạt động / mở cửa | Một hàm kiểm tra chung `assertBranchTakesOrders` cho cả đơn phim và đơn VR; yêu cầu của khách với chi nhánh không hợp lệ không trả gì |
| 3 | `reverse` ghi `[0]` cho voucher, chạy lại `generate --force` đọc thành rỗng = mọi chi nhánh / mọi gói | Script giữ `[0]` là "không ở đâu"; đã thử trên bản sao: `reverse` → `generate --force` giữ nguyên "chưa gắn chi nhánh" |
| 4 | Bảng "Top gói" bỏ phần vé phim của đơn phim + VR, trộn giá niêm yết với tiền sau giảm giá | Tính cả phần phim của đơn phim + VR; mọi dòng tính theo giá niêm yết × số lượng |

Diễn tập lại trên bản sao live mới (30/11/2026): `verify`, `compare`, `check` đều đạt; test server 1014/1014, admin 114/114,
typecheck sạch. Trên bản sao: 0 đơn đã thanh toán có `is_used` trống; 2 đơn phim + VR đều lưu dòng phim dạng JSON.

## 12. Đợt mới: sửa lỗi + mọi danh sách có bảng riêng (QĐ 18–24, duyệt 30/11/2026)

### 12.1 Quyết định
18. Gói phim không có phim nào ở một chi nhánh → ẩn ở chi nhánh đó (web + server chặn tạo đơn). Form gói cảnh báo theo từng chi nhánh
    ("Hà Nội: không có phim nào trong gói chiếu ở đây, gói sẽ bị ẩn"), vẫn cho lưu; danh sách gói có nhãn "Ẩn ở: … (không có phim)".
19. SePay: không chặn. Lưu `gateway` + tài khoản nhận vào nhật ký đơn; lệch tài khoản của chi nhánh trong đơn → đơn vẫn paid, ghi cảnh báo
    (`sepay_account_mismatch`) để đối soát. So tài khoản theo chữ + số (tài khoản ảo kiểu `VRVPTH65408` giữ nguyên chữ).
20. Không ghi kép cột cũ của đơn; không giữ logic cũ (rollback: đơn mới hiện trống tên gói/phim ở màn cũ, tiền vẫn đúng).
21. Mọi danh sách có bảng riêng (không dùng bảng chung kiểu EAV). Dòng đơn gộp phim + VR: `booking_items` (`package_type`) +
    `booking_item_movies`; `booking_vr_items` giữ trong DB, chép sang, không đọc nữa.
22. Bảng danh mục mới: `genres`, `movie_genres`, `package_features`, `branch_payment_accounts`, `branch_banners`. Settings khác của chi
    nhánh và nhật ký giữ JSON.
23. Mọi bảng mới + bảng nối chi nhánh có `created_at`, `updated_at`. Dòng tách từ dữ liệu cũ lấy thời gian của bản ghi gốc (dòng đơn theo đơn).
24. Làm cùng đợt với phần chi nhánh, làm kỹ; live sau cùng, sau khi sửa hết lỗi.

### 12.2 Việc đã làm (code chưa commit, chưa deploy)
| Việc | Nội dung |
|---|---|
| A1 | `withHiddenAtBranches` (catalog-scope): admin nhận `hidden_at_branches` cho từng gói; route `POST /api/admin/tickets/hidden-branches-preview` cho form cảnh báo |
| A2 | Webhook SePay ghi `gateway`, `account_number`, `sub_account` vào mọi nhật ký của đơn; `sepay_paid` / `sepay_account_mismatch` khi đơn thành paid |
| A6 | Không ẩn được chi nhánh mặc định (tạo, sửa, bật/tắt → 400); bài viết công khai lọc chi nhánh + phân trang ở server (`branch_id`, `featured=1`); soát vé coi `is_used` NULL là chưa dùng; `snapshot`/`compare` không báo động giả; trang đặt vé dùng một nguồn chi nhánh |
| B1/B2 | Migration `0006_order_lines_and_lists.sql`; module `server/lib/order-lines.ts`: chia giảm giá cho mọi dòng (dòng cuối nhận phần dư, không âm, luôn cộng đúng tiền đơn); ghi dòng trong **cùng batch** với đơn (tìm đơn theo `pay_txt_code`) |
| B3/B9 | Schema bỏ cột cũ của đơn và `booking_vr_items`; không ghi kép; không DROP/DELETE dữ liệu cũ |
| B4 | `server/lib/catalog-lists.ts`: thể loại, tính năng gói, banner, tài khoản ngân hàng đọc/ghi qua bảng; API giữ nguyên hình dạng (tính năng gói nay là danh sách thật, web khách đọc được) |
| B5 | 7 bảng nối có `created_at`/`updated_at` (0005); script chi nhánh điền theo bản ghi gốc |
| B6/B7 | `scripts/migrate-order-lines.cjs` (mục 5.1) |
| B8 | Tạo đơn phim/VR, email, trang tài khoản, soát vé, giao dịch admin, khách hàng admin, dashboard (top gói và tỷ lệ phim/VR theo `line_total`), chặn xóa gói đã có đơn (đếm `booking_items`) đều đọc dòng đơn; API trả thêm `items`; hóa đơn đọc giảm giá đã lưu trên dòng; bỏ kiểu "gói đầu tiên" (đơn không nêu gói → 400) |

### 12.3 Thử script B6/B7 trên bản sao local (30/11/2026)
`generate`: 209 đơn → 212 dòng, không có ghi chú bất thường. Chạy SQL → `check`: **209/209 đơn khớp** tiền, giảm giá và số vé; mọi danh sách
khớp; tài khoản: Hà Nội và Vạn Hạnh OCB `VRVPTH65408`, Bình Dương VCB `1071994439`, Tân Phú VCB `1071994917`. Chạy `generate` lần 2 bị
chặn đúng; `--force` sinh đúng cùng SQL (ngoài các lệnh DELETE), chạy lại `check` vẫn đạt. Diễn tập đầy đủ C2 trên bản export mới: mục 12.4.

### 12.4 Biên bản diễn tập C2 (local, bản sao live export lúc 09:48 ngày 30/11/2026)
| Bước | Kết quả |
|---|---|
| Export live (chỉ đọc) → nạp vào DB local | 209 đơn, tổng `total_price` 97.864.500 |
| `snapshot` (trước) | 209 đơn |
| Migration `0005` + `0006` | áp dụng thành công |
| `migrate-branch-links generate` → chạy → `verify` | phim, gói, voucher, bài viết, media như lần trước; 143 đơn → Vạn Hạnh; 0 bản ghi chưa gắn; verify OK |
| `migrate-order-lines generate` → chạy → `check` | 209 đơn → 212 dòng; **209/209 đơn khớp** tiền, giảm giá, số vé; mọi danh sách khớp; 4 tài khoản ngân hàng đúng |
| `migrate-branch-links check` | 0 đơn / 0 dòng VR thiếu chi nhánh |
| `snapshot` (sau) + `compare` | OK: mọi đơn và số tiền có từ trước lần chụp đầu không đổi |
| Chạy thử worker local trên bản sao | đơn phim + VR (2 gói phim, 1 gói VR, chọn 2 phim) và đơn VR (2 gói) ghi đơn + dòng + phim trong **một batch**; dòng phim đầu giữ 2 phim đã chọn, dòng thứ hai giữ 6 phim của gói; `check` sau đó: 211/211 đơn khớp; đơn không nêu gói → 400 "Vui lòng chọn gói vé." (đơn thử dùng `@example.com`, chưa thanh toán, chỉ ở DB local) |
| Test tự động | 1177/1177 (server, worker, admin), typecheck repo và web khách 0 lỗi |
| Trình duyệt | để ở bước C3 trên preview (cần bạn đăng nhập admin) |

### 12.5 Biên bản C3 (preview, 30/11/2026)
| Bước | Kết quả |
|---|---|
| Commit, push | `7772631` (đợt mới) + `6105a43` (script xóa preview thêm bảng 0006) trên `refactor/branch-links`; `preview` fast-forward `c799a65..6105a43`, không force |
| Sao lưu preview | `db_backup/preview-20261130-c3.sql` |
| Export live (chỉ đọc) → xóa preview → nạp | preview = live: 209 đơn, tổng 97.864.500 |
| `snapshot` → migration 0005 + 0006 → script chi nhánh → `verify` | OK; SQL sinh ra giống hệt bản diễn tập C2 |
| `migrate-order-lines generate` → chạy → `check` | SQL giống hệt C2; **209/209 đơn khớp**; 4 tài khoản ngân hàng đúng |
| `check` chi nhánh, `snapshot` + `compare` | 0 thiếu chi nhánh; compare OK |
| Deploy | backend `cinema-worker-preview` (bản 521ab275), admin Pages preview, web khách bản `6105a43` |
| API khách 4 chi nhánh | gói và phim từng chi nhánh đúng; tài khoản ngân hàng đúng; bài viết lọc theo chi nhánh |
| Web khách | trang tin tức gọi `branch_id` + `featured`; đặt 1 gói VR (email `@example.com`) → trang QR hiện OCB `VRVPTH65408`, 100.000 ₫, chi tiết đơn đọc từ dòng; đơn có 1 dòng `source = 'order'` (mã gói được chụp lại); đã hủy đơn thử, không chuyển tiền |
| Admin | dashboard chạy; danh sách giao dịch hiện gói theo dòng; chi tiết #186 (giảm 247.500 → 2.500), #207 (phim 200.000 + VR 320.000), #192 (2 gói) đúng; route cảnh báo gói ẩn trả đúng chi nhánh; tra mã vé trả `items` (không quét) |
| Chưa thử | trang tài khoản khách (cần đăng nhập tài khoản khách), quét vé thật, SePay thật |

### 12.6 Sau lượt rà soát (30/11/2026, preview)
| Việc | Kết quả |
|---|---|
| Test SePay (tài khoản ảo, lệch tài khoản, thiếu số tài khoản) | 10 test mới đạt; tiền vào tài khoản khác vẫn paid và có `sepay_account_mismatch` |
| Kiểm tra độc lập danh mục cũ (bản sao live) | chỉ 2 điểm: phim #30 "Phiêu lưu" hiện thành "Phiêu Lưu"; gói #4, #5 `features` là BLOB rỗng (script đã đọc được). Không dòng trùng, số mục khớp mọi bản ghi |
| Dọn code chết, bỏ trường cũ trong kiểu dữ liệu | `shared/booking-invoice.ts` chỉ còn nhãn voucher; bỏ `movieTitlesForOrder`, `vr_items` |
| Top gói dashboard | tên gói theo lần mua gần nhất; dòng không còn mã gói được gom theo tên lúc mua |
| Commit, deploy preview | `16b0425`; backend (bản b3df2060), admin, web khách |
| Quét vé trên preview (đơn thử #241, `scan-test@example.com`, chỉ đánh dấu paid trên DB preview) | lần 1 vào cổng thành công (nhật ký `check_in`); lần 2 bị chặn "Vé này đã được sử dụng trước đó"; sau đó đơn thử được đặt `cancelled`, tên "DON THU QUET VE - DA HUY" |
| Nhân viên khác chi nhánh | test trên DB thật: nhân viên chi nhánh khác / chưa có chi nhánh không tìm thấy, không quét được vé (404). Thử thật trên preview (theo yêu cầu của user): tạo nhân viên thử `branch-staff-test@example.com` vai trò staff, chi nhánh Hà Nội → tra `ZZTEST01` và mã chuyển khoản của đơn #241 (Vạn Hạnh): 404; quét: 404; tra một vé của Hà Nội: tìm thấy (chỉ tra, không quét). Xong xóa nhân viên thử |
| Test tự động | 1184/1184, typecheck sạch |
| Trang tài khoản khách (tài khoản của user) | đơn #186: dòng "Vé 1 người" có nhãn được giảm, 250.000 → 2.500 ₫, phim "Hành Trình Giữa Các Vì Sao", tổng khớp |
| Chưa thử | SePay thật (theo dõi sau khi lên live, ghi trong file bàn giao) |

### 12.7 Biên bản lên LIVE (30/11/2026)
| Giờ | Bước | Kết quả |
|---|---|---|
| 11:41 | Sao lưu live | `db_backup/live-20261130-1141.sql` (2,17 MB); nạp vào DB local trống: 25/25 bảng khớp số dòng với live; 209 đơn, tổng 97.864.500 (paid 53 / 26.464.500; failed 67 / 26.700.000; expired 89 / 44.700.000) |
| 11:42 | Time Travel | bookmark `0000a994-00000000-00005133-c3eb741a15d89b9c15f530e7e0600516` (`db_backup/live-20261130-1141-bookmark.txt`) |
| 11:42 | `SETTINGS_KV` | 1 khóa `global_settings` → `db_backup/live-20261130-1141-kv-global_settings.json` |
| 11:43 | `snapshot` trước | `db_backup/live-before.json`, 209 đơn |
| ~11:50 | Migration | chưa áp đúng 0005 + 0006 → `migrations apply cinema-db --remote`: 20 + 13 lệnh, OK |
| ~12:00 | SQL chi nhánh `db_backup/live-branch-links.sql` | 385 thay đổi (UPDATE movies 19, ticket_packages 80, vouchers 4, posts 3, site_media 6, bookings 1 lệnh = 143 đơn → Vạn Hạnh, booking_vr_items 1 lệnh = 1 dòng; INSERT movie_branches 24, package_branches 41, package_movies 60, voucher_branches 2, voucher_packages 2); `verify` OK, 0 chưa gắn chi nhánh |
| ~12:08 | SQL dòng đơn `db_backup/live-order-lines.sql` | chỉ INSERT, 761 dòng (booking_items 212, booking_item_movies 525, genres 4, movie_genres 14, branch_payment_accounts 4, branch_banners 2; package_features 0 vì mọi gói `features` rỗng); `check` OK 209/209 đơn; tài khoản: CN1 + CN2 OCB `VRVPTH65408`, CN3 VCB `1071994439`, CN4 VCB `1071994917` |
| 12:09 | `snapshot` sau + `compare` | `db_backup/live-after.json`; compare OK, không có đơn mới giữa hai lần chụp |
| 12:10 | Sao lưu lần 2 | `db_backup/live-20261130-1210-after-data.sql`; nạp local: 39/39 bảng khớp; bookmark `0000a99e-0000008c-00005133-4db677bfdb19607704e9c9d35c2c27a7` (12:11, `db_backup/live-20261130-1210-bookmark.txt`). Vẫn 209 đơn → không cần `generate --force` |
| ~12:13 | Backend | `npm run deploy:prod`, bản `4d52d0d8-1c25-475e-a62f-eb4e5d40cc75`; API khách 4 chi nhánh trả 200; CN3 không có gói VR (đúng như cột cũ) |
| ~12:18 | Admin | `npm run pages:deploy:prod` → `7a3528c9.cinema-admin-pages.pages.dev` |
| ~12:22 | Web khách | `main` fast-forward `e5dfbf5..a741e1c`, push không force; Pages `cinema-next` bản `59362640` phục vụ lúc 12:28 |
| 12:25 | `check` hai script sau deploy | dòng đơn OK 209/209; chi nhánh: 0 đơn, 0 dòng VR, 0 bản ghi chưa gắn |
| 12:29 | Đặt vé thử trên live | đơn #240 `golive-test@example.com`, gói 1 người Vạn Hạnh → trang QR hiện OCB `VRVPTH65408`, 200.000 ₫; DB: `branch_id` 2, 1 dòng đơn 200.000, 6 phim; đã hủy (`cancelled`), không chuyển tiền |
| 12:35 | Trang chủ, tài khoản khách, admin | trang chủ đủ phim/thể loại/gói/VR, không lỗi console; tài khoản khách hiện đơn #186 đúng (250.000 → 2.500); admin: dashboard, giao dịch (210, tên gói theo dòng), gói vé, phim (19), voucher (0 khả dụng, đúng vì 2 voucher đã xóa), chi nhánh (4) đều tải được |
| Chưa thử | SePay thật | chờ giao dịch thật đầu tiên: đơn thành `paid`, audit `sepay_paid` có `gateway`, `account_number`, không có `sepay_account_mismatch` khi tiền vào đúng tài khoản |

Ghi chú: `TURNSTILE_SECRET` và `CLOUDINARY_API_KEY` đang là biến thường trong `worker/wrangler.toml` (hiện trong log deploy); nên chuyển sang `wrangler secret` ở một đợt riêng. Giữ các bản sao lưu trên ít nhất 30 ngày; chạy `check` của hai script hằng tuần.

### 12.8 Thử toàn bộ trên local với bản sao live (30/11/2026, sau khi lên live)
Không ghi gì lên live hay preview. Export live (chỉ đọc) `db_backup/live-20261130-1241-for-local.sql` → `db:reset-local` (DB local cũ chép sang
`worker/.wrangler/state-backup-2026-11-30T05-41-51-566Z`) → `db:import-local`; local = live: 39/39 bảng khớp, 210 đơn, tổng 98.064.500.
Worker chạy `wrangler dev --local` với `--var BREVO_API_KEY:` (email tắt: 8 lần gửi đều dừng ở "BREVO_API_KEY không được cấu hình", không gọi
Brevo), `SEPAY_API_KEY` thử chỉ ở local, `SEPAY_API_TOKEN` rỗng. Admin (`localhost:8080`, proxy) và web khách (`localhost:3000`) gọi
`localhost:8787`. Tài khoản thử chỉ có ở DB local: super admin, quản lý Hà Nội (CN1), nhân viên Vạn Hạnh (CN2), 1 khách; mọi email `@example.com`.

| Luồng | Kết quả |
|---|---|
| Đặt vé phim (giao diện web, CN2) | đơn #241: 1 dòng `source = 'order'`, 6 phim; trang QR hiện OCB `VRVPTH65408`, 350.000 ₫ |
| VR, phim + VR, voucher % (tất cả CN), voucher cố định chỉ CN2 + gói 15, VR Tân Phú | #245 80.000; #246 350.000 + VR ×2 160.000 = 510.000; #247 350.000 − 35.000 = 315.000; #248 80.000 − 20.000 = 60.000; #249 120.000 (CN4). Mỗi đơn: tổng `line_total` = tiền đơn, tổng giảm của các dòng = giảm của đơn |
| Từ chối đúng lý do (có ca đối chứng hợp lệ) | voucher CN2 dùng ở CN4: "không áp dụng cho các gói trong giỏ hàng"; voucher VR cho gói phim: "chỉ áp dụng cho gói trải nghiệm VR"; gói VR của Tân Phú đặt ở Vạn Hạnh: "không bán tại chi nhánh bạn chọn" |
| SePay giả lập | đúng tài khoản (OCB `VRVPTH65408`, VCB `1071994917`): paid, audit `sepay_paid` có `gateway`, `account_number`; sai tài khoản (đơn CN2, tiền vào VCB `1071994439`): vẫn paid, audit `sepay_account_mismatch` có cảnh báo (một dòng, thay cho `sepay_paid`); thiếu 50.000: vẫn pending, audit `sepay_insufficient`; sai khóa API: 401 |
| Soát vé | nhân viên Vạn Hạnh tra được vé #245; quét lần 1 thành công; lần 2 "Vé này đã được sử dụng trước đó"; đơn chưa đủ tiền: "Vé chưa được thanh toán thành công" |
| Nhân viên chi nhánh khác | quản lý Hà Nội: tra và quét vé Vạn Hạnh → 404; sửa gói Vạn Hạnh, nới voucher Tân Phú, sửa chi nhánh 3 → 403; dashboard chỉ ra số của Hà Nội (cả khi chọn tất cả hoặc CN2) |
| Form phim (giao diện admin) | "Núi tuyết" thêm Vạn Hạnh → `movie_branches` 2,3,4; thể loại: 14/19 phim có, khớp cột cũ |
| Form gói + cảnh báo gói ẩn | gói chọn phim #42 cho CN1 + CN2 → cảnh báo ẩn tại Hà Nội; thiếu chi nhánh → 400; tạo gói (CN2, phim 33 + 42, 2 tính năng) → bảng nối đúng, API khách hiện ở CN2, không ở CN1; sửa giá / tính năng / CN2 + CN3 → đúng; xóa mềm |
| Form voucher, bài viết, media | voucher đổi sang chỉ CN4 → bị từ chối ở CN2; bài viết chỉ Bình Dương → chỉ hiện ở CN3; bài thiếu chi nhánh → 400; media đổi sang chỉ Tân Phú → chỉ hiện ở CN4, rồi đặt lại mọi chi nhánh. (Tải file media lên cần Cloudinary, ở local tắt nên không thử) |
| Chi nhánh + tài khoản ngân hàng | lưu CN3 với tài khoản thử → `branch_payment_accounts` đổi, `settings` không còn `payment_config`, API khách hiện tài khoản mới; đặt lại `1071994439` |
| Trang tài khoản khách | đăng nhập khách thử → 2 đơn combo đặt bằng email đó khi chưa đăng nhập; chi tiết vé: phim 350.000 + VR ×2 160.000 = 510.000, 6 phim, chi nhánh Vạn Hạnh |
| Đổi chi nhánh trên web | đổi sang Tân Phú → mọi API gọi `branch_id=4`, gói phim gồm các gói hội viên, VR "ĐUA XE NHẬP VAI"; ở trang đặt vé, chi nhánh khóa theo giỏ hàng |
| Dashboard / báo cáo | doanh thu theo tháng 2026 khớp tổng đơn paid đọc thẳng DB ở cả 5 phạm vi: tất cả 27.394.500; CN1 1.260.000; CN2 26.014.500; CN3 0; CN4 120.000 |
| `check` hai script trên local | chi nhánh: 0 thiếu. Dòng đơn: **221/221 đơn khớp**, nhưng phần danh mục báo 3 khác biệt (xem phát hiện 2) |

Phát hiện (không sửa, báo user):
1. **Tạo voucher trùng mã → 500, trả nguyên câu SQL** cho trình duyệt thay cho "Mã voucher đã tồn tại". Có từ trước (code `e5dfbf5` giống hệt):
   drizzle bọc lỗi thành "Failed query: ...", chữ `UNIQUE` nằm trong `cause` nên đoạn bắt lỗi ở `server/routes/admin/vouchers.ts` không bắt được.
2. **`migrate-order-lines check` báo FAILED sau mọi lần sửa danh mục bằng code mới**: gói sửa/tạo trên code mới không ghi cột `features` cũ;
   chi nhánh lưu trên code mới bỏ `payment_config` khỏi `settings` (đúng QĐ 20 và mục 6.4). Phần kiểm tra đơn vẫn đúng. Trên live, `check` hằng tuần
   sẽ báo "features differ" / "bank account not in the old settings" ngay khi admin sửa gói hoặc lưu chi nhánh: đó không phải lỗi dữ liệu.
   Cần tách phần danh mục khỏi `check` định kỳ, hoặc chỉ chạy nó ngay sau khi chuyển dữ liệu.
3. Đơn chờ thanh toán quá 10 phút ở local chỉ hết hạn khi có người xem đơn (cron không chạy trong `wrangler dev`): không thử cron ở local.

### 12.9 Sửa 2 phát hiện của 12.8 (30/11/2026, local, chưa deploy)
| Việc | Kết quả |
|---|---|
| Trùng mã | `server/lib/db-errors.ts`: tìm "UNIQUE constraint failed: bảng.cột" trong cả chuỗi `cause` (drizzle để lỗi của driver trong `cause`, message của nó là câu SQL). Tạo/sửa voucher trùng mã → 400 "Mã voucher ... đã tồn tại"; tạo/sửa gói trùng mã → 400 (mã để trống lưu là NULL, nhiều gói không mã không còn đụng nhau); tạo/sửa chi nhánh trùng mã → 400, kiểm tra **trước** khi ghi; slug bài viết (đã kiểm tra trước) thêm lưới an toàn → 409 như cũ. Nhân viên, vai trò: đã kiểm tra trước, thể loại: `onConflictDoNothing`, không cần sửa |
| Chi nhánh mặc định | lỗi cũ: tạo/sửa chi nhánh mặc định mà lưu thất bại (ví dụ trùng mã) vẫn bỏ cờ mặc định của chi nhánh cũ → không còn chi nhánh mặc định. Nay: tạo → cờ chỉ chuyển sau khi đã thêm chi nhánh (một batch); sửa → bỏ cờ cũ trong cùng batch với lần lưu |
| Không lộ SQL | `worker/src/hide-database-text.ts`: mọi phản hồi lỗi JSON có dấu vết SQL / mã driver được thay bằng "Lỗi máy chủ nội bộ" (giữ status, bản gốc ghi log); `onError` cũng vậy. Câu thường (kể cả tiếng Anh "select a branch from ...") không bị đụng |
| `migrate-order-lines` | `check` chỉ còn phần đơn (chạy định kỳ, in tài khoản ngân hàng); `check-lists` = so danh mục với cột cũ, chỉ dùng ngay sau khi chuyển, trước khi deploy. Tài liệu mục 5, 6.1, 6.3, 8 đã sửa |
| Test | 22 test mới (SQLite thật cho voucher/gói/chi nhánh; middleware; helper). Toàn bộ 1206/1206, typecheck sạch |
| Thử local (worker `--local`, email tắt) | voucher trùng (tạo, đổi mã), gói trùng `v2`, chi nhánh trùng mã kèm "mặc định" → đều 400, không SQL; chi nhánh mặc định giữ nguyên. `check --local`: 221/221 đơn OK; `check-lists --local`: 3 khác biệt đã biết (gói #42, #43, CN3) — đúng như mô tả |
### 12.10 Phân quyền 3 vai trò mặc định (30/11/2026, local, chưa deploy)
User chốt: Super Admin toàn quyền (cờ trên tài khoản, không phải vai trò); chỉ Super Admin cấp vai trò và quản lý nhân viên; khóa thêm hạn vé và thông tin pháp lý của chi nhánh.

| Vai trò | Quyền (theo `server/lib/rbac-seed.ts`) |
|---|---|
| `staff` — Nhân viên rạp (5) | dashboard:view, transactions:view, ticket_check:scan/validate/history |
| `manager` — Quản lý rạp (29) | dashboard:view/view_revenue; movies view/create/edit/toggle_status; showtimes view/create/edit; tickets view/create/edit/toggle_status; vouchers view/create/edit/toggle_status; transactions view/export; posts view/create/edit; staff:view; branches:view; uploads view/upload; ticket_check scan/validate/history. Bỏ users:*, toys:* |
| `admin` — Quản trị chi nhánh (42) | mọi quyền của manager + movies/tickets/vouchers delete, view_deleted, restore; showtimes:delete; posts:delete; uploads:delete; branches:edit. Không có: users, toys, roles, settings, email_logs, audit_logs, staff create/edit/delete/view_deleted/restore, branches create/toggle_status/delete/view_deleted/restore |

| Việc | Kết quả |
|---|---|
| Sửa chi nhánh (người không phải Super Admin) | chỉ chi nhánh của mình (đã có); đổi tài khoản ngân hàng, mã, mặc định, ẩn/hiện, đóng/mở cửa, hạn vé, thông tin pháp lý → 403 "Chỉ Super Admin được đổi: ..."; gửi lại đúng giá trị cũ vẫn lưu được (form luôn gửi đủ trường); `toggle-open` chỉ Super Admin. Form admin: các ô đó bị khóa, có dòng giải thích, nút đóng/mở ở danh sách chỉ Super Admin bấm được |
| "Khởi tạo vai trò mặc định" | `GET /api/admin/setup/seed-roles/preview` liệt kê quyền thêm/bỏ từng vai trò; hộp xác nhận; `POST` cần `{ confirm: true }`; quyền của 3 vai trò xóa và ghi lại trong **một batch**; cập nhật mô tả quyền đã có; audit log `seed`/`roles` kèm danh sách thay đổi; không đụng vai trò tự tạo và `staff_roles` |
| Lỗi cũ sửa kèm | xóa phim của chi nhánh khác trả 500 (route bỏ mã 403) → nay 403 kèm lý do; dữ liệu vốn không bị xóa |
| Test | 1238/1238 (thêm: bảng quyền, khởi tạo trên SQLite thật gồm lỗi giữa batch, khóa trường chi nhánh, route khởi tạo, route chi nhánh, xóa phim 403); typecheck sạch |
| Thử local (bản sao live, email tắt) | xem trước khớp dữ liệu live: manager bỏ 5 quyền (toys ×3, users ×2), admin bỏ 21 quyền, cập nhật mô tả 43 quyền; xác nhận → 3 vai trò khớp seed (5/29/42), số nhân viên mỗi vai trò không đổi; bấm lại → "không có thay đổi". Tài khoản thử Quản trị chi nhánh (CN2): 43/43 kiểm tra đạt (từ chối khách hàng, vai trò, cài đặt, nhật ký, thêm/sửa/xóa nhân viên, tạo/ẩn chi nhánh, đóng/mở cửa, sửa CN khác, đổi 7 trường khóa; được sửa hiển thị CN mình, tạo/xóa/khôi phục gói, bài viết, voucher của CN mình; xóa phim/gói/suất chiếu/bài viết/media của CN khác bị từ chối và dữ liệu còn nguyên). Quản lý rạp: menu không có khách hàng, `/users` "Truy cập bị từ chối", API 403 |
### 12.11 Sửa sau review độc lập của d7cf5c5 / f6f126c (30/11/2026, local, chưa deploy)
| Điểm | Sửa |
|---|---|
| 1. Sửa chi nhánh (không phải Super Admin) | server không tin trường bị khóa: chỉ ghi tên, địa chỉ, điện thoại, email, banner và các khóa hiển thị trong `settings` (hotline, map_query, map_coords, description, show_zalo_button, show_phone_button) chép lên bản đang lưu; mã, mặc định, ẩn/hiện, đóng/mở, tài khoản ngân hàng, hạn vé, thông tin pháp lý luôn giữ giá trị cũ — bỏ qua giá trị gửi lên (200, không 403). `settings` rỗng / `'null'` / JSON hỏng / danh sách không xóa gì |
| 2. Form chi nhánh | bỏ việc tự đặt `is_default` theo số chi nhánh đang hiện (danh sách đã lọc / phân trang); chỉ gửi `is_default` khi Super Admin bật cho chi nhánh chưa mặc định; chi nhánh đầu tiên do server đặt |
| 3. Hạn vé | `server/lib/ticket-expiry.ts`: số nguyên 1–365, sai thì 10; dùng khi xác nhận thanh toán (`update.ts`, không còn ra NaN / 0) và khi Super Admin lưu chi nhánh |
| 4. Chi nhánh | tạo, ẩn/hiện, xóa, khôi phục, danh sách đã xóa: chặn cứng Super Admin ở server dù vai trò có quyền; `createBranchImpl` không cho người khác đặt mặc định hay tài khoản ngân hàng; mã chi nhánh lưu đã trim |
| 5. Xóa bài đã xuất bản (không phải Super Admin) | 400 kèm lý do thay cho 500 |
| 6. Khởi tạo vai trò | xem trước trả `version` (SHA-256 trạng thái quyền + 3 vai trò + quyền của chúng); xác nhận gửi `{ confirm: true, version }`; DB đổi từ lúc xem → 409 "Dữ liệu vai trò đã thay đổi từ lúc xem trước", màn hình tải lại danh sách; không có thay đổi → không ghi gì, không audit |
| 7. Lớp ẩn SQL | chỉ thay từng giá trị chuỗi trông như lỗi DB (kiểm tra sau khi giải mã JSON), giữ `success`, `code` và các khóa khác; bắt thêm lỗi D1 trần (`D1_TYPE_ERROR`, `D1_EXEC_ERROR` …) và "no such column / table" |
| Test | 1254/1254, typecheck sạch |
| Thử local (bản sao live, email tắt) | 33/33: QT chi nhánh CN2 lưu địa chỉ + hotline được; 13 request tự tạo (mã, mặc định, ẩn, đóng, tài khoản, hạn vé "abc"/"0", tên công ty, dòng pháp lý, settings null/hỏng/rỗng, chỉ trường khóa) đều 200 và phần khóa không đổi; Super Admin lưu hạn vé "abc" → 10; tạo/ẩn/xóa/khôi phục/đóng-mở chi nhánh → 403; xóa bài đã xuất bản → 400, bài còn nguyên; khởi tạo: thiếu version 400, DB đổi giữa xem và xác nhận 409 (không ghi), xem lại + xác nhận chạy (1 dòng audit), lần 2 "Không có thay đổi" (không audit); mã "  code  " lưu đã trim. Giao diện: Super Admin lọc còn 1 chi nhánh không mặc định rồi lưu → không gửi `is_default`, chi nhánh mặc định giữ nguyên |
### 12.12 Lên LIVE: phân quyền và sửa sau review (30/11/2026)
| Giờ | Bước | Kết quả |
|---|---|---|
| 14:30 | Trước khi lên (chỉ đọc) | `main` fast-forward được `a741e1c..5acb761` (5 commit: 12.7, 12.8, `f6f126c`, `d7cf5c5`, `5acb761`; không có migration, SQL dữ liệu hay code web khách). Bookmark Time Travel `0000a9a6-000000e0-00005133-9a468b3004da1cd1fea53f0444d65202`. Quyền live trước khi khởi tạo: staff 5/5 (khác mô tả), manager 34 (dư toys ×3, users ×2), admin 63 (dư 21); nhân viên theo vai trò: admin 1, manager 3 |
| ~14:31 | Push | `refactor/branch-links` và `main` → `5acb761` (fast-forward, không force); `cinema-next` tự build lại cùng code web |
| ~14:32 | Backend | `npm run deploy:prod`, bản `94cc857c-493e-4571-b260-c95c1fe52d26`; API khách 200; xem trước khởi tạo chưa đăng nhập → 401 |
| ~14:33 | Admin | `npm run pages:deploy:prod` → `b791f349` (commit `5acb761`) |
| 14:34 | Khởi tạo vai trò mặc định (user bấm bằng Super Admin) | hộp xác nhận: manager bỏ 5, admin bỏ 21, staff chỉ đổi mô tả, cập nhật mô tả 43 quyền — khớp bản thử local. Audit `seed`/`roles` 07:34:59Z: "staff +0/-0; manager +0/-5; admin +0/-21; 43 mô tả quyền cập nhật" |
| 14:35 | Đối chiếu sau khởi tạo (chỉ đọc) | 3 vai trò khớp `rbac-seed.ts`: staff 5/5, manager 29/29, admin 42/42; nhân viên theo vai trò không đổi (admin 1, manager 3) |
| 14:36 | `check` hai script | dòng đơn: 210/210 đơn khớp, tài khoản ngân hàng 4 chi nhánh đúng (CN1+CN2 OCB `VRVPTH65408`, CN3 VCB `1071994439`, CN4 VCB `1071994917`); chi nhánh: 0 đơn / 0 dòng VR / 0 bản ghi chưa gắn |

### 12.13 Lên LIVE: sổ tiền `payments`, luật chuyển đúng tiền (30/11/2026)
Đợt 1 của `docs/thiet-ke-database-dat-ve.md` (commit `d8710a0`): migration 0007 (bảng `payments`, cột `bookings.closed_at`), đơn chỉ tự thanh toán khi **một** lần chuyển **đúng bằng** giá đơn trong 10 phút; thiếu / dư (`overpaid`, "Chuyển dư tiền") / trễ để nhân viên xử lý; đổi đơn sang paid và dòng tiền ghi cùng một batch; báo cáo SePay gửi lại không còn sinh "Chuyển trùng" giả; audit không có bản ghi ghi `entity_id` NULL.

Preview trước (cùng ngày): migration → deploy backend `3cce842f` → admin `12953d25` → `backfill-payments.sql` (54 dòng: 53 `legacy`, 1 `duplicate`) → giả lập SePay bằng worker chạy trên máy nối DB preview, email tắt (đúng tiền → paid; gửi lại → "Already recorded"; thiếu 1đ / dư 1đ → giữ pending; trễ → expired + `closed_at`; trùng; không mã → `unmatched`); cron hết hạn trên preview đóng 2 đơn thử và ghi `closed_at`; user xem admin preview; dọn 4 đơn thử (17 dòng); 3 `check` OK (211 đơn).

| Giờ | Bước | Kết quả |
|---|---|---|
| 16:40 | Sao lưu live (chỉ đọc) | `db_backup/live-20261130-1640-before-payments.sql` (2,9 MB); nạp vào DB local trống riêng: 40/40 bảng khớp số dòng; tiền theo trạng thái khớp (paid 53 / 26.464.500; expired 89 / 44.700.000; failed 67 / 26.700.000; cancelled 1 / 200.000). Migration chưa áp: chỉ `0007` |
| 16:46 | Time Travel | bookmark `0000a9a7-00000000-00005133-c5255feddc7dac3446f357afc4124803` (`db_backup/live-20261130-1640-bookmark.txt`) |
| ~16:47 | Migration 0007 | `payments` 17 cột, 0 dòng; `bookings.closed_at` có; 210 đơn không đổi |
| ~16:49 | Backend | `npm run deploy:prod`, bản `c60b8cfe-ed4f-481d-af55-849a5fd4c3c7`; API 200; webhook không khóa → 401 |
| ~16:50 | Admin | `npm run pages:deploy:prod` → `1372a9e9`; `admin.cinesphere.com.vn` trả bản có nhãn "Chuyển dư tiền" |
| ~16:51 | Push | `main` → `d8710a0` (`0354599..d8710a0`, fast-forward, không force; không đổi code web khách) |
| ~16:52 | Chép lịch sử tiền | `backfill-payments.sql`: 54 dòng `payments` (53 `legacy` của 53 đơn paid, số tiền trống; 1 `duplicate` 550.000 đã xử lý); không cột nào của đơn bị sửa |
| ~16:53 | `check` ba script | `check-payments`: 0 lỗi, không việc nào chờ nhân viên, 157 đơn đóng trước 0007 để trống `closed_at`; dòng đơn: 210/210 khớp; chi nhánh: 0 / 0 / 0 |

Không tạo dữ liệu thử trên live. Còn theo dõi: giao dịch SePay thật đầu tiên phải có dòng `payments` `matched` cùng đơn paid (`node scripts/check-payments.cjs --remote`). `check-payments` thêm vào kiểm tra hằng tuần. Khôi phục nếu cần (chỉ khi user đồng ý): lỗi code → deploy lại bản `94cc857c` (backend) / `b791f349` (admin), bảng và cột mới để nguyên không ảnh hưởng code cũ; lỗi dữ liệu → Time Travel về bookmark trên.

### 12.14 Đợt 2+3 sổ tiền: preview (01/12/2026) và kế hoạch live
Đợt 2+3 gộp của `docs/thiet-ke-database-dat-ve.md` (commit `eeeb8cf`; user chốt 30/11: không giữ đường quay về code cũ): code chỉ đọc / ghi sổ tiền `payments` (+ cột `issue`, migration 0008), xác nhận tay chọn khoản, voucher đếm từ `bookings`, thôi ghi `transaction_id` / `is_used` / `unmatched_transfers` / `voucher_redemption_logs` / audit `sepay_*`; migration 0009 dựng lại `bookings` (bảng con chép ra bảng tạm trước: xóa bảng cha chạy ON DELETE dù bật `defer_foreign_keys`), bỏ 3 bảng và 12 cột cũ. **0009 chỉ nằm ở `scripts/migration-0009-cleanup.sql`**; nó chỉ vào `worker/migrations/` (và commit) sau khi live đã áp 0008 và chạy code mới.

Diễn tập trên bản sao live (`db_backup/live-20261201-0817-rehearsal.sql`, nạp vào DB local riêng): 13 bảng cùng số dòng, tiền theo trạng thái và liên kết trước = sau 0009; 0 lỗi khóa ngoại; 3 `check` OK; giả lập SePay đúng.

| Giờ | Bước (preview) | Kết quả |
|---|---|---|
| 08:31 | Sao lưu | `db_backup/preview-20261201-0831-before-step23.sql` |
| ~08:31 | Migration 0008 + `backfill-payments-issue.sql` | `issue`: 1 `duplicate`; 53 `legacy` để trống |
| ~08:32 | Deploy | backend `4110eaae`, admin `0a3d898c` (commit `eeeb8cf`) |
| 08:32 | Sao lưu + Time Travel | `db_backup/preview-20261201-0832-before-0009.sql`; bookmark `00001672-0000000a-00005134-6a8f79017cd985f2b5ae56cc43284acb` |
| ~08:33 | 0009 | chép tạm vào `worker/migrations/0009_cleanup_old_structures.sql`, `migrations apply`, gỡ file ra (không commit). 211 đơn / 214 dòng / 531 phim dòng / 54 dòng tiền / 121 email; 0 lỗi khóa ngoại; `bookings.user_id` SET NULL; không còn bảng cũ / bảng tạm |
| ~08:34 | 3 `check` | sổ tiền 0 lỗi (53 dòng `legacy` "không rõ số tiền" đếm riêng); dòng đơn 211/211; chi nhánh 0 / 0 / 0 |
| ~08:36 | Tình huống qua API (worker trên máy nối DB preview, email tắt; đơn VR 80.000 chi nhánh 2, email `preview-sim@example.com`) | A `CS640029731622` đúng tiền → paid + `matched`, chuyển thêm → `duplicate`; B `CS062657653598` thiếu 50.000 → `insufficient`, dư 90.000 → `overpaid`, đơn giữ pending; C `CS855578844298` khách hủy → `cancelled` + `closed_at`; D `CS421827099634` để hết hạn; F `CS526660954619` chờ gán; U1 80.000 và U2 30.000 không mã → `unmatched`. Không dòng audit `sepay_*`; email vé của A `failed` (khóa Brevo tắt). `check` dòng đơn 216/216 |
| ~08:48 | Hết hạn + khoản trễ | tác vụ hết hạn của preview đóng B, D, F (`expired` + `closed_at`); khoản 80.000 cho D sau khi đóng → dòng `late` "đơn đã hết hạn thanh toán" |
| 08:39 | Sơ đồ | `docs/so-do-database-live.html` dựng từ preview sau 0009: 38 bảng, 56 liên kết, 2 cột còn đỏ (`movies.branch_id`, `ticket_packages.branch_id`: khóa ngoại, giữ lại). Dựng lại từ live sau khi live chạy 0009 |

Rà code SePay theo tình huống (user chốt 01/12: không giả lập SePay trên local / preview nữa; kiểm tra thật khi khách chuyển khoản). Dòng = `server/routes/webhook/sepay.ts` (commit `eeeb8cf`); ghi tiền = `server/lib/payment-ledger.ts`.

| Tình huống | Dòng code | Kết quả mong đợi |
|---|---|---|
| Tiền ra (transferType out) | 165 | Bỏ qua, `success:true`, không ghi gì |
| SePay gửi lại cùng `id` | 172 (`alreadyRecorded`) | `Already recorded`, không ghi thêm, không có "Chuyển trùng" giả |
| Không có nội dung | 177 | Dòng `unmatched`; trả `success:false` (lần gửi lại → `Already recorded`) |
| Nội dung không có mã CS + 12 số / mã không thuộc đơn nào / 2 mã của 2 đơn | 185, 202, 197 | Dòng `unmatched` (`issue` unmatched) → "Chuyển khoản chưa khớp" |
| Đơn đã paid | 215 | Dòng `duplicate` → "Đơn cần xử lý" (hoàn tiền) |
| Thiếu / dư, kể cả 1đ; số tiền không đọc được = thiếu | 223–228 | Dòng `insufficient` / `overpaid`, đơn giữ nguyên, không cộng dồn |
| Đúng tiền nhưng đơn đã hủy / thất bại / hết hạn (trừ trường hợp dưới) | 242, 258 | Dòng `late` kèm lý do, đơn giữ trạng thái đóng |
| Đúng tiền, đơn còn pending nhưng giờ ngân hàng quá 10 phút | 267 | Đơn → expired (+ `closed_at`), dòng `late` |
| Đúng tiền, đơn bị cron đóng nhưng giờ ngân hàng còn trong hạn, không voucher | 241, 291 | Đơn paid (bỏ `closed_at`), dòng `matched` |
| … như trên nhưng có voucher | 241, 263 | Dòng `late` ("đã hết hạn và có dùng voucher"), nhân viên xác nhận tay |
| Đúng tiền, trong hạn | 282–292 | Đơn paid + dòng `matched` cùng một batch (`ledgerStatementsOnPaid`), email vé |
| Tiền vào tài khoản khác tài khoản chi nhánh | 274, 292 | Vẫn paid; cảnh báo trong `payments.note` |
| Đơn hết hạn / bị hủy đúng lúc tiền về | 309 | Batch không ghi gì (điều kiện pending + hạn trong lệnh UPDATE) → dòng `late` |
| Hai lần gửi cùng lúc của một khoản đúng tiền | 313 + `onConflictDoNothing(sepay_id)` | Một lần thắng (paid + `matched`); lần kia không thêm dòng |
| Batch đơn + dòng tiền lỗi | 304 | Không ghi gì; `success:false` → SePay gửi lại |
| Ghi dòng thiếu / dư / trễ / trùng / không khớp lỗi | 320 (ném lỗi lên `catch`) | `success:false` → SePay gửi lại; lần sau ghi lại bình thường |

Rà code không thấy chỗ sai; giả lập ở local tìm thấy 1 lỗi (báo cáo thiếu trường `content`, xem bảng dưới), đã sửa. Các tình huống trên đã có test đơn vị (`server/lib/payment-ledger.db.test.ts`, `server/routes/webhook/sepay-*.test.ts`) chạy trên SQLite thật và mock.

Giả lập ở local (user chốt 01/12: local giả lập bằng dữ liệu giả; preview và live bỏ phần thử SePay). Bản sao riêng của live (`db_backup/live-20261201-0854-before-step23.sql`) đã chạy 0008 + `issue` + 0009; đơn và webhook qua worker local (email tắt, khóa SePay thử, đơn VR 80.000 chi nhánh 2, email `local-sim@example.com`); thao tác nhân viên gọi đúng các hàm server mà API admin dùng (`confirmBookingImpl`, `confirmOrderIssueImpl`, `assignUnmatchedTransferImpl`, `ignoreUnmatchedTransferImpl`, `resolveActionItemImpl`) trên cùng file DB.

| # | Tình huống | Kết quả |
|---|---|---|
| 1–3 | Đúng tiền trong 10 phút; SePay gửi lại cùng id; chuyển thêm cho đơn đã paid | paid + `matched`; `Already recorded` (không thêm dòng); `duplicate` |
| 4–5 | Thiếu 1đ; dư 1đ | `insufficient`, `overpaid`; đơn giữ pending |
| 6–7 | Khách hủy; đúng tiền cho đơn đã hủy | `cancelled` + `closed_at`; `late` "đơn đã bị hủy" |
| 8 | Đúng tiền, đơn pending nhưng quá 10 phút | đơn `expired` + `closed_at`, `late` |
| 9 | Đúng tiền vào tài khoản khác tài khoản chi nhánh | paid, cảnh báo trong `note` |
| 10 | Đơn bị đóng nhưng giờ ngân hàng còn trong hạn, không voucher | paid |
| 11–17 | Không mã (U1, U2); gửi lại U1; mã CS không thuộc đơn nào; **thiếu hẳn nội dung**; 2 mã của 2 đơn; tiền ra | `unmatched` ×5 (gửi lại → `Already recorded`); tiền ra bỏ qua. **Lỗi tìm thấy:** báo cáo thiếu trường `content` bị router trả 400 và không được ghi (có từ trước). Đã sửa: `content` không bắt buộc, khoản tiền ghi `unmatched`, trả `success:true`; có test |
| 18–19 | Soát vé B hiện 2 khoản chờ; xác nhận tay chỉ chọn khoản dư | B paid; khoản dư `matched` + tên nhân viên; khoản thiếu vẫn chờ |
| 20–21 | "Xác nhận vé" ở Đơn cần xử lý cho khoản trễ của D, của C (đã hủy) | D, C paid; đúng khoản đó `matched` |
| 22–25 | Gán U1 vào F; gán lần nữa; bỏ qua U2; gán vào đơn đã paid | F paid; 409; `ignored` + ghi chú; 409 |
| 26–28 | "Đã xử lý" khoản thiếu của B, khoản trùng của A; xác nhận tay đơn đã paid | ghi chú + nhân viên, kết quả giữ nguyên; 409 |
| 29–30 | Còn chờ | Đơn cần xử lý 0; Chuyển khoản chưa khớp 3 (U3, khoản không nội dung, khoản 2 mã); cảnh báo đỏ 3 |
| — | 3 `check` sau giả lập | sổ tiền 0 lỗi; dòng đơn 217/217; chi nhánh 0 / 0 / 0 |

Kế hoạch live (hỏi user trước mỗi bước, kèm đúng lệnh):
1. Sao lưu: export + nạp vào DB local trống so 40 bảng và tiền theo trạng thái + bookmark Time Travel.
2. Chỉ 0008: `migrations list` phải chỉ có `0008_payments_issue.sql` → `npx wrangler d1 migrations apply cinema-db --remote --config worker/wrangler.toml` → `npx wrangler d1 execute cinema-db --remote --config worker/wrangler.toml --file scripts/backfill-payments-issue.sql`.
3. Deploy backend (`npm run deploy:prod`) → admin (`npm run pages:deploy:prod`).
4. Push `main` (fast-forward, không force).
5. ~~Chờ 1 giao dịch SePay thật~~ — bỏ (user 01/12): kiểm tra SePay thật để sau, khi khách chuyển khoản.
6. Sao lưu mới như bước 1.
7. Chuyển `scripts/migration-0009-cleanup.sql` thành `worker/migrations/0009_cleanup_old_structures.sql`, commit → `migrations list` chỉ có 0009 → `npx wrangler d1 migrations apply cinema-db --remote --config worker/wrangler.toml`.
8. 3 `check` + kiểm tra cấu trúc (0 lỗi khóa ngoại, số dòng = trước) → dựng lại sơ đồ từ live → biên bản, commit, push.

### 12.15 Lên LIVE: đợt 2+3 sổ tiền và dọn DB (01/12/2026)
Theo kế hoạch 12.14 (bỏ bước chờ giao dịch SePay thật theo user 01/12). Mỗi bước ghi / đẩy lên live đã hỏi user.

| Giờ | Bước | Kết quả |
|---|---|---|
| 08:54 | Sao lưu (chỉ đọc) | `db_backup/live-20261201-0854-before-step23.sql`; nạp vào DB local trống: 41/41 bảng khớp; tiền theo trạng thái khớp (paid 53 / 26.464.500; expired 89 / 44.700.000; failed 67 / 26.700.000; cancelled 1 / 200.000); bookmark `0000ab61-00000000-00005134-b6b75d104a3283cd30405cb07b355f12` |
| ~09:10 | Migration 0008 + `backfill-payments-issue.sql` | `issue`: 1 `duplicate`, 53 `legacy` trống; `check-payments` 0 lỗi |
| ~09:15 | Backend | `npm run deploy:prod`, bản `afd0e041-3e7a-4f4f-b47e-69499d5c5e3a` (commit `aff8dc9`); API 200; webhook không khóa → 401 |
| ~09:20 | Admin | `npm run pages:deploy:prod` → `2a3885b6`; `admin.cinesphere.com.vn` trả bản có chọn khoản khi xác nhận tay và "Các khoản tiền của đơn" |
| ~09:22 | Điền lại `issue` | 0 dòng (không giao dịch nào trong lúc chuyển code); `check-payments` 0 lỗi |
| ~09:25 | Push | `main` `006476b..aff8dc9` (fast-forward, không force) |
| 09:26 | Trước 0009 (chỉ đọc) | 0 đơn pending; đơn gần nhất 30/11 12:29 (giờ VN) |
| 09:33 | Sao lưu lần 2 | `db_backup/live-20261201-0933-before-0009.sql`; 41/41 bảng khớp, tiền khớp; bookmark `0000ab6e-00000000-00005134-fc42cb60565cecbf13213cc57757ec05` (`db_backup/live-20261201-0933-bookmark.txt`) |
| 09:35 | Migration 0009 | `scripts/migration-0009-cleanup.sql` → `worker/migrations/0009_cleanup_old_structures.sql` (commit `f624248`); `migrations list` chỉ có 0009 → apply 3 giây ✅ |
| 09:36 | Sau 0009 (chỉ đọc) | trước = sau: 210 đơn / 213 dòng / 531 phim dòng / 54 dòng tiền (54 gắn đơn) / 120 email (51 gắn đơn); tiền theo trạng thái khớp; 0 lỗi khóa ngoại; `bookings` 25 cột, 4 khóa ngoại SET NULL (`user_id` → users); không còn `booking_vr_items`, `voucher_redemption_logs`, `unmatched_transfers` hay bảng tạm |
| 09:37 | 3 `check` + API | sổ tiền 0 lỗi; dòng đơn 210/210; chi nhánh 0 / 0 / 0. API khách (phim, gói, VR, lịch, bài viết, media, chi nhánh) và trang chủ → 200 |
| 09:38 | Sơ đồ | `docs/so-do-database-live.html` dựng lại từ live: 38 bảng, 56 liên kết, 2 cột còn đỏ (`movies.branch_id`, `ticket_packages.branch_id`: khóa ngoại, giữ lại) |

Khôi phục nếu cần (chỉ khi user đồng ý): Time Travel về bookmark 09:33 + deploy lại backend `c60b8cfe` / admin `1372a9e9` (code đợt 1 cần các bảng / cột cũ). Còn theo dõi: giao dịch SePay thật đầu tiên (đơn paid + đúng 1 dòng `matched`; `node scripts/check-payments.cjs --remote`). Đơn thử trên preview (#242–#246) đã dọn 01/12 (18 dòng; preview 211 đơn, 3 `check` OK). `toys`: Giữ nguyên (user chốt 01/12/2026): bảng, code, quyền `toys:*` để dùng sau; module vẫn ẩn. Không sửa, không xóa, không dọn `toys` trong các đợt dọn DB / code cho tới khi user bảo dùng lại.

### 12.16 Dọn cột không dùng: migration 0010 (01/12/2026, local + preview)
User giao (01/12): rà toàn bộ cột, cột nào thừa thì dọn, xong local ok thì đẩy lên preview. Chưa lên live.

| Bước | Kết quả |
|---|---|
| Rà cột (chỉ đọc live + code) | 37 bảng; bỏ 23 cột không ai đọc / luôn trống / tính được (danh sách trong `worker/migrations/0010_drop_unused_columns.sql`). Giữ có lý do: `movies.detail_images` (thư viện ảnh để dành, admin còn hiện), `bookings.payment_method`, `bookings.confirmed_by_staff_id`, `movies.branch_id` / `ticket_packages.branch_id` (khóa ngoại) |
| Sửa thay vì bỏ | `audit_logs.ip_address` / `user_agent` chưa từng được ghi: worker bọc mỗi request bằng `runWithRequestOrigin`, `logAuditAction` ghi vào (3 test mới, kể cả 2 request cùng lúc) |
| Bỏ ô "Link ảnh QR" ở form chi nhánh | ảnh QR cố định không có số tiền và nội dung chuyển khoản nên SePay không tự khớp được; QR luôn tạo từ tài khoản |
| Test, typecheck | 1275/1275; typecheck admin + web khách sạch |
| Diễn tập trên bản sao live (local) | export live (chỉ đọc) → nạp local (bỏ 4 dòng `audit_logs` quá dài cho D1 local, không liên quan) → 0010: số dòng 12 bảng và tổng tiền trước = sau (212 đơn, 98.464.500); 0 lỗi khóa ngoại; `check` đơn 212/212, `check-payments` 0 lỗi; đặt đơn phim + VR, SePay giả đúng tiền → paid, 1 dòng `matched` |
| Commit | `f31637a` (trên `main`, chưa push `main`) |
| Preview | sao lưu `db_backup/preview-20261201-before-0010.sql` → backend `de811489` → 0010 (211 đơn, 98.164.500 trước = sau, 0 lỗi khóa ngoại, 2 `check` OK) → admin Pages `2d56c5a7` → `preview` fast-forward `0354599..f31637a` (kèm 2 commit danh sách phim của đơn `43527ce`, `61e1841`) |
| API preview | tài khoản ngân hàng chi nhánh không còn `qr_code_url`; đơn thử #247 (`preview0010@example.com`, phim + VR): 2 dòng = 350.000, phim lưu tên + thời lượng, giá trước giảm tính đúng; không chuyển tiền, job hết hạn đã đóng (`expired` 04:42 UTC) |
| Cột mới (user chốt 01/12) | tiền hoàn trên `payments`: `refund_amount`, `refunded_at` (ngày VN), `refund_bank_ref` — migration 0011; ô "Đã hoàn tiền cho khách" ở "Đã xử lý" (Đơn cần xử lý) và "Bỏ qua" (Chuyển khoản chưa khớp); server chặn hoàn > tiền nhận / ≤ 0 / sau hôm nay / thiếu số tiền; hiện ở danh sách đã xử lý và chi tiết giao dịch; `check-payments` thêm 2 kiểm tra + tổng hoàn theo tháng. Gói hội viên 8/18/30 vé: giữ một lần quét (user: nhân viên cấp thẻ riêng ngoài hệ thống) |
| 0011 | commit `13a0a7d`; test 1279/1279; bản sao live local: 0011 ✅, `check-payments` 0 lỗi; preview: sao lưu `db_backup/preview-20261201-before-0011.sql` → backend `92760116` → 0011 ✅ → `check-payments` 0 lỗi → admin `2ea8bf7b` → `preview` `f31637a..13a0a7d` |
| Còn chờ user | xem admin preview sau khi đăng nhập (form chi nhánh, chi tiết email, chi tiết giao dịch, form gói vé, thêm / sửa nhân viên, nhật ký có IP); quyết định lên live |

Lên live (khi user đồng ý, mỗi bước hỏi trước): sao lưu → migration 0011 (chỉ thêm cột; code mới đọc 3 cột này nên phải chạy trước backend) → deploy backend (đọc / ghi được cả bảng cũ lẫn mới của 0010) → migration 0010 → admin → push `main` (web khách) → 2 `check` + đếm dòng trước / sau → dựng lại sơ đồ từ live.

### 12.17 Lên LIVE: migration 0011 + 0010 (01/12/2026)
User xem admin preview rồi duyệt lên live; mỗi bước ghi / đẩy lên live đã hỏi user. Thứ tự theo 12.16.

| Bước | Kết quả |
|---|---|
| Sao lưu (chỉ đọc) 12:16 | `db_backup/live-20261201-1216-before-0010-0011.sql`; bookmark `0000abaa-00000000-00005134-91a568545e02cf2dcd4053979dd25132` (`db_backup/live-20261201-1216-bookmark.txt`); nạp vào DB local trống: 37/38 bảng khớp (`audit_logs` thiếu 4 dòng quá dài cho D1 local, có đủ trong file), tiền theo trạng thái khớp; 0 đơn pending; chỉ còn 0010, 0011 chờ |
| Migration 0011 | `d1 execute --file worker/migrations/0011_payments_refund.sql` (3 câu, ghi 3) + ghi `0011_payments_refund.sql` vào `d1_migrations` → `migrations list` chỉ còn 0010; `check-payments` 0 lỗi |
| Backend | `npm run deploy:prod` → bản `0e99d714-874d-4582-b39a-5e0703366836` (commit `5043af2`); API khách 200; webhook không khóa → 401; tài khoản ngân hàng chi nhánh không còn `qr_code_url` |
| Migration 0010 | `migrations apply` ✅; trước = sau: 212 đơn / 215 dòng / 541 phim dòng / 54 dòng tiền / 120 email / 380 nhật ký / 3 bài viết; tổng dòng = tổng đơn = 98.464.500, paid 26.464.500; 0 lỗi khóa ngoại; không còn bảng tạm; `check` đơn 212/212, `check-payments` 0 lỗi; API khách + trang chủ 200 |
| Admin | `npm run pages:deploy:prod` → `53849cbe`; `admin.cinesphere.com.vn` trả file có phần tiền hoàn (kèm phần danh sách phim của đơn `43527ce`, `61e1841`) |
| Push | `main` `9f2ca8b..5043af2` (fast-forward, không force); web khách bản `25a82ebd` (`5043af2`) chạy, trang chủ + `/qr-payment` 200 |
| Sơ đồ | `docs/so-do-database-live.html` đọc lại từ live 13:19: 38 bảng, 350 cột, 54 liên kết; bỏ 23 cột + 2 khóa ngoại (`posts.author_id`, `booking_items.branch_id`), thêm 3 cột tiền hoàn; còn 2 cột đỏ (`movies.branch_id`, `ticket_packages.branch_id`) |

Khôi phục nếu cần (chỉ khi user đồng ý): Time Travel về bookmark 12:16 + deploy lại backend / admin của commit `9f2ca8b` (code cũ cần các cột đã bỏ). Còn theo dõi: giao dịch SePay thật đầu tiên; lần hoàn tiền đầu tiên ghi qua màn mới (`check-payments` có tổng hoàn theo tháng).

### 12.18 Xử lý tiền bằng tay: ghi chú bắt buộc, hoàn phần dư, sai tài khoản chi nhánh — migration 0012 (01/12/2026)
User duyệt cả 3 mục (01/12); code do phiên "Trang HTML luồng dữ liệu" làm (commit `47e3587`), local + preview ở phiên đó (user duyệt từng bước). User giao phiên chính kiểm rồi tự lên live.

| Bước | Kết quả |
|---|---|
| Nội dung | ghi chú 3–300 ký tự bắt buộc cho mọi thao tác tay trên tiền (Xác nhận vé, Gán vào đơn, xác nhận / hủy tay ở soát vé, Đã xử lý, Bỏ qua); Gán vào đơn nhận cả tiền thiếu nếu có ghi chú; nhận khoản dư thì ghi được tiền hoàn (tối đa phần dư); tiền đúng giá vào tài khoản khác chi nhánh vẫn tự thanh toán nhưng có `issue = wrong_account`, hiện ở "Đơn cần xử lý" là "Sai tài khoản chi nhánh" (chỉ có Đã xử lý, không ghi tiền hoàn) |
| Review (phiên chính) | logic đúng; 0012 khớp cấu trúc `payments` trên live (chỉ thêm `wrong_account` vào CHECK); 2 điểm sửa trước commit: server chặn tiền hoàn trên dòng `wrong_account`, CRLF 4 file |
| Test | tsc sạch; 1293/1293; local trên bản sao live 12:16: SePay giả 4 tình huống + thao tác nhân viên có / không ghi chú, hoàn vượt phần dư, gán tiền thiếu, hủy tay đều đúng |
| Preview | sao lưu `db_backup/preview-20261201-before-0012.sql` → backend `3a7a1262` → 0012 ✅ (54/54 dòng giống hệt) → admin `e2004d9c` → `preview` `13a0a7d..47e3587` |
| Sao lưu live 14:14 | `db_backup/live-20261201-1414-before-0012.sql`; bookmark `0000abda-00000000-00005134-269f8490e37c4c32f2fb8e7917d58adb`; nạp lại 37/38 bảng khớp (4 dòng `audit_logs` quá dài cho D1 local), tiền khớp; 0 đơn pending |
| Backend + 0012 | `deploy:prod` → `0e08c860-fe4f-4007-9b3a-f9a93ef74329`, ngay sau đó `migrations apply` 0012 ✅; `payments` trước = sau (54 dòng, 550.000, max id 54, sequence 54, issue null 53 / duplicate 1); CHECK có `wrong_account`; đủ 3 index; 0 lỗi khóa ngoại; không bảng tạm; `check-payments` 0 lỗi; `check` đơn 212/212; API 200; webhook không khóa 401; confirm-booking không phiên 401 |
| Admin + push | `pages:deploy:prod` → `be94b5ec` (bundle có "Ghi chú lý do gán" đã phục vụ trên admin live); `main` `d3acc5c..47e3587` |
| Sơ đồ | mô tả `payments.issue` thêm `wrong_account` (cấu trúc cột không đổi) |

Khôi phục nếu cần (chỉ khi user đồng ý): Time Travel về bookmark 14:14 + deploy lại backend / admin của `d3acc5c`. Lưu ý: chi nhánh chưa khai tài khoản nhận tiền thì khoản đúng tiền cũng vào "Sai tài khoản chi nhánh" (live: 4/4 chi nhánh đã có tài khoản).

### 12.19 Lên LIVE: đợt sửa lỗi nhóm 1, commit `3e7379b` (01/12/2026)
Code, local, preview do phiên "Trang HTML luồng dữ liệu" làm (user duyệt "Làm một đợt"); phiên chính review (tsc sạch, 1301/1301, preview backend `607bbe80`) rồi lên live khi user đồng ý. Không có migration.

| Bước | Kết quả |
|---|---|
| Nội dung | OTP đăng nhập nhân viên (2FA) gửi email thật, không có mailer thì nhật ký ghi failed; email tài khoản khách so khớp không phân biệt hoa thường / khoảng trắng (live: 60 tài khoản, 2 có chữ hoa, không cặp trùng); khôi phục voucher bật dùng lại (`is_active = 1`); xóa phim còn gói dùng → 400 kèm tên gói; lọc Sale của voucher đọc `sale_staff_id` dạng số; ô cảnh báo "Gán vào đơn" một đoạn; soát vé hiện mã CS… khi chưa có mã vé |
| Sao lưu 14:49 | `db_backup/live-20261201-1449-before-3e7379b.sql`; bookmark `0000abe7-00000000-00005134-315f7cb0b0f0f0468430f7a65afcd14c`; 212 đơn, 0 pending, 54 dòng tiền |
| Backend | `deploy:prod` → `37d9c44b-5265-4c7f-9302-01cdcab38e83`; API khách 200; webhook không khóa 401; đăng nhập khách sai → 400; đăng nhập admin không captcha → 403 (đúng) |
| Admin + push | `pages:deploy:prod` → `dbb09216`; `main` `29ef3a2..3e7379b` |
| Sau cùng | `check-payments` 0 lỗi; `check` đơn 212/212; số dòng không đổi |

Khôi phục nếu cần (chỉ khi user đồng ý): deploy lại backend / admin của `29ef3a2` (không đổi DB). Live vẫn tắt 2FA nhân viên; muốn bật thì nên sửa trước các ô OTP nhân viên chưa có tác dụng (độ dài, hạn OTP đổi mật khẩu).

### 12.20 Đợt sửa lỗi A / B (01–02/12/2026): local + preview, chưa lên live
User vắng 01/12 chiều, giao 3 phiên Claude sửa hết lỗi trong danh sách, test local, review, lên preview; không lên live (user về chốt). Phiên trưởng nhóm review / phân việc; phiên "Bàn giao lên live" làm đợt A (4 agent song song) và deploy preview; phiên "Trang HTML luồng dữ liệu" làm A2, A10, B-otp, B-tien, B-cn và trang `docs/luong-du-lieu.html`. File theo dõi đầy đủ (danh sách lỗi, ai làm, quyết định tạm chọn, kết quả thử, các bước lên live): `docs/viec-sua-loi-2026-12-01.md`.

| Bước | Kết quả |
|---|---|
| Review các đợt đã lên live (0010, 0011, 0012, `3e7379b`, `632ad1c`) | logic chính đạt; phát hiện thêm và đưa vào đợt B: B31 (mail quên mật khẩu), B32 (số tiền hoàn có dấu chấm), B33 (sai tài khoản không im lặng), B34 (báo "đã gán" giả), B35 (vai trò đã xóa vẫn cho quyền), OTP khách 4–8 số mà hộp cố định 6 ô (B5), email nhân viên so đúng từng ký tự (A7); `scripts/migrate-branch-links.cjs check` còn đọc `booking_items.branch_id` đã bỏ ở 0010 → sửa `d9f62ff` |
| Commit (chưa push `main`) | `e0cc882` A1 A12 · `c383fab` A3 A9 A11 · `9108bcf`, `90b8407` A2 A10 · `50c0e42` A6 A8 · `6dcad4a` B7 B31 · `3b77056` A4 A5 A7 · `2316eaf` B6 B21 B22 B30 · `d701869` B1 B2 B3 B12 B16 · `aa9e92a` B23 B25 B26 B27 · `652f096` B10 B11 B19 B24 B29 · `0a48861` B13 B14 B15 B17 B18 B32 B33 B34 · `d9a13f7`, `785b548`, `22ecf20` B35 · `ee80696` B4 B20 B28 · `ef728b3` tài khoản nhận / ngày tiền về ở "Đơn cần xử lý" · `7becff3` B5 · `67c89ce` N1–N3 · `59a64c7` N4–N6 (02/12) · `54f0f65` B36 · `9e97d50` xóa Cloudinary qua `waitUntil`. B8, B9 đã sửa từ trước. Docs: `4c0b028`, `b67c34e` (luồng dữ liệu), tracker |
| Test | mỗi commit: trưởng nhóm đọc diff, `tsc` root + web khách, `vitest --exclude ".claude/**"` (không loại thì chạy cả bản sao trong worktree agent), CRLF; cuối cùng 1453/1453 |
| Thử trên giao diện ở local (01/12 chiều + 02/12) | DB local dựng từ bản sao preview 16:25; worker / admin / web khách local; Chrome của user (cửa sổ khách / nhân viên thử tách riêng); dữ liệu thử `ZZ…` / `@example.com`. Hơn 30 mục đạt (chi tiết trong file theo dõi). Phát hiện N1–N6 (chữ / trạng thái nhỏ) → sửa `67c89ce`, `59a64c7` |
| Preview đợt 1 `22ecf20` | sao lưu `db_backup/preview-20261201-1616-before-batchAB.sql`; không migration mới (0013 đã có từ `632ad1c`); backend `c3e2bdcc`, admin `0c16930a`; 3 script 0 lỗi; đơn thử #248 đã hủy. Một số mục thử bằng phiên Super Admin của user trên Chrome (gói thử #42, nhân viên thử #6 — đã xóa mềm) trước khi trưởng nhóm dặn chỉ đọc |
| Preview đợt 2 `7becff3` | sao lưu `db_backup/preview-20261201-1625-before-batch2.sql`; backend `8b083d6d`, admin `aada957f`; 3 script 0 lỗi |
| Preview đợt 3 `279a2b4` | sao lưu `db_backup/preview-20261201-1717-before-batch3.sql`; backend `b41416ef`, admin `e5446e9c`; 3 script 0 lỗi; review 02/12 đạt (API, admin, web khách `preview.cinesphere.com.vn`) |
| Preview đợt 4 `9708df4` (`59a64c7`) | sao lưu `db_backup/preview-20261202-0823-before-batch4.sql`; backend `f23f8847`, admin `d06d255d`; 3 script 0 lỗi |
| Lỗi quy trình deploy (02/12) | admin preview đợt 1–4 build trong cây sạch thiếu `.env` / `.env.preview` (git-ignored) → thiếu biến `VITE_CLOUDINARY_*`, tải ảnh / video từ admin preview lỗi "Thiếu VITE_CLOUDINARY_CLOUD_NAME" (gặp khi thử B27). Sửa: chép 2 tệp env vào cây deploy (không commit), build lại admin (`9a09a484`). Lên live: chép `.env` vào cây sạch trước khi build admin |
| Thêm (02/12) | `54f0f65` B36 (user chốt: "Chuyển khoản chưa khớp" theo chi nhánh — nhân viên chỉ thấy / đếm / gán / bỏ qua khoản vào tài khoản chi nhánh mình, tài khoản lạ chỉ Super Admin); `9e97d50` xóa tệp Cloudinary chạy hết sau response (`waitUntil`) — thử B27 trên preview thấy gỡ ảnh bài viết không xóa ảnh do Worker dừng việc chạy nền |
| Preview đợt 5 `1630a4f`, 5b `9e97d50` | đợt 5: sao lưu `…0836-before-batch5.sql`, backend `2ec617fb`, admin `bcaca649` (đủ env); đợt 5b: sao lưu `…0841-before-batch5b.sql`, backend `c8c06052`, admin `8dcd8ad9`; 3 script 0 lỗi. B27 thử lại: ảnh bị xóa thật trên Cloudinary; B13 xuất Excel ra `.xls` ✅; dữ liệu thử dọn |
| Sự cố nhỏ | `node_modules/.bin` của checkout chính bị xóa khi gỡ worktree agent có junction `node_modules` → tạo lại bằng `npm rebuild --ignore-scripts`; một lần `git commit --amend` nhầm vào commit của phiên khác → hoàn lại bằng `git reset --soft`. Đã ghi bài học (gỡ junction trước khi `git worktree remove`; không amend trong checkout dùng chung) |

Còn chờ user (chi tiết mục "Quyết định chờ user" trong file theo dõi): cách gắn đơn khi khách đăng nhập gõ email khác (A2); khôi phục voucher bật lại; "Bỏ qua" chuyển khoản chưa khớp theo chi nhánh; cột mô tả cho nhật ký (cần migration); kiểm thể loại trùng tên trên live (B9, lệnh chỉ đọc có sẵn); các mục thử cần đăng nhập / tải tệp (B13, B27).

Lên live (khi user đồng ý, mỗi bước hỏi trước): sao lưu → migration **0013** → `node scripts/copy-settings-to-d1.cjs --remote` → backend + admin cùng lúc từ cây sạch (`e0cc882` đổi chữ ký tải ảnh; copy `.env` vào cây sạch trước khi build admin, không thì admin thiếu biến Cloudinary — đã gặp ở admin preview đợt 1–4) → push `main` (web khách) → 3 `check` live + API → sơ đồ DB thêm `app_settings`. Khôi phục nếu cần: deploy lại backend / admin của `3e7379b` (code cũ không đọc `app_settings`, không cần quay DB); Time Travel chỉ khi dữ liệu sai.

### 12.21 Lên LIVE: đợt sửa lỗi A / B + migration 0013 (02/12/2026)
User duyệt lên live sau khi preview đạt (nhánh `preview` = `9e97d50`); mỗi bước ghi / đẩy lên live đã hỏi user. Phiên trưởng nhóm làm, từ cây sạch `.claude/worktrees/preview-deploy` ở `9e97d50` (đã có `.env`; sau `9e97d50` chỉ thêm commit tài liệu).

| Giờ | Bước | Kết quả |
|---|---|---|
| 08:47 | Sao lưu (chỉ đọc) | `db_backup/live-20261202-0847-before-batchAB.sql` (38 bảng, 212 đơn, 54 dòng tiền); bookmark `0000add2-00000000-00005135-f3a5397986511b741437acb68ce047ae` (`db_backup/live-20261202-0847-bookmark.txt`); 0 đơn pending; chỉ còn 0013 chờ |
| ~08:55 | Migration 0013 | `migrations apply` ✅; trước = sau: 212 đơn, 54 dòng tiền; 39 bảng (thêm `app_settings`, 0 dòng) |
| ~08:58 | Backend | `npm run deploy:prod` → `bae68738-656d-4a21-8804-df44c2677d58` |
| ~09:00 | Admin | `npm run pages:deploy:prod` → `93e28ec0`; bản build có tên Cloudinary và chữ mới ("phần tiền dư"), tệp đang được `admin.cinesphere.com.vn` phục vụ |
| 09:00 | Cài đặt | `node scripts/copy-settings-to-d1.cjs --remote` (sau backend, đúng ghi chú trong 0013): 1 dòng `global_settings` = giá trị KV (2FA khách / nhân viên đang tắt, OTP 6 số / 5 phút / 30 giây) |
| 09:01 | Kiểm | API khách 200; `/api/otp/settings` đúng 3 số; admin / "Chuyển khoản chưa khớp" không phiên 401; webhook không khóa 401; trang chủ + admin 200; `check-payments` 0 lỗi, `check` đơn 212/212, `migrate-branch-links check` 0 |
| ~09:03 | Push | `main` `3e7379b..9d2e0b9` (fast-forward, không force) → web khách live tự build |
| ~09:07 | Web khách live | Cloudflare Pages `cinema-next` production `bec49adf` (commit `9d2e0b9`) Active; `cinesphere.com.vn` gọi `api.cinesphere.com.vn`, bundle có `/api/otp/settings` (B5) và trang tài khoản tải theo `pageSize` (A3) |

Khôi phục nếu cần (chỉ khi user đồng ý): deploy lại backend / admin của `3e7379b` (code cũ không đọc `app_settings`; bảng mới để nguyên, không cần quay DB); web khách: push lại không được (không force) — dùng "Rollback" bản `cinema-next` trên Cloudflare Pages. Time Travel về bookmark 08:47 chỉ khi dữ liệu sai. Còn theo dõi: giao dịch SePay thật đầu tiên sau đợt này (khoản chưa khớp hiện theo chi nhánh), lần lưu cài đặt đầu tiên trên màn Cài đặt (ghi D1).

### 12.22 Lên LIVE: đợt C (C1–C25, L1–L11, U1–U14, V1–V71, A1–A80) + migration 0014 — ĐÃ LÊN LIVE (02/12/2026, ~15:30–15:40)

Preview đã lên lúc ~15:10 (sao lưu `db_backup/preview-20261202-1509-before-batchC.sql`, 0014 chạy trên preview, backend + admin preview, nhánh `preview` = `82a32eb`, 3 script kiểm dữ liệu preview đạt). User dặn: review preview đạt thì lên live luôn. Bất kỳ bước nào ra kết quả lạ → DỪNG, báo user.

Thứ tự (giống 12.21):
1. Sao lưu DB live: `cd worker && npx wrangler d1 export cinema-db --remote --output ../db_backup/live-20261202-<HHMM>-before-batchC.sql` + lưu bookmark Time Travel (`npx wrangler d1 time-travel info cinema-db`) vào `db_backup/live-20261202-<HHMM>-bookmark.txt`.
2. Migration live: `npx wrangler d1 migrations list cinema-db --remote` — chỉ được còn `0014_audit_logs_description.sql` (chỉ THÊM cột `audit_logs.description`, code cũ không đọc nên chạy trước backend là vô hại). Rồi `npx wrangler d1 migrations apply cinema-db --remote`; kiểm cột có.
3. Cây sạch ở commit đã lên preview (`82a32eb` hoặc HEAD main nếu chỉ thêm docs), chép `.env` + `.env.preview`; node_modules (junction — gỡ trước khi xóa worktree).
4. Backend live: `npm run deploy:prod` trong cây sạch (`wrangler.toml` có `keep_vars = true`, `ADMIN_BASE_URL` live). Kiểm `https://api.cinesphere.com.vn/api/maintenance` → `{site:false, admin:false}`; dashboard live KHÔNG có MAINTENANCE_* = "1".
5. Admin live: `npm run pages:deploy:prod` trong cây sạch (có `.env`); kiểm bundle có VITE_CLOUDINARY_CLOUD_NAME.
6. Push `main`: `git push origin main` (fast-forward từ `9d2e0b9`; từ chối thì DỪNG) → Pages `cinema-next` build web khách live; chờ build xong.
7. Kiểm live (chỉ đọc): `check-payments --remote`, `migrate-order-lines check --remote`, `migrate-branch-links check --remote`; mở web khách / admin live (trang chủ, tin tức, đặt vé tới bước xác nhận — không tạo đơn, tài khoản, admin các màn chính, font); cửa sổ ẩn danh; không gửi email, không tạo dữ liệu thử trên live.
8. Ghi biên bản 12.22 (sao lưu, bookmark, migration, Version ID backend, deployment admin, commit main, build web, kết quả kiểm) + tracker + memory.

Quay lại nếu lỗi: backend `wrangler rollback` về bản trước (bae68738…) hoặc deploy lại `9d2e0b9` từ cây sạch; admin: Pages rollback về `93e28ec0`; web khách: Pages rollback deployment trước; DB: cột 0014 để nguyên (vô hại), nếu cần thì Time Travel về bookmark.
Sau khi live: theo dõi lần chuyển khoản SePay thật đầu tiên, email vé thật đầu tiên (giao diện mới), lần đầu bấm "Kiểm tra SePay".

**Kết quả (phiên Bàn giao lên live, user duyệt trong phiên: "Yes, deploy live"):**

| Giờ | Bước | Kết quả |
|---|---|---|
| 15:30 | 1. Sao lưu live | `db_backup/live-20261202-1530-before-batchC.sql` (1.970.177 byte); bookmark Time Travel `0000ae5e-00000000-00005135-7e30364c61c09306e16e1e81b9f6c1b6` (lưu ở `db_backup/live-20261202-1530-bookmark.txt`) |
| 15:31 | 2. Migration live | chỉ còn `0014_audit_logs_description.sql` chờ → apply ✅; cột `audit_logs.description` TEXT có |
| 15:32 | 3. Cây sạch | worktree ở `f7f8754` (= `82a32eb` đã lên preview + chỉ docs 12.22), chép `.env` / `.env.preview`, junction node_modules; `git status` sạch; `npx tsc` sạch; vitest 1615 đạt / 1 bỏ qua |
| 15:33 | 4. Backend live | `npm run deploy:prod` → Version ID `0f1ad304-100f-490b-9f09-b240985be8b6`; `/api/maintenance` = `{"site":false,"admin":false}` (không MAINTENANCE_* bật); `/api/branches`, `/api/posts` 200; `/api/admin/auth/me` không phiên 401 |
| 15:34 | 5. Admin live | `npm run pages:deploy:prod` → `https://d95b7c9e.cinema-admin-pages.pages.dev`; chunk `AdminGate-*.js` chứa cloud name Cloudinary và được `admin.cinesphere.com.vn` phục vụ (so bằng script) |
| 15:35 | 6. Push main | `git push origin f7f8754:main` fast-forward `9d2e0b9..f7f8754` (không force); Pages `cinema-next` production `6b3cbfc9-420d-4b95-8940-d8f7b1af26b8` (nguồn `f7f8754`) phục vụ lúc 15:36 |
| 15:37 | 7. Kiểm live (chỉ đọc) | `check-payments --remote` "không có lỗi"; `migrate-order-lines check --remote` 212 đơn khớp dòng; `migrate-branch-links check --remote` 0 đơn chưa gắn chi nhánh. Web khách: `/`, `/bai-viet` (nhãn "Tin tức"), `/booking`, `/vr`, `/vr-booking`, `/checkout`, `/qr-payment`, `/account` → 200. Admin live `/login`: 17/17 phần tử chữ dùng Inter, nhãn "Email đăng nhập". Không tạo đơn, không gửi email, không dữ liệu thử |
| 15:40 | 8. Dọn | gỡ 2 junction rồi `git worktree remove`; `node_modules/.bin` checkout chính còn đủ |

Không bước nào lỗi. Quay lại nếu cần: backend `wrangler rollback` về `bae68738…`; admin Pages rollback về `93e28ec0`; web Pages rollback về `bec49adf`; DB Time Travel về bookmark trên (cột 0014 để nguyên là vô hại).
Ghi chú có sẵn từ trước (không đổi trong đợt này): `TURNSTILE_SECRET` đang là biến thường trong `worker/wrangler.toml` (nên chuyển thành Secret); wrangler cảnh báo `INDEXNOW_KEY` không có trong `env.preview.vars`; tiêu đề tab trang đăng nhập admin vẫn là tiêu đề cũ của index.html (tab "… - Quản trị Cinesphere" chỉ áp sau khi vào khung admin).
