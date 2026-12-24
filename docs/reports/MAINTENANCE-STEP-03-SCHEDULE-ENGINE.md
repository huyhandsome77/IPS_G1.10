# FR-06 Maintenance — STEP 03: Pure Schedule Engine & Revision Mapping

Ngày thực hiện: **23/12/2026, UTC+7**.

**MAINTENANCE_STEP_03_SCHEDULE_ENGINE_READY_FOR_REVIEW**

## 1. Executive summary

Triển khai năm pure TypeScript modules cho Gregorian calendar, UTC+7, occurrence search, mapping S/K, revision proposals, generation eligibility, debt inspection và bounded projection. Không database/network/runtime clock, không service hoặc scheduler runner.

Kết quả cuối: **31 fixed leaf test cases PASS; 3 generated/performance leaf cases PASS; 13 regression cases PASS; 0 FAIL / 0 SKIP**. Không TAP parent entries trong ba nhóm này. Hai generated cases xử lý **10.000 calendar samples** và **1.000 valid revision scenarios**, không cộng 11.000 samples vào số test cases. Source-isolated typecheck và changed-file lint PASS.

Approval theo lệnh STEP 03 của người dùng: STEP 02 foundation và STEP 03 local implementation đã được duyệt; Q1–Q7 đã duyệt. Shared deployment và FE integration chưa được duyệt. Không thay đổi các báo cáo/Decision Log lịch sử để nâng trạng thái cũ.

## 2. Baseline và preservation

