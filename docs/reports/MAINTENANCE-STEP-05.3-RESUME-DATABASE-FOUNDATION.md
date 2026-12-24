# FR-06 Maintenance — STEP05.3: Resume Database Foundation

Ngày ghi nhận: **23/12/2026, UTC+7**.

**MAINTENANCE_STEP_05_3_RESUME_DATABASE_FOUNDATION_READY_FOR_REVIEW**

## 1. Executive summary

Đã triển khai foundation Resume-only và kiểm chứng trên disposable PostgreSQL local. Migration **20261224080000_add_maintenance_resume_preparation** tạo một bảng, đúng23 columns,5 FKs,11 CHECKs,1 PK, partial unique live-operation và history index. Existing tables chỉ thêm pause composite UNIQUE và extend audit action CHECK đúng ba actions. Không triển khai preparation/lifecycle service hoặc End behavior.

Final execution: **308 leaf PASS +3 parent PASS,0 FAIL/0 SKIP/0 cancelled**, gồm14 native leaf,14 source/safety leaf và280 historical regression leaf. Assertions, SQL probes, generated contexts và previous attempts không được cộng vào số test. Các initial failures được giữ tại [initial attempts](evidence/MAINTENANCE-STEP-05.3/initial-attempts.json); không che FAIL bằng owner fallback hoặc giảm constraints.

Native stage12 đo được **27 tables/304 columns/204 constraints/122 indexes/3 triggers/4 referenced functions/27 identity sequences/74 policies**. Đây là local foundation readiness, không durable Resume protocol acceptance, FR06 acceptance hoặc shared deployment readiness.

## 2. Approval và decision closure

[Decision Log](MAINTENANCE-DECISION-LOG.md) chỉ append; nguồn approval là chỉ thị STEP05.3 và xác nhận trực tiếp của Backend owner trong phiên review. Owner xác nhận BA temporary End overflow, STEP05.2.2 closure, blueprint #12 và local implementation/execution. Không tạo independent BA signature/email/meeting evidence. Historical STEP05.2.2 BLOCKED giữ nguyên bytes.

Overflow approval: nếu Global End Assessment/final mutations vượt resource budget, không ENDED, không partial cancellation, không đổi persisted state/lockVersion, không successful audit/response; message contract chờ thống nhất. Không approval permanent rejection, lifetime cap, unlimited retry, async/durable End, writer freeze hoặc đổi Q5. **Không triển khai overflow behavior tại bước này.**

E-A01 OPEN_PENDING_IMPLEMENTATION_ACCEPTANCE; E-W01 APPROVED_DIRECTION/ACCEPTANCE_OPEN; STEP05-GATE-01 OPEN; D-A03/E-I01 PENDING; D-A04 DEFERRED STEP06; E-A02/E-B01 DEFERRED. Shared deployment NOT_AUTHORIZED.

## 3. Baseline và preservation

Branch **feat/maintenance-plan-cycle**, HEAD **ed0400fb92e92ca460a70434d23a97a78e181c08**, index rỗng. Actual before inventory **1055 paths**; không dùng expected1047 của bước trước làm actual. Exact #1–#11 checksums, stage11 manifest/profile và Permission Contract **1.4.0:37 entries,32 ENABLED/5 BLOCKED** được bảo toàn.

[Before](evidence/MAINTENANCE-STEP-05.3/preservation-before.json), [input review](evidence/MAINTENANCE-STEP-05.3/input-review.json) và [after](evidence/MAINTENANCE-STEP-05.3/preservation-after.json) ghi hashes/counts thực tế. Hai existing modifications được duyệt là schema và Decision Log; **1053 baseline paths khác phải byte-identical**, Decision Log giữ exact10904-byte prefix, hai local configuration hashes không đổi. Final measured inventory và exact changed/new paths nằm trong after manifest. Không sửa historical manifests/profile/evidence để chấp nhận stage12.

## 4. Exact implementation allowlist

