# FR-06 Maintenance — STEP 05.1: Resume Scalability & Bounded Continuation Design

Ngày review: **23/12/2026, UTC+7**.

**MAINTENANCE_STEP_05_1_RESUME_SCALABILITY_DESIGN_READY_FOR_REVIEW**

Đây là readiness của **thiết kế**, không phải implementation approval hoặc lifecycle acceptance.

## 1. Executive summary

Khuyến nghị **B1 + B3 + B2-B**, có bounded atomic fast path B2-A cho case nhỏ. B1 classify khoảng virtual skipped bằng arithmetic; B3 cung cấp bounded range facts có completeness proof; B2-B xử lý retained generation debt qua durable batches, rồi **một final Resume transaction**. Không tách live generation cursor thành hai business cursors; không coi prep là successful Resume.

Không thể xử lý N work chưa có bằng một transaction có write bound W cố định khi N>W mà vẫn đòi mọi work tồn tại trước success: ít nhất N work inserts, cùng period/audit tương ứng, phải xảy ra ở đâu đó. Bulk SQL không biến O(N) writes thành O(1) work. Nếu không cho durable intermediate writes/staging, chỉ còn từ chối các N lớn hoặc thay Q7. Phương án A permanent đã bị người dùng từ chối; thiết kế này **đưa intermediate side effects ra review**, không âm thầm thay Q3/Q7.

**Điểm BA cần chốt:** trong preparation, plan vẫn PAUSED nhưng có thể tạo PERIODIC/UNASSIGNED work **chỉ cho retained obligations due≤original pause date**; không execution, future generation hoặc replacement. Đây chưa được Q3 hiện tại cho phép mặc định. Nếu BA không duyệt, B2-B chưa thể triển khai; phải review staging/visibility hoặc Q7 riêng. Không có giải pháp chỉ tối ưu câu query mà loại được quyết định này.

Đề xuất một bảng operation/checkpoint nhỏ, không plan status/permission/broker mới. Schema/ACL/profile/stage change chỉ là **PROPOSED**, chưa thực hiện. Atomic rejection vẫn là fallback cho technical failure/invalid/unsupported context.

## 2. Baseline preservation

| Actual baseline | Kết quả |
| --- | --- |
| Branch / HEAD | `feat/maintenance-plan-cycle` / `ed0400fb92e92ca460a70434d23a97a78e181c08` |
| Index | Rỗng |
| Inventory trước STEP05.1 | **1007 actual tracked/prior-untracked paths** |
| Approved implementation | **68 files**, STEP02/03/04 giữ hash |
| STEP05 gate | **9 files**, report/tests/evidence giữ hash |
| Historical prior-untracked | **436**, bảo toàn trong baseline |
| Chain / Contract | #1–#11 /1.4.0,37 entries; giữ bytes |

[Before](evidence/MAINTENANCE-STEP-05.1/preservation-before.json), [after](evidence/MAINTENANCE-STEP-05.1/preservation-after.json), [actual allowlist](evidence/MAINTENANCE-STEP-05.1/exact-allowlist.json). Chỉ thêm9 design/test/evidence files, không sửa existing files, local configuration hoặc source. Không Git mutation/network fetch.

Nguồn quyết định: chỉ thị STEP05.1 chấp nhận **B design review**, không B implementation; [Decision Log Q1–Q7](MAINTENANCE-DECISION-LOG.md), FR06 §16 và các reports STEP02–05 giữ nguyên approval lịch sử. Đối chiếu actual calendar/revision/schedule, complete-context types, generator/repository/mapper/audit/AuthZ và schema/profile; không suy contract chỉ từ function name. Hai DOCX gốc đã đọc nội dung ở gate, hash không đổi; không sửa thiết kế gốc.

## 3. Root cause analysis

### 3.1. Bốn native cases đã có

[Gate native evidence](evidence/MAINTENANCE-STEP-05/gate-results.json) và [reproduction source](../../tests/maintenance/lifecycle-resume-gate.test.mjs) xác nhận:

| Case | Logical processing | Actual inserts trong candidate TX | Outcome trước intentional rollback |
| --- | --- | --- | --- |
| Pause2 | 9 slots | 7 periods +7 works | complete=true,cursor9 |
| Retained150 | 100/150 retained obligations | 100+100 | complete=false,cursor100 |
| Pause365 | 100/365 virtual skipped slots | 0+0 | complete=false,cursor100 |
| Metadata4998 | 1 pair rồi cap | 1+1,2 audits | VALIDATION_ERROR,cursor0 |

Đây là historical gate result, không chạy lại hoặc đổi thành lifecycle PASS. Q3 debt vẫn tồn tại nếu work được tạo nhưng chưa COMPLETED; **generation debt** và **unresolved maintenance obligation** không đồng nghĩa.

### 3.2. Các giới hạn khác nhau

| Dimension | Actual code | Hệ quả |
| --- | --- | --- |
| Logical sequence | Int coordinates biểu diễn bigint | Khoảng trống/calendar length không phải DB row count |
| Processing budget | `run.maxSlots≤100`; tăng processed cả NA/virtual skip/history | Dừng trước future ngay cả inserted0 |
| Work/period writes | Một occurrence cần tối đa1 pair mới | N retained missing works cần Ω(N) inserts |
| Metadata memory | `loadComplete`: revisions+periods+pauses+works≤5000 | Không phải lifetime retention limit đã được BA duyệt |
| Audit | Histories riêng có pagination, không thuộc cap5000 | Không thể lấy tổng audit làm budget generation |
| Cursor | Highest contiguous classified global prefix | Không nhảy qua debt để ưu tiên future |
| Transaction | Service hiện ReadCommitted,timeout30s,maxWait15s | Nhiều lần gọi100 trong cùng TX vẫn cộng dồn resource cost |

Loader hiện dùng ba `findMany(take5001)` theo plan IDs, sau đó work `findMany(take5001)` theo period IDs. Arrays/maps/sets đầy đủ được pure `prepareSchedule` kiểm tra; metadata cap cũng có trong pure engine. N+1 được tránh nhưng **bounded response pagination không làm internal full-history loader trở nên scalable**.

## 4. B1 range classification design

### 4.1. Proposed contracts

```typescript
// Proposed only; cannot pass a partial ScheduleContext with metadataComplete=true.
classifyVirtualSkipRange(
  context: VerifiedRangeContext,
  start: GlobalSequence,
  horizon: BusinessDate
): SkipRangeProof | null;

type SkipRangeProof = {
  first: bigint; last: bigint; revisionId: bigint;
  firstK: bigint; lastK: bigint;
  inheritedRankBefore: bigint;
  pauseFrom: BusinessDate; pauseThrough: BusinessDate;
  binding: RangeSnapshotBinding; // internal DB-bound proof, never a capability
};
```

Proof builder yêu cầu actual owner segment, boundary S/K, exact inherited rank tại start, complete next-exception/next-hole/next-revision sentinels, inclusive date upper bound và immutable snapshot binding. Caller không cung cấp proof từ HTTP; identity/proof chỉ sinh từ trusted repository trong locked transaction hoặc validated durable operation.

### 4.2. Range proof invariants và equivalence

Trong một owner segment, inherited holes T, free slot s:

`k(s)=K+(s−S)−#{t∈T:S≤t<s}`.

