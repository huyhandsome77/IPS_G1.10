# FR-06 Maintenance — STEP 04: Plan Core Service & Transactional Generation

Ngày thực hiện: **23/12/2026, UTC+7**.

**MAINTENANCE_STEP_04_PLAN_CORE_SERVICE_READY_FOR_REVIEW**

## 1. Executive summary

Triển khai internal `createPlan`, `listPlans`, `getPlanDetail`, `updatePlan` và generation primitive dùng chung trong transaction. Chưa tạo API/CLI/scheduler hoặc lifecycle workflows. Chạy nghiệp vụ bằng dedicated runtime **non-owner/NOBYPASSRLS thật**, giữ nguyên STEP 02 foundation và STEP 03 engine.

Kết quả cuối: **8 unit leaf cases + 30 native leaf cases PASS; 0 FAIL / 0 SKIP**. Native TAP có thêm **1 parent**, tổng 31 entries. Regression riêng: **22 native STEP 02 leaf cases + 13 permission/safety/schema + 34 engine + 117 Authorization/QR/Notification PASS**, không cộng lại những lần chạy lặp. Source-isolated typecheck, changed-file lint/no-undef và syntax checks PASS. Đây là readiness local của STEP 04.

## 2. Baseline và preservation

| Nội dung | Baseline / kết quả |
| --- | --- |
| Branch | `feat/maintenance-plan-cycle` |
| HEAD | `ed0400fb92e92ca460a70434d23a97a78e181c08` |
| Index | Rỗng; không stage |
| Migration cuối | #11 `20261222173120_add_maintenance_foundation` |
| Contract | 1.4.0, 37 entries |
| STEP 02 | 29 exact files được bảo toàn byte-for-byte |
| STEP 03 | 18 exact files được bảo toàn byte-for-byte |
| Toàn bộ prior tracked/untracked | 977 path/hash, không mất hoặc thay đổi |
| Local configuration | Chỉ đối chiếu path/hash; không đọc giá trị vào evidence |

[Before](evidence/MAINTENANCE-STEP-04/preservation-before.json) và [after](evidence/MAINTENANCE-STEP-04/preservation-after.json) lưu preservation manifest. Giữ các thay đổi chưa commit có trước STEP 04; không coi chúng là sản phẩm mới của bước này. Không fetch/switch/reset/stash/commit/push. Không sửa báo cáo, DOCX, Decision Log hoặc evidence lịch sử.

## 3. Exact file allowlist

[Allowlist](evidence/MAINTENANCE-STEP-04/exact-allowlist.json): **21 exact paths**, gồm 7 source, 4 test/runner, 1 report và 9 evidence files. Không wildcard source/scripts/tests. Mục 23 liệt kê đầy đủ; final preservation kiểm tra các file mới ngoài allowlist.

## 4. Architecture và module responsibilities

| File trong `src/modules/maintenance/` | Trách nhiệm |
| --- | --- |
| [maintenance-plan.types.ts](../../src/modules/maintenance/maintenance-plan.types.ts) | Transaction/actor types, strict business inputs, bounds/identity validation |
| [maintenance-plan.mapper.ts](../../src/modules/maintenance/maintenance-plan.mapper.ts) | DATE/domain mapping, complete-context adapter, whitelist DTO, canonical audit JSON, error mapping |
| [maintenance-authorization.ts](../../src/modules/maintenance/maintenance-authorization.ts) | Actual grant chain, asset scope và independent asset projection |
| [maintenance-plan.repository.ts](../../src/modules/maintenance/maintenance-plan.repository.ts) | Caller-TX queries, locks, bounded loader, identity allocation, narrow persistence |
| [maintenance-audit.repository.ts](../../src/modules/maintenance/maintenance-audit.repository.ts) | Append-only audit insert với approved vocabulary |
| [maintenance-generation.service.ts](../../src/modules/maintenance/maintenance-generation.service.ts) | Internal generation primitive, persisted idempotency và cursor |
| [maintenance-plan.service.ts](../../src/modules/maintenance/maintenance-plan.service.ts) | Authorization, transaction orchestration, create/read/update workflows |