[Allowlist](evidence/MAINTENANCE-STEP-05.3/exact-allowlist.json) được lập trước edits; bổ sung exact new test/evidence paths trước khi tạo. Tổng **29 paths:2 existing +27 new**. Ngoài các candidate được user nêu, có test-only regression/controller runner và evidence riêng cho Prisma, upgrade, privileges, concurrency, drift, atomicity, regressions, input review và initial attempts. Không có wildcard mở production directories.

Không fetch/switch/reset/stash/clean/stage/commit/push/PR/merge. Không dependency installation, .env/Frontend/HTTP/service changes, không Supabase/shared connection.

## 5. Prisma schema delta

[schema.prisma](../../prisma/schema.prisma) thêm đúng một model `MaintenanceResumeOperation`, map `maintenance_resume_operations`; inverse relations trên MaintenancePlan, MaintenancePlanRevision, **MaintenancePause** và User; User relations đặt tên explicit cho initiator/canceller. Chỉ thêm composite pause UNIQUE cần cho FK. Không đổi existing scalar semantics hoặc rename model.

Instruction có spelling `MaintenancePlanPause/maintenance_plan_pauses`; actual approved blueprint, DOCX/source dùng **MaintenancePause/maintenance_pauses**. Đã giữ tên thực tế theo yêu cầu tuân thủ conventions, không tạo bảng pause khác. Có thể bỏ đúng phần schema additive để khôi phục SHA-256 schema11 đã capture; fixture kiểm tra exact hash trước khi dùng snapshot.

Prisma **6.19.3 validate/generate PASS**, output client vào owned temporary directory, không overwrite historical generated client. Shared scalar composite relations được giữ đầy đủ; không db push/reset/upgrade Prisma.

## 6. Migration #12 SQL design

Full executable SQL: [migration.sql](../../prisma/migrations/20261224080000_add_maintenance_resume_preparation/migration.sql). Identifier giữ nguyên candidate đã được review từ STEP05.1/05.2.2 sau kiểm tra ordering/no collision; không suy timestamp từ đồng hồ hiện tại. Source checksum được pin trong [stage12 manifest](../../prisma/maintenance-resume-catalog-manifest-v1.json).

SQL dùng explicit BEGIN/COMMIT, search_path pg_catalog,public, schema-qualified objects, lock_timeout10s/statement_timeout60s giữ convention #11. Prerequisite kiểm tra đúng11 completed historical names/checksums, distinct names, không failed/rolled-back/unknown; cho phép đúng một pending own #12 record mà Prisma tạo trước SQL. Không sửa checksum/history để hợp thức hóa drift.

DDL: pause UNIQUE → new table/identity/PK/5 FKs/11 CHECKs → partial/history indexes → replace audit action CHECK bảo toàn historical literals → ENABLE RLS → revoke PUBLIC và unapproved client/sequence access. Generic migration không grant runtime, không create role/trigger/function/SECURITY DEFINER, không sửa business rows hoặc backfill operations/QR.

## 7. Exact 23-column inventory

| Column | Native type | Null/default |
| --- | --- | --- |
| id | BIGINT | NOT NULL, BY DEFAULT identity, PK |
| plan_id | BIGINT | NOT NULL |
| pause_id | BIGINT | NOT NULL |
| revision_id | BIGINT | NOT NULL |
| initiated_by | BIGINT | NOT NULL |
| base_lock_version | BIGINT | NOT NULL |
| row_version | BIGINT | NOT NULL; caller supplies1 initially |
| revision_no | INTEGER | NOT NULL |
| original_generation_cursor | INTEGER | NOT NULL |
| debt_frontier_sequence_no | INTEGER | NULL |
| classified_through_sequence_no | INTEGER | NOT NULL |
| phase | VARCHAR(24) | NOT NULL |
| pause_business_date | DATE | NOT NULL |
| classification_as_of_date | DATE | NULL |
| verification_cursor | JSONB | NOT NULL |
| context_certificate | JSONB | NULL |
| prepared_pair_count | BIGINT | NOT NULL DEFAULT0 |
| created_at | TIMESTAMPTZ(6) | NOT NULL |
| updated_at | TIMESTAMPTZ(6) | NOT NULL |
| finished_at | TIMESTAMPTZ(6) | NULL |
| cancelled_by | BIGINT | NULL |
| cancel_reason | TEXT | NULL |
| final_cursor_sequence_no | INTEGER | NULL |

