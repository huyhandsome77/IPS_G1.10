# FR-06 Maintenance — STEP05.4 Continuation

**MAINTENANCE_STEP_05_4_BOUNDED_METADATA_REPOSITORY_READY_FOR_REVIEW**

## 1. Executive summary

Đã hoàn thành minimal engine extension và tầng bounded metadata/proof read-only trên PostgreSQL stage12 cô lập. BM-C01/BM-C02 được xử lý ở cả pure contract và integration: giữ legacy cap5000, đọc stream qua keyset, xác minh inherited rank từ membership thực và phát hành proof riêng sau authorization/locks/traversal. Không truyền partial arrays vào legacy complete-context API.

Kết quả cuối trong phạm vi này: **356 leaf +4 parent PASS,0 FAIL/SKIP/cancelled**, không cộng các lần chạy lặp hoặc generated samples. Gồm48 leaf mới/reproduction và308 leaf regression bắt buộc. Hai bộ generated riêng: **1000 ranked-gap scenarios** và **1000 native implementation contexts**, đều0 discarded. Đây là local repository/proof readiness để review, không durable Resume/lifecycle acceptance hoặc production readiness.

## 2. Authorization/decision boundaries

Nguồn: chỉ thị STEP05.4 gốc và **STEP05.4 CONTINUATION: APPROVED MINIMAL ENGINE CONTRACT EXTENSION** do người dùng cung cấp. Chỉ ba existing production paths tại mục26 được sửa; bảy additive modules theo original scope. [Blocked report](MAINTENANCE-STEP-05.4-BOUNDED-METADATA-REPOSITORY.md) và toàn bộ reproduction evidence giữ nguyên như lịch sử, không đổi NOT RUN thành PASS.

E-A01 **OPEN_PENDING_IMPLEMENTATION_ACCEPTANCE**, E-W01 **APPROVED_DIRECTION/ACCEPTANCE_OPEN**, STEP05-GATE-01 **OPEN**; D-A03/E-I01 **PENDING**; D-A04 **DEFERRED_STEP06**; E-A02/E-B01 **DEFERRED**. Không sửa Decision Log hoặc tạo BA/FE approval mới. STEP05.5/05.6/06 và shared deployment **NOT AUTHORIZED**.

## 3. Baseline preservation

Branch `feat/maintenance-plan-cycle`, HEAD `ed0400fb92e92ca460a70434d23a97a78e181c08`, index rỗng. Actual before **1092 paths** =1082 STEP05.3 baseline +10 original STEP05.4 paths. Final **1129 paths**: đúng3 approved existing files đổi hash, **1089 baseline files khác byte-identical**,37 new files. Không deletion/rename.

[Before](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/preservation-before.json), [after](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/preservation-after.json), [allowlist](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/exact-allowlist.json) ghi exact paths/SHA-256. Schema, #1–#12, manifests/profiles, Permission Contract1.4.0, Decision Log và local configurations giữ hash. Sáu tracked diffs thấy trong `git diff` là baseline STEP02 đã có, không phải sáu edits của continuation; engine files được duyệt đang untracked nên phải so against preservation manifest.

## 4. Exact module responsibilities

| Module trong src/modules/maintenance | Trách nhiệm |
| --- | --- |
| maintenance-metadata.types.ts | Narrow facts, binding, page/completeness, explicit budgets/metrics, UNKNOWN reasons |
| maintenance-metadata.repository.ts | Caller-TX runtime/AuthZ guards, asset→plan→operation locks, current binding, parameterized keysets/existence/JSONB byte probes |
| maintenance-checkpoint.types.ts | Strict closed V1 envelope và stage-specific shapes |
| maintenance-checkpoint.codec.ts | Encode/decode/binding/order validation; persisted data revalidation, không proof issuer |
| maintenance-context-proof.ts | Private stored-metadata context, streaming owner/gap coverage, pause union, retained/skip/prefix và Resume proof |
| maintenance-end-assessment.repository.ts | Narrow targeted positive blockers |
| maintenance-end-assessment.proof.ts | Complete negative assessment và private originating-TX End certificate |

Dependency: pure calendar/shared mapping/range math → bounded repository → private context producer → Resume/End consumers. Codec validate data, không nâng JSON thành authority. Không service/orchestrator, global Prisma fallback, nested transaction hoặc network calls.

## 5. Metadata fact contracts