Dependency direction: service → repository → injected Prisma. Calendar/mapping/revision calculations tái sử dụng nguyên trạng engine STEP 03. Không global Prisma fallback, nested transaction, network/provider calls trong transaction hoặc import service của nghiệp vụ khác để tạo side effect.

## 5. Service/repository function contracts

| Contract | Hành vi |
| --- | --- |
| `createPlan(actor,input)` | Strict input → persisted plan/R1, immediate eligible period/work/audit; trả write DTO |
| `listPlans(actor,query={})` | Scoped/filter/count + deterministic page, derived schedule metadata |
| `getPlanDetail(actor,planId,query={})` | Scoped plan/current revision và histories phân trang độc lập |
| `updatePlan(actor,planId,input)` | ACTIVE + expected version/revision; no-op/name/calendar update nguyên tử |
| `generation.run(tx,lockedRows,assetEligible,now,horizon,options)` | Trusted internal caller; nhận TX/clock/context/catch-up/budget; trả processed/inserted/cursor/complete |
| `lockAsset`, `lockPlan`, `loadComplete` | Chỉ dùng trong caller transaction; root client bị từ chối ở write/lock helpers |
| `reserveRevisionIdentity` | Đọc actual identity mode/sequence rồi `nextval` trong TX |
| `insert*`, `remap*`, `applyUpdate`, `advanceCursor`, `audit.append` | Narrow persistence và checked affected-row counts |

IDs/version: canonical BIGINT decimal strings ở DTO/input; internal entity IDs là bigint dương ≤ PostgreSQL BIGINT. Domain coordinates bigint → Prisma Int sau bound check ≤2147483647. Service không phải HTTP handler; không nhận token hoặc tự resolve provider account. Actor phải do authentication boundary tin cậy truyền vào.

Validation: assetId, name ≤200; interval integer 1–1000; strict Gregorian date; checklist 1–100 entries, unique canonical keys, label/required/measurementRequired, không unknown fields. Update reason và expectedVersion/expectedRevisionNo bắt buộc; cấm client override actor/identity/state/cursor. Không nới Contract 1.4.0.

## 6. Domain mapping

PostgreSQL DATE ↔ canonical `YYYY-MM-DD` qua UTC midnight; không cộng UTC+7 vào DATE. Runtime timestamp → UTC+7 business date bằng engine hiện hành. Native probes kiểm tra years 0001/0099, leap/end-month dưới UTC, Asia/Ho_Chi_Minh, America/New_York, Asia/Tokyo.

Persisted `interval_unit/value`, S/K, ended timestamp, pause timestamps và work history được map sang domain views; không thêm cột. Checklist lấy đúng owning revision/period snapshot. Audit canonical JSON chuyển bigint thành string, key order ổn định, không stringify raw Prisma objects. DTO whitelist chỉ rõ trường; không trả grant/auth internals.

## 7. Complete schedule context strategy

Repository batch-load revisions/periods/pauses cho tất cả plan trong page, sau đó work history theo period IDs. Mỗi query lấy tối đa **5001**, tổng revisions + periods + pauses + works phải ≤5000. Vượt giới hạn → `VALIDATION_ERROR`; không đánh dấu truncated context là complete. Work CANCELLED vẫn tính budget và vẫn được load.

Chỉ adapter sau loader mới assert `metadataComplete=true`; engine `prepareSchedule` kiểm tra thêm identity, ownership và consistency. Native test 5001 revisions chứng minh list/detail/calendar edit fail closed, không ghi dữ liệu. Generation tính cả các rows sắp tạo vào cap. Không N+1 DB query theo từng plan/asset; preparation CPU vẫn có sorting/filtering trong bound này.