Không extra default, asset_id, End/lease/epoch/expiry columns hoặc phases khác blueprint. Native introspection kiểm tra exact types,7 nullable columns, default0 duy nhất ngoài identity và23-column count.

## 8. Foreign keys và composite binding

| Constraint | Reference |
| --- | --- |
| maintenance_resume_plan_fkey | plan_id → maintenance_plans.id |
| maintenance_resume_pause_plan_fkey | pause_id,plan_id → maintenance_pauses.id,plan_id |
| maintenance_resume_revision_plan_fkey | revision_id,plan_id → maintenance_plan_revisions.id,plan_id |
| maintenance_resume_initiator_fkey | initiated_by → users.id |
| maintenance_resume_canceller_fkey | cancelled_by → users.id |

Cả5 dùng RESTRICT update/delete. Thêm `maintenance_pauses_id_plan_key`; tái sử dụng `maintenance_revisions_id_plan_key`, không duplicate revision constraint. Native negatives kiểm tra SQLSTATE23503 với tên constraint cụ thể. Delete/update plan bị historical `maintenance_plan_revisions_plan_id_fkey` kiểm tra trước; test expect đúng tên này, không nhận unrelated23503 bất kỳ. Catalog và missing-plan negative kiểm chứng riêng new plan FK. Pause/revision/initiator/canceller negatives kiểm tra đúng new FK names.

FK không chứng minh PAUSED/open pause/current revision/base version/actor authorization. Các invariants này vẫn thuộc future locked service.

## 9. CHECK/phase/NULL safety

11 CHECK names có prefix `maintenance_resume_`: **numbers,phase,frontier,classification,finished,cancellation,final_cursor,dates,time,cursor_json,certificate_json** (suffix `_check`). SQL definitions đầy đủ ở migration và native catalog evidence.

Numbers: positive IDs, versions≥1, revision_no>0, original≥0, classified/frontier/final≥original khi có, pair metric≥0. Giữ PG Int bounds, không lifetime cap. Six phases VERIFYING/PREPARING/CLASSIFYING/READY/COMPLETED/CANCELLED. Frontier bắt buộc từ PREPARING, trừ CANCELLED có thể chưa verify. READY/COMPLETED cần classification date và certificate.

CASE/explicit NULL guards: live finished NULL; terminal finished non-null≥created; CANCELLED cần actor và trimmed reason1..2000; phase khác không cancellation metadata; COMPLETED cần final cursor, phase khác phải NULL. DATE0001..9999; updated≥created. Native tests bao gồm missing terminal/cancel fields, invalid numbers/dates/times, SQL UNKNOWN boundaries, valid CANCELLED từ VERIFYING và valid persisted advanced phases.

Không CHECK CURRENT_DATE/cross-table queries hoặc enforce transition graph. Structurally valid phase jumps qua owner fixture **không** phải approved application transition.

## 10. JSON byte boundary

Hai JSONB fields chỉ nhận object; verification NOT NULL, certificate có thể SQL NULL theo phase. JSON null/array/string/number/bool bị23514; SQL NULL verification23502. `octet_length(value::text)<=16384` đo serialized UTF8 JSONB canonical text, không pg_column_size/JS string.length.

Native UTF8 database: cả hai fields nhận payload multibyte tiếng Việt đúng16384 bytes và reject16385. Test đo native canonical overhead9 bytes cho object v-string, không suy từ source serialization. `{}` chỉ hợp lệ structural; foundation không xác nhận typed checkpoint, exact binding, coverage/sentinels, schemaVersion hoặc completeness provenance. Không public checkpoint DTO/hash-only proof.

## 11. Identity/index/live uniqueness

