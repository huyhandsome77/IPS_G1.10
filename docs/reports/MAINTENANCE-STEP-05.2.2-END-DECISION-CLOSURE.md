# FR-06 Maintenance — STEP 05.2.2: End Architecture Decision Closure

Ngày ghi nhận: **23/12/2026, UTC+7**.

**MAINTENANCE_STEP_05_2_2_BLOCKED_PENDING_DECISION**

## 1. Executive summary

Đã ghi nhận technical direction **C-first trong READ COMMITTED với mandatory asset→plan locks**, chốt **migration#12 Resume-only**, defer durable/async End và giữ atomic set-based future mutations là direction được duyệt. Không có vòng architecture research hoặc prototype mới.

**BA temporary overflow acceptance vẫn PENDING_EXPLICIT_USER_CONFIRMATION**: chỉ thị hiện tại không chứa xác nhận BA cụ thể. Theo mục2/15 của chính chỉ thị STEP05.2.2, chưa được đề xuất READY_FOR_SCHEMA_REVIEW. Resume-only schema scope đã rõ; E-A01 chưa fully resolved, E-W01 production acceptance OPEN. Không tự chuyển STEP05.3 hoặc tạo SQL.

Đính chính evidence: final **11 native experiments**, không phải10 ghi tại mục24 báo cáo trước; final **14 design leaf tests**,1000 generated contexts. Đây là evidence lịch sử của feasibility, không kết quả chạy mới hoặc production acceptance. Không sửa historical report/evidence.

## 2. Baseline preservation và nguồn

| Actual inventory trước edits | Kết quả |
| --- | --- |
| Branch / HEAD | `feat/maintenance-plan-cycle` / `ed0400fb92e92ca460a70434d23a97a78e181c08` |
| Paths | **1047**, đo bằng Git inventory; không dùng expected1047 thay measurement |
| Index | Rỗng |
| Chain | Exact#1–#11, cuối `20261222173120_add_maintenance_foundation`;11 source checksums khớp manifest |
| Contract | 1.4.0,37 entries; không sửa |
| Stage11 manifest | 26 tables/281 columns/186 constraints/118 indexes/3 triggers/4 referenced functions; đây là manifest lịch sử, không live DB scan mới |
| Profile | `ips-maintenance-runtime/1.0.0`, local-only; SHA-256 khớp manifest; historical native before/after71 policies PASS |
| Allowlist | **9 paths:1 append-only existing +8 new**; lập trước edits |

[Before](evidence/MAINTENANCE-STEP-05.2.2/preservation-before.json), [allowlist](evidence/MAINTENANCE-STEP-05.2.2/exact-allowlist.json), [after](evidence/MAINTENANCE-STEP-05.2.2/preservation-after.json) lưu actual path/hash. Local configs chỉ đối chiếu hashes.1035 prior paths và12 STEP05.2.1 paths đều thuộc protected baseline; Decision Log là ngoại lệ append-only duy nhất được user cho phép.

Đối chiếu AGENTS, [FR06 §16](YeuCauChucNang_QuanLyBaoTri.md), Q1–Q7/D-B01–04/D-T01–04/D-A01–04 trong [Decision Log](MAINTENANCE-DECISION-LOG.md), các phần schema/operation/transaction của [STEP05.1](MAINTENANCE-STEP-05.1-RESUME-SCALABILITY-DESIGN.md), producer/binding/purpose và gate trong [STEP05.2](MAINTENANCE-STEP-05.2-RANGE-ENGINE.md), proof/overflow/durable candidate/final mutation/approval boundary trong [STEP05.2.1](MAINTENANCE-STEP-05.2.1-GLOBAL-END-ASSESSMENT-DESIGN.md), proposed Resume allowlist, actual migration11/profile/catalog cùng native-results/verification/TAP. Không chỉ lấy executive summaries. Các nội dung đã đọc ở bước trước được đối chiếu source/hash; không mở lại research A/B/C.

## 3. Evidence reconciliation

[Reconciliation JSON](evidence/MAINTENANCE-STEP-05.2.2/evidence-reconciliation.json) ghi source hashes, exact cases/counts, chain/profile comparison và historical verification.

