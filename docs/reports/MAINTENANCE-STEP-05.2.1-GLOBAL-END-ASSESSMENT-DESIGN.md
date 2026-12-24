# FR-06 Maintenance — STEP 05.2.1: Global End Assessment Architecture Review

Ngày thực hiện: **23/12/2026, UTC+7**.

**MAINTENANCE_STEP_05_2_1_GLOBAL_END_ASSESSMENT_READY_FOR_DECISION_REVIEW**

`E-A01 = PENDING_EXPLICIT_REVIEW`

`STEP_05_3_SCHEMA_READINESS = BLOCKED_PENDING_END_ASSESSMENT_DECISION`

## 1. Executive summary

Khuyến nghị **D: C trong một giao dịch A cho đường xử lý thông thường; B chỉ làm fallback khi lượng metadata vật lý không hoàn tất trong ngân sách**, với approval nghiệp vụ/kỹ thuật riêng trước implementation. Không cần B chỉ vì vượt5000: prototype C đã kiểm chứng lịch sử **5001,10001,20001 facts** trên PostgreSQL cô lập, không tăng cap của engine production. C không cần tải checklist/audit/full cancellation history để tìm nghĩa vụ còn thiếu.

Tuy nhiên C không chứng minh được thời gian cố định cho mọi lịch sử hợp lệ: phải kiểm tra membership/ownership của metadata vật lý; query trả một boolean vẫn có thể duyệt hàng nghìn rows. Không có persisted trusted summary hiện hành. A/C-only với budget cố định và retry từ đầu có thể bế tắc trên lịch sử đủ lớn. **Không đề xuất coi UNKNOWN lặp mãi là business policy được chấp nhận.** B dự kiến checkpoint các phép chứng minh đọc, không sinh/cancel công việc trong assessment.

Một gate khác **E-W01 — final future mutation budget** độc lập với assessment: N future rows cần loại vẫn đòi Ω(N) writes/audits trong atomic End. Durable assessment không giải quyết N lớn hơn ngân sách ghi. Giữ nguyên Q5/atomic End, không partial cancellation; trình riêng lựa chọn vận hành/nghiệp vụ ở mục13/22. Chưa có approval để thay semantics này.

Thực chạy: **14 design leaf tests PASS,0 FAIL/0 SKIP**, gồm1000 deterministic contexts so legacy và independent oracle; **11 native experiments PASS**, không gộp experiments/samples vào TAP leaf count. Native role thật `ips_app_runtime_v1`, stage11/profile71 policies trước/sau PASS. Đây là feasibility evidence, **không production global certificate hoặc End acceptance**.

## 2. Baseline preservation và nguồn đối chiếu

| Actual baseline | Kết quả |
| --- | --- |
| Branch | `feat/maintenance-plan-cycle` |
| HEAD | `ed0400fb92e92ca460a70434d23a97a78e181c08` |
| Index | Rỗng |
| Tracked + prior-untracked paths | **1035** đo bằng `git ls-files -c -o --exclude-standard -z`, không lấy expected count thay measurement |
| Migration cuối | #11 `20261222173120_add_maintenance_foundation` |
| Permission Contract | 1.4.0,37 entries |
| Existing files được phép sửa | **0**, gồm Decision Log cũng không được append trong review này |
| Actual allowlist mới | **12 exact paths**, lập trước edits |

[Before](evidence/MAINTENANCE-STEP-05.2.1/preservation-before.json), [allowlist](evidence/MAINTENANCE-STEP-05.2.1/exact-allowlist.json), [after](evidence/MAINTENANCE-STEP-05.2.1/preservation-after.json) lưu exact path/SHA-256. Toàn1035 baseline files và hai local configuration hashes giữ nguyên; tập này gồm68 STEP02/03/04,9 STEP05 gate,9 STEP05.1,20 paths của STEP05.2 và436 historical prior-untracked. STEP05.2 có một Decision Log append đã nằm trong baseline mới; **không append lần nữa**.

Đối chiếu nội dung [FR06 §16](YeuCauChucNang_QuanLyBaoTri.md), [Decision Log](MAINTENANCE-DECISION-LOG.md), STEP [01.1](MAINTENANCE-STEP-01.1-TECHNICAL-DECISIONS.md)/[01.2](MAINTENANCE-STEP-01.2-DECISION-REGISTER.md)/[02](MAINTENANCE-STEP-02-DATABASE-FOUNDATION.md)/[03](MAINTENANCE-STEP-03-SCHEDULE-ENGINE.md)/[04](MAINTENANCE-STEP-04-PLAN-CORE-SERVICE.md)/[05](MAINTENANCE-STEP-05-PLAN-LIFECYCLE.md)/[05.1](MAINTENANCE-STEP-05.1-RESUME-SCALABILITY-DESIGN.md)/[05.2 §15](MAINTENANCE-STEP-05.2-RANGE-ENGINE.md), actual pure range/schedule/revision/calendar modules, generation/repository/service/authorization/mapper/audit, Prisma schema,#11 SQL và approved local profile. Proposed #12 chỉ là thiết kế ở STEP05.1; không có #12 trong chain. AGENTS và installed Next data-security guide được đối chiếu; không viết Next/FE code.

Nguồn approval mới là chỉ thị STEP05.2.1 của người dùng: STEP05.2 local đã được chấp nhận, E-A01 **review** được phép, implementation=false. Q1–Q7,D-B01–04,D-T01–04,D-A01–02 giữ approval/phạm vi đã ghi; không tạo BA/FE approval mới.

## 3. Q5 invariants

End chỉ thành công nếu đồng thời: actual manage permission + current asset scope; lifecycle hợp lệ; optimistic preconditions đúng; không PERIODIC IN_PROGRESS thuộc các periods của plan kể cả due tương lai; không applicable due≤D còn OPEN hoặc virtual chưa materialize; proof global đầy đủ và nhất quán; final writes/audit nguyên tử. CONDITION work không có period của plan nên không tự mở rộng thành blocker của mọi plan cùng asset.

| Khái niệm | Ý nghĩa cho End |
| --- | --- |
| Generation-classified slot | Có thể chỉ đã skip/NA/materialize/history-guard; không chứng minh hoàn thành |
| Materialized period | Có row/identity; OPEN vẫn có thể là debt |
| Resolved obligation | Period COMPLETED theo trustworthy completion workflow; không suy từ work count |
| Explicit exemption | Period NOT_APPLICABLE hợp lệ; không gọi là completed |
| Virtual skip | Unmaterialized occurrence trong union `(P,R]`; Q3 giữ due≤P của pause đó |
| Unresolved applicable obligation | OPEN hoặc thiếu row tại occurrence applicable due≤D, kể cả work CANCELLED-only/UNASSIGNED/ASSIGNED |

Không lấy calendar exhaustion, empty future, Resume certificate, generation cursor hoặc absence of live work làm Q5 negative proof. Khi UNKNOWN/BLOCKER: không cancellation, không ENDED/version+1/success audit. Nếu OPEN persisted nằm trong skipped interval mà service không chứng minh consistency, trả UNKNOWN/INCONSISTENT_FACTS; không tự miễn row đó. Đây là conservative design đề xuất, không sửa legacy policy trong review.

## 4. Actual root cause

`MaintenancePlanRepository.loadComplete()` lấy revisions/periods/pauses bằng3 batched queries `take5001`, rồi toàn works gồm CANCELLED theo period IDs bằng query4. Tổng r+p+z+w phải≤5000 trước mapper tạo ScheduleContext. Audit histories riêng có pagination, không nằm trong cap. Tuy read response có pagination, internal complete loader vẫn có lifetime-history dependency.