## 8. Authorization và Data Scope

`MaintenanceAuthorization` dùng `RbacAllocationPolicy(databaseGrantSource)` và **asset predicate** của scope compiler; không dùng transaction predicate FR-02. Existing AuthZ kiểm tra chain user-role/role-permission/grant, active/revoked/expired, role ceiling và scope targets.

| Operation | Permission |
| --- | --- |
| Create/update | `maintenance.plan.manage` |
| List/detail | `maintenance.read` |
| `include=asset` | `asset.read` độc lập và scope của từng asset |

NVKT chỉ thao tác khi có actual valid grant. NVQLTS/NQL/NPT/ADMIN không được manage nhờ role name hoặc invalid ceiling grant. Manage/progress không suy ra read; ADMIN không bypass. NPT SELF theo current asset custodian, không theo creator của plan. ALL/department/tree/location/tree/SELF kiểm chứng native.

Inactive/unmapped internal actor bị từ chối; authentication provider vẫn là trách nhiệm resolver bên ngoài. Thiếu permission →403; có permission nhưng resource ngoài scope/missing/deleted →404 `MAINTENANCE_NOT_FOUND`. Expected FORBIDDEN của independent asset include chỉ redacts thành null; technical errors propagate, không bị đổi thành redaction. Retired asset vẫn đọc được; create/update bị chặn.

## 9. Create plan transaction

ReadCommitted TX: runtime identity guard → authorize manage → lock asset → authorize/scope/eligibility lại → kiểm tra existing ACTIVE/PAUSED → `clock_timestamp()` → Q6 → insert plan/R1 → human CREATE_PLAN/CREATE_REVISION audits → lock plan → complete context → private generation → commit.

Plan ACTIVE, version1, cursor0 trước generation; không ended metadata. R1 revisionNo1/S1/K1, checklist snapshot và initiating actor. Code BT-/KY-/CV- dùng UUID chỉ làm business code; database identity vẫn cấp PK. Partial unique index là defense cuối; precheck và asset lock xử lý duplicate race. Mapper chỉ dịch đúng index `maintenance_one_open_plan`, không nuốt lỗi unique/FK/ACL khác.

## 10. Q6 first occurrence validation

First due luôn là k1 tính trực tiếp từ anchor/interval. First due ≥ business today mới được create; cho phép anchor trong quá khứ nếu k1 hợp lệ. Không nhảy k để hợp thức hóa k1 đã quá hạn. Native DAY/WEEK/MONTH/YEAR, today/yesterday, overflow và strict unit payload tests PASS. Clock lấy từ database sau khi đã giữ locks; không lấy today từ client hoặc Node runtime clock.

## 11. Q7 private generation primitive

Primitive không mở TX/đọc clock riêng. Caller truyền authoritative instant, horizon từ today đến tối đa today+7, catch-up boolean rõ ràng, budget1–100, trusted initiator/null. Caller phải giữ asset→plan; primitive khóa lại cùng plan và reload complete persisted context để repeated call không dùng rows cũ.

Dùng `generationEligibility`: ACTIVE/eligible, applicable, không terminal/tombstone/pause skip và không bất kỳ existing work history. OPEN period chưa work được reuse đúng snapshot; inconsistent snapshot trả409. Materialize OPEN period + PERIODIC/UNASSIGNED work, inspection/assignment/start/completion/cancellation metadata null; due/checklist khớp. Có CANCELLED history không regenerate hoặc complete period thay người dùng.

Create Q6 bảo đảm due≥D; interval tối thiểu DAY/1 nên window inclusive D..D+7 có nhiều nhất **8** occurrences. Budget100 đủ; incomplete create rollback. Native D0/D+1/D+7/D+8 tạo lần lượt 8/7/1/0. Chưa chốt hoặc triển khai large-backlog resume policy.

## 12. Cursor semantics

