# Sprint 4 — Supabase Deployment Readiness

Kiểm tra ngày **12/12/2026, 15:23 ICT (Asia/Bangkok)**, source `adf167d` trên `feat/asset-movement-api`. Chỉ dùng SELECT/catalog/COUNT trong transaction **READ ONLY, REPEATABLE READ**; không migrate, sửa dữ liệu, cấp quyền hay sửa `.env`. Không lưu credentials trong báo cáo. Đây là trạng thái Supabase thực tế, tách biệt với kết quả PostgreSQL cô lập trong [final code review](SPRINT-4-ASSET-MOVEMENT-FINAL-REVIEW.md).

## 1. Kết luận

Supabase hiện ở **Migration #7**, không phải #5/#6/#8. **Chỉ thiếu Migration #8** `20261212000000_extend_movement_audit_and_location_scope`. #6 và #7 đã triển khai, không chạy lại hoặc sửa checksum.

**Preflight SQL #8: PASS. Chưa phê duyệt APPLY. Chưa sẵn sàng bàn giao chạy FE trên database chung.** Cần xác nhận backup/restore, chốt cách chạy deployment có đầy đủ safety và tách runtime khỏi role owner/bypass RLS. Không suy ra BA_APPROVED/FE_APPROVED từ kết quả này.

## 2. Target và kết nối

| Hạng mục | DATABASE_URL | DIRECT_URL |
| --- | --- | --- |
| Host | aws-0-ap-south-1.pooler.supabase.com | aws-0-ap-south-1.pooler.supabase.com |
| Port / mode | 6543, transaction pooler | 5432, session pooler |
| Database | postgres | postgres |
| Project fingerprint (không phải credential) | a6b131f56f74 | a6b131f56f74 |
| Kết nối READ ONLY | PASS | PASS |
| PostgreSQL | 17.11 | 17.11 |
| current_user / session_user | postgres / postgres | postgres / postgres |
| transaction_read_only | on | on |

