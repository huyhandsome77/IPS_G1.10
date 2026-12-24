# FR-06 Maintenance — STEP05.4: Bounded Metadata Repository & Verified Context Producer

**MAINTENANCE_STEP_05_4_BLOCKED_REVIEW_REQUIRED**

## 1. Executive summary

Đã xác minh baseline1082 paths và tái hiện concrete contract blockers **BM-C01/BM-C02** trước implementation. Existing pure range engine không có entrypoint cho bounded DB facts: opaque handle chỉ được tạo qua complete in-memory context≤5000; forward/inverse revision mapping cũng cần toàn bộ inherited-hole array≤5000. Không thể hoàn thành required DB-proof integration bằng cách chỉ thêm repository mà vẫn tái sử dụng arithmetic/issuer hiện hành nguyên trạng.

Đã tạo **5 focused reproduction leaf tests PASS,0 parent/FAIL/SKIP**. Đây là PASS của việc xác nhận giới hạn legacy, **không phải STEP05.4 implementation acceptance**. Chưa tạo production modules, chưa mở database, chưa sửa bất kỳ existing file nào. Dừng theo mục5.1/19/21 của chỉ thị, chờ exact existing-file approval.

## 2. Authorization/decision boundaries

Nguồn: chỉ thị STEP05.4 do user cung cấp, chấp nhận STEP05.3 local foundation và authorize bounded metadata/context producer. Existing files vẫn read-only, Decision Log không được sửa. Mục5.1 yêu cầu minimal counterexample/exact additive extension nếu pure contract thiếu; mục19 yêu cầu approval trước existing-file edits; stop conditions2/4 áp dụng trực tiếp.

Giữ E-A01 OPEN_PENDING_IMPLEMENTATION_ACCEPTANCE, E-W01 APPROVED_DIRECTION/ACCEPTANCE_OPEN, STEP05-GATE-01 OPEN; D-A03/E-I01 PENDING; D-A04 DEFERRED STEP06; E-A02/E-B01 DEFERRED. Không mở design substep mới hoặc tự chuyển STEP05.5/05.6/06.

## 3. Baseline preservation

Actual branch `feat/maintenance-plan-cycle`, HEAD `ed0400fb92e92ca460a70434d23a97a78e181c08`, index rỗng. **1082 actual baseline paths**; so SHA-256 với STEP05.3 preservation records không drift. Exact source chain #1–#12, cuối `20261224080000_add_maintenance_resume_preparation`; source/profile hash checks PASS. Permission Contract1.4.0 giữ bytes.

[Before](evidence/MAINTENANCE-STEP-05.4/preservation-before.json) và [after](evidence/MAINTENANCE-STEP-05.4/preservation-after.json) lưu exact inventory/hashes/local configuration hashes. Stage12 manifest/profile/schema/migrations và Decision Log được bảo toàn. Native stage12 counts27/304/204/122/3/4/27/74 là evidence lịch sử STEP05.3; **live native verification NOT RUN** trong bước stop-gate này. Không gọi source-hash verification là live database catalog verification.

## 4. Exact module responsibilities

Chưa tạo production modules. Candidate responsibilities/dependency direction được ghi trong [query/contract proposal](evidence/MAINTENANCE-STEP-05.4/query-contracts.json): shared pure arithmetic → new bounded metadata repository nhận caller TX → private verified context producer; checkpoint codec chỉ parse/bind data, không tự issue authority từ JSON. End repository/proof chỉ read-only assessment, không lifecycle.

Giữ candidate names từ prompt; chưa chốt implementation APIs khi prerequisite engine integration còn thiếu. Không thêm abstraction, CRUD/CAS repository hoặc service tạm để lách gate.

## 5. Metadata fact contracts

Required nhưng **NOT IMPLEMENTED**. Existing `ScheduleContext` yêu cầu complete arrays revisions/periods/pauses và cancelled-inclusive works. `PreparedSchedule` giữ periods Map và inherited arrays; constructor không phải bounded-page adapter.

New contracts cần phân biệt physical page, complete exact range, contiguous prefix, unknown và global complete; giữ BIGINT/PG Int/date/microsecond. Một page có thể đầy đủ cho requested interval nhưng thiếu inherited rank trước lower bound. Không gán metadataComplete=true cho partial data hoặc bỏ CANCELLED history.

## 6. Keyset query contracts

**NOT IMPLEMENTED/NOT EXECUTED**. Các query families trong prompt vẫn cần exact native verification sau gate: revision owner chain, pause pages, periods/exceptions/tombstones, cancelled-inclusive work existence, IN_PROGRESS/due blockers, operation binding và global coverage. Chưa có SQL plans/index/performance acceptance.