Revisions chỉ identity/plan/No/S/K/anchor/interval/effectiveFrom; pauses giữ UTC instant6 microseconds, BIGINT tie-break và UTC+7 DATE; periods giữ identity/owner/global/local/due/status cùng native snapshot-equality và work-existence facts. Không chuyển checklist/audit/cancellation payload sang application để chứng minh lịch.

`anyHistory` dùng EXISTS không lọc status; CANCELLED-only không biến thành no-history. Live work có partial unique index hiện hữu và composite FK/CHECK đã được exact stage verifier kiểm tra. SQL so checklist của revision/period và live due/checklist/asset/source; cancelled snapshots được phép giữ lịch cũ. Inconsistent mapping/owner/live snapshot trả UNKNOWN; không repair.

BIGINT identities/versions luôn bigint hoặc canonical strings; PG Int coordinates được bound trước conversion. Phân biệt `PARTIAL_PAGE`, `COMPLETE_KEY_RANGE`, private verified stored context, verified Resume prefix và complete global End proof. Một page drained không tự là global completeness.

## 6. Keyset query contracts

| Query | Exact domain/order và completeness |
| --- | --- |
| revisions | plan; `(revision_no,id)`; LIMIT+1; continuous chain và latest same-S owner được producer kiểm tra |
| pauses | plan; `(paused_at,id)`; UTC text6 digits dùng lại dưới dạng timestamptz; không JS Date cursor |
| periods/exceptions | plan+asset+inclusive sequence bounds, optional original revision; `(sequence_no,id)`; LIMIT+1 |
| inherited holes | NA period joined actual older revisionNo, sequence≥originalS; ordered global identity, prefix rank stream |
| work guards | Any-history EXISTS; separate live snapshot; IN_PROGRESS toàn plan, mọi due date |
| due OPEN | Applicable due≤fresh DB today, không loại debt chỉ vì không live work |
| operation/current | Actual plan/pause/current revision/baseV/originalC/rowVersion/phase, originating XID/PID/isolation/date |

Không OFFSET, unbounded history findMany, arbitrary identifiers hoặc COUNT-equality proof. DB uniqueness/FKs là prerequisite đã được verifier chứng minh, không giả định từ raw objects. [Query evidence](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/query-contracts.json) và actual SQL trong repository là executable contracts. LIMIT chỉ bound result page; database scan cost được tách riêng tại mục20.

## 7. Resource budgets

Không thêm production defaults. Caller bắt buộc truyền đủ tám positive integer fields; unknown/missing field bị từ chối. Test candidates:

| Budget | Giá trị test |
| --- | ---: |
| pageSize |64|
| maxFacts (returned-row accounting) |1000000|
| maxQueries |10000|
| maxPayloadBytes |134217728|
| maxCalendarProbes |2000000|
| maxResidentFacts |2048|
| maxDurationMs |25000|
| statementTimeoutMs |10000|

Statement timeout cũng bound thời gian chờ lock trong statement; không thay existing30s TX policy. Query/fact/payload/probe/resident exhaustion trả UNKNOWN/SEARCH_BUDGET; technical SQL timeout/aborted transaction tiếp tục propagate để caller rollback, không catch rồi dùng transaction đã lỗi. Không tăng budget sau performance failures để báo PASS.

RowsReturned tính mọi actual query/auth result, gồm look-ahead và re-read, không phải số unique facts/DB rows scanned. Payload là serialized result bytes ở application, không wire bytes. Resident metric là conservative structural bound `8×(pageRows+1)` cho bounded iterator/look-ahead/mapping state, không profiler peak. AuthZ hiện hữu còn dùng bounded hierarchy/grant structures riêng; không tuyên bố toàn process O(1) memory. Heap là sampled process heap, gồm test/runtime/cache/GC.

## 8. Typed checkpoint codec

Giữ schemaVersion1 và exact root envelope `schemaVersion/stage/binding/position/carry/coverage/sentinels`. Stages: INITIAL,REVISION_SCAN,STORED_SCAN,PAUSE_SCAN,RANK_SCAN,OWNER_SCAN,VERIFIED_RANGE. Không operation phase command trong JSON; không arrays chứa toàn metadata.

