# FR-06 Maintenance — STEP 02: Database Foundation & Permission Contract

Ngày thực hiện: **23/12/2026, UTC+7**. Phạm vi: database foundation và permission contract, chỉ kiểm thử PostgreSQL cô lập.

**MAINTENANCE_STEP_02_DATABASE_FOUNDATION_READY_FOR_REVIEW**

## 1. Executive summary

Đã thêm đúng bảy Prisma models/bảng, migration additive #11 `20261222173120_add_maintenance_foundation`, Contract **1.4.0** và verifier/profile local stage #11. Prisma validate/generate, fresh/upgrade migration, composite FK/CHECK/partial unique, bốn race native và non-owner runtime security đều đạt các kiểm thử đã chạy. Chưa triển khai Maintenance Service, Schedule Engine, scheduler hoặc REST API.

Native suite cuối: **22 leaf test cases PASS + 1 TAP parent PASS = 23 TAP entries; 0 FAIL / 0 SKIP**. Direct unit/regression suite: **122 PASS / 0 FAIL / 0 SKIP**. Focused final subset: **13 PASS / 0 FAIL / 0 SKIP**, nằm trong nhóm coverage đã chạy, không cộng thành số ca độc lập mới. Không đếm số lời gọi `assert` trong vòng lặp thành test cases.

Typecheck source với cấu hình cô lập và changed-file lint PASS. Typecheck toàn workspace bằng cấu hình gốc **FAIL với 44 diagnostics, đều thuộc `archive/`**; giữ nguyên kết quả và không sửa archive/tsconfig/Frontend để che lỗi. Không tuyên bố toàn repository PASS hoặc sẵn sàng production.

## 2. Approval register và Q1–Q7

[Decision Log mới](MAINTENANCE-DECISION-LOG.md) ghi nguồn xác nhận: **người phụ trách Backend xác nhận BA đồng ý Q1–Q7 trong lệnh STEP 02 do người dùng cung cấp**. Không có tên BA, chữ ký hoặc đường dẫn trao đổi bổ sung. STEP 01/01.1/01.2 và tài liệu gốc được giữ nguyên.

| Gate | Trạng thái |
| --- | --- |
| Technical design | APPROVED theo TD-A01–TD-A08 |
| Business Q1–Q7 | APPROVED theo khuyến nghị cập nhật STEP 01.2 |
| STEP 02 local implementation | APPROVED |
| Frontend integration/expectedVersion agreement | PENDING; không FE_APPROVED |
| Shared deployment | NOT APPROVED |

Q1 rebase tương lai nhưng giữ identity/frozen history; Q2 early resume không revive NA/CANCELLED; Q3 bảo lưu cả kỳ và work due/overdue, không auto replacement; Q4 UTC+7/inclusive nhưng ưu tiên Q3; Q5 chặn end còn nợ kể cả logical occurrence; Q6-B first k=1 không trước today; Q7 cùng primitive generation atomic. Bước này **chỉ chuẩn bị dữ liệu**, chưa thực thi các quy tắc nghiệp vụ đó bằng service.

## 3. Git baseline và preservation

| Nội dung | Kết quả thực tế |
| --- | --- |
| Workspace | `C:/Users/ADMIN/OneDrive - ut.edu.vn/Backup/Desktop/IPS_G1.10` |
| Trước bước này | `feat/notification-module`, HEAD `14a19a7c0d37e9a96c02bb914652e9c9695860b9` |
| Working tree trước switch | 498 tracked, 436 untracked; staged/modified tracked rỗng |
| Fetch | Đã `git fetch origin`; cập nhật main cũ `b17a194` lên `ed0400f` |
| Main/HEAD baseline mới | `ed0400fb92e92ca460a70434d23a97a78e181c08` |
| Branch mới | `feat/maintenance-plan-cycle`, tạo trực tiếp từ `origin/main`, chưa commit |
| Branch đã tồn tại? | Không tại lúc tạo; không reset/ghi đè branch |
| Main chain/contract | Đúng #1–#10, Permission Contract 1.3.0 |
| Chênh main so với branch cũ | 20 paths, gồm FE QR/Notification và ba timeout transaction Asset; không migration/contract mới |
| Collision | Không có untracked path collision; không cần worktree khác |

