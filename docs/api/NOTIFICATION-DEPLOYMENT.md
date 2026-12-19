# Notification — migration và deployment runbook để review

Ngày 19/12/2026. **Local Backend handover không phải shared deployment approval. SEC-03 / DEP-01 / DB-03 vẫn BLOCKED.** Runbook này không cho phép chạy migration/profile trên Supabase, cấp quyền, tạo identity, backfill hoặc thay `.env`. Không có lệnh shared apply được phê duyệt trong phạm vi bàn giao.

Tài liệu liên quan: [schema/database](NOTIFICATION-DATABASE.md), [API](NOTIFICATION-API.md), [event/quyền](NOTIFICATION-EVENT-AUTHORIZATION-MATRIX.md), [coverage](NOTIFICATION-TEST-COVERAGE.md), [final review](../reports/SPRINT-5-NOTIFICATION-FINAL-REVIEW.md).

## Artifact và thứ tự phụ thuộc

| Artifact | Vai trò / giới hạn |
| --- | --- |
| `prisma/migrations/20261219080000_add_notifications/migration.sql` | Migration #10 additive: một bảng/sequence, constraints/indexes, ENABLE RLS và client revokes; không seed/backfill/runtime grants |
| `prisma/schema.prisma` | Model Notification và User relations; Prisma Client phải được generate từ schema có #10 trước build |
| `prisma/notification-deployment-safety.mjs` + `notification-catalog-manifest-v1.json` | Exact history/names/checksums/catalog stages #8/#9/#10, drift fail closed |
| `docs/security/notification-runtime-profile-v1.json` | `ips-notification-runtime/1.0.0`, inherits QR runtime v1; **APPROVED_LOCAL_IMPLEMENTATION_ONLY**, sharedDeploymentApproved=false |
| `scripts/prepare-notification-runtime-profile.mjs` | Chỉ render SQL local từ target JSON không secret, không kết nối và không ghi đè output |
| `docs/security/sql/notification-runtime-profile-v1.local.sql` | Mẫu local target cụ thể; không portable shared script |
| `scripts/verify-notification-local.mjs --profile` | READ ONLY/REPEATABLE READ verifier, loopback/exact data_directory/port/db/admin; không migrate/apply và không chứng minh runtime bằng owner |
| Core và business hooks | Allocation/Movement cùng transaction cần bảng và runtime privileges tồn tại trước nhận traffic |

Profile JSON giữ `businessEmissionImplemented:false` là **metadata snapshot STEP 02**. Source search không có reader dùng field này như feature flag; chín events đã triển khai và có evidence ở STEP 06/07/07.2. Giữ nguyên profile theo scope control; không dùng field lịch sử để tắt/bật event hoặc suy ra profile đã approved shared.

Không đưa Backend có hooks mới vào nhận business writes trên DB chỉ tới #9: thiếu bảng/quyền Notification có thể rollback nghiệp vụ và trả 500. Không đánh đồng việc API inbox chưa được FE gọi với việc Notification không phụ thuộc database.

## Kiểm chứng local có sẵn

Evidence đã thực chạy: fresh **#1–#10**, upgrade **#9→#10**, historical #8/#9, exact catalog/constraints/indexes/owners/RLS/policies/table-column-sequence-function-default ACL, role membership/privilege deny tests và rollback/idempotency. Dùng native runtime `ips_app_runtime_v1` non-owner/NOSUPERUSER/NOBYPASSRLS; owner seed tách business credential. [Schema/profile evidence STEP 07.2 — lưu local/OneDrive](NOTIFICATION-EVIDENCE-INDEX.md) có `targetApproved:false`: PASS fingerprint không phải target deployment approval.

Nếu cần reproduce sau này, dùng **cluster local riêng đã được xác minh** và các guards hiện có tại [database guide](NOTIFICATION-DATABASE.md). Các biến terminal không sửa `.env`; không trỏ test runner vào shared/tunnel hoặc Backend dev đang dùng Supabase. Ví dụ URL loopback không password trong database guide chỉ dành test fixture local được kiểm soát, không là cấu hình authentication production.

`verify-notification-local.mjs --profile` chỉ chạy sau khi một local review database đúng prefix đã được tạo/migrate/provision qua quy trình được phép. Không bỏ target guard để chạy verifier trên Supabase. Thiếu cấu hình làm DB suites SKIP thì phải báo SKIP/NOT RUN, không PASS.

## Checklist cho shared deployment trong task riêng — CHƯA ĐƯỢC THỰC HIỆN