New sequence `public.maintenance_resume_operations_id_seq`, BY DEFAULT identity. New operation indexes: PK `maintenance_resume_operations_pkey`; partial unique `maintenance_resume_one_live_operation(plan_id)` cho đúng4 live phases; `maintenance_resume_plan_created_id_idx(plan_id,created_at,id)`. Pause composite UNIQUE thêm một backing index. Không unrelated/End/work index.

Mọi live phase chặn live operation thứ hai; terminal histories không chặn operation mới, hai plans khác nhau độc lập. Runtime concurrent INSERT có actual lock contention và native unique diagnostic, không chỉ Promise.all hoặc sequential duplicate.

## 12. Audit action delta

Chỉ thêm **BEGIN_RESUME_PREPARATION, ADVANCE_RESUME_PREPARATION, CANCEL_RESUME_PREPARATION**, entity PLAN. Old literals/entity predicates giữ nguyên; native diff kiểm tra exact delta. Existing actor CHECK giữ bytes/semantics: new/human actions cần actor; MATERIALIZE_PERIOD/GENERATE_WORK/ADVANCE_CURSOR giữ NULL actor. Native tests accepted/rejected cả hai nhóm, unknown action và wrong entity, runtime audit UPDATE denied.

Không fake audit during migration; không đổi production TypeScript action union/repository, không entity OPERATION hoặc Notification event. Future operation/progress audit payload vẫn theo existing bounded JSON contract.

## 13. Runtime ACL/RLS

[Local-only profile](../security/maintenance-resume-runtime-profile-v1.json): owner `ips_migration_owner_v1`; actual LOGIN connection `ips_app_runtime_v1`, NOSUPERUSER/NOBYPASSRLS/NOINHERIT/NOCREATEROLE/NOCREATEDB/NOREPLICATION, không owner membership/ownership. Không SET ROLE hoặc owner fallback làm runtime acceptance.

SELECT server-only; INSERT chỉ initial VERIFYING/row_version1/classified=original/pairs0, không frontier/date/certificate/final/cancel/finished metadata. UPDATE đúng13 columns: row_version,debt_frontier_sequence_no,classified_through_sequence_no,phase,classification_as_of_date,verification_cursor,context_certificate,prepared_pair_count,updated_at,finished_at,cancelled_by,cancel_reason,final_cursor_sequence_no. No table-wide UPDATE. USING old live phases; WITH CHECK six states kết hợp CHECKs. CANCELLED và COMPLETED UPDATE affected0, persisted row không đổi.

Sequence chỉ USAGE; setval/ALTER denied. Immutable10 columns, DELETE/TRUNCATE/DDL/schema CREATE/role escalation/audit-revision mutation/inspection access bị42501. Unauthorized GRANT có thể warning/no-op: test kiểm tra effective privileges không được cấp. PUBLIC/direct clients/service_role/QR backfill/provisioner không access mới; login probes của5 existing isolated roles và effective table/column/sequence ACL đều deny. Không tạo database identity mới.

Server-only RLS **không tự enforce end-user permission/Data Scope** hoặc entire durable protocol. Không thêm work/period grants; structural INSERT hiện hữu không authorization để generate work khi PAUSED. Chi tiết ở [privilege matrix](evidence/MAINTENANCE-STEP-05.3/privilege-matrix.json).

## 14. Stage12 safety architecture

[Safety module](../../prisma/maintenance-resume-deployment-safety.mjs) additive, exact ordered #1–#12 source checksums/provider/history. Unknown/missing/modified/failed stage bị reject, không accept count đơn thuần. Stage11 tooling giữ nguyên và fail closed trên stage12; không tự chạy lại #9/backfill QR.

[Prepare CLI](../../scripts/prepare-maintenance-resume-runtime-profile.mjs) đọc exact pre-profile native baseline/security trong read-only transaction trước khi render SQL; **không apply SQL**. Low-level renderer dùng trong isolated capture sau independent old-object/physical delta review. Generated SQL có target/history/runtime/owner/RLS/ACL/default-ACL guards. [Verify CLI](../../scripts/verify-maintenance-resume-local.mjs) read-only, kiểm tra actual dedicated runtime trước exact stage12 verification.