1. Latest revisionNo thắng cùngS; zero-length/shadowed segments không được coi là owner. Không đổi global identity.
2. Bắt đầu đúng cursor+1; split trước mọi materialized row, inherited hole, revision boundary hoặc unproven interval. Tombstone tại start được classify riêng, giữ ID/due/revision/k.
3. Trong một gap không materialized rows/holes, inherited rank h không đổi nên k tăng1 khi s tăng1. Không lấy số ngày chia MONTH/YEAR.
4. Tìm first k có due>pauseFrom và last k có due≤pauseThrough bằng existing Gregorian binary search/direct-anchor arithmetic; clamp theo segment/horizon/Int bounds. Closed intervals merge theo `(from,through]`, không union qua retained gap.
5. Xác minh toàn gap virtual: không OPEN/COMPLETED/CANCELLED-history row bị che, không current materialized inconsistency được repair. Non-NA exception bắt buộc xử lý riêng; persisted OPEN trong skipped interval có thể là INVALID_STATE theo current generator.
6. Với mọi s trong proof, due nằm trong skipped interval và không thuộc retained boundary. Trong ACTIVE_GENERATION/final-candidate calendar view hợp lệ, existing per-slot `generationEligibility` trả PAUSE_SKIPPED; không insert và classifies s. Induction từ cursor+1 đến last cho cùng final prefix, cùng remaining eligible occurrences. Khi plan thực vẫn PAUSED, proof chỉ chứng minh calendar classification, không cấp quyền generation hoặc giả ACTIVE context; explicit preparation-purpose gate vẫn bắt buộc. Không xóa nghĩa vụ Q3.
7. Ghép hai proof chỉ khi adjacency, ownership/rank/sentinel bindings phù hợp; không nhảy proof không liên tục. Any unknown → no proof, không advance.

Due=pauseDate được giữ theo Q3; due=resumeDate thuộc skip nếu đã sau original pauseDate. Same-day virtual exclusion rỗng, nhưng explicit NA đã có vẫn NA. Một due được skip bởi historical pause trước vẫn không bị biến thành debt chỉ vì nằm trước pause gần nhất.

### 4.3. Edge cases, bounds và audit

DAY/WEEK/MONTH/YEAR dùng direct anchor/clamp; leap day không cộng dồn từ due đã clamp. Same-S/multiple revisions split đúng owners. Inherited tombstones giữ global slots, không nuốt new K; materialized exception luôn là cut point. Calendar exhaustion trả explicit exhausted; coordinate overflow typed rejection trước Number conversion.

Một proof gap: O(log supported calendar) arithmetic searches, O(1) rank arithmetic khi đã có certified h; DB exception/tombstone pages và segment changes tính riêng. Toàn operation cost theo **physical metadata/required writes**, không theo số virtual skipped days. Không claim mọi inherited rank query O(logN): `COUNT` trên range vẫn có thể scan O(T). B3 dùng bounded keyset scans với durable rank accumulator; worst repeated historical rank verification có thể đắt, cần benchmark, không gọi fixed query count là fixed DB work.

Giữ legacy `maxSlots/processed` contract của `run` cho callers cũ. Proposed verified-range entry có metrics riêng `classifiedSlots`, `examinedFacts`, `rangeProofs`, `createdPairs`, `complete`; không âm thầm đổi nghĩa100. Kernel persistence/eligibility dùng chung, không generation engine thứ hai. ADVANCE_CURSOR system actor null ghi old/new + bounded proof summary, không một audit cho mỗi virtual slot và không expose internal binding.

## 5. B2 bounded backlog alternatives

| Phương án | Giải quyết | Giới hạn/quyết định |
| --- | --- | --- |
| B2-A bounded atomic | B1 long pause; debt có cost≤approved write/fact/byte budget; một TX | Không giải quyết N missing pairs>W; chỉ fast path, không permanent fallback cho valid backlog |
| B2-B durable preparation | Arbitrary finite retained backlog qua nhiều bounded TX, retry tiến triển | Cần durable operation và BA duyệt PAUSED writes/visibility/cancel semantics |
| B2-C separate debt/future | Có thể ưu tiên immediate future trong live ACTIVE | Nếu debt chưa classified thì live cursor không contiguous; cần thêm cursor/state hoặc đổiQ7. Không khuyến nghị |

**B2-A proposal:** preflight cost trước writes; maximum100 new pair candidates,≤5000 examined metadata facts resident/transaction, bounded proof count/bytes/time. Các con số là proposed resource envelope cần Backend profiling approval, không nâng cap legacy. Nếu case cần thêm phases, chuyển sang B2-B explicit pending thay vì tạo một phần rồi retry từ0. Atomic error fallback cho lỗi thực sự vẫn giữ.

**B2-B proposal:**

1. Start preparation: fresh authenticated NVKT/manage, asset→plan locks, PAUSED/open-pause/version/revision checks. Tạo operation bind baseV/revision/pause/originalC. Plan vẫn PAUSED,V,liveC,không fake close.
2. VERIFYING: keyset validate metadata/proof prerequisites qua bounded pages. Mỗi commit chỉ operation checkpoint + audit; no period/work nếu completeness cho range chưa được chứng minh.
3. PREPARING: xử lý retained range due≤original pauseDate. Tạo missing period/work bằng cùng generation kernel ở explicit **RESUME_PREPARATION** mode; existing work history, kể cả CANCELLED, không tạo replacement. Mỗi batch commit pairs+audits+operation checkpoint cùng TX. Không update liveC/version/anchor/revision.
4. CLASSIFYING: certify contiguous skipped prefix tới candidate resume business date và metadata của immediate future window. Không tạo future work trong PAUSED. NA/holes giữ identity; không persist hàng loạt NA cho virtual skips.
5. READY: prefix proof và bounded future write set sẵn sàng; vẫn PAUSED, chưa Resume success. DB clock đổi ngày thì extend classification/window từ frontier hiện có, không restart retained batches hoặc đóng pause ở timestamp cũ.
6. FINAL: reauthorize/fingerprint/baseV/revision/pause/eligibility sau locks; lấy **fresh DB time R**; refresh proof nếu cần. Chỉ khi final work-set cost nằm trong envelope mới close pause bằng actual R, ACTIVE,V+1,verify certificate/install contiguous prefix, tạo eligible future `(R,H]` và final audit/operation COMPLETED; cùng một commit. Nếu cần thêm metadata pages, return pending preparation thay vì successful Resume.

Generation trong PAUSED ở bước3 là **BUSINESS PROPOSAL**, không được lách check bằng fake `context.lifecycle='ACTIVE'`. Existing active entry vẫn chặn PAUSED. New purpose cần operation đã verify + bound cutoff≤pauseDate + actual auth; một kernel giữ chung history/snapshot/idempotency rules.

Driver tối thiểu: các **fresh authenticated bounded continuation calls** từ caller, không background privilege/broker mặc định. Cùng operation/request retry đọc durable checkpoint và xử lý batch tiếp; không tin client cursor. External scheduler STEP06 có thể được review làm driver sau, nhưng không được tự nhận authority impersonate initiating user. Provider token resolver vẫn ở ngoài TX; current internal grant/scope check trong mỗi TX. Mất grant → rollback batch hiện tại, không xóa batches đã commit.

Cancellation do current authorized manager có scope: close operation, giữ PAUSED và **giữ mọi legit retained period/work đã commit**. Không gọi đó là rollback toàn preparation. Người khác có manage có thể cancel rồi start operation mới theo current base; không sửa initiator lịch sử. BA cần duyệt hành vi này.