Strict unknown-field rejection; canonical positive PG BIGINT strings; PG Int coordinates/rank; Gregorian DATE; exact UTC microsecond timestamp; plan/asset/operation/pause/revision/baseV/rowV/originalC/P binding. Validate same-stage ordering, transition shapes, rank subscan target/carry, coverage/date monotonicity và required sentinels. Regressed/stale/malformed/forged checkpoint fail closed, không reset/cancel/sửa dữ liệu.

Persisted position được đối chiếu actual row identity; rank được tính lại từ exact inherited membership prefix. Native `octet_length(jsonb::text)` phân biệt JS UTF8 preflight với PostgreSQL canonical bytes. Native16384/16385 probes dùng generic multibyte JSON để đo byte boundary, **không gọi generic payload đó là valid typed checkpoint**; typed closed envelope vốn nhỏ hơn giới hạn. DB CHECK acceptance/rejection của cả hai columns được chạy lại trong STEP05.3 native regression. [Codec/native evidence](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/checkpoint-verification.json).

## 9. Proof provenance và approved engine patch

BM-C01: legacy private range producer chỉ nhận full in-memory≤5000. BM-C02: page-local holes không cho rank trước lower bound; S2/K2,old NA2,global3 phải local2, không local3. Pure arithmetic không thể xác minh một rank plausible là rank thực của DB.

| Approved existing file | Before → after / invariants |
| --- | --- |
| maintenance.revision.ts | Shared BIGINT scalar kernels + bounded ranked-gap forward/inverse; old signatures/full-array validation/error precedence/cap5000/prepareSchedule/ownerOf giữ behavior |
| maintenance.range.types.ts | Add raw RankedGapInput/VirtualGapCalculation types; old RangeFacts provenance vẫn COMPLETE_IN_MEMORY_CONTEXT_ONLY/NOT_ESTABLISHED |
| maintenance.range.ts | Shared calculateSkipFromGap, legacy wrapper delegate cùng math; giữ calendar clipping, private fields/frozen constructors/old proof composition/snapshot guards |

Raw result ghi `UNVERIFIED_CALCULATION`, không assignable thành opaque proof. New producer chỉ issue private proof sau actual DB traversal/auth/locks/binding/budget. Không public arbitrary-facts constructor, casts/any/non-null bypass hoặc registration backdoor. BM-C01/BM-C02 **RESOLVED_IN_LOCAL_VERIFIED_SCOPE** sau integration, không chỉ vì patch tests PASS. Các lifetime/performance/writer/lifecycle gates vẫn mở.

## 10. Resume verification producer

`produceResumeVerification(tx,actor,request,budget)` nhận caller-owned TX. Require actual runtime, manage scope, PAUSED/open pause đúng1/current revision/baseV/originalC/live operation/expected rowV; lấy fresh UTC+7 date sau locks. Không dùng initiator như capability hoặc scope grant.

Verify persisted cursor, full stored mappings và complete owner/gap domains bằng streaming; trả private `ResumeContextProof` với retainedDebt/firstDebt/classifiedThrough/skipped/historyGuards. Actual PAUSED IN_PROGRESS hoặc contradictory materialized skipped OPEN trả UNKNOWN. Plain JSON/prototype clone/cross-TX proof bị từ chối.

Đây là read-only verification primitive. Chưa có durable page orchestration hoặc checkpoint writes; một proof invocation chỉ thành VERIFIED khi hoàn tất các required scans trong budget. Không hứa cross-TX retry tự tiến triển trên arbitrary history: durable continuation/CAS/certificate publication/retained writes thuộc STEP05.5 và phải được kiểm chứng riêng; typed persisted JSON không thay việc verify facts.

## 11. Retained obligation facts

Q3 giữ applicable due≤originalP. Virtual missing rows vẫn là debt; OPEN không work và OPEN+CANCELLED-only vẫn unresolved. Existing UNASSIGNED/ASSIGNED/history giữ nguyên; bất kỳ history nào chặn automatic replacement. COMPLETED khác NA exemption và khác generation-classified.

Native exact150 retained+365 skipped,1000 retained+3650 skipped; cancelled-only và multiple cancelled history guards PASS. Không tạo work, đổi assignment, xóa history hoặc biến period thành NA/COMPLETED để giảm debt.

## 12. Skipped-range proof

Owner segments dùng latest revisionNo tại cùngS; inherited NA giữ original revision/k/due. Stored mapping pass merge actual ordered old-NA prefix với original revision rows; owner pass tăng rank đúng mỗi inherited hole, current-revision NA vẫn tiêu thụ k. Gap không chứa materialized row nên không có inherited hole bị giấu.

