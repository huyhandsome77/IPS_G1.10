# FR-06 Maintenance — STEP 05: Lifecycle Decision Gate

Ngày thực hiện: **23/12/2026, UTC+7**.

**MAINTENANCE_STEP_05_BLOCKED_REVIEW_REQUIRED**

## 1. Executive summary

Dừng tại **mục 9.8 Large-backlog Resume decision gate của chỉ thị STEP 05**, trước khi viết production lifecycle service. Không tự chọn chính sách Resume vượt budget. Đã tái hiện bằng **actual dedicated non-owner runtime** trên PostgreSQL disposable, dùng nguyên trạng generation primitive STEP 04 và engine STEP 03.

**4 reproduction leaf cases PASS, 0 FAIL / 0 SKIP**, thêm1 TAP parent. PASS này chứng minh các kết quả của gate, **không phải Pause/Resume/End acceptance PASS**. Hai trường hợp hợp lệ trả `complete=false` với budget100; metadata gần5000 có thể lỗi sau khi đã insert tạm period/work. Mọi experimental transaction được chủ động rollback, exact rows của đủ7 bảng giữ nguyên.

Không tạo/sửa production source. Đề xuất **phương án A — atomic rejection** để người dùng review tại mục15; chưa áp dụng. STEP 05 chưa hoàn thành và chưa chuyển STEP 06.

## 2. Baseline và preservation

| Kiểm tra thực tế | Kết quả |
| --- | --- |
| Root | Repository IPS_G1.10 đã được xác minh bằng Git |
| Branch | `feat/maintenance-plan-cycle` |
| HEAD | `ed0400fb92e92ca460a70434d23a97a78e181c08` |
| Index | Rỗng |
| Tracked/prior-untracked inventory | **998 actual paths** trước khi tạo file STEP 05 |
| Approved STEP 02/03/04 changed files | **29 + 18 + 21 = 68**, hash bảo toàn |
| Historical prior-untracked | **436**, nằm trong baseline được bảo toàn |
| Migration cuối | #11 `20261222173120_add_maintenance_foundation` |
| Contract | 1.4.0; giữ nguyên hash |

[Before](evidence/MAINTENANCE-STEP-05/preservation-before.json) và [after](evidence/MAINTENANCE-STEP-05/preservation-after.json) đối chiếu mọi baseline path/hash, local configuration và migration checksums. Không fetch/switch/reset/stash/clean/stage/commit/push.

Điểm cần phân biệt: STEP 02 exact allowlist có30 entries nhưng chỉ29 file thực sự thay đổi; `src/lib/permission-labels.ts` nằm trong allowlist và không được sửa. Đối chiếu actual preservation/changed manifests xác nhận68 approved changed files; đây là chênh lệch allowlist so với actual changes đã giải thích được, không phải source drift.

## 3. Exact file allowlist

[Allowlist](evidence/MAINTENANCE-STEP-05/exact-allowlist.json) chỉ gồm **9 exact paths**: hai reproduction test/runner, báo cáo này và sáu evidence artifacts. Không existing file được phép sửa trong gate này. Không đưa ba production lifecycle modules vào danh sách đã triển khai.

## 4. Architecture/module responsibilities

Reproduction gọi trực tiếp existing `MaintenanceGenerationService.run` với `MaintenancePlanRepository`, `MaintenanceAuditRepository`, `MaintenanceAuthorization`, mapper và pure engine. Runner tạo source snapshot riêng vì fixture STEP 04 ghi evidence vào fixed paths; các writes đó chỉ xảy ra trong snapshot rồi được thu vào STEP 05.

Test-only transaction dựng candidate post-transition state (close pause, ACTIVE/version2), sau đó gọi generation; cuối cùng **luôn rollback**. Đây không phải implementation của `resumePlan`: chưa có đủ lifecycle validation/audit/error contract. Không dùng test adapter này trong production hoặc coi nó là approval cho partial Resume.

## 5. Lifecycle function contracts

`pausePlan(actor,planId,input)`, `resumePlan(...)`, `endPlan(...)` **NOT IMPLEMENTED tại gate này**. Contract yêu cầu được giữ để triển khai sau review: `{reason,expectedVersion,expectedRevisionNo}`, strict fields, canonical BIGINT/Prisma Int, không actor/time/state/cursor override.