| Loại evidence STEP05.2.1 | Final được ghi nhận | Không cộng vào final |
| --- | --- | --- |
| Design TAP | **14 leaf PASS,0 parent/FAIL/SKIP/cancelled** | Initial run13 PASS là previous execution; không13+14 |
| Generated contexts | **1000**,seed86048769;500 ACTIVE/500 PAUSED;200 negative/800 blocked;0 discarded | Không1000 TAP test cases |
| Native experiments | **11/11 PASS**, final process exit0, `native-results.json.native.cases.length=11` | Previous attempts7 và10; embedded previous history có duplication, không recursive sum |
| Stage/profile | Historical before/after stage11,71 policies PASS | Không stage12 test hoặc live verification mới |
| Cleanup | Historical final DB dropped, clients0, cluster stopped/removed, snapshot removed | Không khởi tạo resource mới trong STEP05.2.2 |
| Production implementation acceptance | **NOT RUN/NOT ACCEPTED** | Prototype PASS không phải End/Resume acceptance |

Nguồn quyết định count: top-level `native.cases` của [native-results](evidence/MAINTENANCE-STEP-05.2.1/native-results.json) và final `nativeCommands` của [verification](evidence/MAINTENANCE-STEP-05.2.1/verification.json) đều11. Executive summary/mục16 đúng; mục24 của historical report còn10 là stale narrative. Ghi corrected final11 tại đây, **không sửa bytes lịch sử để che discrepancy**.

Native loader collect narrow pages vào arrays/maps; **bounded-memory streaming chưa được chứng minh**. Generated contexts, assertions, repeated runs và native experiments là các đơn vị khác nhau. Không chạy lại suite để tạo một final count mới trong bước decision closure.

## 4. Final decision register

Nguồn tất cả quyết định mới: chỉ thị STEP05.2.2 do user cung cấp; không independent BA signature/email hoặc FE acknowledgement mới.

| Decision | Recorded status | Closure boundary |
| --- | --- | --- |
| E-T01 | **APPROVED** | C-first optimized global proof, không thay Q5/calendar identity |
| E-T02 | **APPROVED** | READ COMMITTED + mandatory asset→plan writer locks |
| E-A03 | **APPROVED_PARTIAL** | Common ordering/live Resume guard; End cross-table implementation deferred |
| E-A04 | **APPROVED** | #12 chỉ Resume Database Foundation |
| E-W01 | **APPROVED_DIRECTION** | Atomic set-based future effects; production acceptance **OPEN** |
| E-A02 | **DEFERRED** | Durable End schema/checkpoints/lease/ACL/RLS |
| E-B01 | **DEFERRED** | Async End assessment/writer freeze |
| E-I01 | **PENDING** | API/FE contract |
| BA temporary overflow | **PENDING_EXPLICIT_USER_CONFIRMATION** | Không suy từ Q5/D-B01–04 |
| E-A01 | **OPEN — technical directions recorded** | Chưa accepted operating envelope/overflow và native implementation acceptance |

Chỉ append các quyết định/trạng thái user chốt và các giới hạn tương ứng vào Decision Log; không rewrite historical approvals. Q1–Q7, D-B01–04, D-T01–04, D-A01–02 giữ approved scope. D-A03 API/FE pending, D-A04 scheduler deferredSTEP06. STEP05-GATE-01 chưa closed.

## 5. Final C/A implementation contract

Contract đã chốt về kỹ thuật, chưa implementation:

1. Actual authentication/permission/Data Scope; scoped locate rồi runtime guard, asset→plan locks và resource/authorization recheck. State conflict trước stale version/revision conflict; fresh authoritative UTC+7 business date sau lock.
2. Targeted positives: global PERIODIC IN_PROGRESS qua periods của plan, mọi due date kể cả future; OPEN applicable due≤D; relevant live-work/identity/snapshot inconsistency. Không join live works để làm biến mất OPEN+CANCELLED-only debt.
3. Complete revision chain, latest same-S owner, S/K/rank của inherited NA, materialized period membership và stored historical mapping. Không lấy latest revision riêng hoặc COUNT equality thay exact identity set.
4. Narrow keysets với complete range/sentinels, exact timestamp keys có microseconds, exact pause union `(P,R]` ưu tiên Q3. Detect virtual missing applicable due/overdue obligations trong gaps; không chỉ absence of OPEN rows.
5. Private certificate **transaction-bound**: root plan/asset/state/version/revision-chain/date/complete domains/writer consistency; chỉ trusted producer sau actual traversal. Không public constructor từ arbitrary flags, không client capability, không reuse ngoài originating TX. Resume proof không phải End certificate.
6. Giữ legacy `assessEndObligations`, signatures và cap5000 cho existing callers. Tái sử dụng calendar/mapping helpers, không second calendar engine hoặc truncated context giả complete. Generation cursor không completion cursor.
7. Fresh time/authorization/IN_PROGRESS recheck và date-delta coverage trước final mutation; no stale certificate hoặc kết luận từ calendar exhaustion. Conforming writers phải dùng cùng lock order; unsupported writer path là integration blocker.

STEP05.4 sẽ làm narrow global End fact producer; STEP05.6 tích hợp C/A End. Không dùng durable Resume operation làm End operation hoặc persist End certificate qua requests.

## 6. Overflow behavior và BA status

C/A không chứng minh arbitrary physical history hoàn tất dưới fixed transaction budget. Nếu không hoàn tất proof/preflight hoặc vượt resource budget: **không End, không partial future cancellation, không version increment/success audit/fake complete certificate; persisted business state giữ nguyên**. Technical error vẫn rollback/propagate đúng convention, không catch transaction đã aborted rồi tiếp tục.

Đây là safety behavior. Không phê duyệt permanent rejection, maximum lifetime history cap, unlimited retry-from-zero hoặc coi retry luôn sẽ tiến triển. Không tự chọn production row cap/timeout từ512/5000/100/8MiB/30s candidate values hay kết quả feasibility.

**BA confirmation chưa có.** Đã yêu cầu user cung cấp đúng nội dung/phạm vi nếu BA đã xác nhận; khi chưa có thì giữ PENDING và trạng thái BLOCKED theo mục15 chỉ thị. Không hỏi lại Q5; xác nhận cần thiết chỉ về temporary resource-limit handling/supported operating envelope. Nếu benchmark implementation không đạt supported workload, mở lại E-A01 để review B hoặc phương án khác; không tự enable deferred B.

## 7. Durable End deferral

Không đưa vào implementation/#12: `maintenance_end_operations`, End checkpoint/lease/metadata epoch/writer freeze/async API/operation audit actions/runtime ACL-RLS hoặc placeholder fields/tables. Không fake pause ID, nullable pause binding hoặc generic workflow trên Resume table để phục vụ End.

Candidate B tại STEP05.2.1 giữ nguyên làm future reference, gồm cả lease discussion; **không copy lease/EXPIRED phase sang Resume schema**. Nếu B cần về sau, phải BA+architecture approval và additive migration riêng; không tự tạo#13. Live Resume guard hiện được chốt, còn End cross-table implementation deferred vì chưa có End operation table.

## 8. E-W01 atomic write contract

Chọn E-W01-A **direction**, production acceptance OPEN. Future implementation phải:

- Preflight exact affected identity/state set, row/audit byte cost và transaction budget trước writes; horizon7 days không chứng minh mọi persisted future tail nhỏ.
- Conditional set-based cancellation của eligible future unstarted PERIODIC works và exclusion của future OPEN periods; không immutable identity mutation/history deletion hoặc xử lý CONDITION work ngoài plan.
- Dùng RETURNING để lấy/verify exact affected identities và counts; bulk insert audits từ correct before/after facts đã khóa, reason/actual actor/server time. Không ghi audit “success” cho rows không update.
- Cùng transaction với terminal ENDED, version tăng đúng1, final audit; lỗi tại bất kỳ boundary rollback toàn final transaction. Không commit cancellation từng phần trước End.