Pause union được stream trong local coordinate space, boundaries `(P,R]`, historical union không nối qua applicable gap; due=P retained. Shared Gregorian search/ranked-gap math/calculateSkipFromGap, không enumerate virtual days. Same-day,overlap,adjacent,UTC+7 midnight,year1/year9999 và calendar exhaustion có test.

Native5001 inherited holes qua nhiều pages PASS; exact freeGlobal5003/local2. Same NA count nhưng membership2/4 khác nhau cho debt outcome khác nhau; stale rank/wrong row ID/prefix bị reject. [Inherited-rank evidence](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/inherited-rank.json).

## 13. Contiguous prefix proof

Chỉ advance summary sau originalC qua adjacent classified ranges/NA/terminal/history guards trong horizon. Stored non-NA ngoài today+7 chặn prefix; gap trước originalC không được làm sai classification phần sau cursor. Native focused controls và1000-context comparison với legacy `assessClassifiedPrefix` PASS.

Unresolved gap/incomplete metadata/unknown owner/budget/stale binding không cho nhảy prefix. Retained150 chưa materialize giữ cursor0; historical work guard có thể generation-classify nhưng không hoàn thành debt Q5. Không update official generation cursor hoặc operation classified cursor.

## 14. Global End narrow fact producer

`produceGlobalEndAssessment` chỉ read-only END-purpose primitive. Targeted IN_PROGRESS toàn plan kể cả future và applicable due OPEN có thể trả BLOCKER_FOUND sớm với safe reason. OPEN+CANCELLED10001 history không làm response tải10001 work objects.

Không dùng negative EXISTS để cấp certificate. End từPAUSED không giả close pause. Live Resume operation ngăn End assessment; không nonexistent End table/check-both schema hoặc End service/future cancellation.

## 15. Global completeness proof

Negative chỉ sau continuous full revision chain + stored historical mapping validation + exact owner partition + every materialized identity/gap + inherited rank + pause union + virtual due debt + current auth/date/live-work checks. Count fields là summaries của traversal, không COUNT-equality proof.

Certificate private, frozen, bind session/plan/asset/state/version/revision/date/complete domains và writer protocol `ASSET_PLAN_LOCKED_READ_COMMITTED`. `toJSON` bị chặn; raw data/prototype/cross-TX reuse invalid. Calendar exhaustion không miễn old debt. Unsupported/incomplete/budget/drift trả UNKNOWN, không End mutation.

## 16. Snapshot/writer consistency

READ COMMITTED, actual asset→plan→operation lock order; source transaction origin bind XID/PID/isolation. Current root/version/state/revision/originalC/op snapshot/date và current AuthZ được kiểm tra lại. RowVersion thay trước verification và stale certificate/date rollover bị reject.

Writer audit: createPlan khóa asset rồi plan; updatePlan khóa asset→plan trước remap/version/audit; generation.run bắt buộc trusted caller đã giữ asset→plan, primitive reacquire plan/reload. Đã chạy native actual updatePlan và actual generation.run contention. Không sửa existing callers/loader. PAUSED guard hiện ngăn existing calendar/generation paths trong Resume; future preparation/execution/retirement/scheduler writers vẫn phải tích hợp approved locks/live-op protocol trước enable. Không claim lockVersion bắt mọi write hoặc bảo vệ arbitrary owner/out-of-band DML.

## 17. Authorization boundary

Reuse MaintenanceAuthorization và actual grant source/Role Ceiling/scope compiler. Required manage không imply read/asset.read, không ADMIN bypass/auto ALL. NVKT valid grant PASS; absent/read-only/expired/revoked/inactive và forbidden role ceiling bị deny. Native ALL/DEPARTMENT/DEPARTMENT_TREE/LOCATION/LOCATION_TREE/SELF +mismatch PASS. Scope đổi lúc chờ asset lock được recheck, trả cùng scoped404.

Deleted→404; retired/state conflict trước stale conflict sau authorization. Authentication provider resolver vẫn thuộc caller boundary; không provider request hoặc credentials trong TX. Server-only RLS không thay per-user authorization.

## 18. Native correctness tests

Command: `node tests/maintenance/bounded-metadata-regression.mjs --native`.