Sau khi quyết định được chốt, dự kiến tạo `maintenance-lifecycle.types.ts`, `.repository.ts`, `.service.ts`. Audit union của STEP 04 cần narrow extension cho lifecycle actions/entity PAUSE; phải cập nhật exact allowlist trước khi sửa. Không thay schema/profile/engine chỉ để giải quyết gate này.

## 6. State machine

Giữ yêu cầu ACTIVE→PAUSED, PAUSED→ACTIVE, ACTIVE/PAUSED→ENDED; ENDED terminal. Repeated transition INVALID_STATE, state conflict trước stale conflict sau authorization. Chưa có production transition nào được triển khai hoặc nghiệm thu trong STEP 05.

## 7. Authorization/Data Scope

Các probes dùng actual internal NVKT fixture với valid `maintenance.plan.manage` grant và existing authorization engine; query scoped plan/asset trong cùng runtime transaction. Không owner fallback, không mock toàn bộ authorization.

Full lifecycle role/scope/expired/revoked/inactive matrix **NOT RUN** vì production lifecycle chưa được viết. Không suy manage từ read/progress hoặc ADMIN role. Baseline AuthZ và Contract byte-identical.

## 8. Locking protocol

Probe thực hiện actual asset→plan locks, recheck authorization/scope, rồi lấy `clock_timestamp()` qua existing repository. Chỉ một runtime connection thực hiện gate probes; **không có native concurrency claim** từ các probes này. Eight lifecycle contention scenarios yêu cầu trong chỉ thị vẫn NOT RUN.

## 9. Pause transaction

Production `pausePlan` NOT IMPLEMENTED. Gate không cần ghi Pause một phần trước khi biết Resume policy. Khi tiếp tục phải kiểm tra IN_PROGRESS trước mọi future cancellation, ghi open pause và PAUSED/version/audit trong cùng TX; không generation hoặc tự đổi cursor khi PAUSED.

## 10. Q3 outstanding obligation protection

Existing pure engine giữ due≤pauseDate trước khi xét exclusion. Synthetic existing daily plan ở ca backlog có anchor **2026-06-06**, pause **2026-11-03**, resume candidate today **2026-12-23**. Có **150 applicable due occurrences từ07/06 đến03/11**, chưa materialize do simulated scheduler downtime.

`assessEndObligations` trước candidate Resume trả BLOCKED/OUTSTANDING_OBLIGATION với occurrence đầu07/06. Generation với catch-up true chỉ tạo100 period/work trong100 slots; vẫn chưa xử lý hết retained debt. Không được coi thiếu rows là không có nợ hoặc nhảy cursor tới future.

Các synthetic plans được seed như existing historical plans: creation trước anchor7 ngày, first due = creation+8 nên không đòi hỏi Q7 create đã phải tạo work. Không dùng chúng để bỏ qua Q6 của API create hiện hành.

## 11. Resume transaction

Production Resume NOT IMPLEMENTED. Chưa chốt hành vi khi generation trả incomplete. Candidate runtime probes close đúng open pause, chuyển ACTIVE/version2, chạy unchanged primitive và kiểm tra staged rows; sau đó deliberate rollback toàn bộ.

Không commit ACTIVE thiếu immediate work; không ghi durable partial cursor/history. Sau rollback mọi plan vẫn PAUSED/version1/cursor0, pause resumedAt null. Các assertions này bảo vệ experiment, không thay thế full lifecycle implementation.

## 12. Q2 early resume

Giữ approved semantics: không revive NA/CANCELLED, không reuse global slots. Không có production early-resume test trong bước gate. Control chỉ chứng minh primitive xử lý một khoảng pause ngắn đã đóng trong candidate TX; chưa nghiệm thu workflow early/same-day resume.

## 13. Q4 UTC+7 inclusive boundaries

Clock từ database được chuyển bằng `businessDateFromInstant`; DAY occurrences trong closed pause interval bị bỏ qua theo existing engine. Control anchor/pause21/12, candidate resume23/12: due22/12 và23/12 được classify skip; chỉ tạo future24–30/12.

UTC+7 midnight, due=pauseDate, inherited tombstones và all lifecycle calendar matrix vẫn **NOT RUN trong STEP 05**; không lấy historical engine results làm bằng chứng workflow đã hoàn thành.

## 14. Q7 immediate generation

Primitive cap100 là số **logical sequence slots processed**, không phải số works inserted. Budget bị tiêu thụ cả khi virtual occurrence bị skip. Không có automatic continuation trong `run`; method trả processed/inserted/cursor/complete.

