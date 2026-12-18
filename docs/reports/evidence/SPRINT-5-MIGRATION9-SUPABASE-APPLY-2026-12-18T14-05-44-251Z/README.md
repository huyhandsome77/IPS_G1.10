# Migration #9 trên Supabase — APPLIED_VERIFIED

**Đã áp dụng thành công** từ 14:05:44 đến 14:06:38 UTC ngày 18/12/2026, tương ứng 21:05–21:06 Asia/Bangkok. Người dùng thu hẹp yêu cầu sang chỉ migrate table/schema và xác nhận không yêu cầu backup. [Quyết định phạm vi](../../../security/qr-migration9-schema-only-decision.json) ghi rõ đây không phải rollout runtime profile hoặc phê duyệt production readiness.

## Kết quả thực tế

- Áp dụng nguyên bản `20261216000000_add_asset_qr_codes` qua `prisma/migrate-qr.mjs`; không sửa migration #1–#9, không resolve/reset/history rewrite.
- Lịch sử có đúng **9 migration hoàn tất**, không rollback; checksum khớp source. Bảng mới `public.asset_qr_codes` có identity PK, unique asset_id/token, UUID v4 CHECK, FK RESTRICT, immutable trigger và helper SECURITY INVOKER đúng manifest.
- QR table **0 dòng**; RLS bật, FORCE RLS tắt. PUBLIC/anon/authenticated không có quyền trên bảng/sequence/hàm QR.
- **17 bảng cũ giữ nguyên dữ liệu, sequence, owner, RLS, policies, ACL/memberships và default privileges được kiểm kê.** Các fingerprint dữ liệu được tính SHA-256 trong PostgreSQL; không xuất nội dung users/passwords hoặc dữ liệu nghiệp vụ vào evidence.
- **11 tài sản trước/sau**, cùng SHA-256 bảng assets. Tài sản **93 còn tồn tại, chưa có QR** vì không backfill hoặc sinh QR khi đọc.
- Không áp dụng dedicated runtime profile, thay credentials/.env, cấp business permission, sửa Frontend hoặc commit/push/PR/merge trong lượt này.

[result.json](result.json) chứa kết quả đầy đủ; [before.json](before.json) và [after.json](after.json) lưu hashes và metadata kiểm kê, không có credential/token. Migration mới chỉ ghi schema mới và bản ghi lịch sử #9; không ghi dữ liệu vào 17 bảng nghiệp vụ/RBAC cũ.

## Cách xử lý CATALOG_DRIFT trong phạm vi đã chốt

`ASSET_QR_MIGRATION_SCOPE=schema-only` là chế độ riêng, không chạy đồng thời với `ASSET_QR_SECURITY_PROFILE`. Nó kiểm tra đúng chuỗi/checksum chín migration, toàn bộ cấu trúc canonical #8/#9 và RLS bật trên đúng 17/18 bảng theo đặc tả đã chọn. Không dùng live fingerprint làm baseline và không bỏ kiểm tra drift.

Trước apply, chụp hashes dữ liệu/sequence và security state của 17 bảng cũ trong READ ONLY/REPEATABLE READ; sau apply đối chiếu đầy đủ, kiểm tra schema #9, QR rỗng và client-deny. Nếu dữ liệu hoặc quyền cũ thay đổi trong cửa sổ kiểm chứng, CLI báo dừng/kiểm tra, không tự rollback dữ liệu hoặc retry. Trạng thái security cũ được bảo toàn, không bị gán là đã đáp ứng full runtime profile v1.

## Kiểm thử trước apply

| Bộ | PASS | FAIL | SKIP | Evidence |
| --- | ---: | ---: | ---: | --- |
| Schema-only mới | 10 | 0 | 0 | [summary](../SPRINT-5-APPROVED-PROFILE-2026-12-18T14-04-05-740Z/summary.json) |
| QR hiện có | 94 | 0 | 0 | [summary](../SPRINT-5-APPROVED-PROFILE-2026-12-18T14-04-53-207Z/summary.json) |
| Full approved profile | 22 | 0 | 0 | [summary](../SPRINT-5-APPROVED-PROFILE-2026-12-18T14-05-32-873Z/summary.json) |
| Profile hồi quy | 10 | 0 | 0 | [summary](../SPRINT-5-APPROVED-PROFILE-2026-12-18T14-04-53-207Z/summary.json) |

Lint source/test schema-only PASS với --max-warnings=0. Không đổi số lượng 94 QR tests nghiệp vụ. Không build lại Backend vì không thay application source. Các database tạm đã xóa, fixture local gốc khôi phục và local PostgreSQL do harness khởi động đã dừng.

## Những việc chưa thực hiện

Không backfill, không kích hoạt profile v1 hoặc tự thu hồi managed-service privileges. New QR table kế thừa quyền service_role từ defaults hiện có của creator postgres; đã ghi rõ trong result.json, không coi là cấu hình hardened. SEC-03/DEP-01 của rollout đầy đủ vẫn BLOCKED; DB-03 chưa được kiểm chứng, backup được người dùng miễn cho **riêng thao tác DDL #9 này**, không phải đánh dấu recovery PASS. BA/FE/domain/printer approvals giữ nguyên.

Tài sản cũ cần yêu cầu backfill riêng để có QR; GET/in lại không tạo QR. Full runtime cutover ở môi trường này phải bắt đầu từ **post-#9**, không chạy maintenance-8.sql. Xem [runbook hiện tại](../../../api/ASSET-QR-DEPLOYMENT.md).