Targets chỉ loopback127.0.0.1:54329, named ips_maintenance_resume_*, owned data-directory marker và PostgreSQL system identifier; separate fixed setup/runtime identities, không password hoặc DATABASE_URL/DIRECT_URL fallback. Shared/Supabase/owner-runtime/write override bị reject. Snapshot+render không phải deployment coordinator chống mọi concurrent DDL; **chỉ local disposable review**, không dùng prepared SQL làm shared deployment approval. Shared target cần approval/runner riêng.

## 15. Exact catalog manifest

[Manifest](../../prisma/maintenance-resume-catalog-manifest-v1.json) sinh từ actual native PostgreSQL sau independent review: raw fresh baseline, inherited-profile pre-Resume baseline/security, final runtime baseline/security, exact migrations/profile hash, sequence/relation/function inventory và3 new policies. Fresh/default-deny và final runtime RLS khác nhau được pin riêng, không bỏ qua table RLS fingerprint.

Old object comparison chỉ cho pause UNIQUE/index và audit action CHECK extension. Independent checks kiểm tra new columns/types/nulls/defaults/identity/FKs/indexes và không new trigger/function/other relation/sequence. Exact security pin gồm owner/RLS/policies/table+column+sequence ACL/default ACL/schema/database privileges/role attributes/memberships. Stage11 manifest/profile không regenerate từ stage12.

| Convention | Stage11 historical | Stage12 actual |
| --- | ---: | ---: |
| Application tables |26|27|
| Columns |281|304|
| Constraints |186|204|
| Indexes |118|122|
| Triggers |3|3|
| Referenced functions |4|4|
| Identity sequences |26|27|
| Profile policies |71|74|

Không gọi các số historical là live stage11 result; stage11 được chạy lại qua regression snapshot riêng. [Native catalog](evidence/MAINTENANCE-STEP-05.3/catalog-verification.json) chứa actual full snapshots, fingerprints và versions.

## 16. Fresh migration results

Prisma migrate deploy exact #1–#12 trên database mới `ips_maintenance_resume_fresh` PASS; completed history/checksums/23-column structure/5FK/11CHECK/identity/index/RLS được verify. Runtime SELECT/nextval chưa có profile bị42501. Không db push/reset/resolve. Local synthetic auth.users prerequisite dùng existing harness; không kết nối Supabase Auth.

Reproduce native suite kèm parent cleanup:

```text
node tests/maintenance/resume-foundation-regression.mjs --native
```

Runner cần existing reviewed PostgreSQL binaries ở archive/qr-postgres/pgsql và port54329 trống; không stop user process để chiếm port. Nó không đọc .env để chọn target.

## 17. Upgrade preservation results

`ips_maintenance_resume_upgrade`: exact #11 + inherited approved local profiles được verify trước #12. Synthetic representative users/auth mapping/assets/QR UUID/Notification/header/maintenance plan/revision/period/pause/PERIODIC work/audit được tạo bằng setup owner. Capture26 old tables rows+sequences, catalog/security và11 full history rows.

Upgrade #11→#12 PASS: exact old rows/sequences/security/history không đổi; no operation backfill; only enumerated old catalog delta. [Upgrade evidence](evidence/MAINTENANCE-STEP-05.3/upgrade-preservation.json) giữ before/after và command outputs. Không giả historychecksum hoặc bỏ preflight.

## 18. Prisma native round-trip

Generated stage12 ORM client chạy actual non-owner create/include/read plan,pause,revision,initiator,canceller; nullable/JSON/DATE/BIGINT mapping PASS. Pause/revision IDs và base version **9007199254740993n**, giữ bigint end-to-end, không Number conversion. Database TIMESTAMPTZ giữ `.123456` qua SQL text; JavaScript Date trả `.123Z` đúng giới hạn millisecond, không tuyên bố Date giữ microseconds.