| Nội dung | Kết quả |
| --- | --- |
| Branch | `feat/maintenance-plan-cycle` |
| HEAD | `ed0400fb92e92ca460a70434d23a97a78e181c08` |
| Index | Rỗng; không stage |
| Migration cuối | `20261222173120_add_maintenance_foundation` (#11) |
| Contract | 1.4.0, 37 entries |
| STEP 02 files | Chụp exact path/SHA-256 của đủ 29 files trước implementation |
| Toàn bộ tracked/prior-untracked | Chụp 959 path/hash; gồm 436 prior-untracked lịch sử và 23 files STEP 02 mới |
| Local configuration | Chỉ lưu path/hash; không lưu giá trị |

Đã đối chiếu ba historical test diffs của STEP 02: version assertions cập nhật 1.4.0; QR snapshot assertion vẫn giữ nguyên sau khi loại đúng ba additions Maintenance; Notification tests dùng source snapshot #10 cho historical guards. Không xóa security assertions, không đổi FAIL thành PASS. Test preservation 1.3.0 trong Maintenance và regression tương ứng PASS.

Không fetch/switch/reset/stash/commit/push. [Inventory trước](evidence/MAINTENANCE-STEP-03/preservation-before.json) và [kiểm tra sau](evidence/MAINTENANCE-STEP-03/preservation-after.json) là evidence của STEP 03, không sửa inventory STEP 02.

## 3. Exact file allowlist

[Allowlist](evidence/MAINTENANCE-STEP-03/exact-allowlist.json): **18 exact paths**, gồm năm source modules, năm test/helper files, một report và bảy evidence files. Shared test helper được thêm vào allowlist trước khi tạo để không import một test suite làm fixture của suite khác.

Không STEP 02 source/schema/security/contract/test/report/evidence file nào nằm trong danh sách sửa. Không dùng wildcard cho `src`, `scripts` hoặc `tests`. Exact changed manifest tại mục 19.

## 4. Domain module architecture

| Module | Trách nhiệm |
| --- | --- |
| [maintenance.types.ts](../../src/modules/maintenance/maintenance.types.ts) | Readonly domain types, context completeness, projection/continuation |
| [maintenance.errors.ts](../../src/modules/maintenance/maintenance.errors.ts) | Typed `ScheduleDomainError`; không HTTP status/envelope |
| [maintenance.calendar.ts](../../src/modules/maintenance/maintenance.calendar.ts) | Date parser, Gregorian ordinals, direct anchor arithmetic, UTC+7, binary search |
| [maintenance.revision.ts](../../src/modules/maintenance/maintenance.revision.ts) | S/K rank/inverse, input invariants, active segments và inherited tombstones |
| [maintenance.schedule.ts](../../src/modules/maintenance/maintenance.schedule.ts) | Due status, pause classification, projections, generation/debt calculation, pure revision proposal |

Domain chỉ import các modules Maintenance nội bộ. Không PrismaClient, Request/Response, filesystem, process/env, Date clock, timers hoặc global mutable cache. Maps/Sets/cursors chỉ tồn tại trong từng lời gọi; inputs không bị sửa. Deep-frozen fixtures kiểm tra việc này.

`ScheduleRevision.interval={unit,value}` là domain view của `interval_unit/interval_value`. `endedOn` và pause date ranges là UTC+7 views do caller chuyển từ timestamps đã lưu. Không thêm persisted fields. Checklist content không được sao chép trong engine; revision proposal trả `snapshotRevisionId` để caller dùng đúng snapshot ở bước service sau.

## 5. Public pure function contracts

| Function/group | Input → output / lỗi |
| --- | --- |
| `businessDate` | unknown → canonical branded BusinessDate; invalid → INVALID_DATE |
| `dayNumber`, `dateFromDay`, `addDays`, `dayDifference` | Gregorian date/ordinal arithmetic; overflow → CALENDAR_EXHAUSTED |
| `validateInterval`, `coordinate` | Strict interval 1–1000; bigint coordinate 1–2147483647; không coercion |
| `occurrenceDate`, `maxOccurrence` | Anchor + k×interval → due / maximum supported k |
| `searchOccurrence` và first/last wrappers | Inclusive/strict search → occurrence hoặc null, k≥1; search core trả probe count |
| `businessDateFromInstant` | Timestamp string có Z/offset → UTC+7 business date |
| `occurrenceForGlobal`, `globalForOccurrence` | Boundary + inherited slots + s/k → inverse coordinate; inherited hole → null |
| `prepareSchedule`, `ownerOf` | Complete context → validated active segments / revision owner; inconsistent context bị từ chối |
| `dueStatus`, `pauseDisposition` | Pure classification; không đổi lifecycle |
| `nextApplicableOccurrence` | Explicit lower/upper/strictness/budget → first applicable outstanding occurrence hoặc bounded incomplete result |
| `generationEligibility` | Context + coordinate + today + explicit catch-up flag → eligible/reason/action proposal |
| `validateFirstOccurrence` | Anchor/interval/today → `{valid,firstDue,occurrenceIndex:1}`; không nhảy k |
| `assessEndObligations` | Complete context + today → blocker, UNKNOWN hoặc NO_BLOCKER_IN_COMPLETE_CONTEXT |
| `proposeRevision` | ACTIVE complete context + today + server-owned candidate revision identity/calendar → new revision/context/remapped periods/update order; không ghi DB |
| `projectSchedule` | Context + inclusive window + today + budget + optional continuation → items/examined/complete/calendarExhausted/continuation |

Entity IDs dùng bigint dương tối đa PostgreSQL BIGINT. Sequence/index dùng bigint nội bộ nhưng vẫn giới hạn **Prisma Int của migration #11**, không mở rộng schema thành BIGINT. Giá trị vượt 2147483647 bị typed rejection; không ép Number mất precision. Chỉ chuyển bigint sang Number sau khi đã chứng minh bound calendar nhỏ.

`metadataComplete=true`, arrays revision/period/pause và complete work history là assertion tường minh từ caller. Engine không thể chứng minh một DB query đã lấy đủ dữ liệu; thiếu assertion/metadata bị từ chối hoặc trả UNKNOWN ở debt assessment. Đây không thay thế authorization/transaction snapshot của service tương lai.

## 6. Calendar arithmetic specification

Strict YYYY-MM-DD, Gregorian **0001-01-01–9999-12-31**; không whitespace, timestamp, year0000, ngày không tồn tại hoặc JS Date normalization. Date-only engine không dùng `Date`; ordinal tính bằng số ngày nhuận/Gregorian và bounded inverse search.

DAY/WEEK cộng trực tiếp k×interval×1/7 ngày. MONTH/YEAR tính target trực tiếp từ anchor rồi clamp **anchor day**, không cộng dồn từ due đã clamp. Tháng hai 1900/2100 không nhuận, 2000 nhuận; 2028-02-29 yearly quay lại 2032-02-29. Không dùng completedAt làm anchor.

Invalid interval, unsafe arithmetic và overflow có typed errors; search exhaustion trả null theo contract. `addDays` kiểm tra bound trước phép cộng để không thực hiện phép cộng Number vượt miền an toàn.

## 7. Business date UTC+7

`businessDateFromInstant` nhận explicit string với Z hoặc ±HH:MM, giờ/phút/giây hợp lệ và fraction tối đa ba chữ số. Không nhận timestamp thiếu timezone; không dùng local getDate/getMonth/getFullYear. Conversion dùng ordinal và offset arithmetic.

```text
2026-12-22T16:59:59.999Z → 2026-12-22
2026-12-22T17:00:00.000Z → 2026-12-23
0001-01-01T00:00:00+07:00 → 0001-01-01
```

Calendar day difference là hiệu date-only ordinals, không elapsed milliseconds giữa local midnights. Timestamp conversion không mở API hoặc thay convention timezone hiện hành.

## 8. Due status và generation eligibility

OPEN: remainingDays>7 NOT_DUE; 1–7 UPCOMING; 0 DUE; <0 OVERDUE. COMPLETED/NOT_APPLICABLE ưu tiên theo period lifecycle. CANCELLED work không hoàn thành period.

Generation kiểm tra explicit context, current coordinate/owner, assetEligible, plan ACTIVE, terminal period/tombstones, pause exclusion, existing work history và D−7 window. Có **bất kỳ work history nào**, gồm CANCELLED, không tự sinh lại. Period OPEN đã materialize nhưng chưa có work có thể trả CREATE_WORK; projected occurrence có thể trả CREATE_PERIOD_AND_WORK. Đây chỉ là calculation result.

Overdue được phân biệt CATCH_UP_REQUIRED với OPERATIONAL_CATCH_UP khi caller cho phép rõ ràng. Missing asset eligibility hoặc catch-up flag không mặc định eligible. Không grant permission, truy vấn asset/FR-07 hoặc thực hiện generation.

## 9. Occurrence search

Maximum k suy trực tiếp từ supported year/day range. Inclusive lower, strict lower và inclusive upper search dùng binary search k≥1. Không vòng lặp từ k1 tới today. Fixed/generated tests kiểm tra exact due, ±1 ngày, anchor, month clamp, leap day, multi-unit interval và year9999.

Tìm từ anchor0001 tới gần year9999 dùng **22 probes** trong lần đo cuối. `nextApplicableOccurrence` merge các segment cursors với stored rows; pause range dài được nhảy bằng occurrence search sau ngày kết thúc, giữ nguyên logical k/global identity. Bound examination hết trước quyết định → incomplete/UNKNOWN, không phán “không có nghĩa vụ”.

## 10. Revision mapping S/K

Revision1 S=1,K=1. Boundary S không giảm; cùng S được phép và revisionNo lớn nhất sở hữu current segment. Không dùng sort effectiveFrom để thay ownership theo sequence.

Với inherited tombstones T và s∉T:

```text
k(s) = K + (s − S) − count(t∈T: S≤t<s)
```

Inverse chọn phần tử thứ k−K+1 trong các free global slots từ S bằng rank/binary search. Materialized identity `(planId,sequenceNo)`/period ID không đổi. Unique local coordinate `(revisionId,occurrenceIndex)` được kiểm tra.

`proposeRevision` chọn first applicable future slot trên lịch hiện hành, gồm projected; từ chối frozen due/overdue/started/completed suffix. K là occurrence đầu từ anchor mới tại/sau lower bound. Chỉ remap future nonterminal periods và unstarted works; cancelled snapshots giữ nguyên. Pure dependency order giải quyết transient unique collision, không ngày/status giả, không sort lại ID để hòa giải.

Không transaction/locking/version checks/audit insert trong bước này. Candidate revision ID do trusted caller cung cấp, không phải contract nhận identity từ HTTP client.

## 11. Inherited tombstone handling

Tái dựng từ NOT_APPLICABLE rows có revisionNo nhỏ hơn owner, s≥S; không bảng/cột mới. NA trong chính revision vẫn tiêu thụ k; khi revision mới kế thừa, NA chiếm global slot nhưng không nuốt due mới. Row NA giữ ID, revision, due và work history.

Fixed example: R2 S2/K1, inherited s3 → s2/k1, s4/k2; s3 giữ old NA. Virtual pause skips giữ k/s của lịch cũ; resume/revision không cấp lại prefix đã bỏ qua.

Đã bổ sung minimal invalid-context regression: R1 virtual s1 due01-02, R2 s2 là NA due01-04, R3 s3 lại due01-02. Chỉ so adjacent segments sẽ bỏ sót duplicate xuyên segment NA rỗng. Engine hiện carry last applicable date qua segment này và trả REVISION_CONFLICT. Đây là input conflict xác định được, không phải schema ambiguity; không sửa foundation.

## 12. Q1–Q7 traceability

| Quyết định | Pure calculation được kiểm thử | Chưa triển khai |
| --- | --- | --- |
| Q1 | Rebase S/K, same-S revisions, frozen prefix, stable IDs, remap/update order | Persist revision/period/work transaction |
| Q2 | Early/same-day resume giữ NA/CANCELLED, next future applicable | Resume mutation |
| Q3 | due≤pause date bảo lưu; debt OPEN + cancelled history vẫn còn | Work execution guard/cancel transaction |
| Q4 | UTC+7, inclusive eligible future pause dates, ưu tiên Q3 | Pause history writes |
| Q5 | Logical unmaterialized debt, IN_PROGRESS, budget/missing-context UNKNOWN | End state transition/retirement |
| Q6 | First k1 ≥ today; không chọn k>1 hợp thức hóa create | Create transaction |
| Q7 | Immediate D−7 / overdue catch-up eligibility riêng biệt | Shared DB generation primitive/scheduler |

`NO_BLOCKER_IN_COMPLETE_CONTEXT` chỉ nói về nghĩa vụ trong input đầy đủ, không phải approval end plan hoặc xác nhận permission/state machine/FR-07.

## 13. Bounded projection và continuation

Một plan/context; window inclusive **1–366 ngày**, maxExamined/maxResults mỗi giá trị 1–50000. Metadata cap 5000 gồm revisions, periods, pauses và work history; không bỏ cancelled history khỏi budget. Không array allocation cho toàn lịch anchor→9999.

Output sort dueDate rồi sequenceNo (planId cố định). Stored rows, gồm NA/COMPLETED, merge với virtual applicable occurrences; không duplicate global identity hoặc applicable due. `periodId=null` cho projected; không tạo ID/code/work. Materialized row được dùng thay projection cùng coordinate.

Continuation chứa last consumed `(dueDate,sequenceNo)` và **exact canonical input binding**, gồm window/today/revisions/period/work/pause/lifecycle metadata. Đổi input phải restart; không dùng lossy hash. Đây là internal domain object, **không phải API pagination token/capability**. Không đưa nguyên binding lên URL/Frontend; wire contract thuộc bước API sau.

`complete=false` kèm continuation là explicit truncation; complete window khác `calendarExhausted`. Budget không bỏ cursor/occurrence chưa trả. Generated tests drain nhiều pages và so bằng independent bounded reference.

Pure continuation không thay API budgets đã review: API sau phải enforce tổng 1000 plans/50000 examined trên toàn request và reject quá budget theo contract, không trả partial total giả. Bước này không tạo multi-plan query hoặc pagination envelope.

## 14. Fixed unit test results

[calendar.test.mjs](../../tests/maintenance/calendar.test.mjs) và [revision.test.mjs](../../tests/maintenance/revision.test.mjs): **31 leaf cases PASS, 0 FAIL, 0 SKIP, 0 parents**. [TAP](evidence/MAINTENANCE-STEP-03/fixed-tests.tap).

Coverage gồm years0001–0099; century/leap/month-end; strict parser/interval/coordinate/overflow; search; UTC+7; due thresholds; Q6; S/K/large bigint; multiple/same-S revisions; future work/frozen history; inherited/current NA; due conflicts/transient update order; pause/early resume/logical debt; generation/cancelled history; projection/materialization/continuation/exhaustion; metadata completeness/budget; incomplete debt search không được approve.

Assertions trong loops không được đếm thành leaf tests. Test-only Date oracle và child processes không thuộc pure production module.

## 15. Generated/property test results

[generated.test.mjs](../../tests/maintenance/generated.test.mjs): **3 leaf cases PASS** gồm hai generated cases và một performance case. [TAP](evidence/MAINTENANCE-STEP-03/generated-tests.tap).

| Nhóm | Seed | Samples/scenarios | Generator constraints |
| --- | ---: | ---: | --- |
| Calendar | 1835100526 (`0x6d61696e`) | 10.000 valid inputs | Years1–8000, chủ động có1–99; valid month/day; bốn units; value1–100, k1–12 |
| Revision/mapping | 2136293142 | 1.000 valid scenarios | Base2020, cut3–9; hai edits, bốn units/value1–3; same/later boundary, frozen prefix, inherited NA, work history và optional pause; 60-day oracle window |

**0 silent discarded inputs/scenarios**. Calendar oracle dùng native UTC Date với explicit setUTCFullYear và independent clamp, không production ordinals. Search oracle enumerate bounded neighboring indices. Mapping/projection oracle enumerate free global slots trên bounded dataset, không production rank/inverse/stream. Kiểm tra monotonicity, anchor correctness, inverse round-trip, frozen/tombstone/ID preservation, no duplicate và continuation equivalence.

Failures sẽ in seed/sample/persisted inputs để reproduce; lần chạy cuối không có generated counterexample. Đây là sampled/exhaustive-bounded verification, không tuyên bố chứng minh tổng quát cho mọi lịch có thể có.

## 16. Timezone independence

Một fixed leaf test chạy [timezone-probe.mjs](../../tests/maintenance/timezone-probe.mjs) trong bốn child processes với TZ: **UTC, Asia/Ho_Chi_Minh, America/New_York, Asia/Tokyo**. Cùng inputs → byte-equivalent parsed outputs, gồm UTC+7 midnight, year0001, offset timestamp, month arithmetic và leap-day difference. Cả bốn exit0; không cộng thành bốn leaf test cases riêng.

## 17. Performance observations

[Evidence](evidence/MAINTENANCE-STEP-03/performance.json), Node hiện hành trên máy local; số đo một lần, không SLA:

| Case | Kết quả đo cuối |
| --- | --- |
| Anchor0001, search gần9999 | 22 probes, khoảng0,08ms |
| Far-anchor projection, budget2 | 2 examined/items, khoảng0,52ms; explicit continuation |
| 128 revision segments | 2 examined, khoảng7,88ms |
| 4990 inherited tombstones | 4 returned rows (gồm stored NA), khoảng34,07ms; applicable global slots2 và4993 |

Không linear scan calendar từ anchor. Search O(log calendar range); inverse O(log INT range × log tombstones), ngoài chuẩn bị/sort metadata. Preparation có per-revision inherited lists, có thể tăng theo tích số revision×period; chưa profile mọi phân bố 5000 rows. Không claim scheduler fairness/starvation/crash recovery hoặc production capacity.

## 18. Regression và source verification

- Existing Maintenance permission/safety + Notification schema regression: **13 PASS / 0 FAIL / 0 SKIP**; STEP 02 files không sửa.
- Source-isolated TypeScript typecheck: **PASS**, dùng tsconfig tạm extends config gốc, src/next-env, không emit/incremental.
- Changed-file ESLint/no-undef và JS syntax: **PASS**.
- Pure-module dependency/clock/env scan, exact candidate secret scan, documentation links và whitespace: kết quả trong [source checks](evidence/MAINTENANCE-STEP-03/source-checks.json).
- PostgreSQL fresh/upgrade/native security: **NOT RUN trong STEP 03**; schema/migration/profile byte-identical, không DB-dependent changes. [STEP 02 evidence](evidence/MAINTENANCE-STEP-02/native-tests.tap).
- Full workspace typecheck: **NOT RUN**; 44 archive diagnostics là historical STEP 02 result, không tuyên bố đã sửa hoặc đo lại.

Lần typecheck đầu phát hiện bigint literals không hợp ES2017 target của repository. Chỉ sửa source mới sang `BigInt(...)`, giữ nguyên target/config và full bigint arithmetic. Initial diagnostics và lần PASS cuối được giữ trong source-checks.json; không gọi initial FAIL là PASS.

Không build/dependency install/Prisma generate/migration/profile execution hoặc server startup trong STEP 03. Không pipeline/suites ngoài dependency được chạy lại để nâng readiness toàn hệ thống.

## 19. Exact changed-file manifest

**18 files mới; 0 existing files sửa trong STEP 03**. Sáu tracked modifications đang thấy trong git status vẫn là STEP 02, được giữ byte-identical.

```text
src/modules/maintenance/maintenance.types.ts
src/modules/maintenance/maintenance.errors.ts
src/modules/maintenance/maintenance.calendar.ts
src/modules/maintenance/maintenance.revision.ts
src/modules/maintenance/maintenance.schedule.ts
tests/maintenance/schedule-fixture.mjs
tests/maintenance/calendar.test.mjs
tests/maintenance/revision.test.mjs
tests/maintenance/generated.test.mjs
tests/maintenance/timezone-probe.mjs
docs/reports/MAINTENANCE-STEP-03-SCHEDULE-ENGINE.md
docs/reports/evidence/MAINTENANCE-STEP-03/preservation-before.json
docs/reports/evidence/MAINTENANCE-STEP-03/exact-allowlist.json
docs/reports/evidence/MAINTENANCE-STEP-03/fixed-tests.tap
docs/reports/evidence/MAINTENANCE-STEP-03/generated-tests.tap
docs/reports/evidence/MAINTENANCE-STEP-03/source-checks.json
docs/reports/evidence/MAINTENANCE-STEP-03/performance.json
docs/reports/evidence/MAINTENANCE-STEP-03/preservation-after.json
```

Không sửa Decision Log, báo cáo lịch sử, DOCX/DBML, .env, dependencies, Prisma schema/migration/manifests/profiles, Contract, Frontend hoặc business modules khác. Temporary typecheck config đã cleanup; không khởi tạo database process hoặc test data dùng chung.

## 20. Blockers và STEP 04 readiness

Không tìm thấy mapping ambiguity cần thay foundation trong phạm vi đã kiểm thử. Pure engine **READY_FOR_REVIEW**; không đồng nghĩa Q1–Q7 workflows đã hoàn thành. Bước service sau cần permission/Data Scope, row locks/snapshot completeness, optimistic version, transaction/audit atomicity và database-generated identities theo approval riêng.

Giữ **SEC-03, DEP-01, DB-03 BLOCKED**; Permission Admin historical **5 PASS / 9 FAIL**, Dedicated Client **DEFERRED TO DEP-01**. FE agreement và shared deployment vẫn pending/not approved. Không work execution, FR-07, retirement hoặc Maintenance Notification.

Không ghi Supabase; không stage/commit/push/PR/merge. Dừng tại **MAINTENANCE_STEP_03_SCHEDULE_ENGINE_READY_FOR_REVIEW**, không tự chuyển STEP 04.