Cursor là highest contiguous classified sequence. Chỉ advance sau từng slot đã xử lý/classify; applicable due ngoài horizon, catch-up chưa được cho phép, chưa xử lý vì budget hoặc technical failure không được nhảy qua. Persisted NA/tombstone đã classified giữ global slot; không cấp lại identity hoặc dùng old due để tạo work mới. Exhausted budget kiểm tra cả tombstone tiếp theo, không tự báo complete.

Generation update duy nhất cursor, không tăng version/đổi updatedBy/updatedAt. ADVANCE_CURSOR chỉ thêm khi cursor thực sự đổi; repeated call không có audit thừa. Calendar PATCH reset `min(oldCursor,S−1)` trong cùng một final version update; không gọi generation ngay sau PATCH.

## 13. List/detail implementation

Filter SQL: page1–100000, limit1–100/default20, assetId/q/departmentId/locationId/categoryId/status; q chỉ plan name/code. Scope và deleted filter nằm trong database query/count. Sort createdAt desc rồi ID desc. Count/items và derived reads cùng RepeatableRead snapshot; native test có một create commit giữa count/items vẫn trả count0/items0, lần đọc sau thấy1.

Không trả toàn bộ history. Revision/pause/audit histories có page/limit riêng, deterministic order và totals từ cùng TX. Response tách current revision với historical page. `nextDueDate/dueStatus` có thể là nghĩa vụ due/overdue; `nextFutureDueDate` luôn strict future; `hasOutstandingObligations` phân biệt debt. Paused plan không tự mất due debt. Materialized/projected identity được engine merge, không tạo thêm period lúc đọc.

Asset mặc định null với assetId sẵn có; include chỉ minimal id/code/name sau independent authorization. Không trả raw asset profile. Aggregate examined budget50000, incomplete projection fail closed; không expose continuation binding, không đưa partial result thành exact total. Các view fields ở đây là internal service contract, chưa chốt HTTP wire contract.

## 14. Update plan và revision application

Locate scoped plan → asset lock → plan lock → reauthorize/current asset scope → ACTIVE/non-retired → expected version/revision → DB clock. State conflict được xét trước stale conflict sau khi resource đã được phép nhìn thấy.

No-op giữ nguyên rows/version/time/audit; reason không tự tạo thay đổi. Name-only tăng version đúng1, không thêm revision. Calendar/checklist edit dùng pure `proposeRevision`, append revision thực, apply periods theo exact `updateOrder`, chỉ update UNASSIGNED/ASSIGNED work due/checklist. Affected row count khác1 rollback; không fake status/date, đổi identity hoặc sort ID để xử lý collision.

Due/overdue prefix, COMPLETED/started history, inherited NA và cancelled work snapshots được giữ nguyên. Future started/completed suffix bị từ chối atomically. Assignment metadata không sửa. Checklist-only vẫn là revision; name+schedule cùng request chỉ tăng version1. Remap dùng canonical date string::date và GREATEST timestamp để không làm updated_at sớm hơn created_at có microseconds.

Native transient collision old due của blocker được dời trước, giữ period/work IDs. Native malformed/reversed collision context bị từ chối trước persistence. Một permutation cycle thực sự không thể hình thành từ hai dãy applicable due tăng nghiêm ngặt cùng global order; wrapper không nới invariant để cố tạo cycle. Engine giữ cycle guard; không dùng fake engine proposal để chứng minh production path.

## 15. Database-generated revision identity strategy

Create R1 dùng identity default. Khi update cần candidate revision ID trước pure proposal: kiểm tra catalog `attidentity='d'` và actual sequence `public.maintenance_plan_revisions_id_seq`, gọi `nextval` bằng quyền USAGE đã duyệt rồi insert chính ID vừa được PostgreSQL cấp trong cùng TX. Không client/random/max(id)+1, không thêm sequence/role/grant.