Control xử lý9 slots (2 skipped +7 future), inserted7 period/work, complete true. Ca long pause anchor/pause23/12/2025, candidate resume23/12/2026: xử lý100 virtual skipped slots, inserted0, cursor100, **complete=false**. Future eligible work chưa được xử lý. Chỉ kiểm tra work count hoặc method không throw sẽ báo thành công sai.

## 15. Large-backlog Resume decision gate

Nguồn yêu cầu dừng: **STEP 05 §9.8**: “Không tự chọn một policy mới thay BA”; nếu contract chưa đủ, đề xuất bounded continuation hoặc atomic rejection và dừng `MAINTENANCE_STEP_05_BLOCKED_REVIEW_REQUIRED`.

[Actual evidence](evidence/MAINTENANCE-STEP-05/gate-results.json):

| Scenario | Input/context | Actual generation trong TX thử nghiệm | Kết quả cuối |
| --- | --- | --- | --- |
| Control | Daily, pause2 ngày, 2 metadata rows | processed9, inserted7 pairs, cursor9, complete true | Rollback chủ động |
| Retained debt | 150 retained logical obligations + closed pause | processed100, inserted100 pairs, cursor100, complete false | Rollback; còn nợ chưa xử lý |
| Long pause | 365 skipped daily slots, không retained debt | processed100, inserted0, cursor100, complete false | Rollback; chưa tới future Q7 |
| Metadata near-cap | 4997 revisions +1 pause =4998 metadata rows | Insert1 pair/2 audits, pair kế bị VALIDATION_ERROR; cursor chưa advance | Rollback cả pair và transition |

Metadata cap5000 của loader/primitive tính revisions + periods + pauses + work history, không gồm audit rows. Vượt cap bị từ chối ngay trong existing contract; không được raise cap hoặc xóa history để làm Resume chạy được. Metadata fixture dùng distinct checklist revisions cùngS, không tạo revision từ no-op qua service.

**A — Atomic rejection, khuyến nghị cho scope hiện tại, CHỜ PHÊ DUYỆT.** Một Resume TX, primitive tối đa100 slots, không loop nhiều slices trong cùng request. Nếu `complete=false` hoặc chạm cap/error: rollback close pause/state/version/cursor/period/work/audit, giữ PAUSED. Dùng compatible typed INVALID_STATE cho incomplete (exact HTTP contract để STEP07); metadata error giữ mapping hiện hành. Không thêm scheduler/checkpoint/schema/profile hoặc sửa generation semantics.

Trade-off A: daily plan pause dài hoặc backlog lớn sẽ không Resume được trong request này. **Retry cùng dữ liệu không tự tiến triển**, vì cursor cũng rollback. Work manual/catch-up/preclassification để giải quyết chúng chưa có trong scope hiện tại; cần task/approval riêng. Đây là hạn chế chức năng thực tế cần chấp nhận, không được hướng dẫn người dùng chỉ retry liên tục.

**B — Bounded continuation/preparation, CHỜ THIẾT KẾ VÀ PHÊ DUYỆT RIÊNG.** Cần chốt durable checkpoint, actor/status trong từng phase, allowed side effects khi PAUSED, concurrency/retry và rollback boundaries; chỉ chuyển ACTIVE khi đủ immediate Q7. Existing per-slot cursor chưa cung cấp contract đó. Không thể coi nhiều calls100 trong TX không giới hạn hoặc commit ACTIVE incomplete là giải pháp tương đương. Scheduler/fairness/checkpoint persistence thuộc scope bị loại trừ STEP05.

Có thể review thêm narrow range-classification cho *virtual skipped* intervals bằng arithmetic engine hiện có, giữ stable identities; việc này đụng semantics processed-budget/cursor của STEP04 nên chưa triển khai. Nó cũng **không tự giải quyết retained work debt>100 hoặc cap5000**.

**Quyết định cần người dùng:** chấp nhận A cùng hạn chế trên để tiếp tục STEP05, hoặc yêu cầu thiết kế riêng B trước khi viết lifecycle. Chưa có phương án nào được agent tự đánh dấu APPROVED.

## 16. End transaction

Production `endPlan` NOT IMPLEMENTED. Sau gate phải dùng `assessEndObligations` trước future cancellation/state writes; chỉ NO_BLOCKER_IN_COMPLETE_CONTEXT cùng đủ service invariants mới End. Unknown/incomplete/technical errors phải từ chối/rollback.