`scheduleContext()` map đủ arrays rồi `prepareSchedule()`. `assessEndObligations()` gọi prepare, xét IN_PROGRESS trong work arrays, lấy earliest first occurrence của mọi revision, rồi `nextApplicableOccurrence(...,today,maxExamined=50000)`. Search lại prepare; merge stream stored rows/virtual owner segments, skip terminal/NA/pause. Vượt metadata cap throw PROJECTION_LIMIT; thiếu completeness trả UNKNOWN, search hết budget trả UNKNOWN/SEARCH_BUDGET. Không phải lỗi off-by-one hoặc chỉ cần tăng5000→10000.

Revision validation cần full chain revisionNo liên tục/S không giảm, latest same-S owner, inherited NA rank, stored coordinate/due và applicable monotonicity qua cả segment toàn NA. `generation.run()` tiến cursor sau cả WORK_HISTORY/NA/skip và không bump lockVersion; OPEN+CANCELLED vẫn chưa hoàn thành. Range producer STEP05.2 chỉ chứng minh complete **in-memory≤5000**, ghi rõ `databaseCompleteness=NOT_ESTABLISHED`; không phải DB/global producer dùng cho End.

Minimal End facts gồm plan/asset/state/version, revision headers/calendar/S/K, NA identities/ranks, period identity/local/global/due/status, pause interval boundaries, existence/consistency của relevant live works và integrity/catalog binding. Không cần full audit payload, checklist qua network, work cancellation notes/assignment display, asset display. Checklist equality có thể kiểm tra SQL ở DB. Không đọc full cancelled history vẫn phải giữ OPEN+CANCELLED là debt; không giả full work history rỗng cho legacy engine.

Future facts không được bỏ blanket: mọi IN_PROGRESS kể cả future; NA tương lai có thể là inherited hole ảnh hưởng local mapping; full owner-chain/order integrity và future mutation cost đều cần kiểm tra. Chỉ bỏ display/payload hoặc một range đã có proof không liên quan.

## 5. Alternative A — bounded single transaction

Sau permission/scoped locate, asset→plan locks, reauthorize/resource recheck/state-before-stale, dùng current locked rows và DB clock. Khuyến nghị **READ COMMITTED + toàn bộ writers bắt buộc cùng asset→plan lock protocol** cho final write transaction: sau locks không conforming writer nào đổi plan metadata trong assessment. Cùng một bounded TX, drain keysets, có thể early positive exit. Không external calls/user interaction trong TX.