1. **Approval/target**: xác định project/host/port/database/schema/migration identity và maintenance owner; inventory baseline thật bằng read-only access được duyệt, kiểm tra exact chain/checksums/catalog. Không dùng lịch sử #9 Supabase ngày 18/12 để khẳng định target hiện tại chưa đổi.
2. **Đóng hoặc xử lý blockers có thẩm quyền**: SEC-03 cần dependency/runtime artifact/tooling remediation có evidence; DEP-01 cần dedicated non-owner cutover và managed ACL/defaults review; DB-03 cần recovery/fingerprint/RPO/RTO được kiểm chứng và duyệt. Handover Notification không tự đóng hoặc chấp nhận rủi ro thay người dùng.
3. **Review SQL/profile riêng**: target-specific migration plan từ exact #9→#10; ownership, table/sequence/function ACL, inherited/default/service_role privileges và RLS phải được đối chiếu. Notification runtime chỉ SELECT/INSERT, UPDATE(read_at), sequence USAGE. Không UPDATE content/recipient/reference/id/created_at, DELETE/TRUNCATE/DDL/GRANT OPTION; không mở cho PUBLIC/anon/authenticated, provisioner hoặc QR backfill. Không tự revoke managed grants hoặc áp local SQL lên shared.
4. **Boundary/readiness**: server-only runtime không owner/BYPASSRLS/owner membership; credential không ở client. Backend chịu recipient isolation. Application ADMIN không là PostgreSQL mutation identity. Permission Admin gap thuộc DEP-01/task riêng, không cấp thêm quyền vào general runtime để rollout Notification cho nhanh.
5. **Rehearsal**: chạy migration và proposed shared profile trên target phục hồi/disposable tương đương đã duyệt; verify exact catalog/data/QR UUID/ACL/sequence/Auth mapping, đồng thời chạy Notification native-runtime/business/API regression. Local Windows PG PASS không thay rehearsal managed service.
6. **Rollout order sau approval**: pause/drain business writers và khóa rollout chồng; lưu preflight/recovery artifacts an toàn; apply đúng migration #10 qua runner/identity được review; kiểm tra cấu trúc, áp đúng reviewed Notification privilege delta, full profile preflight; generate/build/deploy Backend có schema/hook #10, smoke bằng runtime thật; chỉ mở lại business traffic khi gates đạt. Không có feature flag Notification để dựa vào cho rollout một phần.
7. **Smoke plan cần approval riêng**: bốn inbox APIs/self-isolation, một workflow mỗi ALLOCATION/TRANSFER/RECOVERY nếu được phép tạo dữ liệu test, pending/result đúng recipient, no-body/error handling, technical rollback trên rehearsal. Shared business mutation cần approval/test data riêng, không dùng plan Permission Admin đã hủy.
8. **Postflight**: verify history/catalog/profile/runtime, dữ liệu cũ/QR UUID, grants không đổi ngoài reviewed delta, không trùng recipient/event_key, sanitized skip/error logging; xác nhận secrets không bị lưu trong SQL/evidence/PR. Ký nghiệm thu vận hành riêng trước tuyên bố production ready.

## Stop conditions

- Unknown migration/checksum/catalog/RLS/ACL/default/membership drift hoặc identity/target không khớp → **dừng trước apply**, không cập nhật fingerprint/checksum để hợp thức hóa.
- Thiếu reviewed profile/shared runner/recovery approval hoặc còn deployment blocker chưa xử lý theo thẩm quyền → **không triển khai**.
- Business transaction technical failures sau rollout → pause writers, điều tra bằng safe error metadata; không đổi lỗi thành recipient skip, tắt auth hoặc direct SQL insert để bù Notification.
- Không chạy QR migration/backfill runner từ checkout #10: source #10 chưa được runner legacy hỗ trợ, phải fail `QR_STAGE_UNSUPPORTED`. Không rerun #9/backfill hoặc nới exact-chain guard; Notification không cần sinh lại QR hoặc đổi UUID.

## Rollback/recovery proposal

Trước commit migration, transaction lỗi phải rollback; không `migrate resolve`, sửa history hoặc xóa checksum để ép tiếp tục. Sau #10 hoặc sau Notification đã ghi, không DROP bảng/sequence, không down-migrate/xóa lịch sử; giữ additive schema và evidence.

Nếu cần rollback application, dùng artifact đã được review, tương thích catalog #10, trong maintenance window được duyệt. Artifact cũ không có hooks có thể tiếp tục nghiệp vụ mà không phát Notification: đó là khoảng trống nghiệp vụ cần quyết định riêng, không phải silent rollback an toàn. Legacy #9 runner không tự chấp nhận DB #10. Ưu tiên forward fix/rehearsal hoặc restore theo recovery plan đã duyệt; kiểm tra lại data/catalog/ownership/ACL/sequence/Auth/QR fingerprints và RPO/RTO. Không có restore/mutation được phép trong STEP 08.

## Vận hành và giới hạn V1

Chỉ theo dõi sanitized error code/skip reason/module/event và thời gian xử lý; không log credentials, content nhạy cảm hoặc provider identity payload. Notification ghi đồng bộ trong transaction nên availability/latency DB và authorization ảnh hưởng business writes khi có lỗi kỹ thuật. Không queue/outbox/retry worker, không provider-ban network lookup lúc emission, không historical notification backfill/retention/cron. One-cycle Event Key V1, OFFSET deep pages và read-all khối lượng lớn cần review nếu workload tăng.

Kế hoạch **STEP 07.2.1 live Permission Admin grant/revoke CANCELLED** theo N-15, không phải prerequisite Notification handover. Dedicated Client DEFERRED TO DEP-01. Không có lệnh mutation hoặc shared write được thực thi khi soạn runbook này.