## 17. Q5 logical debt assessment

Reproduction kiểm chứng pure assessment trên native persisted context của ca retained debt và long pause: có virtual retained debt →BLOCKED; chỉ skipped history →NO_BLOCKER_IN_COMPLETE_CONTEXT. Đây không phải acceptance cho End state transition, future cancellations hoặc end-from-PAUSED.

Không tự viết lại debt policy bằng count work; không dùng result NO_BLOCKER để bỏ qua authorization/state hoặc metadata completeness.

## 18. End-from-PAUSED semantics

Existing mapper đã cung cấp `endedOn` từ plan endedAt, giữ open pause `through=null`. Engine `skippedThrough` dùng `pause.through ?? context.endedOn ?? MAX_DATE`, virtual stream dừng sau endedOn. Không thấy cần sửa foundation chỉ để biểu diễn effective end boundary.

Full native End-from-PAUSED integration **NOT RUN**; không sửa pause timestamp, tạo fake Resume/CLOSE_PAUSE hoặc tuyên bố toàn bộ read behavior đã được chứng minh.

## 19. Cursor/revision/version invariants

Probes dùng current revision unchanged, generation không tăng version riêng. Staged candidate version2 là test-only transition; final persisted version1/cursor0 do rollback. Retained debt chưa được classify và skipped ranges ngoài100 slots không được nhảy qua để báo complete.

Không persist arbitrary cursor reset hoặc sequence compression. Sequence gaps từ rolled-back identity allocations hợp lệ, khác business/audit partial rows. Lifecycle version/revision contracts vẫn cần complete production implementation/tests sau gate.

## 20. Audit implementation

Không sửa approved AuditAction union hoặc SQL vocabulary. Existing system MATERIALIZE_PERIOD/GENERATE_WORK/ADVANCE_CURSOR audits được tạo trong probe và rollback cùng work. Không tạo human RESUME_PLAN/CLOSE_PAUSE audit vì chưa có full Resume implementation.

PAUSE_PLAN/OPEN_PAUSE/EXCLUDE_PERIOD/CANCEL_FOR_PAUSE/RESUME_PLAN/CLOSE_PAUSE/END_PLAN/CANCEL_FOR_END là integration dự kiến sau review, không phải code đã hoàn thành.

## 21. Native PostgreSQL results

```powershell
node tests/maintenance/lifecycle-resume-gate-runner.mjs
```

Exit0. [TAP](evidence/MAINTENANCE-STEP-05/native-gate.tap): **4 leaf PASS,1 parent,0 FAIL,0 SKIP,0 cancelled**. Không cộng các100 slots,150 debts,365 skipped days,4997 revisions hoặc SQL assertions thành test cases.

Runner child command, runtime versions, actual PID/role, target/database/data_directory, exact stage/profile preflight và per-case outcomes có trong [gate-results.json](evidence/MAINTENANCE-STEP-05/gate-results.json). Bốn cases cùng runtime PID chạy tuần tự; không giả concurrent test.

## 22. Concurrency evidence

Lifecycle native concurrency **NOT RUN** vì chưa có lifecycle service. Historical STEP04 five scenarios giữ nguyên evidence; không cộng vào STEP05 results. Chưa nghiệm thu pause/resume/end races hoặc scheduler concurrency.

## 23. Rollback evidence

Mỗi probe snapshot exact JSON rows của đủ7 Maintenance tables trước/sau TX, gồm state/version/cursor/pause/history/system audits, assertions equal. Cases đều deliberate rollback, kể cả successful control; metadata case còn chứng minh pair đã insert trước error không lọt ra ngoài TX.

13 lifecycle fault boundaries trong chỉ thị **NOT RUN**. Không dùng bốn gate assertions để thay thế full rollback matrix; cũng không sửa business result bằng owner trước assertion.

## 24. Runtime security verification

Fixture STEP04 được dùng nguyên trạng trong disposable snapshot; preflight exact #1–#11/catalog/runtime stage11 PASS. Actual `ips_app_runtime_v1` non-owner/NOSUPERUSER/NOBYPASSRLS/NOINHERIT, không owner membership. Owner chỉ setup/inspect synthetic history; candidate transition/generation dùng actual runtime connection.

Không phát sinh SQLSTATE42501 trong các operations đã thử; điều này không chứng minh toàn bộ lifecycle negative matrix. Revision/audit/identity/assignment/inspection/DELETE/TRUNCATE/DDL deny probes riêng STEP05 **NOT RUN**. Không thay ACL/RLS/managed role/default privileges/security profile hoặc dùng SET ROLE owner.