Final [TAP](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/native-tests.tap): **30 leaf +1 parent PASS,0 FAIL/SKIP/cancelled**, exit0. Actual LOGIN `ips_app_runtime_v1`, không SET ROLE/owner fallback; Node22.23.4,Prisma6.19.3,PostgreSQL17.12 UTF8. [Preflight](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/native-runtime-preflight.json) ghi exact loopback target/system identifier/owned directory/role attributes và verified stage12 counts.

A–K coverage: empty/exact/+1/multipage keysets; same instant và microsecond difference/IDs>MAX_SAFE_INTEGER; same-S/inherited/current NA và invalid chain/owner/rank/snapshot/due uniqueness; historical/open/overlap/adjacent/same-day pauses; complete work-state/history matrix; checkpoint/rank/JSONB probes; Resume debt/skip/prefix/large history; End positive/negative/UNKNOWN; real scopes/locks/replay; full read-only snapshots; catalog/security preservation. SQL constraint/ACL/source-target negatives bổ sung nằm trong14+14 foundation/safety regression leaves, không giả chúng là extra30 leaves.

Initial fixture/compiler failures và failed TAP được giữ ở [initial-attempts](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/initial-attempts.json): snapshot dependencies, TS narrowing, missing/early completed_at fixtures, owner-pool monitor, Unicode byte fixture, legacy comparison cursor binding, BigInt test serialization và accumulator test chưa vượt budget. Sửa trong new files hoặc approved engine paths; không nới historical assertions/ACL/schema. Final counts chỉ latest successful runs.

## 19. Differential/generated verification

| Dataset | Seed / count | Kết quả |
| --- | --- | --- |
| Patch ranked gaps |5508097 /1000|250 mỗi DAY/WEEK/MONTH/YEAR,0 discarded; independent free-slot/UTC calendar +legacy mapping |
| Native implementation |88977409 /1000|500 ACTIVE/500 PAUSED;250 mỗi unit;334 multi-revision/inherited;167 same-S;575 cancelled histories;282 negative/718 blocker;0 discarded |

Native contexts dùng actual DB metadata producers/runtime và legacy assessEndObligations/opaque range classification cùng independent bounded coordinate/date enumeration. Generated input domains có month-end/leap, historical/open pauses, physical OPEN/COMPLETED/NA, missing virtual debt và randomized page sizes. Inconsistent OPEN-in-skipped fixtures được loại từ thiết kế generator, không silently discard samples. Coverage không phải proof cho mọi possible input.

[Patch results](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/patch-generated-results.json), [implementation results](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/generated-results.json), [native generated TAP](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/generated-tests.tap). Mỗi generated suite chỉ1 TAP leaf; không cộng2000 samples vào leaf count. Separate native5001-hole/20001-fact scenarios dùng known synthetic identity/domain oracle, không tăng legacy cap để so sánh.

## 20. Large-history performance

Final local observations, không SLA; exact counters/plans/params/heap/lock timings tại [performance](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/performance.json). Source facts dưới đây =1 revision +N periods, không phải toàn database physical rows hoặc executor visits.

| End source facts | Metered queries | Pages | Max page / logical resident bound | Assessment ms |
| --- | ---: | ---: | --- | ---: |
|1000|143|36|64 /528|120.04|
|5001|395|162|64 /528|357.20|
|10001|707|318|64 /528|667.35|
|20001|1331|630|64 /528|1289.28|

Observed Prisma SQL includes BEGIN/isolation/COMMIT ngoài metered143…1331; không bỏ auth/locks ra khỏi metered accounting. Resume4998/5000/5001/10001 source facts (+operation riêng) đều VERIFIED, debt0/prefix6; final assessment khoảng0.34–0.65s. Retained1000+3650 virtual skips cần150 calendar probes, không3650 iteration. Cancelled-only10001 history early positive trả narrow response; same-S/inherited-hole workloads có measurements riêng.

`lockTiming` ghi application time sau actual successful asset FOR UPDATE response tới proof và tới commit response. End20001 lần cuối khoảng1284.39ms tới proof/1287.25ms tới commit response; đây không exact server microsecond acquisition/release vì có round-trip latency. Sampled heap và maximum statement time ở artifact, không gọi heap delta là peak.

Read-only EXPLAIN ANALYZE/BUFFERS cho actual period/hole queries: existing indexes được dùng; filtering/sorting/EXISTS/subplans có actual rows/loops/buffer work, không constant-time. ANALYZE chỉ cập nhật statistics trên disposable fixture. Không thêm index/force planner hoặc đổi production profile.

