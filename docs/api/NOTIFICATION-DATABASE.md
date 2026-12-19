# Notification V1 — schema, migration và kiểm chứng database local

Tài liệu hiện hành sau STEP 01–07.2 và bàn giao STEP 08: PostgreSQL/Prisma, migration #10, SQL/profile và kiểm chứng local. Notification Core, bốn API và chín event hooks đã triển khai/kiểm chứng local; Frontend tích hợp riêng. Xem [Decision Log](../reports/SPRINT-5-NOTIFICATION-DECISION-LOG.md), [runbook triển khai](NOTIFICATION-DEPLOYMENT.md), [final review](../reports/SPRINT-5-NOTIFICATION-FINAL-REVIEW.md). SEC-03/DEP-01/DB-03 vẫn BLOCKED; SQL/profile này không được phê duyệt cho Supabase/shared.

## Schema và ranh giới quyền

`public.notifications`: 11 cột `id`, `recipient_id`, `actor_id`, `event_type`, `event_key`, `title`, `message`, `reference_type`, `reference_id`, `read_at`, `created_at`. ID/FK/reference dùng BIGINT; API serialize ID thành chuỗi số. Hai User FK DELETE RESTRICT/UPDATE CASCADE. Reference là logical header ID, không có polymorphic FK hoặc event ledger. [SQL gốc migration #10](../../prisma/migrations/20261219080000_add_notifications/migration.sql) giữ nguyên.

- UNIQUE `(recipient_id,event_key)`; Core sinh key V1 từ persisted `{referenceType}:{headerId}:{eventType}:V1`. `INSERT ON CONFLICT(recipient_id,event_key) DO NOTHING` giữ nguyên row cũ, kể cả read_at/created_at; lỗi FK/CHECK/ACL khác vẫn throw. Migration không sinh key hoặc thông báo lịch sử.
- Index `(recipient_id,created_at DESC,id DESC)` và partial `(recipient_id) WHERE read_at IS NULL`; CHECK positive IDs, event/reference khớp, read_at không trước created_at.
- Chín ALLOCATION/TRANSFER/RECOVERY events đã BUSINESS_APPROVED theo xác nhận người dùng và đã tích hợp. [Event/authorization matrix](NOTIFICATION-EVENT-AUTHORIZATION-MATRIX.md) ghi đúng trigger và post-state; Movement NOT_RECEIVED giữ PENDING, khác ALLOCATION CANCELLED.
- Migration bật RLS, revoke PUBLIC/anon/authenticated và không cấp runtime quyền. Default/service_role ACL được kiểm kê bởi verifier, không tự sửa managed grants.
- Profile local mở rộng runtime QR #9: SELECT/INSERT, UPDATE chỉ read_at, USAGE identity sequence. Không cấp provisioner/backfill hoặc quyền UPDATE cột khác/DELETE/TRUNCATE/DDL/GRANT OPTION.
- Policy server-only true không tự cách ly end-user. Backend dùng current authenticated recipient trên list/count/read/read-all; IDOR, first-read, eligibility và atomicity được kiểm chứng bằng Core/API/integration tests với native runtime non-owner. Kết quả đó không chứng minh shared runtime đang dùng profile này.

## Stage và safety tooling

| Stage | Exact chain/catalog | Runtime profile |
| --- | --- | --- |
| #8 | Migration #1–#8, historical QR manifest giữ nguyên | Historical profile 17 bảng/48 policies |
| #9 | Migration #1–#9, historical QR manifest giữ nguyên | Historical profile 18 bảng/52 policies |
| #10 | Thêm `20261219080000_add_notifications`, manifest Notification v1 riêng | Profile local 19 bảng/55 policies, chỉ mở thêm Notification privileges |

`prisma/notification-deployment-safety.mjs` ghim checksums mười migration và fingerprint/profile mới trong `notification-catalog-manifest-v1.json`. Baseline #10 được tạo từ exact SQL trên DB local mới, không lấy catalog live/Supabase để chấp nhận drift. Unknown migration, relation/sequence/function, catalog hoặc runtime/security drift fail closed. Historical manifests/approvals không bị sửa.

Legacy QR migration/backfill runner chỉ hỗ trợ source chain #9: trên checkout Notification có #10, nó dừng `QR_STAGE_UNSUPPORTED` **trước khi kết nối DB/ghi dữ liệu**. Không chạy lại #9/backfill và không dùng selector QR để triển khai Notification. Tests lịch sử dùng snapshot #8/#9 riêng, không nới production guard hoặc vô tình áp dụng #10 trong test tên “#9”.

`scripts/verify-notification-local.mjs` chỉ kiểm tra **READ ONLY, REPEATABLE READ**, không có `--apply`. Nó kiểm tra loopback server, port/database/admin identity và actual data_directory với cấu hình tường minh. Default là structural-only; `--profile` kiểm tra thêm exact ownership/role/membership/policies/table/column/sequence/function/default ACL. Structural-only PASS không chứng minh runtime security.

## Chạy kiểm thử cô lập

Dùng cluster PostgreSQL 17 riêng, listen `127.0.0.1`, admin `notification_local_admin`; không chọn server Backend hoặc tunnel đến Supabase. Cấu hình dưới là biến của terminal, **không sửa .env**. Thay PGDATA/bin/port bằng đích local đã xác minh. Fixture sẽ đối chiếu actual data directory trước khi tạo DB có prefix `ips_notification_`; thiếu cấu hình thì DB suite SKIP, không tính PASS.

```powershell
$env:NOTIFICATION_ALLOW_DB_WRITES = 'isolated-local-test'
$env:NOTIFICATION_TEST_CLUSTER_URL = 'postgresql://notification_local_admin@127.0.0.1:54325/postgres'
$env:NOTIFICATION_TEST_DATA_DIR = 'C:\isolated-notification\data'
$env:NOTIFICATION_TEST_PG_BIN = 'C:\postgresql17\bin'
node --test --test-concurrency=1 tests/notifications/schema.test.mjs tests/notifications/postgres.test.mjs
```

Fixture dùng snapshot exact SQL ở thư mục tạm không chứa `.env` để chạy Prisma migrate deploy. Nó thử fresh #1–#10, stage #8/#9 và upgrade #9→#10; kiểm tra dữ liệu/sequence/quyền cũ trước–sau; dùng connection runtime non-owner thật. Chỉ các database do fixture vừa tạo được drop theo prefix được kiểm tra; không xóa bảng/schema trên database ứng dụng.

Schema validate/generate là thao tác local, không chạy migration:

```text
node node_modules/prisma/build/index.js validate --schema prisma/schema.prisma
node node_modules/prisma/build/index.js generate --schema prisma/schema.prisma
```

## SQL để review và preflight local

Đặc tả: [notification-runtime-profile-v1.json](../security/notification-runtime-profile-v1.json). [SQL local mẫu](../security/sql/notification-runtime-profile-v1.local.sql) được render cho `ips_notification_review`/port 54325/admin local; đọc được trực tiếp nhưng chỉ chạy khi exact target/history/profile preconditions khớp. Không dùng mẫu này trên shared. Nó chỉ chuyển owner/cấp quyền/ba policies cho Notification, không kích hoạt LOGIN, sửa role membership, default ACL hoặc quyền cũ.

Để render cho đích kiểm thử khác, tạo file JSON **không có credentials** chứa `database` (prefix ips_notification_), `port`, `adminRole`; chạy:

```text
node scripts/prepare-notification-runtime-profile.mjs local-target.json new-review.sql
```

Renderer không kết nối DB và không ghi đè output có sẵn. SQL guard kiểm tra loopback/port/database/session user, mười history/checksum entries, role non-owner/NOBYPASSRLS, owner/RLS/ACL/policies hợp lệ; gặp managed/default-derived grant lạ phải dừng review thay vì revoke để làm xanh. Các guards này bổ sung, không thay full readonly profile verification trước/sau. Profile local chỉ áp dụng sau khi baseline runtime #9 đã được kiểm chứng.

Khi đã có database review riêng được migrate/provision ở local:

```powershell
$env:NOTIFICATION_REVIEW_DATABASE_URL = 'postgresql://notification_local_admin@127.0.0.1:54325/ips_notification_review'
$env:NOTIFICATION_REVIEW_DATA_DIR = 'C:\isolated-notification\data'
node scripts/verify-notification-local.mjs --profile
```

Hiện không có Notification shared deployment runner được phê duyệt; `verify-notification-local.mjs` vẫn chỉ là local read-only verifier. Xem [runbook](NOTIFICATION-DEPLOYMENT.md) cho thứ tự migration/profile/Backend, stop conditions và recovery proposal. Không down-migrate/xóa Notification để rollback trên shared; rollout/recovery/migration identity/maintenance cần kế hoạch và approval riêng. Ba security blockers không được đóng bằng kết quả local này.
