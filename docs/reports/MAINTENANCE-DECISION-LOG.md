# FR-06 Maintenance — Decision Log

Ghi nhận ngày 23/12/2026, UTC+7. Nguồn: lệnh **FR-06 MAINTENANCE — STEP 02: DATABASE FOUNDATION & PERMISSION CONTRACT** do người dùng cung cấp. Người phụ trách Backend xác nhận BA đồng ý Q1–Q7 theo khuyến nghị cập nhật STEP 01.2. Không có tên BA, thời điểm ký hoặc đường dẫn trao đổi được cung cấp; không bổ sung các thông tin này.

```text
TECHNICAL_DESIGN_APPROVED = true
BUSINESS_DECISIONS_APPROVED = true
STEP_02_LOCAL_IMPLEMENTATION_APPROVED = true
FRONTEND_INTEGRATION_APPROVED = false
SHARED_DEPLOYMENT_APPROVED = false
```

Các báo cáo [STEP 01](MAINTENANCE-STEP-01-BASELINE-REVIEW.md), [STEP 01.1](MAINTENANCE-STEP-01.1-TECHNICAL-DECISIONS.md), [STEP 01.2](MAINTENANCE-STEP-01.2-DECISION-REGISTER.md) giữ nguyên như lịch sử khảo sát/quyết định. Trạng thái pending trong các bản đó phản ánh thời điểm trước lệnh STEP 02 này.

| Quyết định | Nội dung đã được xác nhận | Giới hạn triển khai STEP 02 |
| --- | --- | --- |
| Q1 — APPROVED | Rebase lịch tương lai từ anchor/interval mới; occurrence đầu hợp lệ sau lower bound; giữ period ID/global sequence materialized; boundaries và inherited tombstones; không hồi tố kỳ frozen hoặc reuse định danh | Chỉ cấu trúc mapping; chưa Schedule Engine |
| Q2 — APPROVED | Cho early resume; giữ NOT_APPLICABLE/CANCELLED; không phục hồi kỳ hoặc tự tạo lại work đã loại; chọn occurrence còn áp dụng tiếp theo | Chưa lifecycle service |
| Q3 — APPROVED | Giữ cả kỳ và work chưa bắt đầu đã due/overdue, gồm assignment; chỉ hủy future unstarted; IN_PROGRESS phải xử lý trước pause; OPEN với cancelled history vẫn còn nghĩa vụ; không replacement/COMPLETE/NA để che nợ | Ngoại lệ này ưu tiên diễn đạt hủy mọi unstarted tại FR-06 §16.3(b). Execution guard khi PAUSED và work/replacement workflow thuộc task sau |
| Q4 — APPROVED | Business date UTC+7; pause/resume inclusive cho eligible skipped occurrence; future due > resume date; ưu tiên bảo lưu Q3; same-day không hoàn tác NA/CANCELLED | Chưa calendar/lifecycle implementation |
| Q5 — APPROVED | Chặn explicit end nếu IN_PROGRESS hoặc nghĩa vụ due/overdue chưa giải quyết, gồm logical occurrence chưa materialize; chỉ loại future; giữ history; không reopen | Không FR-03 retirement hook |
| Q6 — APPROVED, phương án B | Cho anchor quá khứ nếu first due k=1 ≥ today; reject first due đã quá hạn; không nhảy k>1, không tạo nợ hồi tố cho plan mới; catch-up chỉ plan tồn tại hợp lệ | Không CHECK CURRENT_DATE; domain validation ở bước sau |
| Q7 — APPROVED | Immediate eligible generation khi create/resume bằng cùng private primitive scheduler; atomic/idempotent/audit; phân biệt human initiator và system actor | Chưa generation service/scheduler; không Maintenance Notification event |

TD-A01–TD-A08 giữ phạm vi technical approval đã ghi ở STEP 01.2. STEP 02 cho phép branch trực tiếp từ main mới, đúng bảy models/bảng, migration additive sau #10, Contract 1.4.0 thêm ba quyền và local-only security/testing. Không mở results/referrals, permission bổ sung, REST API, Frontend hoặc shared deployment.

ExpectedVersion/expectedRevisionNo và semantics tích hợp vẫn cần FE acknowledgement thực tế. Không ghi FE_APPROVED. SEC-03, DEP-01, DB-03 giữ **BLOCKED**; Permission Admin isolated **5 PASS / 9 FAIL**, Dedicated Client **DEFERRED TO DEP-01**.