Test harness dùng installed client cho SQL helpers và isolated generated client cho ORM: hai module Prisma.sql constructors không interchange. Đây là test interoperability fix; production representation/constraints không đổi. [Prisma checks](evidence/MAINTENANCE-STEP-05.3/prisma-checks.json) lưu validate/generate actual exit0; generated-client type probe và full-src isolated typecheck PASS.

## 19. Native constraint/security tests

[Final TAP](evidence/MAINTENANCE-STEP-05.3/native-tests.tap): **14 leaf +1 parent PASS**,0FAIL/SKIP/cancelled. Groups A–N bao gồm fresh/upgrade/ORM/FKs/numeric-phase-NULL/date/JSON/live uniqueness/ACL-RLS/unapproved clients/CAS/rollback/audit/drift/atomicity. Multiple probes trong một group không được tính thành leaf tests.

Actual environment: **Node v22.23.4, Prisma6.19.3, PostgreSQL17.12 x86_64 Windows, UTF8**, port54329. Setup `maintenance_local_admin` chỉ migrate/seed/inspect/cleanup; actual runtime current_user=session_user=ips_app_runtime_v1. SQLSTATE expected/actual và constraint names trong [source/native checks](evidence/MAINTENANCE-STEP-05.3/source-checks.json). Native verbose probes bổ sung tên unique constraint vì Prisma contended-error message bỏ field này; không thay23505 bất kỳ thành PASS.

Initial failures: Windows engine DLL/temp directory cleanup; mixed Prisma.sql constructors42883; test case chạm hai CHECKs trước expected phase CHECK; Prisma unique-message omission; terminal-filtered update khiến intended fault không xảy ra; type-drift mutation bị PostgreSQL policy dependency từ chối0A000. Đã sửa new harness/assertion/probe, không historical tests hoặc approved schema semantics. Chi tiết/từng failed TAP ở initial-attempts; final counts chỉ latest successful execution.

## 20. Real concurrency evidence

[Concurrency evidence](evidence/MAINTENANCE-STEP-05.3/concurrency.json) ghi distinct backend PIDs và pg_blocking_pids cho INSERT/CAS. INSERT dùng hai actual runtime psql connections để giữ native structured diagnostic: winner giữ uncommitted insert, loser Lock-waits trên winner, commit winner, loser23505 constraint `maintenance_resume_one_live_operation`, final live count1.

CAS dùng hai actual runtime Prisma connections và observer setup owner; cũng quan sát Lock wait trước release, không chỉ Promise.all. PIDs là ephemeral, exact values nằm trong evidence của final run.

## 21. CAS primitive verification

Test-only parameterized UPDATE WHERE id/expected row_version/old live phase; increment một lần. Expected affected1, stale0; concurrent same version cho1 và0; final row_version3; rollback phục hồi3; terminal0. Không thêm production CAS repository.

Foundation **hỗ trợ CAS**, không bắt mọi arbitrary runtime UPDATE monotonic hoặc enforce legal phase graph. Future service phải enforce CAS/checkpoint monotonicity/auth/proof provenance và asset→plan→operation ordering.

## 22. Transaction rollback và migration atomicity

Test-only initial insert/progress/cancel + preparation audit; faults sau operation, sau audit, trước commit, invalid actor/action và constraint sau mutation. Full row snapshots old26 + operation/audit không có partial persistence; unrelated rows giữ nguyên. Identity sequence gaps sau rollback hợp lệ, không yêu cầu sequence values transactional.

[Migration atomicity](evidence/MAINTENANCE-STEP-05.3/migration-atomicity.json): disposable synthetic stage11 fixture riêng với users/assets/plan và controlled pre-existing one-column name-conflict table. #12 fail; no additive pause UNIQUE/audit replacement persisted; old rows/sequences/catalog unchanged, chỉ11 successful history records. Sau bỏ đúng controlled conflict, wrong prerequisite checksum cũng fail trước DDL. Không migrate resolve/destructive repair. Đây là isolated reconstructed stage11 fixture, không bản sao development/production data.

## 23. Stage12 drift rejection