PostgreSQL sequences không transactional: rollback có thể để gap; business/audit rows vẫn phải rollback toàn bộ. Không chỉnh sequence để lấp gap hoặc sửa checksum. Native test nâng sequence bằng owner **fixture setup** lên 9007199254740993 rồi business runtime create/update giữ nguyên exact IDs/foreign keys/audit JSON trên MAX_SAFE_INTEGER.

## 16. Locking order và optimistic concurrency

Mutation order asset→plan→period/work remap theo dependency order. Các service mới cùng primitive dùng chung asset/plan lock boundary. Không lock append-only revision/audit tables bằng owner workaround. grant source dùng existing shared chain locks; asset scope được query lại sau locks.

Version/revision precondition kiểm tra trong lock; final UPDATE WHERE id/ACTIVE/version và affected-row count1. Runtime transactions không fallback owner; repository assert actual role, non-super/non-bypass/non-inherit/non-owner-membership. Reads dùng RepeatableRead; writes ReadCommitted với lock rechecks. Đây không phải declaration rằng các future scheduler/execution callers đã implement locking protocol.

## 17. Audit implementation

Human actions: CREATE_PLAN, CREATE_REVISION, RENAME_PLAN, CHANGE_SCHEDULE, RESCHEDULE_PERIOD, RESCHEDULE_WORK. System actions MATERIALIZE_PERIOD/GENERATE_WORK/ADVANCE_CURSOR dùng actorId null theo CHECK vocabulary; không gán initiating human vào system actions để vượt constraint.

Audit có assetId/planId/entityType/entityId, before/after snapshots, reason khi workflow cung cấp, DB-derived time; bigint JSON strings. Chỉ INSERT, nằm trong chính business TX; audit failure rollback nghiệp vụ. Name/no-op/version semantics được native assertions kiểm chứng. Không thêm audit action/constraint mới.

## 18. Native PostgreSQL test results

[Native TAP](evidence/MAINTENANCE-STEP-04/native-tests.tap), [preflight](evidence/MAINTENANCE-STEP-04/runtime-preflight.json), [unit TAP](evidence/MAINTENANCE-STEP-04/unit-tests.tap).

```powershell
node --test tests/maintenance/plan-core.unit.test.mjs
node --test --test-concurrency=1 tests/maintenance/plan-core.postgres.test.mjs
```

Exit0 cả hai: **8 unit leaf, 30 native leaf**, native có1 parent. Không FAIL/SKIP/cancelled. Four-unit create, Q6/Q7, all scope families/grant-chain states, reads/history/debt, no-op/name/calendar/snapshot, transient collisions, inherited tombstones, canceled/started/completed history, budget, actual DATE round-trip, runtime negative writes và large identities đều được kiểm tra. Loops/SQL probes không cộng thêm leaf counts.

Isolated loopback PostgreSQL port54329; database/data_directory được fingerprint trước test. Apply chính migration chain #1–#11 và approved local stage profile; verify exact native manifest trước business operations. Owner chỉ setup/inspect synthetic fixtures và mô phỏng independent asset mutation; không dùng owner để chứng minh service operation thành công.

## 19. Concurrency evidence

[Regression JSON](evidence/MAINTENANCE-STEP-04/regression.json) chứa actual backend PIDs, wait_event_type Lock, pg_blocking_pids và transaction outcomes cho **5 contention scenarios**:

| Scenario | Actual result |
| --- | --- |
| Hai create cùng asset | Success / ACTIVE_PLAN_EXISTS; 1 plan, 8 works |
| Hai rename cùng version | Winner persisted / REVISION_CONFLICT; version2/revision1 |
| Rename cạnh tranh calendar | Rename winner / REVISION_CONFLICT; không thêm stale revision |
| Hai private generation | Tổng8 works, 8 GENERATE_WORK audits; không duplicate |
| Asset department đổi trong lúc update đợi lock | Moved scope / MAINTENANCE_NOT_FOUND; version vẫn1 |