Kết quả thực hiện và điểm dừng: [STEP 02 Database Foundation](MAINTENANCE-STEP-02-DATABASE-FOUNDATION.md). Không tự chuyển STEP 03; readiness của foundation không phải approval triển khai bước tiếp theo hoặc production.

## Addendum — STEP 05.2 decision closure (23/12/2026, UTC+7)

Nguồn: xác nhận trực tiếp của Backend owner trong chỉ thị **FR-06 MAINTENANCE — STEP 05.2: DECISION CLOSURE & PURE RANGE ENGINE** do người dùng cung cấp. Backend owner xác nhận đã review STEP05.1 và BA đồng ý D-B01–D-B04. Không có chữ ký, email hoặc bằng chứng BA độc lập được cung cấp; không tạo bổ sung. Toàn bộ Q1–Q7 và các approval records phía trên giữ nguyên.

| Decision | Recorded status | Phạm vi |
| --- | --- | --- |
| D-T01–D-T04 | **APPROVED** | Arithmetic range classification, verified-range loading architecture, shared generation kernel architecture, resource/performance strategy |
| D-B01–D-B04 | **BA_APPROVED_RECORDED_BY_BACKEND_OWNER** | Retained-only PAUSED preparation, visible pending progress, durable committed batches, final complete Resume semantics |
| D-A01–D-A02 | **ARCHITECTURE_APPROVED** | Durable resume operation table và additive #12/RLS/ACL/stage direction; chưa authorize implementation/execution của các phần này trong STEP05.2 |
| D-A03 | **PENDING** | API/FE wire/pending/status/cancel contract |
| D-A04 | **DEFERRED** | External scheduler driver đến STEP06 |

D-B01: chỉ approved Resume Preparation workflow mới được tạo PERIODIC/UNASSIGNED cho retained applicable due≤original pause date khi PAUSED; không future/skipped generation, execution, replacement, revive NA/CANCELLED, assignment changes hoặc đổi anchor/interval/revision. D-B02: plan vẫn PAUSED, progress/retained committed work có thể visible theo quyền; chưa successful Resume, không Maintenance Notification mới. D-B03: lỗi/hủy/mất quyền/final failure chỉ rollback TX hiện tại, giữ legitimate retained pairs đã commit; current authorized manager có actual scope có thể cancel/restart, không phụ thuộc duy nhất initiator. D-B04: success chỉ sau final reauthorization/binding/fresh DB clock, exact retained/skip/future Q7 completion, close pause, ACTIVE/version+1, contiguous live cursor và final audit atomic.

STEP05.2 chỉ cho **pure range engine/contracts/proof composition/purpose classification/tests**, append decision closure và bounded End assessment design. Không DB range repository, operation persistence, transactional generation refactor, lifecycle, scheduler hoặc API/Frontend integration. Resource envelope100 pairs/512 facts/page/5000 facts/32 proofs/8MiB/30s là candidate values cho review/measurement, chưa production configuration; legacy cap100/5000 và transaction settings không đổi.

Migration#12 execution **NOT APPROVED**; schema/profile/ACL changes không thực hiện trong bước này. Shared deployment và FE contract chưa được duyệt; native continuation acceptance chưa hoàn thành. **STEP05-GATE-01 vẫn OPEN** cho đến implementation và native verification/lifecycle acceptance, không đóng chỉ vì approvals nghiệp vụ/kỹ thuật đã được ghi nhận. SEC-03/DEP-01/DB-03 giữ BLOCKED; Permission Admin historical5PASS/9FAIL và Dedicated Client DEFERRED TO DEP-01 giữ nguyên.

## Addendum — STEP 05.2.2 End architecture decision closure (23/12/2026, UTC+7)

Nguồn: chỉ thị **FR-06 MAINTENANCE — STEP 05.2.2: END ARCHITECTURE DECISION CLOSURE** do người dùng cung cấp. Người dùng chấp nhận STEP05.2.1 trong phạm vi design/feasibility và chốt các trạng thái dưới đây. Đây là ghi nhận quyết định kỹ thuật/phạm vi, không phải approval triển khai source, tạo/apply migration hoặc deployment. Toàn bộ bytes lịch sử phía trên được giữ nguyên.