BM-C02 chứng minh chỉ đổi findMany sang LIMIT/keyset không đủ: range[3,3] có page-local holes rỗng nhưng tombstone2 trước range quyết định K. Không suy complete negative proof từ page drained hoặc absence of OPEN/live work.

## 7. Resource budgets

Không chọn production numeric budgets. Candidate values trong historical design không trở thành policy. Không tăng legacy5000 hoặc áp lifetime cap. **Native resource measurements NOT RUN**; chưa có proof accumulator/DB scan/memory/time envelope được kiểm chứng tại STEP05.4.

Reproduction tạo fixed synthetic inputs5000/5001 chỉ để kiểm tra existing boundary; không phải production loader hoặc bounded-memory benchmark.

## 8. Typed checkpoint codec

**NOT IMPLEMENTED**. Blueprint schemaVersion1 và verification_cursor/context_certificate JSONB16384-byte CHECK giữ nguyên. Codec sẽ cần strict stage fields, canonical BIGINT/date/exact microsecond keys, binding/version/order/coverage/carry/sentinels và native canonical byte measurement khi phù hợp. Không thêm alternative persisted format hoặc đổi schema.

Không có checkpoint persistence/reset/cancel. Việc foundation nhận object không chứng minh typed/provenance validation; không gọi STEP05.3 JSON CHECK acceptance là codec PASS.

## 9. Proof provenance — BM-C01

Actual source:

- [range.types](../../src/modules/maintenance/maintenance.range.types.ts): RangeFacts cố định `provenance=COMPLETE_IN_MEMORY_CONTEXT_ONLY`, `databaseCompleteness=NOT_ESTABLISHED`.
- [range engine](../../src/modules/maintenance/maintenance.range.ts): cloneContext giữ cap5000; private VerifiedRangeContext chỉ derive bằng cloneContext+prepareSchedule. requireContext kiểm tra runtime private fields; constructors/prototypes frozen. claimedFacts chỉ được so với facts sinh từ full context, không phải đầu vào DB proof.
- [revision engine](../../src/modules/maintenance/maintenance.revision.ts): prepareSchedule cần metadataComplete/full arrays và giữ cap5000.

BM-GATE-01: valid ACTIVE và PAUSED contexts với cancelled-only history ở đúng5000 facts → VERIFIED;5001 → UNKNOWN/PROJECTION_LIMIT, prepareSchedule cũng PROJECTION_LIMIT. BM-GATE-02: đổi provenance/completeness claim → UNKNOWN/CONTRADICTORY_FACTS. BM-GATE-05: partial→PARTIAL/INCOMPLETE_CONTEXT; plain objects/prototype clones/raw constructor→INVALID_HANDLE.

Đây là boundary được thiết kế đúng cho legacy. Không bỏ private checks, cast fake handle hoặc đặt DB-complete flags để qua gate. Typed JSON không phải capability; future End certificate phải originating-TX only.

## 10. Resume verification producer

**BLOCKED/NOT IMPLEMENTED** bởi BM-C01/BM-C02. Chưa issue trusted Resume context, chưa establish actual authorization/locks/operation binding/open pause/current revision/baseV/originalC hoặc retained domain completeness. Không create/update Resume operation, rowVersion, plan, pause, periods/works/audits.

## 11. Retained obligation facts

Q3 giữ nguyên. Cancelled-only/no-work OPEN vẫn có thể là debt; any work history ngăn automatic replacement. Reproduction dùng toàn bộ CANCELLED works với IDs thật trong synthetic in-memory domain, không collapse thành fake sentinel work/ID hoặc bỏ rows để làm5001 fit5000.

Actual bounded retained-obligation classification/generation **NOT RUN/NOT IMPLEMENTED**; không suy nghiệp vụ đã PASS từ reproduction của metadata cap.

## 12. Skipped-range proof — BM-C02

Exact minimal example:

```text
Boundary: S=2, K=2
Inherited tombstones: [2]
Requested range: [3,3]
Page-local tombstones: []
Correct mapping: global3 -> local2; local2 -> global3
Page-only mapping: global3 -> local3; local2 -> global2
Required carry: inheritedRankBefore=1
```

BM-GATE-03 kiểm tra hai directions với independent bounded free-slot oracle. Existing occurrenceForGlobal/globalForOccurrence nhận full inherited array; không có ranked-gap input. BM-GATE-04:5000 inherited holes control PASS;5001 consecutive holes[2..5002] đều làm forward/inverse PROJECTION_LIMIT, dù chỉ cần free slot5003/local2. Independent enumeration xác nhận free slot5003.

Actual calculateSkip trong range engine gọi full-array globalForOccurrence và full-context owner/occurrence/facts. New DB reader không thể inject rankBefore vào path này. Không duplicate mapping/calendar/range engine hoặc relabel/truncate context để tiếp tục.