[Drift evidence](evidence/MAINTENANCE-STEP-05.3/drift-results.json): **25 reversible native mutation cases**, clean PASS trước/sau. History missing/checksum/unknown/failed; table/column/type/default/FK/target/partial-index/predicate/CHECK/JSON-size/RLS/owner; BYPASSRLS/membership; table-wide/immutable-column/sequence UPDATE; direct-client grant/policy/default ACL; unrelated historical column. Rejected HISTORY_CONFLICT/CATALOG_DRIFT/RESUME_SECURITY_DRIFT, rollback mọi diagnostic mutation; không sửa manifest để accept drift.

Source/safety suite **14 leaf PASS** thêm missing/changed historical/current SQL/unknown/provider/configuration guards, unsafe environment/runtime identity/write-flag/renderer rejection và Resume-only SQL assertions. Không coi25 mutation cases hoặc SQL probes là25 TAP leaf tests.

## 24. Historical regression results

Command: `node tests/maintenance/resume-foundation-regression.mjs`. Source snapshot owned phục hồi exact #11 migration chain/schema, giữ root historical evidence. [Regression evidence](evidence/MAINTENANCE-STEP-05.3/regression.json) chứa exact commands/TAP/exit codes/artifacts, snapshot removed.

| Group | Leaf PASS | Parent PASS | FAIL/SKIP |
| --- | ---: | ---: | --- |
| STEP02 native foundation/fresh-upgrade/historical stages |22|1|0/0|
| STEP02 permissions/safety +Notification schema |13|0|0/0|
| STEP03 fixed/generated/performance/TZ |34|0|0/0|
| STEP04 core unit |8|0|0/0|
| STEP04 native non-owner core/concurrency/rollback |30|1|0/0|
| STEP05.2 range +STEP05.2.1 design |41|0|0/0|
| Related Auth/AuthZ/Asset QR/Notification |132|0|0/0|
| **Total** |**280**|**2**|**0/0**|

TZ suite chạy UTC/Ho_Chi_Minh/New_York/Tokyo. Range group gồm20 fixed+2 generated+5 performance+14 design leaves; generated contexts không TAP test count. Historical suites chạy đúng supported fixture stages, không nới old guards nhận stage12. Related Asset coverage nằm ở Auth/RBAC repository/authorization +QR contracts/unit; **không chạy legacy HTTP CRUD trên development DB, full94 QR HTTP hoặc toàn hệ thống** vì không có service/route changes và không được fallback vào shared DB. Đây là giới hạn coverage được công khai, không gọi NOT RUN thành PASS.

## 25. Source verification

[Source checks](evidence/MAINTENANCE-STEP-05.3/source-checks.json): installed Prisma validate/generate, isolated full-src TypeScript dùng newly generated model types, riêng generated relation/BIGINT type probe, changed7 MJS syntax và ESLint/no-undef đều exit0; JSON parse, Git diff --check, candidate secret scan và documentation links có kết quả final trong artifact.

Full workspace typecheck/build/lint **NOT RUN**: archive diagnostics lịch sử44 không remediation; database foundation không đổi Next/Frontend/HTTP/business code. Không gọi historical diagnostics là new failures; không sửa để che regression. No dependency/audit fix/install. Only candidate paths được scan; không tuyên bố toàn repository hết secrets hoặc mọi legacy suite PASS.

## 26. Exact changed-file manifest

Đúng **29 STEP05.3 paths =2 authorized modifications +27 new**, theo [exact allowlist](evidence/MAINTENANCE-STEP-05.3/exact-allowlist.json) và hashes trong after manifest. Full exact list:

```text
prisma/schema.prisma
docs/reports/MAINTENANCE-DECISION-LOG.md
prisma/migrations/20261224080000_add_maintenance_resume_preparation/migration.sql
prisma/maintenance-resume-deployment-safety.mjs
prisma/maintenance-resume-catalog-manifest-v1.json
docs/security/maintenance-resume-runtime-profile-v1.json
scripts/prepare-maintenance-resume-runtime-profile.mjs
scripts/verify-maintenance-resume-local.mjs
tests/maintenance/resume-foundation.fixture.mjs
tests/maintenance/resume-foundation.postgres.test.mjs
tests/maintenance/resume-foundation.safety.test.mjs
docs/reports/MAINTENANCE-STEP-05.3-RESUME-DATABASE-FOUNDATION.md
docs/reports/evidence/MAINTENANCE-STEP-05.3/exact-allowlist.json
docs/reports/evidence/MAINTENANCE-STEP-05.3/preservation-before.json
docs/reports/evidence/MAINTENANCE-STEP-05.3/preservation-after.json
docs/reports/evidence/MAINTENANCE-STEP-05.3/catalog-verification.json
docs/reports/evidence/MAINTENANCE-STEP-05.3/native-tests.tap
docs/reports/evidence/MAINTENANCE-STEP-05.3/source-checks.json
docs/reports/evidence/MAINTENANCE-STEP-05.3/cleanup.json
tests/maintenance/resume-foundation-regression.mjs
docs/reports/evidence/MAINTENANCE-STEP-05.3/input-review.json
docs/reports/evidence/MAINTENANCE-STEP-05.3/prisma-checks.json
docs/reports/evidence/MAINTENANCE-STEP-05.3/upgrade-preservation.json
docs/reports/evidence/MAINTENANCE-STEP-05.3/privilege-matrix.json
docs/reports/evidence/MAINTENANCE-STEP-05.3/concurrency.json
docs/reports/evidence/MAINTENANCE-STEP-05.3/drift-results.json
docs/reports/evidence/MAINTENANCE-STEP-05.3/migration-atomicity.json
docs/reports/evidence/MAINTENANCE-STEP-05.3/regression.json
docs/reports/evidence/MAINTENANCE-STEP-05.3/initial-attempts.json
```

Đây là delta của STEP05.3 so với inventory1055, không toàn bộ dirty working tree đã có trước task. Historical untracked docs/source/tests của các bước trước được giữ tại chỗ, không stage/remove/rename.

## 27. Cleanup/preservation

[Cleanup](evidence/MAINTENANCE-STEP-05.3/cleanup.json): disconnect clients; drop đúng3 owned databases; test connections0; stop owned cluster; pg_ctl status3; remove owned cluster/snapshots/generated-client artifacts/junctions. Windows mapped DLL được parent controller xóa sau child exit. Không xóa existing user/historical archive hoặc stop user process. Historical regressions có riêng stopped-cluster artifacts trong snapshot đã xóa.

Final exact hashes/prefix/local configuration/index/branch/HEAD/path counts và resource inspection ở after manifest/source checks. **1053 unaffected baseline files giữ bytes**, schema và Decision Log là authorized modifications. No Supabase/shared connections, no Git mutation.

## 28. Remaining blockers và STEP05.4 readiness

Foundation local **READY_FOR_REVIEW**. Chưa triển khai typed checkpoint/proof producer, DB completeness/bounded metadata repository, preparation orchestration/CAS repository, retained generation, lifecycle/scheduler hoặc API/FE. Không cross-row enforcement tự động của open pause/current revision/base version/actor rights; không business authorization nhờ RLS; không durable protocol/End acceptance.

E-A01 **OPEN**, E-W01 **ACCEPTANCE_OPEN**, STEP05-GATE-01 **OPEN**; D-A03/E-I01 **PENDING**; D-A04 **DEFERRED** STEP06; E-A02/E-B01 **DEFERRED**. SEC-03/DEP-01/DB-03 **BLOCKED**; Permission Admin historical **5 PASS/9 FAIL**, Dedicated Client **DEFERRED TO DEP-01**. Shared deployment **NOT_AUTHORIZED**.

STEP05.3 có đủ evidence để review foundation và xem xét authorization cho STEP05.4. **Dừng tại đây chờ explicit review; không tự chuyển STEP05.4/STEP06.** Không tuyên bố FR06 hoặc production/shared deployment ready.