Native implementation benchmark/failure injection/large future tail review tại STEP05.7 mới xét E-W01 acceptance. B assessment không phải fallback để commit partial future effects. End từPAUSED giữ pause resumedAt/resumedBy NULL; effective end đọc từ endedAt, không fake Resume.

## 9. Exact migration#12 scope — Resume Database Foundation

Blueprint chi tiết bằng máy đọc tại [resume-schema-blueprint.json](evidence/MAINTENANCE-STEP-05.2.2/resume-schema-blueprint.json). Phạm vi dựa đúng STEP05.1 §15 và approvals D-B01–04/D-T01–04/D-A01–02; đây là blueprint để schema review, không Prisma model/migration thực thi.

### 9.1. Một bảng,23 columns, giữ nguyên Resume semantics

| Columns | Kiểu / invariant |
| --- | --- |
| id | BIGINT GENERATED BY DEFAULT AS IDENTITY,PK,positive |
| plan_id,pause_id,revision_id | BIGINT NOT NULL,positive; binding bắt buộc, không nullable/fake pause |
| initiated_by | BIGINT NOT NULL FK users; immutable initiator, không buộc final/cancel actor phải là initiator |
| base_lock_version,row_version | BIGINT NOT NULL≥1; base immutable, row_version CAS bắt đầu1 |
| revision_no | INTEGER NOT NULL>0; immutable, service đối chiếu actual revision |
| original_generation_cursor | INTEGER NOT NULL≥0; immutable, không cursor hoàn thành nghĩa vụ |
| debt_frontier_sequence_no | INTEGER NULL khi chưa verify; nếu có≥originalC; cần giá trị từ PREPARING trở đi, trừ CANCELLED từ VERIFYING có thể chưa có |
| classified_through_sequence_no | INTEGER NOT NULL≥originalC; checkpoint monotone theo validated proof, không live plan cursor |
| phase | VARCHAR(24) NOT NULL: VERIFYING/PREPARING/CLASSIFYING/READY/COMPLETED/CANCELLED |
| pause_business_date | DATE NOT NULL trong0001..9999; immutable từ actual pausedAt UTC+7 |
| classification_as_of_date | DATE NULL trước certificate, sau đó monotone; READY/COMPLETED cần date đã chứng minh; không timestamp Resume do client chọn |
| verification_cursor | JSONB NOT NULL object≤16KiB; keyset/rank/pause carry có version, không full history |
| context_certificate | JSONB NULL/object≤16KiB; complete ranges/sentinels/binding; READY/COMPLETED cần valid certificate, không hash-only assertion |
| prepared_pair_count | BIGINT NOT NULL DEFAULT0≥0; metric, không obligation completion/cursor |
| created_at,updated_at | TIMESTAMPTZ(6) NOT NULL; updated≥created, actual DB time |
| finished_at | TIMESTAMPTZ(6) NULL với live phases; COMPLETED/CANCELLED bắt buộc≥created |
| cancelled_by,cancel_reason | BIGINT FK users/TEXT nullable; CANCELLED cần cả actor dương/reason trim1..2000; phase khác NULL |
| final_cursor_sequence_no | INTEGER NULL trừ COMPLETED; COMPLETED cần≥originalC, actual proof/live cursor equality kiểm tra trong final TX |

Không thêm asset_id, resume reason column, lease/expiry/epoch/End state/permission. Asset root lấy qua plan; actual cancel/final actor và command reason lưu trong existing audit contract ở transaction tương ứng, không sửa historical initiator. Chỗ đưa reason qua wire vẫn thuộc D-A03/E-I01; schema này không tự chốt API.

Initial INSERT: phase VERIFYING, row_version1, classified_through=originalC, prepared_pair_count0; frontier/classification date/certificate/final/cancel metadata chưa có. verification_cursor là initial versioned object hợp lệ. Prisma representation dự kiến một MaintenanceResumeOperation model và inverse relations trên Plan/Revision/Pause/User; native validate/generate là gate, không bỏ composite FK nếu ORM representation gặp lỗi.