Main đã chứa các merge QR/Notification và phần tích hợp FE, không dùng nhận định lịch sử “FE mock” làm baseline mới. Các thay đổi main xuất hiện do switch baseline được phân biệt với sáu tracked files do STEP 02 sửa.

Sai lệch trình tự evidence: lần ghi inventory đầu gặp exit 1 khi `git check-ignore .env.example` trả “không ignored”; PowerShell vẫn thực hiện fetch kế tiếp. Inventory JSON đầy đủ được ghi **sau fetch, trước switch/source mutations**. Fetch chỉ đổi remote references; không có file workspace bị sửa bởi lần chụp lỗi. Không ghi inventory này thành evidence đã lưu trước fetch.

[Git baseline](evidence/MAINTENANCE-STEP-02/git-baseline.json), [inventory trước](evidence/MAINTENANCE-STEP-02/preservation-before.json) và [kiểm tra sau](evidence/MAINTENANCE-STEP-02/preservation-after.json) lưu path/hash, không lưu nội dung cấu hình riêng tư. 436 prior-untracked và local configurations giữ nguyên; diff source ngoài allowlist rỗng. Không stage, commit, push, PR hoặc merge.

## 4. Exact file allowlist

[Allowlist](evidence/MAINTENANCE-STEP-02/exact-allowlist.json) lập trước khi implementation: 30 paths cụ thể, không wildcard. Trong đó `src/lib/permission-labels.ts` được xem xét nhưng **không sửa** vì không cần đổi UI/shared label để contract parser và catalog hoạt động; label hiện tại có fallback code.

Kết quả thực tế: **29 files = 6 sửa + 23 tạo**, gồm 11 evidence files. Manifest mục 19 là danh sách thực tế; allowlist là giới hạn cho phép, không phải lệnh commit toàn bộ. Temporary schema/tsconfig snapshots nằm ngoài Git; cluster fixture nằm trong ignored archive. Không copy `.env` sang snapshot.

## 5. Prisma Schema changes

[Full schema](../../prisma/schema.prisma) thêm nguyên bảy model theo blueprint STEP 01.1, reverse relations vào Asset/User; không thay ID/field cũ. Overlapping composite scalar fields đã qua native Prisma **validate, generate và create/read** thực tế; không bỏ FK ghép, không dùng validator giả.

| Model/bảng | Nội dung nền tảng |
| --- | --- |
| MaintenancePlan / `maintenance_plans` | assetId, planCode/name/status; lockVersion BIGINT; durable generationCursorSequenceNo; creator/updater; endedAt/endReason; revision/period/pause/audit relations |
| MaintenancePlanRevision / `maintenance_plan_revisions` | revisionNo, anchor/interval, effectiveFrom, effectiveSequenceNo, firstOccurrenceIndex, checklist/reason/creator; append-only runtime |
| MaintenancePeriod / `maintenance_periods` | stable ID/code/global sequence, local occurrenceIndex, plan/asset/revision composite references, dueDate/checklist/status/completedAt |
| MaintenancePause / `maintenance_pauses` | plan, pausedAt/by/reason, resumedAt/by; thật sự resume mới ghi resume metadata |
| MaintenanceWork / `maintenance_works` | asset/code/source; period hoặc inspection; due/checklist/status; assignment/start/completion/cancellation; nullable creator cho system path |
| MaintenanceAuditLog / `maintenance_audit_logs` | asset scope root, optional plan relation, entity/action/id, actor, before/after/reason/time; append-only runtime |
| MaintenanceInspection / `maintenance_inspections` | asset/observer/observation/measurements/finding; structural FK dependency, không runtime access |

PK/FK BIGINT; date-only PostgreSQL DATE; timestamps TIMESTAMPTZ(6); JSONB snapshots. PK vật lý là **GENERATED BY DEFAULT AS IDENTITY**, không chấp nhận BIGSERIAL thay identity fingerprint.

Không có bảng tombstone thứ tám: inherited tombstones được tái dựng từ period NOT_APPLICABLE của revision trước và structured boundaries S/K như blueprint. Không tái sử dụng global sequence; revision segments có thể có cùng start và giữ history. Plan current revision suy từ revision history, không thêm cột cache chưa được duyệt.