Metadata producer không retain full history arrays/maps; chỉ bounded concurrent pages/current headers/ranks/pause carry. DB work và repeated historical mapping passes vẫn phụ thuộc distributions R/P/T/Z; nhiều revisions×tombstones có thể đắt. Envelope được chứng minh cho **tested distributions**, không arbitrary lifetime history. Overflow phải UNKNOWN và review E-A01 khi workload thực không đạt, không permanent lifetime cap/unlimited retry hoặc tự bật durable End.

## 21. Native concurrency

[Concurrency artifact](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/concurrency.json) ghi distinct runtime backend PIDs, wait_event_type=Lock và actual pg_blocking_pids: updatePlan chờ proof locks; generation.run dưới explicit authorized test-only caller chờ cùng locks; asset department changer giữ lock trước scope recheck. Không dùng Promise.all/sleep đơn thuần như bằng chứng contention.

Generation test là actual primitive +test caller, **không scheduler acceptance**. Scope changer owner chỉ test setup/writer simulation, không dùng owner để chứng minh business proof. Clock rollover là test-only response seam sau actual SQL, không đổi server clock. Operation drift/cross-TX/plain/prototype replay bị reject; snapshot giữ nhờ locks/current checks, không ghép pages từ unlocked transactions.

## 22. Read-only preservation

[Before/after](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/read-only-preservation.json) so exact rows của đủ**27 application tables** và identity sequence states cho success,positive blocker,UNKNOWN vàResume. Equal: plan/version/liveC,period/work,operation phase/rowV/checkpoints,pause,audit và unrelated rows; không sequence consumption do producer.

Owner seed, constraint-negative setup, ANALYZE và explicit concurrency writers nằm ngoài proof-call read-only brackets, được phân biệt rõ. Không claim cả fixture không DML. Production code chỉ SELECT/locks/transaction-local statement setting; không operation CRUD/CAS, mutation/audit/generation/cleanup SQL.

## 23. ACL/RLS/safety verification

Actual stage12 exact #1–#12/checksums/profile PASS: **27 tables/304 columns/204 constraints/122 indexes/3 triggers/4 referenced functions/27 sequences/74 policies**. Native full catalog/security before/after equal; runtime non-owner/NOSUPERUSER/NOBYPASSRLS/NOINHERIT/no-owner-membership. Không new grants/default ACL/policies/sequence changes.

Foundation/safety regression chạy lại immutable/terminal protections, client deny/sequence ACL, unknown/missing/drifted chain/profile/catalog, stage11-only rejection trên12 và wrong/shared/Supabase/owner-runtime target fail-closed. Owner chỉ setup/migrate/seed/inspect/cleanup. Không shared identity/provisioning hoặc profile approval mới.

## 24. Historical regressions

Command: `node tests/maintenance/bounded-metadata-regression.mjs --regression`. Historical suites chạy trong owned source snapshots đúng stage; exact stage11 schema restoration/#12 removal chỉ trong disposable copy, không sửa root/historical runner/expectations.

| Group | Leaf PASS | Parent PASS |
| --- | ---: | ---: |
| STEP02 stage11 native foundation |22|1|
| STEP02 permission/safety +Notification schema |13|0|
| STEP03 fixed/generated/performance/TZ |34|0|
| STEP04 core unit |8|0|
| STEP04 native core/concurrency/rollback |30|1|
| STEP05.2 range +STEP05.2.1 design |41|0|
| Related Auth/AuthZ/Asset QR/Notification |132|0|
| STEP05.3 source/safety |14|0|
| STEP05.3 stage12 native foundation |14|1|
| **Total mandatory regression** |**308**|**3**|

Tất cả exit0,0 FAIL/SKIP/cancelled. [Regression commands/TAP](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/regression.json). Patch gate còn chạy83 legacy leaves trước repository implementation;83 là subset của các groups trên, không cộng trùng. Original reproduction5,patch7,codec5,native30,implementation-generated1 thêm48 leaf/1parent →356leaf/4parent overall.

Related coverage là unit/contracts/schema/AuthZ và native Maintenance core; **không** full94 QR HTTP, legacy HTTP CRUD trên dev/shared DB hoặc whole-system acceptance. Không API/service caller changes để biện minh shared fallback. Full workspace archive diagnostics44, Permission Admin5PASS/9FAIL và FE gaps giữ nguyên historical status, không được tính PASS ở đây.