| Decision | Trạng thái được người dùng chốt | Phạm vi và giới hạn |
| --- | --- | --- |
| E-T01 | **APPROVED** | C-first optimized global obligation proof; exact owner/rank/membership/pause coverage và virtual debt, giữ Q5 và legacy cap5000 |
| E-T02 | **APPROVED** | READ COMMITTED + mandatory asset→plan writer locking, current authorization/scope và fresh authoritative business date; certificate chỉ thuộc originating transaction |
| E-A03 | **APPROVED_PARTIAL** | Common lock ordering và live Resume operation guard; defer End cross-table implementation, không tạo placeholder End operation |
| E-A04 | **APPROVED** | Migration#12 chỉ Resume Database Foundation theo D-B01–04/D-T01–04/D-A01–02; không End table/epoch/index/permission hoặc End-specific audit/ACL/RLS |
| E-W01 | **APPROVED_DIRECTION** | Atomic set-based future mutations và audit cùng ENDED/version+1; production acceptance vẫn **OPEN** đến native implementation benchmark/review; không tự chọn cap/timeout |
| E-A02 | **DEFERRED** | Durable End schema/checkpoints/lease; cần approval riêng và additive migration riêng nếu mở lại |
| E-B01 | **DEFERRED** | Async End assessment/writer freeze; không triển khai trong scope hiện tại |
| E-I01 | **PENDING** | API/FE agreement; không tự thêm endpoint/pending wire contract |

**BA acceptance của temporary End resource-limit behavior: PENDING_EXPLICIT_USER_CONFIRMATION.** Chưa có nội dung BA confirmation cụ thể được cung cấp cho quyết định này; không suy ra từ Q5 hoặc D-B01–04 vốn đã duyệt. Khi C/A vượt budget: không End, không partial future cancellation, không version increment/success audit/fake complete proof; giữ persisted business state. Đây là safety boundary, không approval cho permanent rejection, maximum lifetime history cap hoặc unlimited retry-from-zero.

E-A01 **chưa fully resolved**: technical direction đã được ghi nhận, supported workload/overflow acceptance và implementation benchmark còn mở. Nếu C/A không đạt supported workload, mở lại review B hoặc phương án khác; không tự tạo thêm design substep khi chưa có concrete correctness/security blocker. E-W01 vẫn OPEN về production acceptance. STEP05-GATE-01 vẫn OPEN.

Remaining sequence được chốt: STEP05.3 Resume Database Foundation → STEP05.4 Bounded Metadata Repository (database completeness/Resume ranges/narrow global End facts) → STEP05.5 Durable Resume Preparation → STEP05.6 Lifecycle Integration (Pause/final Resume/C-A End/atomic future mutations) → STEP05.7 Lifecycle Final Verification. STEP06 scheduler chỉ sau STEP05 acceptance. Mỗi bước cần explicit implementation authorization; STEP05.2.2 không tự chuyển bước.

Chi tiết Resume-only blueprint, evidence reconciliation và proposed allowlist tại [STEP05.2.2 report](MAINTENANCE-STEP-05.2.2-END-DECISION-CLOSURE.md). Giữ Q1–Q7, D-B01–04, D-T01–04 và D-A01–04 theo phạm vi lịch sử. Không BA/FE/shared deployment approval mới; **SEC-03/DEP-01/DB-03 BLOCKED**, Permission Admin historical **5 PASS/9 FAIL**, Dedicated Client **DEFERRED TO DEP-01**.

## Addendum — STEP05.3 local Resume Database Foundation authorization (23/12/2026, UTC+7)

Nguồn: xác nhận trực tiếp của Backend owner trong chỉ thị **FR-06 MAINTENANCE — STEP 05.3: RESUME DATABASE FOUNDATION** do người dùng cung cấp. Backend owner xác nhận đã review/chấp nhận STEP05.2.2, BA đồng ý temporary End overflow handling và blueprint migration#12 Resume-only. Không có independent BA signature/email/meeting record được cung cấp; không tạo bổ sung. Historical STEP05.2.2 BLOCKED và các bytes phía trên được giữ nguyên.