Hai independent runtime clients/backend PIDs và deterministic barriers, có database lock observation. Không dùng Promise.all trên một connection làm chứng cứ concurrency. Count/items concurrent create là test snapshot riêng, không cộng thành lock-contention scenario thứ6. Chưa triển khai scheduler concurrency.

## 20. Rollback evidence

Native test inject **9 fault boundaries**: sau plan/revision/period/work/audit/cursor writes; sau remap period thứ2; sau work remap đầu tiên; sau final plan UPDATE. Mỗi lần so exact JSON rows của đủ7 Maintenance tables trước/sau, gồm version/cursor/audit; tất cả byte-equivalent. Final-update failure còn chứng minh version update đã thực hiện vẫn rollback được.

Không so sequence state như business rows: identity gaps hợp lệ sau rollback. Không catch FK/ACL/unrelated unique để biến rollback thành success. Failed generation/revision không để orphan business rows hoặc audit mô tả thay đổi chưa commit.

## 21. Runtime security verification

Actual dedicated `ips_app_runtime_v1`: non-owner, NOSUPERUSER, NOBYPASSRLS, NOINHERIT, không owner-role membership. Native profile verification và all business create/read/update/generation PASS. Negative SQL probes trả **42501** cho revision/audit update, identity update, assignment write, inspection table/sequence, DELETE, TRUNCATE và CREATE TABLE. Owner-injected service bị chặn AUTHORIZATION_NOT_CONFIGURED.

Không đổi RLS/ACL/sequence/default privileges/managed-service roles để làm test pass. Các table/column policies/privileges vẫn là approved local STEP 02 profile, được exact stage inspector kiểm tra. Không RLS bypass; không SECURITY DEFINER mới. Authentication/network/HTTP security chưa được nghiệm thu thông qua internal service tests.

## 22. Regression và source checks

```powershell
node tests/maintenance/plan-core-regression.mjs
node tests/maintenance/plan-core-regression.mjs --related-only
```

Runner mới copy source/test dependencies vào disposable snapshot; không copy .env hoặc local Postman credentials. Historical suites có fixed evidence output paths nên chạy trong snapshot rồi thu output vào STEP 04, không overwrite evidence STEP 02/03. `--related-only` chạy lại riêng nhóm cần sửa packaging dependency.

| Suite cuối | Leaf PASS | Parent | FAIL / SKIP |
| --- | ---: | ---: | --- |
| STEP 02 native fresh #1–#11/upgrade #10→#11/security/drift | 22 | 1 | 0 / 0 |
| STEP 02 permission/safety + Notification schema | 13 | 0 | 0 / 0 |
| STEP 03 fixed/generated/TZ/performance | 34 | 0 | 0 / 0 |
| Relevant Authorization/Asset QR/Notification unit/contract | 117 | 0 | 0 / 0 |

STEP 03 gồm31 fixed +3 generated/performance; 10000 calendar samples/1000 revision scenarios và4 child timezone probes không cộng vào leaf count. Không cộng repeated runs vào tổng.

Hai initial related snapshot attempts có116PASS/1FAIL vì thiếu lần lượt Backend-Authorization collection và auth-profiles.json. Chỉ sửa runner dependency copies, giữ nguyên historical assertions/source. Final related-only exit0/117PASS; các attempt FAIL và stderr/commands vẫn lưu trong regression.json, không đổi nhãn thành PASS. Lệnh full runner lần đầu exit1 do packaging này; từng nhóm database/engine khi đó đều exit0.

[Source checks](evidence/MAINTENANCE-STEP-04/source-checks.json) lưu exact commands/exit codes: source-isolated `tsc --noEmit` qua config tạm extends tsconfig gốc, changed-file ESLint/no-undef, JS syntax, diff --check, candidate secret scan và documentation links. Config tạm đã xóa. **Full workspace typecheck NOT RUN**; 44 archive diagnostics là historical STEP 02 result, không được tuyên bố đã sửa. Không build/install/Prisma generate/HTTP server startup hoặc full legacy suite trong bước này; schema/profile/dependencies không đổi. Không đủ căn cứ nâng readiness toàn hệ thống.