## 6. B3 bounded metadata loading design

### 6.1. Bốn loại completeness

| Type | Nghĩa / allowed use |
| --- | --- |
| Complete context | Toàn bộ history hợp lệ≤5000, dùng unchanged full-context APIs |
| Complete bounded range | Đủ owner/rank/pauses/materialized exceptions/work-existence/sentinels cho exact range, bound vào snapshot; chỉ dùng new verified-range entry |
| Partial context | Có trang nhưng chưa drain/sentinel/proof; không generation hoặc NO_BLOCKER |
| Unknown context | Snapshot drift, missing facts, budget chưa đủ; pending/typed rejection, không success |

Không cắt arrays rồi set metadataComplete=true; không đúc fake work array/ID để vượt validation. New branded `VerifiedRangeContext` không assignable sang `ScheduleContext`. Existing `assessEndObligations` semantics không đổi.

### 6.2. Queries/carry state đề xuất

| Collection | Bounded strategy | Completeness requirement |
| --- | --- | --- |
| Revisions | keyset `(revision_no,id)` per plan; owner query by effective_sequence_no/revision_no, next-boundary sentinel | Continuous revision numbers, nondecreasingS, latest sameS, carry prior last applicable date across NA-only segments |
| Periods | keyset `(sequence_no,id)` via existing unique(plan,sequence); targeted exceptions | Full range drained + upper sentinel; exact revisions for stored NA/terminal rows |
| Tombstones | streamed NA coordinates + owning revisionNo, rank accumulator per required historical mapping | Never drop inherited holes; checkpoint rank scan position, not only hash/count |
| Pauses | keyset `(paused_at,id)` via existing index; merge relevant overlaps | Carry union crossing lower boundary; open pause tied to op; original pause boundary preserved |
| Works | batched `EXISTS` by period_id **without status filter**; separate live/IN_PROGRESS facts when needed | Any cancelled history counts; snapshots/IDs read only for actual affected rows; no unbounded all-works include |
| Audit | separate endpoint pagination only | Not required to derive schedule ownership; not added to5000 metadata set |

Existing index on works(period_id) makes any-history existence stop at first indexed record. Absence of a particular status may still scan many rows; if native plan proves necessary, propose **new partial index** `(period_id) WHERE status='IN_PROGRESS'` in future migration, not broad privilege. Proposed tombstone partial index `(plan_id,sequence_no) INCLUDE(revision_id) WHERE status='NOT_APPLICABLE'` helps keysets; does not make arbitrary range COUNT constant-time.

Verification pages carry bounded traversal state (revision/segment key, last applicable date, period/work key, pending inherited-rank scan position/count, pause union boundary, source watermarks). Full history is not retained in JSON. Hash/fingerprint binds snapshot but **does not prove missing rows absent**: only fully drained key ranges/sentinels + validated chain + writer protocol provide completeness. Repeated historical rank validation can require multiple passes; checkpoint each pass so retries progress instead of replaying its prefix.

Binding relies on actual asset→plan locks and **all Maintenance writers checking live operation before mutation**. Freeze prevents revision/calendar/pause/work mutations outside this operation while its certificate is live; new operation writes are atomically included in checkpoint/proof updates. Base plan version alone is insufficient because generation/work updates need not bump it. Owner/out-of-band DML is outside this server-only trust boundary; cannot be made safe by a client hash. Future execution writers must join protocol before enabling this feature with them.

### 6.3. Resource accounting and consumers

Proposed initial envelope, **PENDING profiling approval**:≤100 new pairs/batch,≤512 narrow facts/page,≤5000 resident/examined facts per TX,≤32 range proofs per slice, byte budget sufficient for at least one maximum-valid checklist pair (candidate8MiB),existing30s TX cap. Carry progress when a page/proof limit is reached; never enlarge a transaction until complete. Fetch narrow calendar/identity/existence facts first; fetch JSON only for required snapshot(s), count bytes before buffering many checklist payloads. Do not confuse512 rows with512 full JSON documents.

With existing per-pair repository calls,100 new pairs imply roughly400 insert/audit statements plus bounded overhead, **not32 statements**. Either benchmark smaller adaptive batches or review parameterized bulk repository persistence; atomic RETURNING mapping/audit/history guard must remain. Final horizon has≤7 applicable future daily dates afterR, but may need preparation to certify many exceptions/revisions, so time-budget check still applies.

Create remains small empty-history/full-context path. Update keeps frozen/suffix≤1000 mutation rules; range proposal requires independent differential regression, no bypass old cap. List/detail can return current plan/history page from SQL without full-history load; exact derived schedule requires a verified projection range. If proof unavailable, return explicit internal UNKNOWN/pending field or existing typed budget error, **not null presented as calendar exhausted/exact counts**; HTTP/FE handling needs review. Plan row SQL total remains distinct from projected-period total.

End: positive blocker may be found early, but NO_BLOCKER needs complete global obligations proof; a Resume window certificate is insufficient. Keep `assessEndObligations` unchanged for full contexts; future range adapter must return UNKNOWN until all required historical/virtual ranges are certified. A large ACTIVE-plan global End-certification workflow is **not solved by reusing a RESUME operation with fake state**; review separately if needed. Scheduler later reuses verified-range kernel under its own approved orchestration; no implementation here.

## 7. Recommended architecture

Use B1+B3 as shared correctness primitives, B2-A for bounded complete fast path, B2-B for cases requiring durable progress. PostgreSQL/Prisma/current roles/asset→plan locks/AuthZ/audit suffice as infrastructure. No Redis/BullMQ/new plan status/new permission.

**Why a durable operation record:** current plan cursor cannot both remain highest contiguous classified live prefix and encode partially prepared PAUSED work plus metadata scan phase, initiator, snapshot bindings, cancellation and retry. Advancing it while PAUSED changes approved semantics; using audit JSON as mutable checkpoint lacks a single lockable/CAS state and stable uniqueness. New record separates operation progress from live business cursor. It is not assumed approved just because proposed here.

Preparation exposes additional retained work while plan PAUSED, never future work; execution must remain blocked. Read/progress cannot call newly created work completed or remove its OPEN obligation. No removal of cancelled history and no staged-work hide trick without separate BA/security review.

## 8. Function contracts

```typescript
// All proposed; transaction clients injected, no network/clock in pure functions.
loadVerifiedRange(tx, binding, requestedRange, metadataBudget): RangeLoadResult;
classifyVirtualSkipRange(verifiedRange, start, horizon): SkipRangeProof | null;
assessResumeCost(verifiedRange, phase, now, budgets): CompleteCost | NeedsMoreFacts;
beginResumePreparation(actor, planId, lifecycleInput): PreparationHandle;
advanceResumePreparation(actor, operationId): PendingPreparation | ReadyPreparation;
finalizeResumePreparation(actor, operationId): PersistedPlanWriteView | PendingPreparation;
cancelResumePreparation(actor, operationId, reason): CancelledPreparation;
```

`RangeLoadResult` phân biệt VERIFIED/PARTIAL/UNKNOWN; handle/opId không phải capability. Binding gồm planId/baseV/current revision ID+No/openPauseId/original cursor/phase/watermarks và exact inspected bounds. Server là nguồn identity/checkpoint, BIGINT string ở boundary, Int bounds trong engine. Không input timestamp/actor/cursor từ client.