## 13. Contiguous prefix proof

**NOT IMPLEMENTED/NOT RUN** cho DB pages. Existing opaque classifications/prefix routines tiếp tục dùng full-context handle/snapshotKey. New bounded producer phải giữ highest contiguous prefix, không vượt gap/exception/incomplete metadata/budget; không update official cursor. Không claim raw page result tương thích old opaque proof chỉ vì fields giống nhau.

## 14. Global End narrow fact producer

**NOT IMPLEMENTED/NOT RUN**. Positive blockers có thể triển khai bằng targeted reads trong phần authorized sau gate, nhưng hiện chưa có new producer hoặc native consistency tests. Không dùng positive-query absence để phát hành negative proof và không tạo End service/future mutation.

## 15. Global completeness proof

**NOT IMPLEMENTED/NOT RUN**. Không phát hành NO_BLOCKER/certificate, không close E-A01. C/A complete negative proof vẫn cần complete ownership/S-K/tombstone membership/pause union/materialized exceptions/virtual due debt/work consistency và current date. Không dùng Resume proof, generation cursor/count equality/calendar exhaustion thay global coverage.

## 16. Snapshot/writer consistency

Approved READ COMMITTED + mandatory asset→plan→operation→relevant-row ordering giữ nguyên. Source repository có lockAsset/lockPlan; generation.run comment quy định trusted caller giữ asset→plan và reacquire plan/reload context. New validated transaction-bound locked context **chưa triển khai**; chưa audit/accept mọi existing/future writer path trong STEP05.4.

Không tuyên bố lockVersion phát hiện mọi write hoặc chống arbitrary owner DML. Assignment/execution/retirement/scheduler vẫn integration gates. Native writer contention/rollover/stale-certificate tests **NOT RUN** tại stop-gate này.

## 17. Authorization boundary

Existing MaintenanceAuthorization dùng active internal actor, actual grant source/policy và scoped asset lookup; permission.read/manage không imply nhau. Existing source giữ nguyên. **Chưa chạy new native authorization/six-scope matrix**; không claim RLS thay end-user scope hoặc planId chứng minh đã lock/authorize.

## 18. Correctness reproduction tests

Command:

```text
node --test tests/maintenance/bounded-metadata.unit.test.mjs
```

[Unit TAP](evidence/MAINTENANCE-STEP-05.4/unit-tests.tap): **5 leaf PASS,0 parent/FAIL/SKIP/cancelled**, exit0. BM-GATE-01…05 là các contract counterexamples trên pure existing code, không native database tests. [Counterexamples](evidence/MAINTENANCE-STEP-05.4/contract-counterexamples.json) lưu actual observations. Không initial failing attempt trong reproduction suite này.

## 19. Differential/generated verification

Required1000 deterministic implementation contexts **NOT RUN**. Chưa có implementation để differential với existing engines/independent oracle. Hai tiny independent coordinate enumerations trong counterexamples không được tính thành1000 contexts, không replace mandatory generated acceptance.

## 20. Large-history performance

Native1000/5001/10001/20001-fact scenarios, EXPLAIN ANALYZE, rows scanned/returned, payload/probes/queries/peak accumulator/memory/duration/lock metrics **NOT RUN/NOT MEASURED**.5001-counterexample xác nhận API limit, không phải benchmark hoặc chứng minh constant-memory. Không index/schema remediation hoặc budget increase.

## 21. Native concurrency

**NOT RUN**; không database/process/cluster được tạo. Không backend PIDs hoặc pg_blocking_pids mới. STEP05.3 PIDs là historical evidence, không tái dùng thành STEP05.4 proof.

## 22. Read-only preservation

Reproduction chỉ gọi pure functions và ghi STEP05.4 evidence mới; không instantiate database client hoặc query database. **Không có native before/after row/sequence snapshots mới**; không ghi database và không mutate production source. Actual1082 filesystem hashes được compare riêng, không gọi đó là proof của hypothetical DB producer.

## 23. ACL/RLS/safety verification

Static exact migration plan/profile hash/manifest checks PASS; all existing stage12 files byte-preserved. Historical manifest có27 tables/304 columns/204 constraints/122 indexes/3 triggers/4 referenced functions/27 sequences/74 policies. **Native role LOGIN/ACL/RLS/catalog verification NOT RUN** vì chưa qua source contract gate; không owner/shared fallback, no grants/security profile changes.

## 24. Historical regressions

Full mandatory STEP02/03/04/05.2/05.2.1/05.3 và Auth/AuthZ/Asset/QR/Notification suites **NOT RUN** tại lượt bị chặn này. Không có existing production/test changes để regression; toàn1082 baseline paths giữ hash. Historical PASS trong STEP05.3 không được tính thành execution mới. Không dùng dev/shared database để chạy HTTP tests.