REPEATABLE READ hữu ích cho read-only inspection nhưng không tự làm snapshot tươi sau khi đợi lock: auth/lookup trước lock có thể đã thiết lập snapshot. Final write path phải restart snapshot/transaction phù hợp hoặc chứng minh protocol lock trước snapshot metadata; không ghép old RR proof với fresh unlocked UPDATE. PostgreSQL phân biệt snapshot của READ COMMITTED và REPEATABLE READ; retry toàn transaction khi conflict, không reuse certificate. [PostgreSQL17 isolation](https://www.postgresql.org/docs/17/transaction-iso.html).

Budget hết/statement timeout/deadlock/serialization: rollback toàn unit; UNKNOWN nếu có thể xác nhận no writes, hoặc propagate technical failure theo convention; không catch aborted transaction rồi tiếp tục. Bounded retries cho40P01/40001, fresh auth/state/date; không retry FK/CHECK/ACL như transient success. Chưa sửa maxWait15s/timeout30s hoặc thêm config. Candidate512 facts/page không thành production default trong bước này.

A giải quyết finite histories nằm trong measured envelope, không arbitrary physical history dưới một fixed wall-time. Retry từ đầu không phải continuation. **A-only permanent rejection chưa được BA chấp nhận.**

## 6. Alternative C — optimized global obligation proof

### 6.1. Positive probes và narrow facts

Trước negative scan, query IN_PROGRESS trên toàn plan, OPEN applicable due≤D, immutable/snapshot inconsistencies. Positive blocker có thể dừng sớm mà không cần chứng minh toàn bộ absent set; chỉ trả safe reason, không tiết lộ ngoài scope. Native CANCELLED-only10001 rows:2 queries/33 serialized bytes, không tải10001 work objects.

Negative proof dùng revision/period/pause keysets; live work status/FK/snapshot được kiểm tra riêng trong cùng writer-consistent view. DB PK/FK/CHECK/unique được exact manifest xác minh cung cấp tính duy nhất/source identity/state shape; không coi unchecked arbitrary memory objects có các bảo đảm này. Canceled work snapshots có thể giữ due/checklist cũ hợp lệ sau remap, không bắt ép equality với period hiện hành.

### 6.2. Sequence-set proof, không count equality

Với active owner segment r=[S,E], K, inherited NA set `T_r={t≥S | t.status=NA, oldRevisionNo<r.no}`:

```text
s ∉ T_r: k(s) = K + (s−S) − rank(T_r,s)
F_r(k) = direct-anchor Gregorian occurrence date
O_r(D) = {s∈[S,E]\T_r | F_r(k(s))≤D}
U = union các O_r(D) trừ explicit NA và eligible pause skips
End negative ⇔ mọi s∈U có exact same-identity COMPLETED period
               và không IN_PROGRESS toàn plan và không inconsistent facts
```

Không dùng `COUNT(COMPLETED)=COUNT(expected)` riêng lẻ. Expected identity set phải được định nghĩa đúng owner/rank/due boundary; database uniqueness loại duplicate identities; mỗi COMPLETED row phải chứng minh membership đúng s/r/k/due, future completed không bù missing old slot. NA/inherited holes/pause coverage hợp union, không cộng trùng exemption.

### 6.3. Streaming traversal và chứng minh completeness

1. Drain **toàn revision chain** bằng revisionNo keyset, kiểm tra liên tục, nondecreasingS, id/plan/calendar bounds. Same-S group chỉ revisionNo lớn nhất owns; giữ các shadowed headers cho validation stored NA/history.
2. Với từng owner, xác định exact E từ next distinctS hoặc Int maximum. Drain period global sequence bằng unique(plan,sequence), có lower/upper sentinels; validate all relevant rows với revision thật. Stored NA thuộc old revision được validate theo mapping tại revision cũ, không ép remap sang owner hiện hành.
3. Stream inherited holes và carry rank tại S/start; increment đúng một lần mỗi hole. Với gap không stored row, không có inherited hole giấu bên trong vì hole bắt buộc là NA period row và range đã drain. k tăng1 trong gap; không dùng ngày chia MONTH/YEAR.
4. Calendar binary search tìm k cuối due≤D. Gap local interval giao `[K,kDue]`, clamp segment/Int/calendar. Convert từng pause `(P,min(R,D)]` thành interval k bằng AFTER(P)/AT_OR_BEFORE(R); sort/merge exact union. `firstUncovered` tìm applicable missing k bằng endpoints; không enumerate skipped days. Nếu có, BLOCKER.
5. Stored COMPLETED/NA phân loại riêng; OPEN applicable due≤D chặn kể cả không work hoặc cancelled-only. Retained boundary due=P không bị pause đó miễn; disconnected pauses không được nối qua applicable gap. Persisted OPEN trong skip cần consistency review, không âm thầm trừ khỏi debt.
6. Carry last applicable calendar date qua owner segments, kể cả NA-only; validate stored local uniqueness/global ordering và không bỏ historical exceptions. Nếu calendar hết, vẫn drain/assess historical ranges. Termination sentinel phải chứng minh không còn unscanned rows trong mọi required key domain; `page.length<limit` chỉ đủ trong exact snapshot/lock protocol và exact predicate.
7. Negative certificate chỉ sau khi toàn required domains drained và live-work/consistency scans complete. Không page cap/truncated arrays→complete. Full future tail integrity/mutation-cost inspection có thể cần pass riêng, không lẫn với due-set coverage.

**Completeness argument:** revision chain partition xác định duy nhất owner cho mọi supported s. Trong mỗi segment, rows và các gaps giữa rows là disjoint exhaustive partition. Hố inherited chỉ nằm trên stored NA nên không ẩn trong gap. Stored branches xét exact identity; gap branch là affine k-map với constant rank và exact pause-union coverage. Mọi due≤D free coordinate vì thế hoặc resolved/exempt/skip hợp lệ, hoặc được báo blocker. Add global IN_PROGRESS và consistency checks mới đủ negative result. Proof này dựa trên complete facts + writer contract; không phải một hash hoặc sample count.

## 7. Alternative B — durable End assessment, conditional fallback

Chỉ cần B khi C không hoàn tất physical validation trong bounded TX và yêu cầu vẫn cho valid large-history plans tiến triển. Tối ưu C được kiểm chứng trước; B không được chọn vì Resume có operation table. Persist checkpoint đọc/certificate, **không future cancellation/End/work generation giữa batches**. Plan giữ ACTIVE hoặc PAUSED; operation pending là UX mới phải BA xác nhận.

| Snapshot strategy | Đánh giá |
| --- | --- |
| Plan lockVersion đơn thuần | Không đủ; native runtime đổi work/cursor không bump version |
| Metadata epoch | Chỉ đủ nếu mọi writer bump atomically; mới schema/writer contract, không tự phát hiện owner DML quên bump |
| Optimistic invalidation/restart | Safety được nếu tất cả writers invalidate; có thể starvation khi liên tục ghi |
| Operation write freeze | Bảo toàn read facts qua TX; cần all-writer guard và expired/cancel recovery; chặn execution là business-visible |
| Hybrid | Checkpoints dưới freeze; current auth/date recheck mỗi unit/final; phù hợp fallback cần tiến triển, chưa được approve |

**Khuyến nghị candidate:** operation-level freeze, không thêm metadata_epoch vào plans. `writer_contract_version=1` bind reviewed inventory/algorithm; operation ID là freeze generation. Mọi writer lock asset→plan, check cả hai operation tables trước viết. Live End không cho ngoại lệ sửa calendar/work/cursor; cancel/expire operation trước rồi writer mới chạy. Không bỏ qua freeze chỉ vì writer là scheduler/ADMIN/system. Trust boundary vẫn server-only, không chống owner/out-of-band DML; approved recovery/direct SQL phải hủy certificates/operations trước khi ghi và reverify catalog. Nếu không bảo đảm được điều đó, B **không đủ điều kiện enable**; không tự sửa ACL/trigger để thay bằng chứng.

Scan bounded nhiều passes: chain validation → historical row mapping validation → owner/gap coverage → live-work consistency → future-impact count. Checkpoint gồm một current owner/header, period/NA key/rank accumulator, pause-union carry, previous applicable date, active subscan keys và stage. Stored-mapping pass xử lý theo từng revision, keyset occurrence_index dùng unique(revision_id,occurrence_index); rank subscan chỉ tiến theo global sequence của revision đó. Nhờ vậy không phải lưu một rank cursor cho mọi revision trong JSON hoặc bắt đầu lại rank prefix sau mỗi period. Owner-coverage pass riêng đi theo global sequence. Không nhét toàn revision/NA arrays vào checkpoint; unfinished subscan giữ exact count/last key. Worst-case nhiều revisions×tombstones có thể nhiều passes; mỗi pass progress hữu hạn, không chứng minh tổng O(N). Page granularity/DB plan phải được native acceptance riêng.

Lease phải **gia hạn theo tiến độ**, không fixed absolute lifetime khiến mọi operation đủ lớn đều expire rồi restart. Candidate: mỗi bounded batch commit có actual progress và fresh authorized caller mới renew expires_at theo server-clock TTL được review; không renew bằng empty polling. Expired operation không được revive certificate. Dưới plan lock, current authorized manager chuyển EXPIRED trước khi giải phóng freeze; writer không được chỉ bỏ qua timestamp hết hạn trong khi row vẫn live. Sau khi freeze đã được giải phóng, start mới không tái dùng checkpoint cũ. Liveness giả định có đủ capacity cho ít nhất một page và tiếp tục có authorized calls trong lease; TTL/default và wire UX vẫn cần approval, không production config mới ở bước này.

Final date tăng từD0→D1: keep historical coverage ≤D0, re-scan delta `(D0,D1]` theo exact owner/pause rules và current consistency. Có new applicable obligation thì BLOCKED; không grandfather ngày cũ. PAUSED open pause chỉ skip sau originalP, không làm mất retained debt. Nếu date rollover nhanh hơn tốc độ verify/final, liveness cần operational capacity; không hứa arbitrary real-time deadline.

## 8. Proposed typed global contract và certificate

Chỉ thiết kế trong báo cáo; không thêm production type/constructor:

```typescript
type GlobalEndAssessment =
  | {kind:'BLOCKER_FOUND'; reason:'IN_PROGRESS'|'OUTSTANDING_OBLIGATION'}
  | {kind:'NO_BLOCKER_IN_COMPLETE_CONTEXT'; certificate:GlobalObligationCertificate}
  | {kind:'UNKNOWN'; reason:'INCOMPLETE_CONTEXT'|'SEARCH_BUDGET'|
      'SNAPSHOT_DRIFT'|'INCONSISTENT_FACTS'};
```

`GlobalObligationCertificate` opaque server-only: planId/assetId; base lifecycle/version; current revision ID+No và **complete chain traversal binding**, algorithm/catalog/profile versions; authoritative coverageDate; exact complete-domain keys/terminal sentinels; owner/rank/materialized/pause/live-work consistency coverage; writerContractVersion và provenance SINGLE_LOCKED_TX hoặc live End operation id/rowVersion; future-impact result riêng. Certificate không authorization capability, không nhận từ client/URL/FE; không public constructor nhận `complete:true`. Private producer chỉ tạo sau actual repository traversal và validation. Tóm tắt/hash giúp bind/audit nhưng không thay full traversal proof.

Single-TX certificate hết hiệu lực khi transaction kết thúc. Durable certificate chỉ hợp lệ khi operation live/unexpired, unchanged binding và freeze contract còn enforced; final reauth/state/time checks vẫn bắt buộc. Resume certificate không assignable sang type này. Pure prototype chỉ trả `TEST_ONLY_COMPLETE_NARROW_MEMORY_FACTS`, không tạo GlobalObligationCertificate.

## 9. Query contracts và existing index/ACL

Tất cả identifiers server-owned/schema-qualified, IDs/date parameters bound. Pseudocode `$1=planId,$2=D`, không runnable migration SQL:

```sql
-- Positive probe: all dates, đúng plan, không gồm CONDITION cùng asset.
SELECT EXISTS (
 SELECT 1 FROM public.maintenance_works w
 JOIN public.maintenance_periods p ON p.id=w.period_id
 WHERE p.plan_id=$1 AND w.source='PERIODIC' AND w.status='IN_PROGRESS'
);
-- OPEN materialized applicable debt. Không join active works để loại CANCELLED-only.
SELECT p.id FROM public.maintenance_periods p
WHERE p.plan_id=$1 AND p.status='OPEN' AND p.due_date <= $2::date
 AND NOT EXISTS (
  SELECT 1 FROM public.maintenance_pauses z WHERE z.plan_id=p.plan_id
   AND p.due_date > (z.paused_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
   AND p.due_date <= COALESCE(
       (z.resumed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,$2::date)
 ) LIMIT 1;
-- Narrow complete key domain, không OFFSET.
SELECT id,revision_id,sequence_no,occurrence_index,due_date,status
FROM public.maintenance_periods
WHERE plan_id=$1 AND sequence_no>$3 ORDER BY sequence_no LIMIT $4;
```

Các probes chỉ được dùng sau scoped plan lock/recheck, không public lookup oracle. ENDED read-view nếu dùng lại phải clip open pause bằng endedAt; End command chỉ ACTIVE/PAUSED nên query trên dùng D cho current open pause. Native probes dùng synthetic D, không gọi đó là fresh production clock.

| Domain/check | Projection và index thực tế | Hoàn tất / giới hạn |
| --- | --- | --- |
| Revisions | id,planId,no,S,K,anchor,interval,effectiveFrom; unique(planId,revisionNo), index(planId,S,no) | Drain chain + next distinct-S sentinel, không latest-only |
| Periods | id,planId,assetId,rId,s,k,due,status; unique(planId,s), unique(rId,k) | Keyset; validate full relevant ranges/future tail invariants |
| NA/rank | s,rId và owning revisionNo từ period/revision | Existing plan/sequence index; filter có thể scan nhiều physical rows, checkpoint carry |
| Pauses | id,pausedAt,resumedAt; index(planId,pausedAt,id) | Exact timestamp tuple key giữ microseconds; union có boundary carry, không truncate timestamp bằng Date milliseconds trong production cursor |
| IN_PROGRESS/live works | Join period root; works(assetId,status), works(periodId), partial unique maintenance_one_live_work | All-date check; per-page bounded period IDs + status<>'CANCELLED' có tối đa một live row/period |
| Snapshot/identity consistency | FK/checks/unique verified; p.checklist=r.checklist, noncancelled w.due/checklist=p snapshot; conflicting terminal/live facts | SQL equality giữ JSON ở DB; failed/unfinished check→UNKNOWN; không SELECT full payload sang app |
| Future impact | OPEN future periods, unstarted associated works, immutable target IDs/status; conditional cardinality+cost | D và exact writer view; không coi count này là Q5 absence proof |

Không cần SELECT inspections, assignment mutation, owner quyền hay SECURITY DEFINER. Runtime hiện có SELECT sáu Maintenance tables, các identity usage/column updates phù hợp existing stage11; query đọc này không cần privilege mới. Server RLS không tự scope người dùng cuối. Negative proof giả định approved profile không che subset rows theo actor; Backend mới enforce actor Data Scope.

Các index mới chỉ **candidates khi measurement yêu cầu**: `(plan_id,sequence_no) INCLUDE(revision_id) WHERE status='NOT_APPLICABLE'`, hoặc work status partial index sau query-plan review. Chưa chứng minh cần chúng để phục vụ10000 periods, không thêm vào schema/profile. LIMIT không tự bound DB rows visited; tránh correlated full scans trong B bằng bounded period batches/live-work lookup và inspect actual plans.

## 10. Snapshot/writer consistency và recovery

Native RR experiment: reader thấy UNASSIGNED, independent runtime transaction cancel work rồi commit, cùng RR vẫn thấy UNASSIGNED; fresh query thấy CANCELLED, plan version vẫn1. Cancellation này **không tự đổi Q5 outcome**, chỉ chứng minh facts drift mà version không bắt được. Native lock experiment dùng hai backend PIDs, observer thấy wait_event_type=Lock và blocker PID; writer chỉ đổi cursor sau asset→plan lock được nhả, version vẫn1. Không dùng Promise.all trên một connection để tuyên bố concurrency.

| Event | A/C single TX | B candidate |
| --- | --- | --- |
| Crash/query error | Rollback toàn TX; không business side effects | Current checkpoint TX rollback; committed read progress giữ |
| Duplicate continuation/concurrent End | Asset/plan serialization + state/version checks | plan→operation row lock/CAS rowVersion; một live op |
| Calendar PATCH/generation | Cùng locks, winner visible sau lock | Live-op freeze từ chối/defer writer, không mutate rồi invalidate muộn |
| Work completion/cancel/start | Future writer bắt buộc same protocol | Cancel/expire op trước khi writer, scan mới; không dùng old certificate |
| Scope/grant/actor đổi | Reauthorize sau lock; check fresh expiry trước final | Mỗi continuation/final fresh auth/current scope; failed batch không advance checkpoint |
| Expiry/abandonment | Không có long-lived op | Under locks terminal EXPIRED/CANCELLED, release logical freeze; không auto End |
| Response lost sau final commit | Read current terminal plan; replay End vẫn INVALID_STATE | Đọc terminal operation/current plan; không version/audit lần2 |
| Date rollover | Re-read DB clock trước final writes, prove delta hoặc rollback | Extend coverage giữ old progress, không kết thúc tạiD0 |

Do grant source hiện dùng statement_timestamp và share locks, final cần tái chạy auth cho command mới nhất trước writes; không tin grant còn hạn chỉ vì valid ở đầu scan. Không provider network trong business TX. Direct approved DB maintenance cần operation invalidation/review theo trust boundary, không tuyên bố epoch/hash phát hiện mọi SQL bên ngoài.

## 11. Exact writer inventory

`rg` trên src/scripts xác nhận actual production Maintenance DML hiện tập trung repository/audit dưới đây. Function definitions tồn tại không có nghĩa đã có lifecycle/execution endpoint.

| Writer | Actual source/status | Mandatory End integration gate |
| --- | --- | --- |
| Create plan/R1 | PlanService.createPlan→insertPlan/insertRevision/audit +generation; existing | Asset lock bảo đảm unique open plan; check conflicting op cho existing plan nếu path mở rộng |
| Name/calendar PATCH | updatePlan→insertRevision/remapPeriod/remapWork/applyUpdate/audit; existing | Sau asset→plan lock check cả live Resume/End trước mọi write, kể cả name-only |
| Generation primitive | generation.run→insertPeriod/insertWork/advanceCursor/audit; existing internal | Caller asset lock; primitive guard lại live ops; không dựa version |
| Append audit/identity allocation | AuditRepository.append/reserveRevisionIdentity; existing internal | Chỉ trong allowed caller TX; audit append unrelated proof không phải nghĩa vụ, không standalone side effect |
| Pause/Resume/End | Chưa production implementation | State + check-both coordination; own op finalization exception phải exact |
| Resume preparation | Approved design/pure purpose only; chưa persistence | Không bắt đầu/advance nếu live End; approved retained writes cập nhật own proof |
| Scheduler | Chưa triển khai | STEP06 bắt buộc lock/check-both; skip/defer live End, không trusted bypass |
| Assignment / reassignment | Chưa service, current ACL không cấp assignment updates | Future schema/profile/business gate; join writer protocol trước enable |
| Start/continue/complete/results | Chưa service, current ACL không cho execution/complete | Guard plan/op và actual auth trước work/period writes; completion atomicity |
| Manual cancel / replacement | Chưa workflow; SQL allowed cancellation không phải approved API | Same locks, live-op guard; no auto replacement/history deletion |
| Inspection/CONDITION | Structural only, runtime không access inspections | Nếu liên quan plan/period/condition state phải contract riêng; không coi đã integrated |
| Retirement hook | Chưa tích hợp FR03→Maintenance | Không cho retirement bypass Q5 hoặc live operation; asset root lock/ordering review riêng |
| Direct DB paths | Migration/profile setup; test owner seeds; không business repair CLI đã duyệt | No online out-of-band write khi certificate live; invalidate/revalidate theo approved maintenance procedure |
| Asset movement/scope/soft delete | Existing Asset/Movement modules, không viết Maintenance rows | Asset serialization/current auth/final resource recheck; không buộc mọi scope change bump plan version |

Mọi tương lai writer chưa tham gia protocol là **mandatory integration blocker**, không lời hứa đã enforce trong STEP05.2.1. Không sửa source hoặc mở privilege để làm inventory xanh.

## 12. Final End transaction contract

1. Authenticated actor qua resolver hiện hành, strict reason/expectedVersion/expectedRevisionNo; authorize manage, scoped locate.
2. Runtime identity/profile guard; lock asset→plan→live operation nếu có. Reauthorize/current Data Scope/deleted/resource state sau locks.
3. ACTIVE/PAUSED valid trước stale conflict; ENDED/replayed End INVALID_STATE. Rồi so expectedVersion/expectedRevisionNo với current locked state, không default missing inputs.
4. Kiểm tra cả live Resume/End. Không End xuyên Resume. Với own End operation phải verify live/unexpired/rowVersion/base/state/revision/writer-contract và complete proof.
5. Lấy `clock_timestamp()`, convert UTC+7 thànhD; complete global assessment tạiD, không dùng timestamp client/start-operation. Trước mutation lấy clock mới; nếu sang ngày mới thì extend/reassess đúng delta hoặc UNKNOWN/pending. Timestamp End lấy mốc quyết định fresh trong final unit, không backdate theo ngày certificate. PostgreSQL clock_timestamp khác transaction-start timestamp. [PostgreSQL17 time functions](https://www.postgresql.org/docs/17/functions-datetime.html).
6. Recheck all-plan IN_PROGRESS và current authorization/expiry sau scan; writer locks/freeze giữ relevant metadata không đổi. B proof mất binding→UNKNOWN, không “sửa base version” để tiếp tục.
7. Preflight exact future effect set và rows/audit/bytes/time budget **trước writes**; không còn due≤D chưa giải quyết. Không cancel started/completed/history hoặc CONDITION jobs.
8. Conditional cancel UNASSIGNED/ASSIGNED PERIODIC works thuộc eligible future periods; future OPEN periods→NA; lưu before/after/reason/actor audit. Verify affected counts và immutable IDs. Không DELETE/uncancel/reset schedule/cursor tùy tiện.
9. Plan→ENDED/endedAt/endReason/updated actor/time, lockVersion+1 đúng một lần, revision unchanged, checked conditional WHERE. END_PLAN audit cùng TX; own operation COMPLETED/final binding cùng commit nếu B.
10. Any error rollback tất cả final changes. Plan từPAUSED giữ actual pause resumedAt/resumedBy=NULL; read view effective pause end=endedAt, không fake Resume/CLOSE_PAUSE.

Đây là specification, chưa End repository/service/API. Exact public UNKNOWN/pending error/response và late-midnight behavior cần API/FE review; không tự thêm endpoint/status. Không thể hứa “wall clock đúng ngay lúc commit” vì DB time vẫn trôi; semantic mốc End là authoritative decision timestamp trong final TX, final clock check sát writes và bounded commit tail, không thời điểm assessment bắt đầu.

## 13. Future cancellation budget — gate E-W01

Q7 horizon≤7 ngày hiện không chứng minh mọi valid persisted future tail≤7 rows: nhiều generation rounds trước đây hoặc calendar PATCH có thể giữ/remap unstarted future rows xa hơn; schema không có lifetime bound. Native/Pure fixtures cho phép nhiều future periods. **Không dùng “daily window chỉ7” để bỏ cost preflight.**

Với P future OPEN periods và W unstarted works, ít nhất P+W row updates và tương ứng audit semantics phải xảy ra; bulk UPDATE giảm round trips nhưng không giảm Ω(P+W) writes/WAL/locks/audit volume. Một Q5 negative certificate hoàn chỉnh với P=1200 vẫn không đủ cho hypothetical1000-row final budget.1000 là prior revision-impact proposal, **không được tự áp như End policy/config đã duyệt**; test chỉ minh họa counterexample.

| Lựa chọn trình review | Trade-off / approval |
| --- | --- |
| E-W01-A — atomic set-based final writes, adaptive operational envelope | Giữ nguyên business semantics, triển khai bulk/audit có conditional RETURNING mapping và benchmark realistic maximum; không thể cam kết arbitraryN dưới fixed timeout. Cần Backend approval cho envelope/recovery, không giải quyết mọiN bằng retry từ0 |
| E-W01-B — logical future exclusion từ terminal plan, physical cleanup async | Tránh N synchronous writes nhưng đổi cancellation visibility/effect/reads/execution; cần **BA + architecture** approval riêng, không đề xuất tự áp |
| E-W01-C — durable business preparation/partial cancellations | Thay atomicity/success/cancel rules, cần **BA**; hiện bị cấm, không thực hiện |
| E-W01-D — lifetime cap/permanent rejection | Giới hạn business-valid data mới; không mặc định được chấp nhận, không khuyến nghị |

Khuyến nghị trước mắt giữ **A với design/benchmark gate**, chưa gọi là giải pháp full arbitrary-tail. Nếu yêu cầu mọi validN dưới bounded final TX thì **B cần review nghiệp vụ riêng**, không thể đóng gate bằng optimized assessment. Không commit partial future cancellations trong bất kỳ prototype nào.

## 14. Cross-operation coordination

Separate `maintenance_resume_operations` và candidate `maintenance_end_operations` mỗi bảng chỉ UNIQUE live(plan) là chưa đủ. BEGIN/advance/final/cancel/expire của cả hai phải asset→plan→operation; dưới same plan lock kiểm tra **cả hai** live sets trước insert/claim. Recheck state/binding sau chờ. Existing plan row làm serialization root, không thêm generic coordinator.

Quy tắc proposed: live Resume thì End trả operation conflict/pending theo contract cần review; manager có actual scope có thể cancel Resume bằng approved D-B03, giữ retained work đã commit, sau đó End đánh giá Q5 từ đầu. Live End thì Resume/PATCH/generation/work writers không được mutate; cancel/expire End chỉ bỏ read checkpoint/freeze, không thay nghiệp vụ. Restart tạo operation mới, giữ initiator/audit lịch sử, không rewrite baseV/checkpoint cũ. Crash giữa TX không giữ DB lock; operation freeze tồn tại qua row và có expiry/status recovery authenticated.

DB partial indexes không enforce cross-table exclusion cho arbitrary SQL. Đây là Backend invariant trong server-only trust boundary, cần native concurrent begin/advance/cancel tests trước enable. Nếu kiến trúc yêu cầu DB enforcement cho mọi DML, phải review trigger/coordinator/epoch riêng; **không tự tạo trong #12**.

## 15. Required counterexamples

Mỗi row là persisted/domain state giả định, không dữ liệu Supabase. CE numbers có assertions trong design tests; concurrency production paths chưa có được ghi đúng model/native reproduction, không acceptance giả.

| CE / initial state | Naive result | Correct Q5 / proof cần | Snapshot/final behavior |
| --- | --- | --- | --- |
| 01 R1 daily Jan01, no period, todayJan03 | No OPEN→End | BLOCKER virtual s1Jan02; exact expected-domain gap | Same locked view, no writes |
| 02 s1Jan02 OPEN, all work CANCELLED | No live work→End | BLOCKER; OPEN applicable vẫn debt | Không replacement/COMPLETE/NA |
| 03 C=900 nhưng s1 OPEN/unresolved | Cursor advanced→End | BLOCKER; cursor không completion cursor | Không trustC cho lower scan bound |
| 04 expected{s1,s2}, COMPLETED{s2,s3-future}, counts2 | Equality→End | BLOCKER missing membership s1 | Clamp due≤D, exact IDs/r/k |
| 05 skip1..2 và exemption2..3, expected1..4 | 2+2=4→End | BLOCKER s4; union={1,2,3} | Không double-count |
| 06 R2/R3 sameS2, R2 due khácR3 | ScanR2/latestdate→false proof | HighestNo R3 owns, R2 segment empty | Full revision chain, no stale owner |
| 07 Rnew S2/K>1, inherited NA s5 | k=K+s−S | s6 uses K+3, khôngK+4; exact rank | HistoricalNA giữ old r/k/due |
| 08 pauses(Jan01,Jan03],(Jan05,Jan08] | WholeJan01..08 skipped | Jan04/Jan05 applicable gap debt | Exact union, due=P retained |
| 09 reader page trước writer commit, page sau snapshot mới | Merge→complete | UNKNOWN/SNAPSHOT_DRIFT | Same locks hoặc live freeze; native drift chứng minh V không đủ |
| 10 future work IN_PROGRESS xuất hiện sau initial scan | Old negative→End | BLOCKER IN_PROGRESS all dates | Conforming writer bị khóa/freeze; final recheck; native positive probe seeded beforehand |
| 11 s1 completed atDJan02, next virtualJan03; finalizeJan03 | OldDate→End | BLOCKER s2 | Fresh clock + delta proof, không backdate |
| 12 live Resume và End bảng riêng đều empty theo own table | Both insert | Không được hai conflicting ops | Asset→plan lock/check-both; model test, durable native acceptance NOT RUN |
| 13 5000 completed periods+R=5001 facts, no gap | Legacy limit→reject forever | NO_BLOCKER khi global proof complete | Narrow scan vượt5000, bounded fallbackB nếu cost lớn; legacy cap giữ |
| 14 last date9999-12-31, s2 completed nhưng s1 unpaid | No future→End | BLOCKER historical s1 | Không infer từ exhausted calendar |
| 15 due-set complete,1200 future OPEN | AssessmentPASS→partial cancel | Q5negative nhưng **End chưa được phép** vượt write budget | Preflight/atomic rollback; E-W01 riêng |

CE06/07/08 có generated+native mapping support; CE09 có independent runtime commits; CE10 native query proof không giả runtime có execution ACL; CE11 là pure clock/date model; CE12 là protocol model, chưa có operation tables. CE15 không thực hiện cancellations.

## 16. Prototype/test-only results

```powershell
node --test tests/maintenance/global-end.design.test.mjs
node tests/maintenance/global-end-review-runner.mjs
```

[Design TAP](evidence/MAINTENANCE-STEP-05.2.1/design-tests.tap): **14 leaves PASS,0 parents/FAIL/SKIP/cancelled**.1000 distinct contexts,seed **86048769 (0x05210001)**,0 discarded,500 ACTIVE/500 PAUSED,200 negative/800 blocked,250 contexts cho mỗi original unitDAY/WEEK/MONTH/YEAR. Các contexts có ba revisions/two same-S edits/K>1/inherited NA5/6,completed/NA/OPEN/cancelled-only,closed vàopen pauses. Compare với **unchanged assessEndObligations trong cap** và independent bounded free-slot enumeration/nativeUTC calendar reference. Failure in seed/sample/full domain input; không silently bỏ valid inputs.

Large in-memory5001/10001 facts dùng synthetic known complete daily prefix oracle; legacy `PROJECTION_LIMIT` vẫn được assert. Long pause0001→9999 arithmetic gap covers3652058 virtual slots, không enumerate3.65m days. Generated contexts bị giới hạn40 oracle coordinates và today tại14; future monotonicity bảo đảm ngoài40 không thể giấu due≤today. Không gọi sampled contexts là formal exhaustive proof cho mọi input.

[Native evidence](evidence/MAINTENANCE-STEP-05.2.1/native-results.json): **11 sequential experiments PASS**, process exit0, không TAP suite/leaf counts. Existing fixture exact #1–#11/approved stage11, actual non-owner/NOBYPASSRLS/NOINHERIT/no-owner-membership, real runtime auth/grants/scoped asset checks; owner chỉ setup/inspect synthetic fixtures. Fresh migrations ở đây là **fixture setup**, không chạy lại toàn migration acceptance suite. Before/after profile71 policies PASS, pending migrations rỗng; không thêm index/grant/policy.

Native experiments: completed histories5001/10001/20001 physical facts;10001 cancelled-only rows early positive; virtual debt; long open pause; persisted three revisions/two tombstones negative;513 pause timestamps c? microseconds qua page boundary; future IN_PROGRESS positive; observed asset→plan lock blocking; RR snapshot drift/version insufficiency. Có hai actual backend PIDs/observer lock evidence; không End/Resume workflow, no durable crash/continuation implementation.

**Giới hạn prototype quan trọng:** native loader lấy narrow keyset pages≤512 nhưng **collect vào arrays/maps trong test memory** trước gọi arithmetic model. Không phải bounded-memory DB producer. Không truyền narrowed arrays vào legacy ScheduleContext/prepareSchedule/production range producer; `works:[]` trong test model chỉ đi cùng separate same-view global SQL probes và không tuyên bố full history. Native probes chưa thực hiện mọi proposed integrity query hoặc certify PostgreSQL snapshot bằng opaque production type. Negative results là feasibility của synthetic fixtures, **không production acceptance**.

## 17. Performance observations và giới hạn

Kết quả native run cuối; thời gian local một lần, không SLA. Query metrics chỉ các **assessment queries**; không gồm auth/locks/runtime guard/setup/profile/EXPLAIN. `bytes` là UTF8 JSON serialized result size đo ở Node, **không wire bytes/DB scan bytes**. Assessment ms nằm trong locked callback; không instrument lock-duration/total transaction time. Peak memory và WAL chưa đo.

| Fixture | Assessment queries | Rows transferred | Serialized bytes | Assessment ms | Narrow resident rows |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2500 periods+2500 completed works+R | 12 | 2504 | 331934 | 115.56 | 2501 |
| 5000+5000+R | 17 | 5004 | 668046 | 130.11 | 5001 |
| 10000+10000+R | 27 | 10004 | 1345559 | 254.79 | 10001 |
| 10001 cancelled-only works+OPEN | 2 | 2 | 33 | 3.47 | Early exit |
| Long pause1000?9999 | 8 | 5 | 356 | 12.45 | 2 |

Không work history objects truyền sang application trong native narrow loader. Long pause chứng minh3287181 virtual slots trong1 gap/65 calendar probes, không tương đương physical rows.

Safe read-only `EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON)` trên disposable data/runtime, giữ nguyên indexes/settings:

| Query | Actual plan quan trọng | DB execution ms / shared hits |
| --- | --- | --- |
| Period page LIMIT512 sau s5000 | Bitmap index/heap scan5000 rows rồi top-N sort→512, dù index(plan,s) tồn tại | 1.889 /157 |
| IN_PROGRESS exists | Status index +join; sample gồm unrelated plan candidate phải filter | 0.124 /27 |
| OPEN exists | BitmapAnd status/due và plan index, plan-index input10000 entries | 0.444 /42 |
| Live work inconsistency negative | 10000 period index rows +10000 lookups partial live-work unique | 28.492 /30311 |

LIMIT/single boolean không đồng nghĩa O(1) DBwork. Không force planner/index hoặc thêm index để benchmark đẹp. Fixture không chạy explicit ANALYZE; statistics/fresh data/cache ảnh hưởng plans, cần repeat realistic-data benchmark trong implementation gate. [PostgreSQL17 EXPLAIN](https://www.postgresql.org/docs/17/using-explain.html).

C đề xuất streaming memory O(page+bounded carry), **chưa được native implementation chứng minh**. Memory prototype lưu O(R+P+Z+Winput), inherited lists có thể O(R×T), row validation/segment scans có thể O(P×R), bounded oracle O(s²). `physicalFacts` metric đếm input charges, không CPU visits. Không lấy memory prototype timing làm production complexity proof. Proposed DB streaming fallback có nhiều nested passes O(R×(P+T)+Z) worst-case; phải durable checkpoint từng pass, không restart prefix. Virtual gap cost theo segment/pause/exception boundaries và logarithmic calendar search, không theo số skipped days. Physical global negative validation vẫn Ω(relevant facts), nên B cần khi envelope không đủ.

## 18. Decision matrix A/B/C/D

| Tiêu chí | A | C trong A | B | D — khuyến nghị có điều kiện |
| --- | --- | --- | --- | --- |
| Q5/global completeness | Đúng nếu scan xong | Exact identity/gap proof, UNKNOWN nếu thiếu | Cần complete checkpoints, freeze và final date | Dùng chung proof C, không fallback bằng count |
| Virtual debt | Existing enumeration/search | Arithmetic missing-gap detection | C logic qua bounded checkpoints | Chung proof algorithm |
| Scalability | Một bounded TX, có thể fail mãi | Giảm payload/virtual loops; physical scans vẫn lớn | Nguồn hữu hạn tiến triển qua TX; chưa có deadline tổng cố định | C cho case thông thường, B cho overflow |
| Snapshot/final safety | Locks + fresh state/date | Như A; không reuse certificate ngoài TX | All-writer freeze/CAS/final recheck | Cùng asset→plan protocol |
| Writer coordination | Cùng locks cho mọi writer | Không cần schema epoch | Guard cả hai operation tables; future writer gate | Common path nhỏ, fallback phức tạp hơn |
| Crash/recovery | Rollback/retry cả unit | Như A | Lưu read progress; expire/cancel; final atomic | Provenance rõ cho hai modes |
| Schema/RLS/ACL | Không mới | Không bắt buộc index mới | End table/sequence/policies/audit CHECK mới | Chỉ khi fallback được duyệt |
| #12 compatibility | Giữ Resume proposal | Có thể Case1 nếu chốt capacity | Case2; cần chọn migration placement | Không tự mở rộng #12 |
| API/FE | Có thể giữ synchronous | UNKNOWN contract cần review | Async pending/cancel/status cần BA+FE | Escalation rõ ràng, không tự thêm background worker |
| Complexity/maintainability | Nhỏ, có giới hạn | Vừa; một proof algorithm | Lớn; mandatory writer protocol | Tránh B chỉ vì history>5000 |
| Arbitrary future writes | Không giải quyết | Không giải quyết | Assessment-only không giải quyết | E-W01 độc lập |

## 19. Recommended architecture và điều kiện triển khai

Chọn **C-first**, A là transaction envelope. Targeted positives +narrow exact identity/gap proof; giữ legacy function/signatures/cap cho existing callers. New global producer tách type khỏi Resume/full-memory producer, không engine generation thứ hai. Với tested scale10000 periods chưa có căn cứ buộc mọi End đi async hoặc thêm epoch/index.

Để đáp ứng yêu cầu không permanent deadlock trên valid physical histories vượt envelope, trình **B read-only durable fallback** dưới all-writer freeze. Không thể tự enable B vì nó làm pending/freeze visible. Nếu BA chưa duyệt async, **không tuyên bố C-only đáp ứng full large-history requirement**. Có thể review triển khai pure/narrow C và defer release large-history End, nhưng không đánh dấu gate đã đóng.

End có physical future cancellation tail lớn còn E-W01; approve B không tự approve partial business writes hoặc logical cleanup. Không proposal nào trong báo cáo này đã APPROVED chỉ vì recommended. Q5/known blockers giữ nguyên.

## 20. Exact proposed schema/security impact

### 20.1. Case1 — chốt C/A đáp ứng explicit reviewed operating envelope

Không End table/metadata epoch/privilege bắt buộc mới. Giữ proposed Resume table và unique(id,plan_id) trên pauses của STEP05.1. Required query/locking/writer contracts phải được implement và native verify. Nếu không có approved overflow path/capacity policy, Case1 chưa đáp ứng yêu cầu large-history liveness; không chọn thay người dùng.

### 20.2. Case2 — B fallback được duyệt: candidate `maintenance_end_operations`

Chỉ blueprint dưới đây; **không model/table/migration SQL** được tạo. Không fake/nullable pause binding hoặc generic operation table.

| Fields | Proposed exact physical contract |
| --- | --- |
| id | BIGINT GENERATED BY DEFAULT AS IDENTITY,PK,positive |
| plan_id,asset_id | BIGINT NOT NULL,positive; composite FK(plan_id,asset_id)→plans(id,asset_id),RESTRICT |
| revision_id,revision_no | BIGINT/INT NOT NULL,positive; FK(revision_id,plan_id)→revisions(id,plan_id); service verify revisionNo |
| initiated_by | BIGINT NOT NULL FK users,immutable |
| base_lock_version,base_status | BIGINT≥1; VARCHAR(20) ACTIVE/PAUSED,immutable |
| writer_contract_version | SMALLINT NOT NULL=1; phiên bản all-writer freeze protocol đã review, không giả thành DB epoch |
| row_version | BIGINT NOT NULL≥1, CAS; tăng mỗi operation mutation |
| coverage_date | DATE NULL đến khi bắt đầu scan; sau đó monotone trong 0001..9999, lấy từ DB clock |
| phase | VARCHAR(24):VERIFYING/READY/BLOCKED/COMPLETED/CANCELLED/EXPIRED |
| scan_stage | VARCHAR(24): CHAIN/STORED_MAPPING/OWNER_COVERAGE/LIVE_WORKS/FUTURE_IMPACT/COMPLETE; kiểm tra tương thích phase |
| checkpoint | JSONB NOT NULL object≤16KiB; schema có version, header/key/rank/pause carry/last applicable date/subscan; không full history |
| certificate_summary | JSONB NULL/object≤16KiB; bounds/finished sentinels/provenance; không unvalidated complete boolean |
| blocker_reason | VARCHAR(32) NULL; BLOCKED cần IN_PROGRESS/OUTSTANDING_OBLIGATION; trạng thái khác NULL |
| end_reason | TEXT NOT NULL, trim1..2000; immutable reason của command |
| created_at,updated_at,expires_at | TIMESTAMPTZ(6) NOT NULL; updated≥created, expires>created và live expires>updated; sliding lease chỉ renew khi bounded batch có progress, TTL policy PENDING |
| finished_at | TIMESTAMPTZ(6) NULL; terminal cần giá trị≥created, live VERIFYING/READY cần NULL |
| cancelled_by,cancel_reason | BIGINT FK users/TEXT; CANCELLED cần đủ actor/reason1..2000; trạng thái khác NULL |
| finalized_by,finalized_at,final_lock_version | BIGINT FK users/TIMESTAMPTZ/BIGINT; COMPLETED cần đủ, finalV=baseV+1; trạng thái khác NULL |
| final_audit_id | BIGINT NULL FK audit_logs(id), RESTRICT; COMPLETED cần ID; service xác minh PLAN/END_PLAN/plan-asset root |

Không có metadata_epoch: freeze là selected candidate consistency mechanism; nếu review chọn optimistic/epoch thì phải cập nhật schema/writer design trước implementation, không thêm placeholder epoch nullable vô nghĩa.

Constraints/indexes: một live operation/plan bằng partial UNIQUE(plan_id) WHERE phase IN('VERIFYING','READY'); index(plan_id,created_at,id); CHECK positive IDs/phase-stage/JSON type-size/time/terminal metadata; cross-table coordination ở mục14. Phase/scan_stage NOT NULL, không để CHECK bị lách bởi NULL. Composite FK targets đã tồn tại, không sửa migration11. Audit CHECK tương lai append PLAN actions `BEGIN_END_ASSESSMENT`,`ADVANCE_END_ASSESSMENT`,`CANCEL_END_ASSESSMENT`,`EXPIRE_END_ASSESSMENT`,`BLOCK_END_ASSESSMENT`; giữ END_PLAN cho final. Các operation actions mới cần actual actor trong authenticated driver V1; không giả background actor NULL.

Owner existing `ips_migration_owner_v1`; ENABLE RLS; runtime SELECT+INSERT(initial VERIFYING only) và UPDATE chỉ `row_version,coverage_date,phase,scan_stage,checkpoint,certificate_summary,blocker_reason,updated_at,expires_at,finished_at,cancelled_by,cancel_reason,finalized_by,finalized_at,final_lock_version,final_audit_id`. USING old live rows, WITH CHECK valid target phase; terminal rows immutable. INSERT binding được SQL CHECK+service kiểm tra; row_version/time/progress monotonicity và conditional lease renewal cần service checks dưới lock. UPDATE expires_at là **proposed delta** để hỗ trợ lease ở mục7, chưa được cấp hoặc apply.

Identity sequence USAGE only; không table-wide UPDATE/DELETE/TRUNCATE/DDL/GRANT OPTION, không quyền cho PUBLIC/anon/authenticated/service_role/QR backfill/provisioner; không role/SECURITY DEFINER mới. Runtime SELECT không cách ly từng actor; Backend kiểm tra actual scope/permission. Không mở thêm existing period/work rights. Native candidate ACL/RLS cho bảng chưa tồn tại **NOT RUN**; stage11 profile PASS không phải stage12 approval.

## 21. Migration #12 readiness

**Giữ BLOCKED_PENDING_END_ASSESSMENT_DECISION.** Proposed changes chưa được gộp vào #12. Trade-offs:

| Placement cần architecture quyết định | Ảnh hưởng |
| --- | --- |
| #12 Resume-only, C/A End không schema | Scope nhỏ; nếu sau đó chọn B cần additive migration riêng; coordinator check-both phải stage-aware |
| #12 Resume+End fallback | Review cùng cross-table protocol/new objects; scope lớn hơn; BA async/E-W01 không mặc nhiên được duyệt |
| #12 Resume, sau đó #13 End | Review/deploy riêng; manifests stages12/13 và unsupported runners fail closed; không bỏ qua missing End table bằng hardcode |

Không chọn timestamp/migration placement thay người dùng. Trước schema step cần exact new allowlist/timestamp và explicit execution authorization; giữ #1–#11 names/checksums, old stage manifests/evidence. New stage phải pin tables/columns/FK/CHECK/partial indexes/identity sequence/owner/RLS/policies/column ACL/default ACL/memberships và audit CHECK delta; historical stage11 manifest/profile giữ bytes. Unsupported stage runner phải dừng, không nới exact chain hoặc sửa checksums.

Fresh/upgrade/native security/old rows+QR preservation của **stage12/13 NOT RUN**. Không migrate/apply profile trên Supabase hoặc local dev database trong review này.

## 22. Decisions requiring approval

| Decision | Ai cần xác nhận / trạng thái | Nội dung cụ thể |
| --- | --- | --- |
| E-T01 C-first global proof | Backend/architecture — PROPOSED | Narrow identity/gap algorithm; private certificate/query/completeness contracts; legacy compatibility |
| E-T02 A locking/snapshot/fresh date | Backend/architecture — PROPOSED | RC + mandatory all-writer locks; không reuse RR proof; final clock/delta proof/retry/budgets |
| E-B01 B pending/freeze | **BA — PENDING** | Async assessment visible; plan ACTIVE vẫn tạm chặn work writers; cancel/expire chỉ bỏ read progress; success ở final commit |
| E-A02 durable schema/security | Architecture — PENDING | Exact End table/column ACL/RLS/audit actions; candidate không epoch; future-writer/direct SQL gate |
| E-A03 cross-operation | Architecture — PENDING | asset→plan/check-both/CAS/expiry/cancel semantics; DB enforcement limits |
| E-A04 migration placement | Architecture — PENDING | Case1/Case2 và #12/#13 placement; không approval SQL execution |
| E-W01 future writes | Backend+BA nếu đổi semantics — OPEN | Atomic bulk benchmark/envelope hoặc logical exclusion/cleanup review; không partial cancellation |
| E-I01 pending API/FE | Backend/FE và BA cho phần workflow — PENDING | status/continuation/cancel/reconciliation/error; chưa quyết định endpoint thứ12 |

Không hỏi lại BA Q5 hoặc các approved business Q/D-B. Review có thể chọn C-only nếu cung cấp supported workload/overflow policy **được chấp nhận rõ ràng**; hiện chưa có. E-A01 vẫn PENDING đến explicit review, không tự biến recommendation thành Decision Log approval.

## 23. Proposed implementation allowlist và actual files

[Proposed paths](evidence/MAINTENANCE-STEP-05.2.1/proposed-implementation-allowlist.json) tách C/A, conditional B và schema/migration gates. Đây **không phải authorization sửa source**. Ưu tiên giữ existing pure calendar/revision/range modules; bounded producer cần helper mới phải review cụ thể, không tăng legacy cap hoặc copy Gregorian engine. Không Frontend/permission/dependency/env/managed DB changes.

Actual **12 new files,0 existing files sửa**:

```text
docs/reports/MAINTENANCE-STEP-05.2.1-GLOBAL-END-ASSESSMENT-DESIGN.md
tests/maintenance/global-end.design.mjs
tests/maintenance/global-end.design.test.mjs
tests/maintenance/global-end-native.mjs
tests/maintenance/global-end-review-runner.mjs
docs/reports/evidence/MAINTENANCE-STEP-05.2.1/exact-allowlist.json
docs/reports/evidence/MAINTENANCE-STEP-05.2.1/preservation-before.json
docs/reports/evidence/MAINTENANCE-STEP-05.2.1/preservation-after.json
docs/reports/evidence/MAINTENANCE-STEP-05.2.1/design-tests.tap
docs/reports/evidence/MAINTENANCE-STEP-05.2.1/native-results.json
docs/reports/evidence/MAINTENANCE-STEP-05.2.1/verification.json
docs/reports/evidence/MAINTENANCE-STEP-05.2.1/proposed-implementation-allowlist.json
```

Focused JS syntax/ESLint no-undef, whitespace, exact candidate secret-pattern/doc links và preservation lưu trong [verification](evidence/MAINTENANCE-STEP-05.2.1/verification.json). Không production TS changes nên source/full workspace TS/build/full legacy regressions **NOT RUN**; không claim toàn repository PASS. Historical44 archive diagnostics không sửa. Không count repeated native runs hoặc sample assertions thành test cases mới.

## 24. Cleanup và preservation

Native fixtures chạy trong owned source snapshot vì fixture cũ ghi fixed STEP02/04 evidence paths. Snapshot không copy `.env`; inherited connection env bị lọc; target explicit loopback127.0.0.1:54329/exact data_directory/database, role verified trước queries, không owner fallback. Owner chỉ migration/profile setup/synthetic fixture seed/inspection; không claim owner business success.

`native-results.json.cleanup`: `ips_maintenance_core` dropped, remainingDatabases0, testClients0, owned PostgreSQL stopped, clusterFilesRemoved=true. Runner unlink node_modules/PG binary junctions trước recursive cleanup, đã kiểm tra absolute owned archive path; sourceSnapshotRemoved=true. Không stop dev server/process người dùng. Run đầu7 experiments và run cuối10 experiments đều exit0/cleanup đầy đủ; run đầu giữ trong previousAttempts, không gộp counts.

Final hash comparison:1035/1035 baseline byte-identical; local config/Migration#1–11/schema/profile/contract/Decision Log/range modules/historical evidence giữ nguyên;12 new paths đúng allowlist, index rỗng. Không fetch/switch/reset/stash/clean/stage/commit/push/PR/merge; không Supabase/network DB writes hoặc local dev DB writes.

## 25. Remaining blockers và điểm dừng

Design đủ để **decision review**, không hoàn thành End implementation hoặc lifecycle. **E-A01 PENDING**; E-B01/E-A02–04/E-I01 cần phê duyệt; E-W01 future mutation capacity OPEN. Schema STEP05.3 vẫn BLOCKED; không tự tạo #12/model/profile/epoch/checkpoint production.

STEP05-GATE-01 còn OPEN cho Resume/lifecycle/native continuation acceptance; D-A03 API/FE pending, D-A04 scheduler deferred STEP06. Q5 large-history production integration **NOT RUN/NOT ACCEPTED**. Các native/pure feasibility PASS không đóng những gates đó.

**SEC-03/DEP-01/DB-03 BLOCKED**; Permission Admin historical **5 PASS/9 FAIL**, Dedicated Client **DEFERRED TO DEP-01**. Không FR07/retirement/Notification/FE/security remediation hoặc toàn FR06/production readiness claim.

**Dừng tại MAINTENANCE_STEP_05_2_1_GLOBAL_END_ASSESSMENT_READY_FOR_DECISION_REVIEW; chờ explicit review, không chuyển STEP05.3 hoặc STEP06.**