Proposed generation class có verified-range entry dùng **shared eligibility/persistence kernel** và explicit ACTIVE_GENERATION/RESUME_PREPARATION purpose; giữ wrapper `run` và legacy result semantics cho callers cũ. Snapshot consistency checks không được bỏ khi chuyển sang fact/existence view. Không chốt public HTTP status/DTO/endpoint mới ở đây.

## 9. State/transaction diagrams

```mermaid
stateDiagram-v2
  [*] --> VERIFYING: authenticated start / plan remains PAUSED
  VERIFYING --> VERIFYING: bounded metadata page commit
  VERIFYING --> PREPARING: range proofs available
  PREPARING --> PREPARING: retained pair batch + checkpoint commit
  PREPARING --> CLASSIFYING: retained prefix generation classified
  CLASSIFYING --> CLASSIFYING: bounded skip/window proof commit
  CLASSIFYING --> READY: final window bounded and certified
  READY --> CLASSIFYING: date/window needs extension
  READY --> COMPLETED: final atomic Resume / plan ACTIVE
  VERIFYING --> CANCELLED: authorized cancel
  PREPARING --> CANCELLED: authorized cancel, keep committed debt work
  CLASSIFYING --> CANCELLED: authorized cancel
  READY --> CANCELLED: authorized cancel
```

```mermaid
sequenceDiagram
  participant U as Authenticated caller
  participant S as Resume orchestration
  participant D as PostgreSQL runtime
  U->>S: bounded continuation
  S->>D: BEGIN; authorize; lock asset then plan then operation
  S->>D: recheck scope/state/version/revision; DB clock
  S->>D: bounded facts / retained pairs / atomic audit and checkpoint
  S->>D: COMMIT batch
  S-->>U: PREPARING or READY (not Resume success)
  U->>S: finalize
  S->>D: BEGIN; same checks and locks; fresh business date
  S->>D: close pause + ACTIVE/V+1 + future work + cursor + audit + COMPLETED
  S->>D: COMMIT only if Q7 proof complete
  S-->>U: persisted Resume result
```

Không transaction được giữ mở giữa requests hoặc lúc đợi worker. Technical errors rollback TX hiện tại; previous committed batches không rollback theo.

## 10. Cursor and identity invariants

LiveC không đổi trong prep. Operation checkpoint là contiguous **generation-classified** prefix có proof, không phải số nghĩa vụ đã hoàn thành. Trong final TX chỉ advance liveC sau khi chứng minh đoạn `(originalC,newC]` gồm terminal/NA/history-guarded, retained materialized đúng policy, virtual skipped hoặc future pairs vừa tạo.

Period identity `(planId,sequenceNo)`, local `(revisionId,k)` và FK/code/UUID hiện có không đổi. RevisionNo và anchor/interval không đổi; only final lifecycle version V+1. Prep operation có row_version riêng, không dùng client lockVersion đếm batches. Audit/checkpoint cùng commit; sequence gaps hợp lệ sau rollback, không orphan business rows.

Chưa xử lý được lower range → không mở future generation phía trên để cài một live cursor khác. Đây là lý do không chọn B2-C. A cancelled-only period có thể generation-classified nhờ history guard nhưng vẫn OPEN/unresolved cho Q5; không tạo replacement tự động.

## 11. Q7 completion contract

Tại actual final resume date R, H=min(R+7,9999-12-31):

* Retained applicable due≤originalP và mọi earlier non-skipped obligations: tồn tại correct period+work hoặc existing terminal/history exemption hợp lệ; history CANCELLED không được replace và vẫn có thể còn nợ Q5.
* Virtual `(P,R]` thuộc union pause rules được classify skipped, preserving Q3 at P; explicit NA ngoài R vẫn không revive theoQ2.
* Applicable `R<due≤H`: correct revision/snapshot, missing eligible period/work được tạo; due>H không generation.
* Full contiguous prefix tới stop frontier được certify; không unclassified debt, partial range hoặc cap-exhausted proof bị coi complete.
* Close pause bằng authoritative timestamp, ACTIVE,V+1,updated actor/time,liveC,system/human audit,operation COMPLETED atomically commit. Revision unchanged.

READY/PREPARING chỉ là operation progress; không successful Resume. Late finalization refresh R/H, extending monotone frontier/certificates rather than restarting retained batches. Calendar exhausted với empty future set không tự End; retained obligations vẫn phải pass generation checks. Unsupported overflow/context rollback.

Final network response lost: read durable op/current plan to reconcile; không gọi lại ACTIVE Resume là một lifecycle transition mới. Existing repeated Resume INVALID_STATE semantics phải giữ ở public lifecycle command; internal status/reconciliation contract cần FE/API review, không tự biến mọi repeated POST thành200.

## 12. Failure/recovery matrix

Ký hiệu: P0=`PAUSED,V0,revision r,liveC=C0`; Aq=operation checkpoint đã commit; Wq/Auditq là các retained pairs/audits đã commit hợp lệ. Mọi row dưới là **proposed behavior**, chưa native verification. Full operation rollback chỉ đúng trước commit đầu tiên; về sau chỉ rollback TX hiện tại.