## 25. Source checks

[Source checks](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/source-checks.json): isolated stage12 Prisma validate/generate +full-src TypeScript và old/new opaque type guards PASS; changed-file ESLint/no-undef, JS syntax, JSON structure, diff whitespace, candidate secret patterns, report links và preservation được kiểm tra trên exact allowlist.

Original reproduction và historical suites chạy trong snapshots để fixed output paths không ghi đè root evidence. Một direct initial reproduction run đã reserialize deterministic counterexample artifact byte-identically; SHA xác minh unchanged, không gọi đây là native DB evidence. Full workspace build/typecheck/lint không chạy để sửa historical44 diagnostics; không install dependencies, không đổi Next/Frontend/config.

## 26. Exact changed-file manifest

**40 changed paths =3 existing +37 new**, toàn bộ exact names/hashes tại allowlist/after manifest. Existing engine paths:

```text
src/modules/maintenance/maintenance.revision.ts
src/modules/maintenance/maintenance.range.types.ts
src/modules/maintenance/maintenance.range.ts
```

New production7 modules ở mục4. New tests8 paths:

```text
tests/maintenance/bounded-engine-contract.test.mjs
tests/maintenance/bounded-engine-contract.generated.test.mjs
tests/maintenance/bounded-engine-contract.types.test.ts
tests/maintenance/bounded-metadata.fixture.mjs
tests/maintenance/bounded-metadata.postgres.test.mjs
tests/maintenance/bounded-metadata.generated.test.mjs
tests/maintenance/bounded-metadata-regression.mjs
tests/maintenance/bounded-checkpoint.test.mjs
```

New report này +21 evidence files trong `evidence/MAINTENANCE-STEP-05.4-CONTINUATION/`: exact-allowlist.json,preservation-before.json,preservation-after.json,reading.json,patch-tests.tap,unit-tests.tap,native-tests.tap,generated-results.json,query-contracts.json,checkpoint-verification.json,performance.json,concurrency.json,regression.json,source-checks.json,cleanup.json,patch-generated-results.json,initial-attempts.json,native-runtime-preflight.json,read-only-preservation.json,inherited-rank.json,generated-tests.tap. Không wildcard existing-file approval hoặc dùng Git tracked diff thay exact inventory.

## 27. Cleanup/preservation

[Cleanup](evidence/MAINTENANCE-STEP-05.4-CONTINUATION/cleanup.json): disconnect actual clients, drop owned disposable databases, remaining0/connections0, stop owned cluster, remove its data/snapshots/generated clients/junctions sau native DLL release. Final filesystem/process/port checks bổ sung trong preservation-after. Không xóa historical archive/user files hoặc stop dev server/user process.

All1089 protected baseline files/local configuration hashes giữ nguyên; original STEP05.4 report/test/evidence và Decision Log bảo toàn. No Supabase/shared/dev DB,env/dependency/schema/migration/profile/Contract/Frontend changes; no fetch/switch/reset/stash/clean/stage/commit/push/PR/merge.

## 28. Remaining blockers và STEP05.5 readiness

**STEP05.4 local primitives READY_FOR_REVIEW**, acceptance của người dùng còn chờ. Không remaining correctness/security FAIL trong executed matrix; measured operating envelope cần review, không production approval.

STEP05.5 **NOT AUTHORIZED/NOT IMPLEMENTED**: durable verification progress/checkpoint publication/CAS/retained-only writes/audit/retry/cancel/recovery và future writer integrations phải có lệnh riêng. Hiện verifier read-only không chứng minh durable liveness hoặc arbitrary-history deadline. STEP05.6 lifecycle/final End atomic future effects,STEP05.7 acceptance vàSTEP06 scheduler vẫn chưa hoàn thành.

E-A01/E-W01/STEP05-GATE-01 **OPEN**; D-A03/E-I01 **PENDING**; D-A04,E-A02,E-B01 **DEFERRED**. **SEC-03/DEP-01/DB-03 BLOCKED**, Permission Admin historical **5 PASS/9 FAIL**, Dedicated Client **DEFERRED TO DEP-01**. Không FR06/whole-system/FE/shared deployment readiness claim. Dừng tại đây chờ explicit review; không tự chuyển bước.