| Decision | Recorded status / scope |
| --- | --- |
| BA temporary End overflow | **APPROVED_RECORDED_BY_BACKEND_OWNER** trong phạm vi triển khai hiện tại |
| STEP05.2.2 closure | **APPROVED** |
| STEP05.3 implementation | **AUTHORIZED_LOCAL_ONLY** trên disposable isolated PostgreSQL |
| Migration#12 Resume-only | **AUTHORIZED_LOCAL_ONLY**, exact approved blueprint/constraints/audit actions/profile; không shared deployment |
| E-A01 | **OPEN_PENDING_IMPLEMENTATION_ACCEPTANCE** |
| E-W01 | **APPROVED_DIRECTION / ACCEPTANCE_OPEN** đến native implementation benchmark/review |
| STEP05-GATE-01 | **OPEN** |
| D-A03 / E-I01 | **PENDING** API/FE agreement |
| D-A04 | **DEFERRED** đến STEP06 |
| E-A02 / E-B01 | **DEFERRED** durable/async End schema và writer freeze |
| Shared deployment | **NOT_AUTHORIZED** |

BA xác nhận: khi Backend không hoàn tất Global End Assessment hoặc final End mutations trong resource budget, không ENDED, không partial future cancellation, không thay persisted business state/lockVersion, không successful End audit/response; thông báo chưa hoàn tất theo API contract sẽ thống nhất sau. Ưu tiên C-first optimized proof trong bounded single TX; supported workload không đạt implementation benchmark thì mở lại E-A01/E-W01. Approval **không** cho permanent rejection, lifetime history cap, unlimited retry-from-zero, async End/writer freeze/durable End hoặc thay Q5.

STEP05.3 chỉ database foundation: một Resume operation model/table,23 columns,5 FKs, pause composite unique, phase/JSON/identity/index/audit CHECK, local-only profile và exact stage12 verifier/tests. Ba action literals được chốt: BEGIN_RESUME_PREPARATION, ADVANCE_RESUME_PREPARATION, CANCEL_RESUME_PREPARATION. Không sửa production audit union/service ở bước này. Không Bounded Metadata Repository/DB proof producer/CAS repository/preparation/lifecycle/scheduler/API/Frontend hoặc End behavior.

Schema readiness **APPROVED_FOR_LOCAL_IMPLEMENTATION** không phải durable Resume protocol acceptance. Không tự chuyển STEP05.4/STEP06. Q1–Q7/D-B01–04/D-T01–04/D-A01–02 và E-T01/E-T02/E-A04 giữ approval; E-A03 chỉ common lock ordering/live Resume guard. **SEC-03/DEP-01/DB-03 BLOCKED**, Permission Admin historical **5 PASS/9 FAIL**, Dedicated Client **DEFERRED TO DEP-01**. Kết quả và điểm dừng tại [STEP05.3](MAINTENANCE-STEP-05.3-RESUME-DATABASE-FOUNDATION.md).


## MVP scope approval — Synchronous Lifecycle (23/12/2026)

Nguồn: chỉ thị **FR-06 MAINTENANCE — MVP STEP 01: COMPLETE LIFECYCLE SERVICE** do người dùng cung cấp; người dùng xác nhận BA đồng ý tái phân kỳ delivery D-B01–D-B04. Chọn **A — Synchronous MVP**. D-B01–D-B04 được **DEFERRED_DELIVERY_IN_MVP**, không hủy hoặc viết lại các quyết định lịch sử. Không kích hoạt Durable Resume Preparation, persisted checkpoint orchestration hoặc async End trong MVP hiện tại. Giữ schema/migration #12, codec và live-operation guards; không tự xóa/reconcile operation đã có.

Giữ nguyên Q1–Q7, retained/virtual obligations, CANCELLED history, transaction, authorization và Data Scope. Successful Resume phải hoàn tất toàn bộ Q7 trong cùng transaction; vượt technical budget phải rollback, không thành công một phần. Không biến technical guard thành lifetime business cap hoặc coi perpetual retry là completion. Chỉ cho phép implementation **Lifecycle Service STEP 01** và focused isolated verification trong lượt này; sáu bước roadmap không đồng nghĩa cho phép tự chuyển Scheduler/REST.

Không có FE/shared-deployment approval mới. E-A01/E-W01/STEP05-GATE-01 tiếp tục OPEN cho đến review evidence tương ứng; D-A03/E-I01 PENDING API/FE contract. **SEC-03/DEP-01/DB-03 BLOCKED**; Permission Admin historical **5 PASS/9 FAIL**, Dedicated Client **DEFERRED TO DEP-01**. Kết quả thực hiện và synchronous envelope tại [MVP STEP 01](MAINTENANCE-MVP-01-LIFECYCLE.md).