| Failure/event | Persisted plan/version/revision | Checkpoint/liveC | Visible period/work | Audit | Retry/recovery + invariant |
| --- | --- | --- | --- | --- | --- |
| Trước start/preflight fail | P0 | Không op;C0 | Không mới | Không mới | Sửa input/auth/context; không partial state |
| Giữa verification page | P0 | Aq cũ;C0 | Wq | Auditq | Page chưa commit replay từ last key; không partial complete |
| Giữa work batch | P0 | Aq cũ;C0 | Wq; batch mới rollback | Auditq | Không orphan pair; rerun same stable keys/history guard |
| Sau batch commit,response lost | P0 | Aq mới;C0 | Wq mới tồn tại | Audit batch tồn tại | Đọc row_version/checkpoint; không tạo lại keys |
| Crash trước checkpoint persistence | P0 | Cùng TX: hoặc cả writes+checkpoint commit hoặc cả hai rollback | Theo outcome commit | Cùng outcome | Không external checkpoint gap; memory counter không authoritative |
| Duplicate retry | P0 | Serialize asset→plan→op; CAS row_version | Một set work/period | Không duplicate materialize | Lookup current op/processed prefix; unique guards là defense cuối |
| Concurrent Resume | P0 cho tới winner final | Một live op/plan; loser dùng lại/check state | Không duplicate | Một final lifecycle audit | Final loser sau ACTIVE theo INVALID_STATE; reconcile outcome |
| Concurrent End | P0,không end trong live op | Aq,C0 | Wq | Không END audit | Authorized cancel prep trước, rồi Q5; không xóa nợ để End |
| Concurrent calendar PATCH | PAUSED,state guard; live-op guard giữ binding | Aq,C0 | Wq | Không stale revision audit | Không PATCH xuyên operation; ACTIVE future writers cũng guard |
| Scheduler cạnh tranh | P0 trước final; ACTIVE sau commit | Worker skip PAUSED/live op | Không scheduler prep writes | Chỉ action thực commit | Sau final dùng liveC mới/idempotency; chưa implement STEP06 |
| Grant revoked giữa batches | P0 | Aq,C0 | Wq giữ | Không audit của failed unauthorized batch | Reauth mỗi request; restore grant hoặc authorized cancel/restart bởi manager khác |
| Asset scope changed | P0;asset outside actor scope | Aq,C0 | Wq giữ | Không partial lifecycle audit | Actor ngoài scope không tiếp tục; current manager có scope xử lý |
| Plan version changed bất thường | Current persisted version,không ghi đè | Op binding stale;C current | Earlier Wq giữ | No new success audit | Conflict; authorized cancel/restart, không rewrite baseV |
| Revision changed bất thường | Current r,không revert | Binding stale | Earlier Wq vẫn snapshots cũ | No final success audit | Stop/cancel/revalidate; runtime không sửa revision history |
| Metadata page/budget reached | P0 | Commit chỉ fully verified page/batch; no false proof | Wq | Audit của actual commit | Next bounded page tiến triển; lifetime>5000 không tự invalid |
| Query/time/byte limit error | P0 | Current TX rollback;Aq retained | Wq | Auditq | Adaptive smaller batch/pages≥one valid row; repeated one-row timeout là technical issue để review/index, không tăng cap vô hạn |
| Calendar exhausted | P0 tới final | Certifies supported endpoint only | Retained Wq; no beyond9999 work | Valid final audit nếu Q7 empty future | Không auto End; overflow khác exhausted phải typed reject |
| Runtime permission denied | P0 | Aq,C0 | Wq | Auditq | Record sanitized SQLSTATE; stop security review, không owner fallback/GRANT |
| Audit insert failed | P0 | Current batch rollback,Aq cũ | Wq | Không audit mô tả uncommitted rows | Retry technical; business+audit+checkpoint atomic |
| Final Resume failed | P0,open pause vẫn open | READY/Aq;liveC vẫnC0 | Wq giữ; final future pairs rollback | No RESUME/CLOSE final audit | Retry/reclassify date then finalize; không rollback earlier legitimate debt batches |
| Final commit success,response lost | ACTIVE,V0+1,r | COMPLETED,liveC final | Wq+future pairs visible | Final human/system audits committed | Read status to reconcile; không chạy transition thứ hai |
| Authorized cancel preparation | PAUSED,V0,r | CANCELLED record;liveC C0 | Wq vẫn là retained work | Human cancel-operation audit | New operation có thể tiếp tục qua existing history; không cancel work ngầm |

Liveness cần finite, valid source history, conforming writers và tiếp tục nhận bounded calls với đủ resource cho ít nhất một đơn vị công việc. Không cam kết deadline production/fairness từ mathematical design; không giữ TX chờ external worker. Date frontier tiến lên, không làm mất retained progress; không dùng timestamp cũ làm final resume date.

## 13. Worked examples

Các examples dưới là **expected design results**, không production PASS. Trừ row9–12/15, giả sử daily owner không holes, originalC0=0, mọi applicable debt chưa có work; P=original pause date,R=final date,H=R+7; generated work không đồng nghĩa completed maintenance. `d` retained slots1..d, `t` skipped slots d+1..d+t, future next7. `V` là số bounded **metadata verification/classification transactions** thực sự cần; số của V phụ thuộc rows/bytes/rank pages, không được suy từ pause days.

Fast path chỉ dùng khi **toàn bộ** cost/proof đã được certify trong envelope. Durable total=`1 start + V + B retained-write batches + 1 final`; B=ceil(new required pairs/100) là lower bound khi không bị byte/query limit giảm batch. Không tính attempts rollback là committed TX. Future work luôn ở final TX.

| # / initial state & logical range | Expected skip / debt | New period/work pairs | Cursor progression | TX / final state | Recovery |
| --- | --- | --- | --- | --- | --- |
| 1 PAUSED,pause2d;slots1..9 | Skip1..2;debt0;future3..9 | 7 | C0→9 in final | 1 fast-path TX nếu verified;ACTIVE,V0+1,r unchanged | Atomic rollback on failure |
| 2 PAUSED,pause365d;slots1..372 | Skip1..365 bằng range proof;debt0 | 7,không365 NA rows | C0→372 final | 1 fast-path nếu facts nhỏ;otherwise2+V;ACTIVE | Pending facts checkpoint nếu cần;không budget100-day stop |
| 3 PAUSED,23/12/2006→23/12/2026,DAY | 7305 skipped slots;debt0;future7306..7312 | 7 | C0→7312 final | Như row2,cost theo segments/exceptions không7305 days | Resume date refresh khi retry |
| 4 PAUSED,150 retained +pause50 | Debt1..150;skip151..200;future201..207 | 150 prep+7 final | Op100→150→cert200;live0→207 final | ≥4+V committed;ACTIVE | After batch1 restart from101,không recreate1..100 |
| 5 PAUSED,1000 retained +pause50 | Debt1..1000;skip1001..1050;future1051..1057 | 1000+7 | Op100,…1000→1050;live0→1057 | ≥12+V;ACTIVE | Every retry advances durable range;BA paused-write approval required |
| 6 PAUSED,150 retained +pause365 | Debt1..150;skip151..515;future516..522 | 150+7 | Op100→150→515;live0→522 | ≥4+V;ACTIVE | Không tạo365 skipped work hoặc bỏ debt |
| 7 PAUSED,4998 metadata =4997 same-S revisions+pause;first dueR+1 | No debt/skip;future1..7 | 7,total metadata5012 sau commit | live0→7 | 1 nếu headers/proof fit old5000 fact envelope +new range kernel;otherwise2+V | B3 không refeed5012 rows vào old full-context API;read adapter required |
| 8 PAUSED,6000 relevant/history rows,pause365,no debt | Skip1..365;future366..372 | 7 | Operation metadata keysets tiến lên;live0→372 | 2+V;V nhiều pages,không arbitrary cap raise | Unfinished scan returns pending;không truncate |
| 9 R1 DAY anchor01/01/2026;R2 thenR3 sameS3,K1;R3 anchor03/01 interval3DAY;NA s5 thuộcR1,due06/01;P04/01,R10/01 | Retain s1=02/01,s2=03/01;skip s3=06/01,s4=09/01;s5 explicitNA;future s6=12/01,s7=15/01 | 2 debt+2 future;NA unchanged | 0→2→proof3..4→NA5→7 | 1 fast-path nếu verified;otherwise durable;ACTIVE,r3 unchanged | Split proof atNA5;không reuse s5 hoặc consume newk |
| 10 PAUSED,150 retained;slot1 OPEN with CANCELLED work;pause50 | Slot1 still unresolved debt nhưng history-guarded;149 thiếu work;skip151..200 | 149 prep+7 final | Op classifies1 without replacement,then2..150;live0→207 | ≥4+V;ACTIVE,slot1 vẫnOPEN/Q5 blocked | No uncancel/COMPLETE/automatic replacement |
| 11 MONTH anchor31/01/2028;P29/02,R31/03,H07/04 | s1 due29/02 retained;s2 due31/03 skipped;s3 due30/04 outsideH | 1 debt pair,0 future | C0→2 | 1 fast-path;ACTIVE,anchor31 unchanged | Leap/month-end direct anchor;YEAR anchor29/02/2028 returns29/02/2032 at k4 |
| 12 DAY anchor01/01/2026;P=R03/01;existingNA s3 due04/01 from pause action | Virtual skip empty;s1/s2 retained;s3 remainsNA;future s4..9 due05–10/01 | 2 debt+6 future | C0→9,NA3 preserved | 1 fast-path if verified;ACTIVE | Same-day không undo NA/CANCELLED |
| 13 Case4,crash after committed batch100 before batch2 commit | Expected ranges như case4 | First100 stay;retry adds50,final7 | DurableA100;live0 until final207 | Same ≥4+V committed plus failed attempt | No rollback claim over first100;checkpoint and audit prove replay boundary |
| 14 Case4,concurrent End/PATCH/secondResume | Debt/skip unchanged | Only current op creates same157 total | One op/CAS;live final207 once | Winner final ACTIVE,V0+1;loser lifecycle state/conflict;End cannot bypass live op | Authorized cancel before End;then Q5 still blocks unresolved debt |
| 15 DAY anchor28/12/9999;P29/12,R30/12,H31/12 | s1=29/12 retained;s2=30/12 skipped;s3=31/12 future;no s4 | 1+1 | C0→3 | 1 fast-path;ACTIVE,calendar exhausted after last slot | R=31/12 variant skips s2/s3,0 future;no overflow/no autoEnd |