## 25. Source checks

[Source checks](evidence/MAINTENANCE-STEP-05.4/source-checks.json) lưu actual commands/exits cho new-MJS syntax, ESLint/no-undef, unit reproduction, source chain/profile verification, Git diff --check, JSON parse, doc links, candidate secret patterns và preservation. Full-src stage12-generated TypeScript/new production-module typecheck/Prisma generation/build **NOT RUN**: chưa tạo hoặc sửa TS production code; stop gate trước implementation. Không sửa historical44 diagnostics/Permission Admin failures.

Reading tập trung trực tiếp vào actual types/range/revision/repository/authorization/generation, relevant STEP05.1/05.2 decisions/blueprint và preserved STEP05.3 evidence để xác minh blockers; chưa hoàn thành lại toàn bộ broad required-reading/whole-writer audit của một implementation acceptance. Không tuyên bố full STEP05.4 source review hoàn tất khi dừng sớm.

## 26. Exact changed-file manifest và minimal patch cần duyệt

**Existing modified:0. New:10 paths**, theo [allowlist](evidence/MAINTENANCE-STEP-05.4/exact-allowlist.json): report này; tests/maintenance/bounded-metadata.unit.test.mjs; và8 evidence files exact-allowlist.json,preservation-before.json,preservation-after.json,unit-tests.tap,query-contracts.json,contract-counterexamples.json,source-checks.json,cleanup.json trong thư mục STEP05.4.

**Chưa áp dụng** đề xuất sửa đúng ba existing paths:

| Path | Minimal proposal / affected invariants |
| --- | --- |
| src/modules/maintenance/maintenance.revision.ts | Extract shared pure mapping kernel; thêm ranked hole-free-gap forward/inverse entrypoints nhận exact bounds/rankBefore. Giữ old signatures/errors/full-array validation/cap5000; không second mapping/calendar engine. |
| src/modules/maintenance/maintenance.range.types.ts | Add separate bounded raw-calculation input/result types. Giữ nguyên RangeFacts/provenance hiện hành; raw calculation không assign thành opaque verified handle/certificate. |
| src/modules/maintenance/maintenance.range.ts | Factor shared virtual-gap math từ calculateSkip để legacy wrapper và future DB producer reuse. Không mở constructor cấp trusted proof từ flags/JSON; old classifiers/brands/caps giữ behavior. |

Signature sketch để review (chưa implementation/approval): `occurrenceForRankedGap(gap,sequence)`, `globalForRankedGap(gap,k)`, `calculateSkipFromGap(input)`. Gap gồm original S/K, exact first/last và inheritedRankBefore; chỉ là untrusted arithmetic inputs. **Pure calculation result không phải completeness certificate**. New authorized DB producer phải tự verify actual facts/locks/auth/sentinels rồi private-brand in-process TX-bound result; không thêm public raw-facts proof constructor hoặc registration backdoor.

Exact paths, before hashes, responsibilities, dependency direction và required invariants ở query-contracts.json. Đây là concrete local code-extension approval request, không approval đổi BA semantics/schema/ACL hoặc thực hiện STEP05.5. Sau approval phải recheck baseline, lập allowlist mới trước edits và hoàn thành broad verification còn thiếu. Nếu triển khai phát hiện cần path khác, tiếp tục xin exact approval trước khi sửa.

## 27. Cleanup/preservation

[Cleanup](evidence/MAINTENANCE-STEP-05.4/cleanup.json): không mở DB/client/transaction/cluster/snapshot/generated client/junction cần cleanup. Không xóa user files/historical archive, không stop user process. Baseline1082 paths và local configurations giữ SHA-256; no deletion/rename; branch/HEAD/index giữ nguyên. Final measured inventory và exact new hashes ở after manifest.

## 28. Remaining blockers và STEP05.5 readiness

**BM-C01/BM-C02 OPEN — chờ approval sửa tối thiểu ba exact engine paths trên. STEP05.4 chưa hoàn thành, STEP05.5 NOT READY/NOT AUTHORIZED.** Không phát hành DB completeness certificate hoặc bỏ qua mandatory tests để báo READY.

E-A01/E-W01/STEP05-GATE-01 vẫn OPEN; D-A03/E-I01 PENDING; D-A04 DEFERRED; E-A02/E-B01 DEFERRED. SEC-03/DEP-01/DB-03 BLOCKED, Permission Admin historical5 PASS/9 FAIL, Dedicated Client DEFERRED TO DEP-01. Không thay Decision Log, source/schema/migration/profile/Frontend/dependencies/config; không Supabase/shared writes hoặc Git mutation. Dừng chờ explicit review/approval, không tự chuyển bước.