## 25. Read service integration

Không sửa hoặc nghiệm thu mới list/detail sau lifecycle. Ended projected schedule có existing engine boundary; full ACTIVE/PAUSED/ENDED filters/history/debt/asset include integration phải chạy sau khi lifecycle source hoàn tất. Không đổi HTTP/FE contract hoặc expose domain continuation.

## 26. Regression/source checks

[Source checks](evidence/MAINTENANCE-STEP-05/source-checks.json): JS syntax của hai files mới và changed-file ESLint/no-undef PASS. Diff whitespace, exact candidate secret-pattern scan và links được kiểm tra; không đọc raw environment values vào báo cáo.

STEP02/03/04 full regression, STEP05 lifecycle unit/native/concurrency/fault suites, Auth/Asset/QR/Notification regression và source-isolated TypeScript **NOT RUN trong gate này**, vì không có production/TS changes và đã đến stop condition §9.8. Historical results giữ nguyên, không đổi nhãn thành kết quả chạy mới. Full workspace typecheck NOT RUN;44 archive diagnostics vẫn là historical STEP02 result.

Đã đọc toàn bộ chỉ thị STEP05, nội dung text của hai DOCX, DBML và đối chiếu quyết định Q1–Q7/§16, manifests cùng actual generator/mapper/authorization/repository/SQL/profile liên quan gate. Không tuyên bố hoàn tất toàn bộ khảo sát triển khai hoặc acceptance matrix khi đang dừng ở decision gate; các phần review còn lại sẽ tiếp tục khi có quyết định. Không sửa DOCX hoặc kiểm tra layout Word vì nhiệm vụ hiện tại chỉ đối chiếu nội dung.

## 27. Exact changed-file manifest

**9 files mới;0 existing files sửa** trong STEP05 gate:

```text
tests/maintenance/lifecycle-resume-gate.test.mjs
tests/maintenance/lifecycle-resume-gate-runner.mjs
docs/reports/MAINTENANCE-STEP-05-PLAN-LIFECYCLE.md
docs/reports/evidence/MAINTENANCE-STEP-05/preservation-before.json
docs/reports/evidence/MAINTENANCE-STEP-05/exact-allowlist.json
docs/reports/evidence/MAINTENANCE-STEP-05/native-gate.tap
docs/reports/evidence/MAINTENANCE-STEP-05/gate-results.json
docs/reports/evidence/MAINTENANCE-STEP-05/source-checks.json
docs/reports/evidence/MAINTENANCE-STEP-05/preservation-after.json
```

Không thêm production lifecycle modules trước khi đóng gate. Sáu tracked modifications hiện có vẫn là baseline STEP02, không phải STEP05 diff.

## 28. Cleanup evidence

`gate-results.json.cleanup`: owned test DB dropped, remaining0, testClients0, owned PostgreSQL stopped và cluster files removed. Runner unlink junctions trước khi xóa exact owned snapshot; sourceSnapshotRemoved=true. Không stop process của người dùng, không ghi historical STEP04 evidence gốc.

Không dùng existing development database/Supabase/DATABASE_URL fallback. .env/local configuration giữ nguyên path/hash; archive snapshot không vào allowlist commit. Shared database writes0.

## 29. Blockers và STEP 06 readiness

**STEP05-GATE-01 BLOCKED:** chưa có approved large-backlog Resume behavior; cần chọn A hoặc review riêng B tại mục15. Không gọi đây là engine defect đã được phép sửa, không tăng cap100/5000 hoặc tự phê duyệt continuation. Source STEP02/03/04 và68 approved changed files giữ nguyên.

Pause/Resume/End **chưa hoàn thành**. Không đề xuất STEP05 READY_FOR_REVIEW hoặc STEP06 readiness. Các kiểm thử gate PASS không đồng nghĩa lifecycle acceptance đã đạt.

Giữ **SEC-03, DEP-01, DB-03 BLOCKED**, Permission Admin historical **5 PASS /9 FAIL**, Dedicated Client **DEFERRED TO DEP-01**. Không HTTP integration/scheduler/work execution/FR07/retirement/Notification/Frontend/dependency/schema/migration/profile changes. Không Supabase, stage/commit/push/PR/merge.

**Dừng chờ quyết định theo chính STEP05 §9.8; không tự chuyển STEP06.**
