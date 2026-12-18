# Backfill QR Supabase — BLOCKED_BEFORE_APPLY

Ngày 18/12/2026, kiểm tra từ 16:00 UTC. Người dùng đã cho phép backfill **11 tài sản chưa xóa mềm, chưa có QR**, với điều kiện tất cả safety gates PASS và phải dừng trước ghi khi có blocker. Quyền này được ghi nhận riêng, không sửa scope của các quyết định profile/migration trước đó. Không yêu cầu duyệt lại cùng thao tác backfill.

**Đã dừng trước apply. Không tạo UUID, không gọi SQL insert/helper thủ công, không sửa source script/schema/migration/RLS/quyền database hoặc .env.**

## Kết quả kiểm tra thực tế

| Gate | Kết quả | Evidence / nguyên nhân |
| --- | --- | --- |
| Target kiểm tra | PASS | DIRECT_URL vượt bộ kiểm tra development tuple và direct/session endpoint. Fingerprint khớp đúng target đã apply #9; không dùng transaction pooler 6543 |
| Migration #9 | PASS | Đủ 9 migration hoàn tất, không rolled back, checksum khớp source |
| Tài sản thuộc phạm vi yêu cầu | PASS kiểm kê | 11 tài sản chưa xóa mềm; 0 đã có QR; 11 thiếu QR |
| Target backfill riêng | FAIL | Chưa có ASSET_QR_BACKFILL_DATABASE_URL. Không thay bằng DATABASE_URL hoặc DIRECT_URL của migration |
| Profile bảo mật được duyệt | FAIL | ips-qr-runtime/1.0.0 là target đã duyệt nhưng chưa áp dụng đúng trên shared; owner/grants/memberships/policies/privileges chưa khớp. Không lấy live catalog làm baseline mới |
| Tài khoản backfill | FAIL | Role ips_qr_backfill_v1 chưa tồn tại, chưa thể chứng minh đúng capabilities SELECT/INSERT, khóa asset, USAGE sequence, EXECUTE helper và không có quyền thừa |
| Catalog baseline mặc định | FAIL | CATALOG_DRIFT ở tables. Không tắt RLS hoặc dùng chế độ migration schema-only để bỏ kiểm tra backfill |
| ASSET_QR_BASE_URL | FAIL | Cấu hình là **https://localhost:3000**, đúng cú pháp HTTPS nhưng chưa có xác nhận origin chính thức; thực tế HEAD HTTP trả 200, HEAD HTTPS lỗi ERR_SSL_WRONG_VERSION_NUMBER. Localhost không phải origin dùng chung cho các thiết bị quét |
| SEC-03 | BLOCKED | Audit production mới còn **3 HIGH, 0 CRITICAL**; không nâng major/override/audit fix force hoặc tự chấp nhận rủi ro |

[preflight.json](preflight.json) lưu kiểm tra READ ONLY/REPEATABLE READ, migration checksums, inventory/candidate IDs, kết quả profile và trạng thái role. [review-validation.json](review-validation.json) xác nhận target trùng với lần apply #9. [origin-transport.json](origin-transport.json) chỉ thực hiện HEAD không đăng nhập/ghi. [audit-summary.json](audit-summary.json), [audit-production.json](audit-production.json) giữ kết quả dependency audit.

## Dry-run bằng đúng script hiện có

Đã gọi `scripts/backfill-asset-qr.mjs --dry-run` qua Node, chọn profile `ips-qr-runtime/1.0.0`, không bật approval apply và không cung cấp URL dự phòng. **Exit code 1**, xem [dry-run.txt](dry-run.txt). Script dừng ngay khi resolve cấu hình, trước khi mở kết nối backfill; chưa chạy được phần thống kê của script. Con số 11 thiếu QR ở trên là kiểm kê SELECT riêng, **không được tính là dry-run PASS**.

Thông báo CLI là `CONFIG_REQUIRED: Missing required configuration: DIRECT_URL.` Ở resolver nội bộ, biến DIRECT_URL chỉ được điền từ ASSET_QR_BACKFILL_DATABASE_URL; biến thiếu thực tế là **ASSET_QR_BACKFILL_DATABASE_URL**, không phải DIRECT_URL dùng để kiểm tra migration. Xem backfillDatabaseUrlPresent=false và review-validation.json. Đã đổi tên trường metadata dry-run cho rõ dedicatedConfigurationOnly/backfillUrlProvided; preflight-initial.json giữ nguyên bản trước hiệu chỉnh tên trường, kết quả kiểm tra và output CLI không đổi.

## Sau kiểm tra

QR table trước/sau đều **0 dòng**, toàn bộ 11 tài sản vẫn thiếu QR. Không có bản ghi/UUID cũ để thay đổi; không gọi nextval hoặc helper tạo QR. Kiểm kê bảng rỗng không phát hiện trùng asset_id/UUID, nhưng điều này không chứng minh backfill đã hoàn thành.

| Yêu cầu sau apply | Trạng thái thực tế |
| --- | --- |
| 11/11 có QR | CHƯA ĐẠT — hiện 0/11 |
| Uniqueness sau apply | CHƯA THỰC HIỆN — apply không chạy |
| Apply rerun/idempotency | NOT_RUN — apply không chạy |
| API metadata/PNG/SVG/resolve của 93 | NOT_RUN — chưa tạo QR để kiểm thử luồng thành công |

Không gán NOT_RUN thành PASS hoặc SKIP. Không đăng nhập lấy token trong lượt này, không ghi data hồ sơ/trạng thái/lịch sử; các truy vấn DB kiểm kê bị ràng buộc READ ONLY. Các file được bảo vệ (.env, schema, catalog manifest, script backfill, spec/approval profile, private Postman environment) không đổi. Không commit/push/PR.

## Điều kiện để tiếp tục

1. Review và triển khai cấu hình bảo mật post-#9 phù hợp, giải quyết các principal/grants/policies ngoài đặc tả; kiểm chứng role backfill riêng. Đây là remediation riêng, không tự thực hiện trong lượt backfill được cho phép có điều kiện.
2. Cấu hình ASSET_QR_BACKFILL_DATABASE_URL bằng identity chuyên dụng và DB_MIGRATION_ALLOWED_* khớp đúng target/user đó; không dùng credentials migration/runtime để làm gate hết báo lỗi.
3. Chốt origin HTTPS ổn định, có dịch vụ thực sự hoạt động, cho ASSET_QR_BASE_URL. Không tự sửa sang HTTP, đổi domain hoặc gắn URL query token.
4. Xử lý/đưa ra quyết định được duyệt đối với SEC-03 và các readiness blockers còn hiệu lực. Sau đó chạy lại **dry-run qua script**; chỉ khi tất cả gate PASS và vẫn đúng 11 candidates mới apply, kiểm tra completeness/uniqueness/UUID preservation/idempotency và API của 93.

Không cần xác nhận lại quyền backfill đã được người dùng cấp; cần giải quyết các gate còn thiếu. Xem [runbook](../../../api/ASSET-QR-DEPLOYMENT.md).