Audit planId giữ nullable ORM/FK như blueprint; CHECK vocabulary hiện tại yêu cầu plan root cho mọi action được mở ở foundation. Điều này không mở audit/condition workflow mới. Không sửa Word/DBML.

## 6. Migration details

[SQL #11 đầy đủ](../../prisma/migrations/20261222173120_add_maintenance_foundation/migration.sql) dùng timestamp **thời điểm tạo SQL thực tế UTC 22/12/2026 17:31:20**, tương ứng 23/12/2026 00:31:20 UTC+7. Tên tạm `20261223080000` trong các lần chạy đầu đã thay bằng identifier này, SQL bytes giữ nguyên và fresh/upgrade/focused tests chạy lại với tên cuối. Các log đầu giữ lại, không gọi đó là evidence chain cuối.

Migration chỉ tạo bảy bảng và objects tương ứng. Có BEGIN/COMMIT, `search_path=pg_catalog,public`, tên bảng/references schema-qualified, lock timeout 10s, statement timeout 60s và prerequisite #10 completed/not rolled back. Exact chain/checksum/catalog được verifier kiểm tra riêng; SQL prerequisite không thay thế preflight.

Không sửa #1–#10/checksums. Không seed/backfill, không tự lập plan cho asset cũ, không trigger sinh work/đổi lifecycle/hoàn thành period, không SECURITY DEFINER mới. RLS bật trên cả bảy bảng; revoke PUBLIC và direct client privileges trên objects mới, không cấp runtime privileges ngay trong migration. Managed/default ACL không được mặc nhiên chấp nhận; profile/preflight kiểm tra riêng.

## 7. Native constraints và indexes

35 CHECK mới, gồm positive IDs/ordinals; cursor≥0, lockVersion≥1; interval 1–1000 và DAY/WEEK/MONTH/YEAR; enum lifecycle/source/finding; nonblank codes/reasons; checklist array 1–100; measurement array; audit object snapshots và entity/action/actor pairing; Gregorian DATE range 0001–9999 và state/time metadata. Không CHECK CURRENT_DATE hoặc timezone mặc định để áp Q6.

| Invariant | Physical enforcement |
| --- | --- |
| Một plan chưa kết thúc trên asset | Partial unique `maintenance_one_open_plan`, status ACTIVE/PAUSED |
| Không trùng applicable due | Partial unique `(plan_id,due_date)` khi status<>NOT_APPLICABLE |
| Một open pause | Partial unique plan_id khi resumed_at IS NULL |
| Một non-cancelled work/period | Partial unique period_id nonnull, status<>CANCELLED |
| Revision thuộc đúng plan | Period FK `(revision_id,plan_id)` → revision `(id,plan_id)` |
| Period thuộc đúng asset/plan | Period FK `(plan_id,asset_id)` → plan `(id,asset_id)` |
| Work cùng asset với period/inspection | Hai FK ghép `(source_id,asset_id)` và source-XOR CHECK |
| Stable calendar coordinates | Unique `(plan_id,sequence_no)` và `(revision_id,occurrence_index)` |
| Preserve history | RESTRICT referential actions; runtime không DELETE/UPDATE immutable identities |

Metadata: ENDED cần endedAt/reason; COMPLETED period cần completedAt; pause resume actor/time cùng tồn tại và không ngược thời gian; assignment triple đủ hoặc trống; work state cần đúng assignment/start/complete/cancel metadata. CANCELLED không đồng nghĩa hoàn thành period.

Cross-row monotonic mapping, equality của checklist/due snapshots, pause/plan consistency và Q1–Q7 còn cần transaction/service ở bước sau. Không tuyên bố CHECK/RLS đã thực thi các quy tắc đó.

## 8. Permission Contract diff

[Contract](../../src/lib/security/permission-contract.json), [typed constants](../../src/lib/security/grants.ts), [diff evidence](evidence/MAINTENANCE-STEP-02/permission-diff.json).

**37 total / 32 ENABLED / 5 BLOCKED**, chỉ thêm:

| Permission | NVKT | NVQLTS / ASSET_MANAGER | NQL | NPT | ADMIN |
| --- | --- | --- | --- | --- | --- |
| maintenance.read | S6 | S6 | S6 | SELF | Không |
| maintenance.plan.manage | S6 | Không | Không | Không | Không |
| maintenance.progress.read | S6 | S6 | S6 | Không | Không |

S6 = ALL, DEPARTMENT_TREE, DEPARTMENT, LOCATION_TREE, LOCATION, SELF. Đây là ceiling, không phải grant; không tự cấp ALL. SELF compiler vẫn dựa current asset custodian. Không thêm bảy quyền FR-06 deferred.

Test loại ba additions và phần ceiling mới khỏi document 1.4.0, phục hồi version rồi đối chiếu hash toàn bộ JSON 1.3.0 đã pin: 34 entries cũ, roles/aliases/ceilings/semantics/reserved metadata không đổi. Provisioning/inventory/effective catalog dùng JSON động nên không cần sửa implementation. Native grant source đã kiểm tra ba quyền mới bằng runtime connection thật và inactive/revoked/expired membership/edge/grant, inactive user/role/permission.

Không sửa Authorization Engine ngoài thêm literal typed codes. Không actual provisioning trên tài khoản/database thật. Chưa có endpoint Maintenance để claim HTTP authorization.

## 9. Runtime security profile

[Spec](../security/maintenance-runtime-profile-v1.json), [SQL renderer](../../scripts/prepare-maintenance-runtime-profile.mjs), [local verifier](../../scripts/verify-maintenance-local.mjs). `sharedDeploymentApproved=false`.

| Bảng | SELECT/INSERT | UPDATE columns | Row guards |
| --- | --- | --- | --- |
| plans | Có/có | name,status,lock_version,generation_cursor_sequence_no,updated_by,updated_at,ended_at,end_reason | Chỉ old ACTIVE/PAUSED; final metadata qua CHECK |
| revisions | Có/có | Không | Append-only; không row lock history |
| periods | Có/có | revision_id,occurrence_index,due_date,checklist,status,updated_at | INSERT OPEN; UPDATE old OPEN → OPEN/NA |
| pauses | Có/có | resumed_at,resumed_by | INSERT open; UPDATE open → closed |
| works | Có/có | due_date,checklist,status,cancelled_by,cancelled_at,cancel_reason,updated_at | INSERT PERIODIC/UNASSIGNED; UPDATE unstarted PERIODIC → unstarted/CANCELLED |
| audit_logs | Có/có | Không | Append-only |
| inspections | Không/không | Không | Không policy/runtime sequence access |

Sáu identity sequence có USAGE; không inspection sequence USAGE. Không DELETE/TRUNCATE/DDL/grant option, không UPDATE ID/asset/source/sequence/code/created fields. Không mở assignment/start/complete/CONDITION workflows.

Actual runtime `ips_app_runtime_v1`: non-owner, NOSUPERUSER, NOBYPASSRLS, NOINHERIT, không owner membership. Owner `ips_migration_owner_v1`; migration/setup actor `maintenance_local_admin` chỉ trong disposable cluster. Runtime queries/negative probes dùng connection riêng, không SET ROLE/owner fallback.

Không quyền Maintenance cho PUBLIC/anon/authenticated/service_role/QR backfill/provisioner. Test-only LOGIN của các client roles cho phép negative probes; không credential/provider identity thật. Server-only RLS không cách ly user cuối: Maintenance Service sau này phải enforce permission và asset Data Scope.

Renderer không kết nối DB, không tạo/activate role, không business DML. SQL có exact localhost/port/database/session/data_directory/history/role/object/ACL guards. Trước apply local fixture kiểm tra historical #10 profile; script từ chối shared host, thiếu fingerprint, write flags và DATABASE_URL/DIRECT_URL fallback. Không biến local SQL thành shared deployable profile bằng đổi tên.

## 10. Catalog và stage compatibility

[Maintenance safety module](../../prisma/maintenance-deployment-safety.mjs), [manifest mới](../../prisma/maintenance-catalog-manifest-v1.json). Expected catalog sinh từ PostgreSQL cô lập đã migrate; không dùng shared catalog làm baseline. Fingerprint stage #11 đo thực tế:

| Object kind | Count |
| --- | ---: |
| Application tables | 26 |
| Columns | 281 |
| Constraints | 186 |
| Indexes | 118 |
| Non-internal triggers | 3 |
| Referenced application functions | 4 |
| Identity sequences | 26 |
| Policies sau local profile | 71 = historical 55 + Maintenance 16 |

Pin thêm sequence type/start/increment/min/max/cache/cycle/dependency; exact public relations/functions; owner/RLS/FORCE status; policies, table/column/function/sequence ACL; role attributes/memberships, schema/database ACL và defaults. Không pin sequence current values vào structural manifest; upgrade preservation so sánh riêng current values/is_called.

Verifier mới hỗ trợ chính xác stages #8/#9/#10/#11 và exact eleven-migration source. Native tests đã qua các stage lịch sử bằng manifests cũ. Runtime branch dùng inherited evaluator với **catalog scope gồm inspection**, nhưng **không thêm SELECT grant cho inspection**; ACL expectation tách khỏi catalog scope.

QR runner không hỗ trợ source #11: fail closed `LOCAL_CHAIN_MISMATCH`; source #10 vẫn báo `QR_STAGE_UNSUPPORTED`. Notification runner nguồn #11 fail `LOCAL_CHAIN_MISMATCH`, nguồn snapshot #10 vẫn pass. Không nới runner cũ, không tự migrate lại #9 hoặc backfill QR. Historical tests dùng exact source snapshots phù hợp stage, thay vì giả source #11 là #10.

## 11. Fresh migration results

PostgreSQL **17.12** trên Windows, Node **22.23.4**, Prisma **6.19.3**. Dedicated loopback `127.0.0.1:54329`; data directory từng run được ghi trong [catalog evidence](evidence/MAINTENANCE-STEP-02/catalog-verification.json). Không dùng Supabase hoặc database phục vụ dev app.

`ips_maintenance_fresh`: Prisma deploy đầy đủ #1–#11 từ đầu, bảy bảng rỗng; native identity/DATE/RLS/catalog xác minh. Trước profile, dedicated runtime không đọc được bất kỳ bảng/sequence Maintenance nào. Database stage #8→#9→#10 riêng kiểm tra compatibility của verifier mới. Runtime grants/positive access kiểm tra qua đường profile ở upgrade fixture bên dưới; không dùng owner để chứng minh runtime access của bare migration.

## 12. Upgrade migration results

`ips_maintenance_upgrade`: migrate #1–#9, chuẩn bị inherited local profile, migrate #10 và setup unchanged Notification delta trên cluster đã fingerprint. Old Notification renderer/guards không sửa; test-only adapter đọc spec #10 đã pin để setup đúng tên database Maintenance riêng. Verify historical runtime trước và sau upgrade.

Seed hoàn toàn synthetic: users/Auth UUID mapping, assets/model/category, QR, role/permission/grant chain; ALLOCATION/TRANSFER/RECOVERY DRAFT headers/items, asset history và inbox Notification. Đây là preservation fixtures, không phải phát notification từ nghiệp vụ thật.

Trước/sau #10→#11 so sánh **toàn bộ rows trên 19 bảng cũ**, PK/FK/column/index/trigger/function catalog, sequence last_value/is_called, history migration records #1–#10 và security metadata. Tất cả giữ nguyên; QR UUID/token và Auth mapping không đổi. Không sửa dữ liệu cũ để migration pass.

## 13. Native constraint tests

[Suite](../../tests/maintenance/database.test.mjs), [TAP cuối](evidence/MAINTENANCE-STEP-02/native-tests.tap). Dùng actual SQLSTATE và kiểm tra persisted state, không mock Prisma errors:

- Plan active uniqueness và cho plan mới sau ENDED.
- Revision number, global/local coordinates và applicable due uniqueness.
- Cross-plan revision, cross-asset plan/period/work/inspection bị từ chối; positive composite links/Prisma include hoạt động.
- Invalid interval/unit/IDs/JSON/date/lifecycle/source/assignment metadata bị từ chối.
- Open pause uniqueness, resume metadata/time; closed pause không rewrite.
- Một live work; cancelled work giữ lại, period vẫn OPEN; FK RESTRICT giữ history.
- Native rollback khi injected technical failure trong transaction foundation; không gọi đây là rollback toàn Maintenance workflow đã triển khai.

Tổng quan SQLSTATE quan sát trong lần chạy cuối nằm trong catalog evidence: **23503 (FK), 23505 (unique), 23514 (CHECK), 42501 (ACL/RLS)**. Không đổi lỗi thành SKIP.

## 14. Concurrency tests

Bốn race: plan, global period coordinate, non-cancelled work, open pause. Mỗi race dùng hai Prisma clients/transactions khác nhau. Transaction thắng giữ unique row chưa commit; observer thấy PID thua có `wait_event_type=Lock` và `pg_blocking_pids` nonempty rồi mới nhả commit. Evidence lưu backend PID/blockers/SQLSTATE.

Thua trả **23505** và rollback; final count mỗi key là một row hợp lệ. Không chỉ Promise.all trên một connection, không lấy sleep làm bằng chứng overlap. Đây là constraint concurrency; **chưa claim service optimistic concurrency/scheduler concurrency**.

## 15. Security negative tests

Actual runtime connection bị chặn UPDATE revision/audit/identity, DELETE/TRUNCATE trên cả bảy bảng; CREATE/ALTER/DROP; assignment field writes; inspection table/sequence; unsupported inserts và history row locks. Snapshot dữ liệu sau negative probes không đổi. NA period, ENDED plan, CANCELLED work và closed pause không rewrite qua allowed columns do row guards.

PostgreSQL có thể warning/no-op khi GRANT không có grant option, thay vì lỗi. Test đã xác minh anon **không nhận SELECT** và final exact profile không đổi; không báo warning đó là SQLSTATE 42501.

Native drift probes có rollback riêng: sai history checksum, unknown migration, extra table/column, extra permissive policy đều fail closed. Không sửa expected để chấp nhận drift. Verifier chỉ đọc trong READ ONLY transaction, không apply profile/migration.

## 16. Regression results và evidence

| Check | Kết quả cuối / giới hạn |
| --- | --- |
| Native Prisma validate / generate | PASS / PASS, full additive schema |
| Native PostgreSQL suite | 22 leaf cases + 1 parent PASS; 0 FAIL / 0 SKIP |
| Direct unit/regression | 122 PASS; 0 FAIL / 0 SKIP |
| Focused final subset sau canonical identifier | 13 PASS; 0 FAIL / 0 SKIP; không cộng trùng với 122 |
| Source TypeScript isolated config | PASS, src + next-env, không emit/incremental, config tạm |
| Original workspace `tsc --noEmit --incremental false` | **FAIL: 44 diagnostics trong archive snapshots**, 0 diagnostic path ngoài archive trong lần chạy này |
| Changed-file ESLint / JS syntax | PASS; không sửa config/lờ lint production |
| Git diff whitespace / candidate scan | PASS trong exact changed manifest; không phải full-history audit |

Regression trực tiếp gồm Contract/provisioning/Authorization Auth, QR authorization/unit/contracts; Notification schema/security inspector/core/API unit, allocation/movement hooks và movement core. Schema/security của QR/Notification được kiểm tra native stages #8–#10 và catalog preservation khi upgrade. Các HTTP/business suites lịch sử đầy đủ không chạy lại vì không sửa business services/routes và phải dùng stage-appropriate fixtures; không biến coverage gap này thành PASS.

[Regression log](evidence/MAINTENANCE-STEP-02/regression.txt), [Prisma output](evidence/MAINTENANCE-STEP-02/prisma-validation.txt), [source/final checks](evidence/MAINTENANCE-STEP-02/source-review.json) lưu commands/exit codes. Log các lần fixture/oracle lỗi ban đầu được giữ riêng trong regression log: startup pipe/kết nối, temp EBUSY, psql service environment, sai tham số scope, stage error expectation, renderer dùng nhầm source stage và JS legacy date parser. Không cộng FAIL cũ thành PASS; kết quả cuối chỉ áp bản source đã sửa setup/tests. Không production business/security logic bị nới để giải quyết các lỗi đó.

## 17. Historical preservation và cleanup

Hash kiểm tra 436 prior-untracked, bốn tài liệu FR-06, ba Maintenance reports lịch sử, Notification/QR evidence và local configurations không đổi. Historical migrations/manifests/profiles giữ nguyên bytes. Không dependencies/.env/Frontend/Notification Core/Permission Admin implementation bị sửa.

[Cleanup evidence](evidence/MAINTENANCE-STEP-02/cleanup.json): các database test của lần cuối đã drop, không test clients còn lại, cluster dừng. Các cluster do task tạo ở các lần thử trước cũng được kiểm tra dừng; không dừng dev server/PostgreSQL khác. Stopped cluster artifacts trong ignored archive là local diagnostics, không commit manifest. Temporary source/tsconfig staging được cleanup theo exact owned paths; không xóa historical evidence.

## 18. Blockers và deferred gates

| Nội dung | Trạng thái |
| --- | --- |
| Foundation implementation theo các test đã chạy | READY_FOR_REVIEW |
| Full workspace typecheck với archive cũ | FAIL giữ nguyên; source-isolated PASS; không sửa archive/tsconfig trong scope |
| SEC-03 / DEP-01 / DB-03 | **BLOCKED**, không remediation/approval mới |
| Permission Admin isolated | Historical **5 PASS / 9 FAIL**; không chạy live grant/revoke |
| Dedicated Permission Admin Client | **DEFERRED TO DEP-01** |
| FE expectedVersion/expectedRevisionNo agreement | **PENDING** |
| Shared deployment / Supabase migration #11 | **NOT APPROVED / NOT RUN** |

DEFERRED/NOT RUN cho các bước sau: generated/property calendar/mapping/inverse tests; end-of-month/leap-year; UTC+7/same-day pause; Q3 overdue preservation; Q5 debt gate; Q6 first k1 date validation; Q7 immediate generation; service version race và workflow rollback; scheduler crash/retry/checkpoint/fairness/bounded continuation; 11 REST APIs/Data Scope HTTP; FE integration. Không work execution/result/replacement, FR-07, retirement hook hay Maintenance Notification.

## 19. Exact changed-file manifest

Sửa sáu tracked files:

```text
prisma/schema.prisma
src/lib/security/grants.ts
src/lib/security/permission-contract.json
tests/asset-qr/authorization-postgres.test.mjs
tests/asset-qr/authorization.unit.test.mjs
tests/notifications/schema.test.mjs
```

Tạo 12 implementation/test/design/report files:

```text
prisma/migrations/20261222173120_add_maintenance_foundation/migration.sql
prisma/maintenance-deployment-safety.mjs
prisma/maintenance-catalog-manifest-v1.json
docs/security/maintenance-runtime-profile-v1.json
scripts/prepare-maintenance-runtime-profile.mjs
scripts/verify-maintenance-local.mjs
tests/maintenance/fixture.mjs
tests/maintenance/database.test.mjs
tests/maintenance/permissions.test.mjs
tests/maintenance/safety.test.mjs
docs/reports/MAINTENANCE-DECISION-LOG.md
docs/reports/MAINTENANCE-STEP-02-DATABASE-FOUNDATION.md
```

Tạo 11 evidence files, giữ local cho review; chưa stage/commit:

```text
docs/reports/evidence/MAINTENANCE-STEP-02/preservation-before.json
docs/reports/evidence/MAINTENANCE-STEP-02/exact-allowlist.json
docs/reports/evidence/MAINTENANCE-STEP-02/git-baseline.json
docs/reports/evidence/MAINTENANCE-STEP-02/prisma-validation.txt
docs/reports/evidence/MAINTENANCE-STEP-02/catalog-verification.json
docs/reports/evidence/MAINTENANCE-STEP-02/permission-diff.json
docs/reports/evidence/MAINTENANCE-STEP-02/native-tests.tap
docs/reports/evidence/MAINTENANCE-STEP-02/regression.txt
docs/reports/evidence/MAINTENANCE-STEP-02/cleanup.json
docs/reports/evidence/MAINTENANCE-STEP-02/preservation-after.json
docs/reports/evidence/MAINTENANCE-STEP-02/source-review.json
```

## 20. STEP 03 readiness và điểm dừng

Foundation đủ evidence để **review** STEP 02. Chưa có approval tự chuyển STEP 03. Cần người dùng review schema/SQL/profile, các giới hạn kiểm thử và approve lệnh Schedule Engine riêng. Business approval không đồng nghĩa FE approval hoặc shared deployment approval.

Không ghi Supabase, không migrate/backfill/provision database chung, không stage/commit/push/PR/merge. Dừng tại **MAINTENANCE_STEP_02_DATABASE_FOUNDATION_READY_FOR_REVIEW**; không tuyên bố toàn FR-06 hoặc toàn hệ thống hoàn thành.