V không phải một con số giả cố định: metadata6000 narrow rows cần ít nhất ceil(6000/512)=12 pages **nếu** mỗi row chỉ phải đọc một lần; inherited-rank verification/sentinels có thể tăng số pages/transactions. Ở mỗi checkpoint phải ghi exact traversal key; không retry cả6000rows từ đầu. Facts/bytes/query/time budgets quyết định actual V trong native implementation sau này.

## 14. Security and concurrency analysis

Mọi proposed write TX: authenticated identity trước TX → authorize/manage → locate scoped plan → lock asset → plan → operation → reauthorize/current asset scope/state/baseV/revision/pause → fresh DB clock → bounded facts/writes → atomic audit/checkpoint → commit. Không trust creator/assignee/client assetId; no ADMIN bypass, no automatic ALL. Runtime non-owner/NOBYPASSRLS và profile preflight vẫn bắt buộc.

Grant expires/revokes giữa batches: previous legitimate writes giữ lại, next unauthorized batch không ghi business/checkpoint; fresh authenticated manager khác có thể cancel/restart sau approval về UX. Provider ban resolver không được thay bằng authUserId nonnull hoặc gọi provider network trong TX. Driver mặc định là authenticated calls; worker authority/auth lifecycle sync cần review STEP06 riêng.

Unique live-operation + row_version/CAS + original bindings chống duplicate process/retry. Asset movement có thể đổi scope giữa batches nhưng serialize từng TX; recheck ngăn actor cũ tiếp tục. Future work execution/start/replacement writers phải honor plan PAUSED/live-operation freeze trước khi được tích hợp; hiện chưa được triển khai và **không có claim đã enforced**.

Runtime không UPDATE identity/revision/audit hoặc DELETE/TRUNCATE/DDL. Operation ID/binding không capability. Do not expose checkpoint JSON, raw SQL, grant internals, provider tokens hoặc arbitrary URLs. Durable preparation không tự đóng SEC03/DEP01/DB03.

## 15. Schema/API/FE impact

### 15.1. Proposed schema delta — không tạo migration

Nếu duyệt B2-B, đề xuất **một** bảng `maintenance_resume_operations`; chưa thêm plan status/permission, chưa đặt column vào period/work. Exact candidate fields:

| Columns | Proposed SQL type / constraints |
| --- | --- |
| id | BIGINT GENERATED BY DEFAULT AS IDENTITY PK,positive |
| plan_id,pause_id,revision_id | BIGINT NOT NULL,positive; FK plan; FK(pause_id,plan_id); FK(revision_id,plan_id),RESTRICT |
| initiated_by | BIGINT NOT NULL FK users,immutable |
| base_lock_version, row_version | BIGINT NOT NULL ≥1; base immutable,row_version CAS |
| revision_no | INTEGER NOT NULL >0,immutable binding checked against revision |
| original_generation_cursor | INTEGER NOT NULL ≥0,immutable |
| debt_frontier_sequence_no | INTEGER NULL during VERIFYING,then≥originalC; retained generation frontier,not completion count |
| classified_through_sequence_no | INTEGER NOT NULL ≥originalC,monotone service conditional UPDATE; cannot exceed actual certificate |
| phase | VARCHAR(24),VERIFYING/PREPARING/CLASSIFYING/READY/COMPLETED/CANCELLED |
| pause_business_date | DATE NOT NULL,0001–9999,immutable from actual paused_at |
| classification_as_of_date | DATE NULL until classification certificate,monotone; never client-supplied resume date |
| verification_cursor | JSONB NOT NULL object,fixed validated shape,≤16KiB; page keys/rank scan carry only |
| context_certificate | JSONB NULL/object,≤16KiB; exact bounds/watermarks/checked summaries,not whole history/hashed assertion alone |
| prepared_pair_count | BIGINT NOT NULL DEFAULT0,≥0; metric,not cursor |
| created_at,updated_at | TIMESTAMPTZ(6),NOT NULL,updated≥created |
| finished_at | TIMESTAMPTZ(6) NULL; terminal phases require≥created,live phases requireNULL |
| cancelled_by,cancel_reason | BIGINT FK users /TEXT; CANCELLED requires both,reason1–2000; otherwiseNULL |
| final_cursor_sequence_no | INTEGER NULL; COMPLETED requires≥originalC; non-COMPLETEDNULL |

Partial UNIQUE(plan_id) WHERE phase IN live phases. Index(plan_id,created_at,id) for scoped history. Add UNIQUE(id,plan_id) on existing pauses to support composite FK; revision composite target already exists. This is a **future additive migration delta**, not modification of #11 bytes. Validate phase/proof shape in service; CHECK/RLS alone do not prove monotone cross-row semantics.

Optional indexes after native query-plan evidence: works(period_id) WHERE status='IN_PROGRESS'; periods(plan_id,sequence_no) INCLUDE(revision_id) WHERE status='NOT_APPLICABLE'. No hidden new summary/tombstone table. Candidate future #12 path listed in proposed allowlist; actual chain/time must be rechecked before explicit implementation.

### 15.2. RLS/ACL/catalog

New table ENABLE RLS, reviewed migration owner; runtime SELECT/INSERT initial VERIFYING + UPDATE only phase,row_version,progress/certificate/metric/time/cancel/final fields. No UPDATE id/plan/pause/revision/base/initiator/created, no DELETE/TRUNCATE/DDL/grant option; identity sequence USAGE only. Update old-live rows only; terminal immutable. PUBLIC/anon/authenticated/service_role/QR backfill/provisioner receive no new privileges. Same dedicated runtime role, no new identity/SECURITY DEFINER.

Existing period/work ACL currently permits relevant INSERT structurally but **does not authorize business prep in PAUSED**; service active-only guard must not be bypassed merely because SQL allows it. No additional broad period/work grants are proposed.

New begin/batch/cancel-operation audit actions need an explicitly reviewed union extension in audit CHECK and TS vocabulary; entity stays PLAN,operationId in JSON. Existing materialize/generate/cursor system events and human final RESUME/CLOSE remain. Historical allowed actions retained verbatim. #12 SQL may ALTER CHECK additively; #1–#11 and stage11 catalog/profile bytes remain unchanged.

