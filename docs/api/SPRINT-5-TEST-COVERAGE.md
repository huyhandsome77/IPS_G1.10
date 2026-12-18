# Phạm vi kiểm thử mã QR tài sản — Sprint 5

Baseline ngày 18/12: **94 QR tests PASS, 0 FAIL, 0 SKIP**, [evidence](../reports/evidence/SPRINT-5-APPROVED-PROFILE-2026-12-18T16-40-14-944Z/summary.json). Ghi riêng **22 profile**, **10 hồi quy profile** và **10 schema-only** đều PASS/0 FAIL/0 SKIP; không cộng vào 94 tests nghiệp vụ. Migration #9 đã áp dụng trên Supabase theo phạm vi chỉ schema/miễn backup riêng; backfill 11 tài sản hoàn tất sau đó theo phê duyệt riêng, như kết quả mới bên dưới. Full runtime cutover chưa thực hiện. [Readiness](../reports/SPRINT-5-FINAL-READINESS-REVIEW.md) phân biệt các phạm vi; BA/FE/domain/printer approval giữ nguyên.

## Ma trận kiểm thử

Cập nhật backfill riêng ngày 19/12: **24 tests mới PASS/0 FAIL/0 SKIP**, chạy lại **94 QR + 22 runtime-profile + 10 hồi quy PASS/0 FAIL/0 SKIP**. [Evidence](../reports/evidence/QR-BACKFILL-SCOPED-2026-12-18T17-04-16-693Z/summary.json) ghi riêng ngoài 94; không phải dry-run/apply PASS trên Supabase. Không đổi các test/assertions QR cũ.

Sau đó người dùng chạy shared dry-run/apply/rerun thành công (11/0 inserts). [Xác minh độc lập](../reports/evidence/QR-BACKFILL-SCOPED-2026-12-18T17-04-16-693Z/post-apply-verification.json): đủ 11 QR, không trùng, metadata/PNG/SVG/resolve/hồ sơ 93 HTTP 200, GET giữ UUID/dữ liệu. Đây là kiểm tra live API, không cộng vào 94 TAP tests; HTTPS local chưa chạy nên không chứng nhận mở URL/quét end-to-end.

| Nhóm | Bộ kiểm thử | Nội dung đã kiểm chứng |
| --- | --- | --- |
| Tạo hình QR | `qr.unit.test.mjs` | URL chuẩn từ cấu hình HTTPS; UUID v4; PNG 512 px; từng mô-đun/vùng trống; SVG; che lỗi tạo ảnh |
| Đầu vào | `qr.unit.test.mjs`, `http.test.mjs` | ID BIGINT/tràn số; từ chối assetCode; UUID sai; truy vấn lạ/trùng; format/download; từ chối trường QR do người gọi gửi |
| Xử lý lỗi | `qr.unit.test.mjs`, `http.test.mjs` | Phân biệt trùng asset/token; SQLSTATE; xung đột giao dịch; dịch vụ không khả dụng; JSON lỗi |
| Migration | `migration.test.mjs` | Fresh 1–9, nâng 8→9; guard #8; chỉ đọc; giữ dữ liệu; identity/FK/CHECK/unique/RLS/INVOKER; chạy lại/checksum/catalog drift |
| Profile bảo mật đã được chọn | `approved-profile.test.mjs` — ghi riêng ngoài 94 | Phê duyệt ghim hash, SQL chỉ sinh file và ràng buộc đích; preflight #8 với 48 policies; real guarded deploy #9 bằng dedicated non-owner/NOBYPASSRLS; chuẩn hóa #9 với 52 policies; chặn lệch RLS/owner/grants/membership/schema grant option/hàm/history |
| Profile hẹp cho backfill, đã duyệt riêng tác vụ | `backfill-profile.test.mjs` — ghi riêng ngoài 94 | Chặn approval PENDING/sai hash/target/origin/risk, SQL giữ owner/grant cũ và policy khác nghĩa; canonical history/catalog; role không owner/bypass; chặn quyền thừa/membership/PUBLIC; dry-run/apply/rerun thật trên DB cô lập; bound IDs, soft-delete, RETIRED, giữ UUID/dữ liệu/sequence/security cũ. Shared đã chạy bởi người dùng; output và xác minh READ ONLY/API ghi riêng |
| Chỉ migrate schema, bảo toàn trạng thái cũ | `schema-only.test.mjs` — ghi riêng ngoài 94 | Scope tường minh, không trộn runtime cutover; cấu trúc/history/checksum/RLS canonical; real guarded deploy #9; hash dữ liệu/sequence/ACL/policies 17 bảng trước–sau; client-deny QR; QR rỗng; chặn schema drift và thay đổi ACL cũ |
| Giao dịch | `postgres.test.mjs`, `http.test.mjs` | Hồ sơ + QR + thông số + lịch sử nguyên tử; lỗi QR/dựng phản hồi hoàn tác; giữ trường hồ sơ hiện có |
| Bổ sung QR | `postgres.test.mjs`, `qr.unit.test.mjs` | Chỉ tài sản chưa xóa mềm/thiếu QR; không sửa dữ liệu nghiệp vụ; hai tiến trình đồng thời; chạy lại; chỉ thử lại trùng token tối đa 3 lần |
| Xác thực/phân quyền | `http.test.mjs`, `authorization.unit.test.mjs`, `authorization-postgres.test.mjs`, `authorization-http.test.mjs` | JWT/JWKS/getUser cục bộ; thiếu/sai/hết hạn JWT; tài khoản khóa; ADMIN/quyền cũ; giao hai phạm vi; thu hồi quyền; cấp quyền tường minh không ALL |
| Quyền tạo/đọc | Các bộ HTTP/phân quyền QR | Chỉ có asset.create vẫn tạo QR nhưng không lộ thông tin; POST kiểm tra lại hai quyền/phạm vi trong giao dịch |
| Phạm vi hiện tại | Các bộ PostgreSQL/HTTP QR | SELF, ngoài từng phạm vi/disjoint trả 404; thay đổi sau tiếp nhận điều chuyển; UUID giữ nguyên |
| Xem/tải/in lại | `http.test.mjs`, `authorization-http.test.mjs` | PNG/SVG, Content-Disposition, private/no-store/Vary/nosniff, Host không điều khiển URL; không ghi hoặc đổi UUID |
| Tài sản RETIRED | `ba-decisions-http.test.mjs` | Đủ quyền/phạm vi 200; thiếu asset.read 403; ngoài phạm vi/xóa mềm 404; thông tin/PNG/SVG; không tự tạo QR; UUID không đổi |
| Tích hợp hồ sơ | `ba-decisions-http.test.mjs` | Tra cứu chỉ assetId/assetCode → GET hồ sơ bằng assetId có dữ liệu cho 05.4; không mở API/trường mới; UUID không cấp quyền nghiệp vụ |
| Toàn vẹn SQL | `postgres.test.mjs`, `migration.test.mjs` | Vai trò không owner/BYPASS; immutable trigger; direct INSERT chặn tài sản xóa mềm; race helper/xóa mềm; RLS/unique/trigger/hàm/cột drift bị từ chối |
| Hợp đồng/tài liệu | `contracts.test.mjs`, `tests/allocation/api-docs.test.mjs` | 3 GET QR; 30 yêu cầu Postman; script hợp lệ/token trống; OpenAPI/Swagger hiện 54 thao tác, 15 nhóm sau bổ sung 3 API quản trị; không đổi contract QR |
| Hồi quy FR-01/02/03 | Các bộ hồi quy hiện có | Hồ sơ, phân bổ/bàn giao, điều chuyển/thu hồi/đổi vị trí giữ UUID và quyền riêng; không dùng token QR để bỏ kiểm tra nghiệp vụ |