Operation phases giữ VERIFYING→PREPARING→CLASSIFYING→READY→COMPLETED; allowed cancellation ở mọi live phase; READY có thể quay CLASSIFYING khi cần date/window refresh. Terminal rows không sửa. Đây là operation progress, plan vẫn PAUSED/V0/liveC0 trong preparation. Chỉ final complete Resume mới close actual pause, ACTIVE/V+1/liveCfinal và atomic audits. Cancel/failure chỉ rollback current TX, giữ legitimate retained pairs đã commit theo D-B03; không sinh future work/execution/replacement khi PAUSED.

### 9.2. Physical constraints, indexes và JSON boundary

Năm FKs RESTRICT update/delete: plan_id→plans.id; (pause_id,plan_id)→pauses(id,plan_id); (revision_id,plan_id)→revisions(id,plan_id); initiated_by→users.id; cancelled_by→users.id. **Delta bắt buộc trên existing table:** thêm UNIQUE(id,plan_id) tên review `maintenance_pauses_id_plan_key`; revision composite target `maintenance_revisions_id_plan_key` đã có ở#11. FK không chứng minh pause còn open/current revision/baseV; service phải kiểm tra sau locks.

PK identity sequence `public.maintenance_resume_operations_id_seq`, mode BY DEFAULT đúng nền tảng hiện hành. Partial unique review name `maintenance_resume_one_live_operation` trên(plan_id) cho bốn live phases; index `maintenance_resume_plan_created_id_idx` trên(plan_id,created_at,id). Không thêm unrelated tombstone/End/work index. Chỉ constraint/index vật lý trong additive#12; không sửa SQL#11.

CHECK scope: positive IDs/version/coordinates; phase enum; nullable frontier/date/certificate trước completion; exact terminal/cancel/final metadata; Gregorian DATE bounds; nonnegative metric; JSON object và **octet_length(jsonb_value::text)≤16384** trong UTF8, không compressed storage size. Không CHECK CURRENT_DATE hoặc check cross-table queries. CASE/explicit NULL predicates phải loại lách CHECK bằng SQL UNKNOWN, nhất là terminal metadata.

JSON envelope để typed producer/consumer review: `schemaVersion:1`, stage, bounded position/carry trong verification_cursor; context_certificate có schemaVersion/binding/coverage/sentinels. Position chứa canonical revision/global/period/pause keys; carry chứa current owner/rank/previous applicable date/merged pause boundary và unfinished subscan. IDs BIGINT dùng canonical strings, coordinates PG Int, dates canonical; timestamp key giữ microseconds. Fixed shape/unknown-field rejection và binding validation thuộc STEP05.4/05.5; foundation chỉ lưu object/byte/phase safety, không dùng JSON từ client tự chứng nhận completeness. **Không đặt stage-specific payload thành schema-changing dependency hoặc thêm columns ngoài proposal để dự phòng.**

SQL CHECK bảo vệ shape/size/state; monotone progress, CAS affected count1, actor rights, exact proof provenance và cross-row plan/pause/revision equality là service obligations. Không tuyên bố foundation đã enforced durable protocol chỉ nhờ table/JSON.

### 9.3. Resume audit delta và column ACL/RLS

Approved semantic scope của delta: **begin preparation, advance bounded verification/preparation/classification, cancel preparation**, entity PLAN; operationId/progress nằm trong bounded audit JSON. Exact SQL spellings đề xuất để review representation: `BEGIN_RESUME_PREPARATION`, `ADVANCE_RESUME_PREPARATION`, `CANCEL_RESUME_PREPARATION`. Không gọi các literal chưa có trong source là SQL đã được triển khai/duyệt riêng. Không có quyết định nghiệp vụ mới ở cách đặt tên này.

Additively extend `maintenance_audit_logs_action_check` trong#12, giữ mọi historical action. New operation actions có actual authenticated actor; actor CHECK hiện hành đã yêu cầu non-null cho actions ngoài ba system actions nên **không nới actor CHECK**. Giữ MATERIALIZE_PERIOD/GENERATE_WORK/ADVANCE_CURSOR actor NULL và existing final RESUME_PLAN/CLOSE_PAUSE semantics; không End-specific action hoặc Maintenance Notification mới. TS audit union/service changes thuộc bước implementation tương ứng, không STEP05.3 foundation.