New stage12 catalog/profile/safety module must pin full chain, FK/index/CHECK/owner/RLS/ACL/defaults/sequence plus old-scope preservation. Stage11 and older exact manifests remain historical; unsupported runners fail closed on12. No unknown migration acceptance or reuse QR approval as Notification/Maintenance approval. Native stage12 fresh/upgrade/security proof **NOT RUN**.

### 15.3. API/FE and rollback/recovery

Internal PendingPreparation/Ready/Completed/status/cancel contracts require FE/API review before wire integration. No automatic choice of202/409/200, polling interval, public status route or12th Maintenance endpoint. Manage does not imply maintenance.read; operation outcome access must be explicitly authorized for initiating/current manager without leaking a full asset profile. Existing `/plans/{id}` read and mutation error precedence preserved.

Read UX must show PAUSED + preparation progress and explain already-prepared retained work if BA approves visibility; cannot label it ACTIVE/success. Cancellation cancels operation only, keeps legitimate debt work. Progress denominators remain applicable periods, not result/work row counts. Required response for UNKNOWN derived metadata needs explicit wire agreement.

Rollback deployment: feature disable stops new preparation/advance, retains schema/history; current batches atomic. Do not drop operation table/cancel debt works to emulate pre-operation state. Old app may reject stage12 or fail large full-context reads, so **blind binary downgrade is not safe**; maintain compatible read/recovery path or forward fix after review. Migration locks/index build cost/backup/recovery and shared security blockers need separate deployment approval. No shared migration/profile is authorized here.

## 16. Test matrix

### 16.1. Actual review-only tests

```powershell
node --test tests/maintenance/resume-scalability.design.test.mjs
```

[TAP](evidence/MAINTENANCE-STEP-05.1/design-tests.tap): **9 leaf PASS,0 parent,0 FAIL,0 SKIP**. [Measured examples](evidence/MAINTENANCE-STEP-05.1/examples.json): seed85659649,500 generated contexts,1507 certified ranges và11290 per-slot oracle checks **trên tổng fixed/generated prototype runs**. Không cộng ranges/assertions/samples thành leaf tests. No silent discarded contexts.

Prototype dùng actual complete-context engine≤5000, stops trước stored exceptions, binary calendar searches và existing per-slot generationEligibility oracle. Fixed cases kiểm tra four units, boundaries/same-day, multiple/same-S revisions,inherited NA,materialized OPEN/COMPLETED/CANCELLED-history cutpoints. Một range0001→9999 chứa3652057 slots được arithmetic certify trong1 proof; timing chỉ observation local, không SLA.

Đây **không phải B3 loader, durable checkpoint hoặc production generation implementation**. Không native PostgreSQL mới/concurrency/crash simulation trong STEP05.1; native evidence STEP05 giữ nguyên và được assertions đối chiếu. Initial prototype test run có8PASS/1FAIL vì nhầm sequence3=04/01 là retained trong pause bắt đầu03/01; sửa expected của test mới theoanchor+k, không sửa production hoặc historical tests. Initial TAP và final outputs giữ trong [source checks](evidence/MAINTENANCE-STEP-05.1/source-checks.json).

### 16.2. Mandatory implementation acceptance — proposed, NOT RUN

| Gate | Required evidence |
| --- | --- |
| B1 differential | Oracle per-slot với disconnected/overlapping pauses,all units,clamp/leap,years1/99/9999,sameS/empty segments,old/current NA,cancelled rows; enumerate every classified range,no debt skip |
| B3 completeness | Keyset sentinels,truncated pages/work-exists(false) proof,>5000 histories,large cancelled history,rank scan across checkpoints; never partial→metadataComplete |
| Native schema | Exact #1–#12 fresh/#11→#12 upgrade,old rows/catalog preserved,composite FKs/partial unique/phase/bytes constraints |
| Runtime | Actual non-owner/NOBYPASSRLS; column denies/sequence/terminal guards; managed roles no new access; no owner fallback |
| Native bounded batches | 150/1000 retained,4998/6000 metadata,1000s revisions/tombstones,latency/query-plan/byte budgets; SQL statements and rows distinct metrics |
| Atomicity | Fault each pair/audit/checkpoint/final pause/state/version/cursor boundary; snapshot all relevant tables including operation |
| Crash/retry | Before/after commit,ambiguous response,checkpoint atomicity,duplicateadvance,authorized cancel/restart; preserve prior committed batches |
| Concurrency | Pause/Resume/End/PATCH/generation/asset move/live-operation unique,runtime PIDs/pg_blocking_pids; winner/loser version and audit |
| Auth | Per-batch grant expiry/revoke/internal inactive/provider auth boundary/scope move; no cross-user op capability/ADMIN bypass |
| Q2/Q3/Q4/Q5/Q7 | Frozen/history preservation,UTC+7 midnight while READY,open-pause End semantics,all-history guard,exact final horizon,unresolved debt not completed |
| Regression | STEP02 native/permission/security,STEP03 fixed/generated/TZ,STEP04 unit/native/races/rollback,Auth/Asset/QR/Notification relevant subsets via evidence-safe snapshots |
| Source | Source-isolated TS,changed-file lint/syntax/links/secrets/diff; full workspace typecheck separately classified,44 historical archive diagnostics not silently repaired |

Resource acceptance phải chứng minh finite metadata page/query execution, không chỉ response size. Finalize tests cần date moving while pending, many tombstones in future window, no eternal restart of previously verified prefix. Performance outcome chưa biết; design readiness không đóng các gates này.

## 17. Exact proposed implementation allowlist

[Proposed paths](evidence/MAINTENANCE-STEP-05.1/proposed-implementation-allowlist.json) là danh sách **review**, không authorization sửa file. Actual9 files STEP05.1 nằm trong allowlist riêng. Các nhóm future delta:

* Existing: maintenance.types/revision/schedule cho shared facts/proof entry; generation.service cho shared kernel; plan repository/mapper/service cho verified-range reads/live-op guard; audit repository cho vocabulary. Giữ public full-context legacy signatures/semantics.
* New: maintenance.range,maintenance-range.repository; ba resume-preparation modules; ba lifecycle modules. Service→Repository→Prisma; không framework/broker mới.
* Schema/tooling: schema.prisma; candidate `prisma/migrations/20261224080000_add_maintenance_resume_preparation/migration.sql`; new resume catalog/profile/renderer/verifier/safety module. Candidate timestamp/ordinal chỉ reserved để review; nếu baseline thay đổi, revise exact allowlist trước khi viết. Không tạo migration file ở bước này.
* Exact named range/metadata/preparation/concurrency/recovery/lifecycle tests và implementation report có trong JSON. Historical tests/manifests không được sửa để làm PASS; chạy qua snapshot phù hợp stage.

Không có Frontend/Permission Contract/dependencies/.env/shared SQL/STEP06 scheduler implementation trong proposed list. Thêm path ngoài danh sách phải có reason/allowlist update trước khi edit và đúng approval phase.

## 18. Decision register