## Số lượng và giới hạn

94 = unit/hợp đồng 13 + DB/migration 24 + HTTP 14 + phân quyền 34 + BA 9. TAP gồm 88 bài kiểm tra con và 6 nhóm cha; không cộng từng request/assertion thành tests. Bộ BA gồm 8 tình huống và 1 nhóm cha, thêm vào 85 tests cũ.

Hồi quy offline 369 PASS/44 SKIP, PostgreSQL 56 PASS/1 SKIP được ghi riêng; SKIP không tính PASS. Historical movement 7 PASS và extension #8 11 PASS đã chạy trên DB trống riêng. [Lịch sử triển khai](../reports/SPRINT-5-IMPLEMENTATION-HISTORY.md) giữ các mốc và evidence cũ.

## Chạy lại

```text
npm run test:qr
npm run test:qr:postgres
npm run test:qr:http
npm run test:qr:authorization
node --test tests/asset-qr/ba-decisions-http.test.mjs
```

`test:qr` chỉ chạy unit/hợp đồng, không kết nối DB. Các bộ DB/migration/HTTP cần cấu hình kiểm thử tường minh, PostgreSQL cô lập và bản dựng production tương ứng. Không dùng Supabase hoặc `.env` thật để chạy test ghi. Migration suite tạo/xóa database cục bộ có tiền tố `ips_qr_migration_`; vai trò ứng dụng phải không owner/NOSUPERUSER/NOBYPASSRLS và có RLS/quyền khóa đúng fixture. Không tự nới quyền để tests đạt.

## Phần chưa được kiểm chứng

- Auth dùng JWT verification thật với JWKS/getUser cục bộ, không chứng nhận Supabase Auth dùng chung.
- Chuỗi API cho 05.4 không là kiểm thử giao diện, camera hoặc chất lượng tem/máy in. Kích thước 50 × 40 mm không là điều kiện kiểm thử Backend.
- Không tuyên bố đã chạy HTTP 429 hoặc mọi lỗi gián đoạn DB/Auth; có kiểm tra ánh xạ lỗi ở unit. Giới hạn tần suất thuộc hạ tầng nếu được cấu hình.
- Thông báo phân bổ là tác vụ riêng; không triển khai/kiểm thử gửi thông báo trong QR. Luồng retirement được thiết lập bằng fixture để kiểm tra đọc, không chứng nhận API retirement.
- Các bộ legacy `tests/api` có hợp đồng xác thực/server mặc định cũ; không dùng làm evidence chính hoặc chạy vào DB tùy ý.
- Tests PASS không đồng nghĩa đã duyệt cấu hình RLS, đóng blocker hoặc sẵn sàng triển khai. Xem [hướng dẫn triển khai](./ASSET-QR-DEPLOYMENT.md) và báo cáo cuối cho điều kiện còn thiếu.