| Runtime `ips_app_runtime_v1` | Exact proposed boundary |
| --- | --- |
| Owner/RLS | Existing migration owner `ips_migration_owner_v1`; new table ENABLE RLS; không new identity/SECURITY DEFINER |
| SELECT | Server-only read policy; Backend vẫn kiểm tra current permission/scope |
| INSERT | Chỉ initial VERIFYING/row_version1 và consistent initial progress, chưa final/cancel metadata |
| UPDATE13 columns | `row_version,debt_frontier_sequence_no,classified_through_sequence_no,phase,classification_as_of_date,verification_cursor,context_certificate,prepared_pair_count,updated_at,finished_at,cancelled_by,cancel_reason,final_cursor_sequence_no` |
| Immutable columns | id,plan_id,pause_id,revision_id,initiated_by,base_lock_version,revision_no,original_generation_cursor,pause_business_date,created_at |
| Row policies | USING old live phases, WITH CHECK allowed live/terminal states; terminal immutable, exact field CHECKs |
| Sequence | USAGE duy nhất trên new identity sequence; không SELECT/UPDATE sequence để sửa giá trị |
| Deny | Không DELETE/TRUNCATE/DDL/GRANT OPTION/table-wide UPDATE; không access mới cho PUBLIC/anon/authenticated/service_role/QR backfill/provisioner |

Không thêm period/work privileges: existing structural INSERT chưa phải authorization cho preparation khi PAUSED; STEP05.5 dùng explicit approved purpose/auth/operation binding. Backend live Resume guard/common asset→plan→operation ordering là mandatory future writer integration; #12 table/profile không tự enforce mọi caller. Deferred End không kéo theo check against nonexistent End table.

### 9.4. Stage12 exact catalog và stage11 preservation

New Resume manifest/profile/safety tooling phải pin exact #1–#12 source/history/checksums, identity/FKs/CHECK/index/policy/owner/RLS/column+table+sequence ACL/default ACL/role memberships và all objects. Source chain hoặc catalog/security drift fail closed; không widening guard nhận migration tùy ý.

Stage11 manifest/profile và migrations#1–#11 giữ bytes. Compare old object scope chỉ cho phép **enumerated additive pause UNIQUE và audit action CHECK delta**, còn old data/catalog/QR/Auth/Notification/security không đổi. New stage exact fingerprint sinh từ isolated native migration sau approval, không sửa stage11 hash để hợp thức hóa stage12. Stage-aware readers phải hỗ trợ rõ hoặc dừng an toàn; không chạy lại QR migration/backfill.

**Không phát hiện nhu cầu đổi Resume semantics hoặc thêm End schema để định nghĩa scope#12.** Chi tiết SQL representation/names/JSON typed payload được trình schema review, không approval tự thực thi. Shared deployment và new stage native acceptance chưa có.

## 10. Proposed STEP05.3 implementation allowlist

[Exact proposed list](evidence/MAINTENANCE-STEP-05.2.2/proposed-step053-allowlist.json), **không execution authorization**:

```text
prisma/schema.prisma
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
```

Timestamp/path migration trên chỉ là **candidate đã có từ STEP05.1**, chưa tạo hoặc xác nhận là timestamp thực thi. Explicit implementation instruction phải recheck chain/timestamp, sửa exact allowlist **trước** khi ghi nếu cần. Không tạo stage12 snapshot giả, không sửa current renderer/catalog để làm historical tests pass. Không source business modules, End schema/index/permission hoặc API/FE trong STEP05.3.

## 11. Remaining implementation sequence

| Bước đã chốt | Nội dung / điểm dừng |
| --- | --- |
| STEP05.3 | Resume Database Foundation: additive schema/constraints/audit CHECK/local profile/tooling và native foundation tests |
| STEP05.4 | Bounded Metadata Repository: DB completeness producer, Resume range integration, narrow global End facts, bounded query/keysets |
| STEP05.5 | Durable Resume Preparation: checkpoint/retained-only bounded writes/cancel/restart/recovery, Q2/Q3/Q4/Q7 |
| STEP05.6 | Lifecycle Integration: Pause, final Resume, C/A End, atomic future effects, authorization/version/audit |
| STEP05.7 | Native concurrency/failure injection/resource/large-history verification, E-W01 acceptance, E-A01 closure hoặc explicit remaining blocker |
| STEP06 | Scheduler chỉ bắt đầu sau STEP05 acceptance và approval riêng |