## 23. Exact changed-file manifest

**21 files mới, 0 existing files sửa trong STEP 04**; sáu tracked modifications đang thấy là STEP 02, không chạm đến.

```text
src/modules/maintenance/maintenance-plan.types.ts
src/modules/maintenance/maintenance-plan.mapper.ts
src/modules/maintenance/maintenance-authorization.ts
src/modules/maintenance/maintenance-plan.repository.ts
src/modules/maintenance/maintenance-audit.repository.ts
src/modules/maintenance/maintenance-generation.service.ts
src/modules/maintenance/maintenance-plan.service.ts
tests/maintenance/plan-core.fixture.mjs
tests/maintenance/plan-core.unit.test.mjs
tests/maintenance/plan-core.postgres.test.mjs
tests/maintenance/plan-core-regression.mjs
docs/reports/MAINTENANCE-STEP-04-PLAN-CORE-SERVICE.md
docs/reports/evidence/MAINTENANCE-STEP-04/preservation-before.json
docs/reports/evidence/MAINTENANCE-STEP-04/exact-allowlist.json
docs/reports/evidence/MAINTENANCE-STEP-04/native-tests.tap
docs/reports/evidence/MAINTENANCE-STEP-04/unit-tests.tap
docs/reports/evidence/MAINTENANCE-STEP-04/regression.json
docs/reports/evidence/MAINTENANCE-STEP-04/source-checks.json
docs/reports/evidence/MAINTENANCE-STEP-04/cleanup.json
docs/reports/evidence/MAINTENANCE-STEP-04/preservation-after.json
docs/reports/evidence/MAINTENANCE-STEP-04/runtime-preflight.json
```

## 24. Cleanup evidence

[Cleanup](evidence/MAINTENANCE-STEP-04/cleanup.json): owned test databases dropped, clients disconnected, isolated PostgreSQL stopped, final owned cluster files removed; không stop process của người dùng. [Regression artifact](evidence/MAINTENANCE-STEP-04/regression.json) lưu cleanup của historical native snapshot và xác nhận snapshot/junctions được dọn; node_modules/PG binaries dùng lại, không cài/copy database credentials.

Junctions được unlink trước recursive cleanup; absolute paths/basename được kiểm tra chỉ thuộc disposable archive target. Historical evidence/profile/manifests và local configuration hashes giữ nguyên. Các cluster logs/data của những development attempts trước có thể còn trong ignored archive, đều đã stop; không đưa vào candidate files và không xóa tài nguyên không chứng minh ownership.

## 25. Blockers và STEP 05 readiness

Không phát hiện foundation/engine defect cần thay STEP 02/03 hoặc privilege gap cần thay profile để hoàn tất local STEP 04. Bốn internal service operations và private generation **READY_FOR_REVIEW** trong phạm vi được duyệt. Cần review riêng trước STEP 05; HTTP parsing/token resolver/controller/response contract chưa triển khai, không suy từ service tests thành HTTP authorization PASS.

Giữ **SEC-03, DEP-01, DB-03 BLOCKED**; Permission Admin historical **5 PASS / 9 FAIL**, Dedicated Client **DEFERRED TO DEP-01**. Full repository/production/shared deployment/FE chưa được duyệt. Không hoàn thành toàn FR-06, Q2–Q5 lifecycle workflows, scheduler, work execution/assignment/replacement, FR-07/retirement hoặc Maintenance Notification.

Không ghi Supabase; không thay migration #1–#11, schema, Contract, security profiles, dependencies, .env hoặc Frontend; không stage/commit/push/PR/merge. Dừng tại **MAINTENANCE_STEP_04_PLAN_CORE_SERVICE_READY_FOR_REVIEW**, không tự chuyển STEP 05.