| ID | Proposal | Approval authority / current status |
| --- | --- | --- |
| D-T01 | Arithmetic B1 proof + separate slots/facts/pairs metrics,keep legacy wrapper | Backend owner — PROPOSED |
| D-T02 | B3 typed verified-range loading/keyset/sentinels/rank carry | Backend owner — PROPOSED |
| D-T03 | Shared eligibility/persistence kernel with explicit prep purpose | Backend owner + BA for paused-write branch — PROPOSED |
| D-T04 | Resource envelope/byte bound/native performance/test plan | Backend owner — PROPOSED;numeric limits not final |
| D-B01 | Retained-only period/work generation while PAUSED | BA — PENDING_CONFIRMATION |
| D-B02 | Preparation visible/pending;work execution blocked;not successful Resume | BA — PENDING_CONFIRMATION |
| D-B03 | Cancel/restart keeps earlier committed retained work;another authorized manager may restart | BA — PENDING_CONFIRMATION |
| D-B04 | Q7 success only final fresh-date complete commit;user-visible reconciliation | BA confirmation of orchestration,not rewrite Q3/Q7 — PENDING |
| D-A01 | One durable operation table,phase checkpoint separate from liveC | Architecture/security owner — PROPOSED |
| D-A02 | Future #12 schema/new table RLS/column ACL/audit CHECK/optional indexes/stage12 tooling | Architecture/security owner — PROPOSED |
| D-A03 | Internal pending/status/cancel mapped to API/FE;preserve repeated lifecycle errors | API/FE owner + BA where business-visible — PROPOSED |
| D-A04 | External scheduler as optional future driver | STEP06 architecture approval separately;NOT IMPLEMENTED |

User STEP05.1 approval covers **review only**. Q1–Q7 approved baseline remains unchanged. No proposed row above is APPROVED by this report; no FE/shared deployment approval fabricated.

### Decision matrix

| Combination | Business/Q1–Q7 | Transaction/concurrency/recovery | Scale/metadata | DB/security/API impact | Complexity/maintenance |
| --- | --- | --- | --- | --- | --- |
| A permanent | Protects safety but valid large plans cannot progress;user rejected | Simple atomic | No scale fix | Low | Simple but unacceptable functional dead end |
| B1+B2-A only | Q2/Q3/Q7 for small cost | One bounded TX | Long pause fixed;large debt/history still blocked | B1/source only initially | Useful fast path,insufficient target |
| B1+B3+B2-B | Retains debts/identity;paused writes and pending visibility need BA | Durable commits + atomic final;clear recovery/protocol | Finite backlog progresses;history pages bounded | One proposed table/stage12/ACL +API/FE review | Moderate;preferred reuse,explicit durability cost |
| B1+separate debt/future | Risk new success/debt meaning | Requires dual frontiers/merge proof | Can prioritize future | Cursor/schema/API/Q7 changes | Greater semantic burden;not preferred |
| B3 raise5000 | No completeness/scalability proof | Larger TX/memory | Lifetime history still eventually exceeds | Config/source drift | Not recommended |
| B3 truncate arrays | Can lose debt/tombstones/history | False safe commit | Incorrect | Breaks contracts | Rejected |
| B3 verified-range +durable scan | Semantics explicit,UNKNOWN until proof | Snapshot/writer protocol needed | Physical facts bounded;no retention deletion | Typed adapters/checkpoint +benchmark | Preferred;not a promise of O(1) total history work |

## 19. Questions requiring BA confirmation

1. Có cho preparation tạo đúng retained PERIODIC work trong PAUSED,giữ UNASSIGNED/assignment rules,không execution/future/replacement không? Đây là extension ngoài active-only generation hiện hành.
2. Có chấp nhận hiển thị PAUSED + preparation progress,work retained tăng dần nhưng Resume chưa thành công;không phát Maintenance Notification mới không?
3. Khi cancel/authorization loss/final failure,có giữ work retained đã commit và cho authorized manager cancel/restart operation không? Không được hứa rollback toàn operation.
4. Có chốt actual successful Resume chỉ ở final complete commit với fresh R/H, trong khi pending responses/reconciliation là separate API/FE design không?

Nếu B01 không được duyệt, cần review staging visibility/schema hoặc thay Q7 với BA; không tự chuyển sang B2-C hoặc A permanent. Không gửi tin cho BA/third party trong task này.

## 20. Proposed implementation sequence

1. Review/chốt D-T/B/A và exact allowlist; giữ implementation=false đến khi có explicit approval. Không bắt đầu bằng migration hoặc production lifecycle edits.
2. Pure B1/shared-facts refactor với differential tests,giữ legacy assertions;review B3 range proof invariants/types trước DB integration.
3. Chốt schema/ACL/catalog proposals,native isolated stage12 fresh/upgrade/security/query plans;không Supabase. Existing#11 proof không thay stage12 evidence.
4. Implement B3 bounded repository +VERIFYING metadata carry,stress>5000,byte/query/time budgets và snapshot drift tests.
5. Implement durable preparation retained-only purpose under approved BA policy,checkpoints/audit/idempotency/crash/auth/scope/cancel matrix.
6. Implement lifecycle Pause/Resume/End với final Q7 integration/live-op guards;negative and concurrency/rollback tests;honest End UNKNOWN khi full debt proof thiếu.
7. Read/API/FE contract review riêng;chưa wire DTO/status mới hoặc sửa Frontend. Run required STEP02/03/04/business regressions và source checks,evidence-safe snapshot.
8. Báo cáo implementation và dừng review;STEP06 external scheduler approval riêng. Không tự triển khai worker/cron/deployment.

## 21. Remaining blockers and handover

**Design READY_FOR_REVIEW; implementation NOT APPROVED.** STEP05-GATE01 còn mở cho tới khi BA và technical/architecture decisions được chốt **và** implementation/native evidence đáp ứng chúng. Pause/Resume/End chưa hoàn thành. Nếu giữ đồng thời “không writes/staging trong PAUSED”, “không unbounded final transaction” và “không partial successful Resume” thì N work lớn không có solution chỉ bằng query optimization; đây là decision boundary cần review.

Giữ **SEC-03/DEP-01/DB-03 BLOCKED**, Permission Admin historical **5 PASS/9 FAIL**, Dedicated Client **DEFERRED TO DEP-01**. Schema/security/API/FE/native continuation performance đều chưa nghiệm thu. Không full repository/production readiness claim.

Actual STEP05.1 changes: report này, [test-only prototype](../../tests/maintenance/resume-scalability.design.test.mjs), [preservation-before](evidence/MAINTENANCE-STEP-05.1/preservation-before.json), [allowlist](evidence/MAINTENANCE-STEP-05.1/exact-allowlist.json), [TAP](evidence/MAINTENANCE-STEP-05.1/design-tests.tap), [examples](evidence/MAINTENANCE-STEP-05.1/examples.json), [checks](evidence/MAINTENANCE-STEP-05.1/source-checks.json), [preservation-after](evidence/MAINTENANCE-STEP-05.1/preservation-after.json), [proposed implementation paths](evidence/MAINTENANCE-STEP-05.1/proposed-implementation-allowlist.json). **9 new files;0 existing files edited.**

No database/process opened trong STEP05.1;không resource DB cần cleanup. Temporary generated/build/config files không tạo;no dependency install. Syntax/lint/secret-pattern/docs-link/whitespace và preservation results nằm trong source-checks;full workspace/source-isolated typecheck và production/native regression **NOT RUN** vì design-only/no production change. Historical44 archive diagnostics không bị sửa hoặc gọi PASS.

Không sửa approved source,Schedule Engine/Core,Prisma schema,migrations,profiles,Word/DBML/reports/evidence lịch sử,dependencies,.env,Frontend. Không Supabase,stage/commit/push/PR/merge. **Dừng chờ review và explicit implementation approval;không tự chuyển STEP06.**
