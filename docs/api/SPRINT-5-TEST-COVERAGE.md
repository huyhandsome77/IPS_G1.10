# Phạm vi kiểm thử mã QR tài sản — Sprint 5

Kết quả thực chạy mới nhất ngày 18/12: **94 QR tests PASS, 0 FAIL, 0 SKIP**, [evidence chạy lại](../reports/evidence/SPRINT-5-APPROVED-PROFILE-2026-12-18T16-40-14-944Z/summary.json). Ghi riêng **22 profile**, **10 hồi quy profile** và **10 schema-only** đều PASS/0 FAIL/0 SKIP; không cộng vào 94 tests nghiệp vụ. **Migration #9 đã áp dụng/kiểm chứng trên Supabase**, dữ liệu 17 bảng cũ giữ nguyên, chưa backfill/runtime cutover, theo yêu cầu chỉ schema và miễn backup của người dùng. [Evidence apply](../reports/evidence/SPRINT-5-MIGRATION9-SUPABASE-APPLY-2026-12-18T14-05-44-251Z/README.md). [Readiness](../reports/SPRINT-5-FINAL-READINESS-REVIEW.md) phân biệt DDL đã hoàn tất với full rollout còn blockers. BA/FE/domain/printer approval giữ nguyên.

## Ma trận kiểm thử

| Nhóm | Bộ kiểm thử | Nội dung đã kiểm chứng |
| --- | --- | --- |
| Tạo hình QR | `qr.unit.test.mjs` | URL chuẩn từ cấu hình HTTPS; UUID v4; PNG 512 px; từng mô-đun/vùng trống; SVG; che lỗi tạo ảnh |
| Đầu vào | `qr.unit.test.mjs`, `http.test.mjs` | ID BIGINT/tràn số; từ chối assetCode; UUID sai; truy vấn lạ/trùng; format/download; từ chối trường QR do người gọi gửi |
| Xử lý lỗi | `qr.unit.test.mjs`, `http.test.mjs` | Phân biệt trùng asset/token; SQLSTATE; xung đột giao dịch; dịch vụ không khả dụng; JSON lỗi |
| Migration | `migration.test.mjs` | Fresh 1–9, nâng 8→9; guard #8; chỉ đọc; giữ dữ liệu; identity/FK/CHECK/unique/RLS/INVOKER; chạy lại/checksum/catalog drift |
| Profile bảo mật đã được chọn | `approved-profile.test.mjs` — ghi riêng ngoài 94 | Phê duyệt ghim hash, SQL chỉ sinh file và ràng buộc đích; preflight #8 với 48 policies; real guarded deploy #9 bằng dedicated non-owner/NOBYPASSRLS; chuẩn hóa #9 với 52 policies; chặn lệch RLS/owner/grants/membership/schema grant option/hàm/history |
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