Hai URL có cùng project fingerprint, database, migration history/checksum và catalog quan sát được. DIRECT_URL là **session pooler**, không phải hostname direct `db.<project>.supabase.co`; dùng được cho migration theo hướng dẫn Supabase. Không dùng port 6543 để migrate. [Supabase Prisma connection guide](https://supabase.com/docs/guides/database/prisma).

## 3. Migration history

`public._prisma_migrations`: **7 applied, 0 failed/incomplete, 0 rolled back, 1 pending**. Cả hai kết nối cho cùng kết quả. Tất cả 7 SHA-256 khớp byte của migration local; checksum chi tiết lưu tại [final review, mục 4](SPRINT-4-ASSET-MOVEMENT-FINAL-REVIEW.md#4-database-verification-và-checksum).

| # | Migration | Trạng thái |
| --- | --- | --- |
| 1 | 20261119050000_init_assets | APPLIED, checksum MATCH |
| 2 | 20261119060000_add_asset_profile_fr01 | APPLIED, checksum MATCH |
| 3 | 20261120000000_refine_asset_profile_constraints | APPLIED, checksum MATCH |
| 4 | 20261120010000_link_users_supabase_auth | APPLIED, checksum MATCH |
| 5 | 20261202000000_add_asset_allocation_handover | APPLIED, checksum MATCH |
| 6 | 20261204000000_add_rbac | APPLIED, checksum MATCH; không còn pending |
| 7 | 20261208000000_add_asset_movement_sprint4 | APPLIED, checksum MATCH; không còn pending |
| 8 | 20261212000000_extend_movement_audit_and_location_scope | PENDING — bước triển khai duy nhất |

## 4. Dữ liệu, constraints và schema drift

| Kiểm tra READ ONLY | Kết quả |
| --- | --- |
| So sánh 168 field scalar/enum của Prisma schema `origin/main` tại #7 với type/nullability/column catalog | Không có field thiếu, thừa hoặc type/nullability khác; không gồm ledger Prisma |
| Constraints catalog | 94 constraints, tất cả validated |
| Foreign key orphan scan | 38 FK, mọi orphan_count = 0; gồm users → auth.users và composite RBAC bindings |
| Indexes | 73 indexes, không có index invalid/not ready; có pending-source indexes và NULLS NOT DISTINCT grant unique index |
| Movement overlap triggers | Đủ 2 trigger, enabled; 2 function bodies khớp SQL Migration #7 sau chuẩn hóa whitespace/comments |
| FK auth.users | Tồn tại và validated, ON UPDATE CASCADE / ON DELETE RESTRICT |
| Location | 3 bản ghi; invalid location_type = 0; self-parent = 0; cycle_affected = 0; không vượt bound 10.000 |
| Scope grants trước #8 | 36 bản ghi; invalid type/shape/positive ID = 0; ALL:35, SELF:1; không tự sửa hoặc cấp grant |
| Global PENDING overlap | 0 tài sản có nhiều item trong PENDING |
| Historical compatibility | Invalid transaction type/history event/item condition = 0; không có TRANSFER/RECOVERY PENDING/COMPLETED cần backfill receiver |
| Va chạm cột #8 | Không thấy các cột mới #8 tồn tại sớm; preflight object-conflict check PASS |

**Khác biệt bảo mật ngoài migration SQL được ghi nhận:** RLS đang bật trên **18/18 bảng public**, gồm 5 bảng RBAC và 13 bảng còn lại (kể cả ledger `_prisma_migrations`). Chuỗi migration khai báo RLS trên 5 bảng RBAC; trạng thái RLS bổ sung trên 13 bảng là cấu hình ngoài chuỗi SQL này. **0 policy trong public**. Đây không phải trạng thái policy runtime đã kiểm chứng ở môi trường cô lập.

Không tuyên bố “zero schema drift toàn bộ Supabase”: việc so sánh bao phủ column type/nullability, catalog constraints/indexes, SQL-only triggers/functions, FK và RLS nêu trên; không phải dump/replay đầy đủ mọi schema, default, extension hay ACL của Supabase. Cột #8 còn thiếu là delta pending dự kiến, không bị coi là drift cần sửa tay. `migrate status`/`migrate deploy` không thay thế kiểm tra drift. [Prisma deploy](https://docs.prisma.io/docs/cli/migrate/deploy).

## 5. Runtime role, RLS và privileges

Role của DATABASE_URL là `postgres`: **NOSUPERUSER nhưng BYPASSRLS, INHERIT, CREATEROLE, CREATEDB**, sở hữu các bảng public và có SELECT/INSERT/UPDATE/DELETE/TRUNCATE. Role này phù hợp để đánh giá quyền migration, **không chứng minh được runtime least privilege/non-owner**. Không tìm thấy `ips_runtime`, `ips_no_policy` hoặc `prisma` trong tập role được kiểm tra. RBAC ACL quan sát có `postgres` và `service_role`; không có runtime non-owner/policy tương đương cấu hình test.

RLS bật nhưng owner/BYPASSRLS không bị bảo vệ như non-owner. Một role thường không có policy phù hợp sẽ bị deny, bao gồm các bảng nghiệp vụ hiện cũng bật RLS. Không được chỉ đổi connection role rồi giả định ứng dụng hoạt động. Kế hoạch riêng phải xác định quyền bảng/sequence/schema, SELECT + quyền khóa cần thiết và policy cho cả bảng nghiệp vụ; với RBAC chỉ cho đọc/khóa, chặn INSERT/UPDATE/DELETE thật. Chưa tạo role/policy/grant trong công việc này.

Migration role hiện có public USAGE/CREATE, owner rights trên các bảng bị ALTER và quyền ledger; auth USAGE có, auth CREATE không có (Migration #8 không cần tạo đối tượng auth). Runtime/ACL remediation cần được duyệt riêng và không được giải quyết bằng cấp ALL hoặc thêm policy ghi rộng.

## 6. Runner và blockers

| Điều kiện | Trạng thái / xử lý cần thiết |
| --- | --- |
| `resolveDeploymentTarget(process.env)` | PASS: tuple cấu hình hiện có khớp DIRECT_URL, mode hợp lệ. Đây không phải phê duyệt APPLY mới. |
| `loadSprint4MigrationPlan` | PASS: đúng chain 8 migration |
| `readOnlySprint4ExtensionPreflight` | **PASS**, chính xác `{pending:[#8], applied:7, total:8}` |
| `npm run db:migrate` / prisma/migrate.mjs | **Không dùng**: loader cũ chỉ chấp nhận chain 5/6; local chain 8 bị LOCAL_CHAIN_MISMATCH |
| prisma/migrate-security.mjs | **Không dùng**: runner #6, cùng loader cũ; #6 đã applied |
| `npm run db:check` | **Không chạy để kiểm tra read-only**: script có create/delete asset kiểm tra kết nối |
| CLI deploy #8 | Chưa có runner CLI chuyên dụng trong repository. Phải giữ target validation + exact pending + preflight + assertPlanUnchanged trước apply; không bỏ safety bằng SQL Editor/db push. |
| Backup/recovery | **CHƯA XÁC MINH**: không có bằng chứng backup/PITR/restore drill từ quyền SQL đang dùng; cần owner xác nhận snapshot, retention, restore target, RPO/RTO trước apply |
| Runtime non-owner/RLS | **BLOCKED cho bàn giao runtime**: cần thiết kế/cấu hình được duyệt và kiểm chứng riêng như mục 5 |
| BA/FE sign-off | USER_APPROVED giữ nguyên; chờ xác nhận độc lập |

## 7. Hướng dẫn migrate Supabase cho dự án này

**Thứ tự thực tế: baseline #1..#7 đã applied → #8 duy nhất → xác minh → cấu hình runtime được duyệt → smoke test → FE.** Không tái triển khai #6/#7, không tạo #9 và không tự merge PR #15.

1. Trước APPLY: xác nhận target development của dự án, backup và cách restore, thời điểm chạy/giảm ghi đồng thời, BA/FE và phê duyệt deployment. Không thay `.env` trong bước readiness này. Không đưa password/token vào terminal log hoặc tài liệu.
2. Có thể chạy lại **chỉ preflight READ ONLY** sau đây từ repo, với Node >=20 và dependencies đã cài:

```powershell
@'
import {
  resolveDeploymentTarget, loadSprint4MigrationPlan,
  readOnlySprint4ExtensionPreflight, assertSprint4PlanUnchanged
} from './prisma/deployment-safety.mjs';
const target = resolveDeploymentTarget(process.env);
const plan = loadSprint4MigrationPlan(process.cwd());
const result = await readOnlySprint4ExtensionPreflight(target, plan);
assertSprint4PlanUnchanged(plan);
console.log(result); // Không in target/connectionString.
'@ | node --env-file=.env --input-type=module
```

3. Chốt runner APPLY trước khi vận hành. Runner phải gọi lại các bước trên ngay trong cùng lần thực thi; chỉ chấp nhận một pending migration đúng tên #8, kiểm tra `assertSprint4PlanUnchanged(plan)`, rồi mới gọi Prisma 6.19.3 `migrate deploy --schema prisma/schema.prisma`. Truyền cả DATABASE_URL và DIRECT_URL của tiến trình con bằng **target.connectionString đã xác minh**, không truyền connection string qua tham số CLI và không dùng transaction pooler 6543. Đây là đặc tả runner cần duyệt; báo cáo này chưa thêm hoặc thực thi runner APPLY.
4. Migration #8 tự BEGIN/COMMIT, lock_timeout 10s, statement_timeout 60s. Nếu timeout hoặc thất bại: dừng, đọc trạng thái ledger/catalog; không reset, không sửa checksum, không `resolve --applied` giả và không xóa dữ liệu để chạy qua guard. Nếu COMMIT thành công nhưng CLI lỗi sau đó, phải đối chiếu catalog và ledger trước mọi thao tác recovery.
5. Sau migration: query READ ONLY xác nhận đủ 8 applied/checksum, không failed row; kiểm tra đầy đủ cột inspected_*, reconciled_*, cancelled_*, locations.department_id, permission_scope_grants.location_id, CHECK/FK/index #8 và 2 overlap triggers #7 vẫn enabled. Kiểm tra phiếu lịch sử, receipt và audit cũ không bị backfill/sửa. Chạy preflight lại phải `{pending:[], applied:8, total:8}`; deploy lại qua runner được duyệt phải no-op.
6. Generate client và build source #8, sau đó kiểm tra role non-owner/policies theo cấu hình đã duyệt. Các test ghi/concurrency dùng database cô lập; không chạy HTTP integration test ghi lên Supabase chung theo ủy quyền read-only hiện tại. Smoke ghi trên môi trường chung cần phê duyệt riêng về tài khoản/tài sản test và cleanup.

Backup/restore phải dùng quy trình phù hợp project, kiểm tra khả năng phục hồi trên target riêng thay vì thử restore đè database chung. [Supabase backup/restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).

## 8. Điều kiện bàn giao và quản lý tài liệu

Tài liệu tích hợp chính: [SPRINT-4-FRONTEND-HANDOVER.md](../api/SPRINT-4-FRONTEND-HANDOVER.md). FE có thể đọc contract và phát triển giao diện/mock theo đúng schema; chưa xác nhận tích hợp end-to-end trên Supabase #7 bằng backend yêu cầu cột #8. Chỉ xác nhận runtime-ready sau khi schema #8, runtime privilege/policy, approved grants và smoke test đã đạt.

Tài liệu cũ v0.2/v0.3/v1.0 và 6 review trung gian được chuyển sang archive local ignored, checksum giữ nguyên; không đưa lên Git. Bản PR description trùng nội dung [Draft PR #15](https://github.com/huyhandsome77/IPS_G1.10/pull/15) được bỏ khỏi docs để tránh hai nguồn trạng thái. Bộ tài liệu kỹ thuật hiện hành, v1.1 và bằng chứng đã tồn tại trên main được giữ.