Không thêm design substeps nếu không có concrete unresolved correctness/security blocker. Mỗi bước dừng review theo explicit authorization; decision closure không tự thực hiện bước kế tiếp.

## 12. Acceptance gates

- BA confirmation đúng nội dung/phạm vi temporary End overflow và supported workload; không ghi BA_APPROVED từ technical direction. Đây là gate còn thiếu của STEP05.2.2.
- Trước STEP05.3: explicit local implementation authorization, recheck actual branch/chain/preservation và exact file allowlist; không Supabase/shared DB.
- Foundation tương lai: native Prisma representation, fresh#1–#12/upgrade#11→#12, exact catalog/old data preservation, composite pause/revision FKs, live uniqueness, initial/terminal/NULL CHECKs, JSON byte bounds, CAS/rollback và actual non-owner ACL/RLS denies. **NOT RUN tại STEP05.2.2**.
- STEP05.4/05.5: actual DB completeness/bounded-memory/query plans, cancelled-inclusive history semantics, retained work/checkpoint/audit atomicity, crash/concurrency/auth/cancel tests. Feasibility arrays không thay production evidence.
- STEP05.6/05.7: Q5 exact global proof, fresh date/auth, live Resume guard, complete atomic End affected set/bulk audits/fault rollback và benchmark supported workloads; chưa đặt row cap/timeout. E-A01/E-W01 chỉ xét đóng theo kết quả và review.

## 13. Remaining blockers

**STEP05.2.2 BLOCKED do thiếu BA confirmation**, không do yêu cầu phải có durable End table. E-A01 technical direction recorded nhưng full closure còn pending operating-envelope/overflow và acceptance; E-W01 production acceptance OPEN. E-I01/D-A03 API/FE PENDING. STEP05-GATE-01 OPEN; chưa lifecycle/durable continuation acceptance. Migration#12 execution NOT APPROVED/NOT RUN.

SEC-03/DEP-01/DB-03 **BLOCKED**; Permission Admin historical **5 PASS/9 FAIL**, Dedicated Client **DEFERRED TO DEP-01**. Không remediation hoặc biến known failures thành PASS. Không global FR06/repository/production readiness claim.

## 14. Final preservation và deliverables

Actual changes: **Decision Log append-only +8 new report/evidence files**, đúng9-path allowlist. **1046 baseline files byte-identical**, Decision Log giữ nguyên exact byte prefix; hai local configurations hash-identical. Historical STEP05.2.1 report/evidence giữ SHA, không sửa stale count hoặc typography trong lịch sử. Final inventory1055 paths/index rỗng, branch/HEAD không đổi.

New files gồm báo cáo này và7 artifacts trong [allowlist](evidence/MAINTENANCE-STEP-05.2.2/exact-allowlist.json). [Verification](evidence/MAINTENANCE-STEP-05.2.2/verification.json) lưu actual chain/profile/hash/count reconciliation, append-prefix check, doc links/whitespace/candidate secret patterns và `git diff --check`. Không có JS/TS production change nên syntax/lint/typecheck/application/native suites/build **NOT RUN**, không gọi historical results là chạy mới.

Không mở database/process hoặc tạo local resource cần cleanup trong STEP05.2.2; chỉ đọc local files/Git và ghi authorized docs/evidence. Không source/schema/migration/profile/dependency/env/Frontend/API changes; không fetch/switch/reset/stash/clean/stage/commit/push/PR/merge; không kết nối Supabase/shared database.

**Dừng tại MAINTENANCE_STEP_05_2_2_BLOCKED_PENDING_DECISION, chờ BA confirmation và explicit migration implementation authorization. Không tự chuyển STEP05.3 hoặc STEP06.**
