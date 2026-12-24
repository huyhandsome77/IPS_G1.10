# FR-06 Maintenance — MVP Scope Review & Simplification

**MAINTENANCE_MVP_SCOPE_PROPOSAL_READY_FOR_REVIEW**

Đây là đề xuất điều chỉnh phạm vi, chưa phải phê duyệt thay đổi quyết định BA/kỹ thuật hoặc lệnh triển khai. Lượt này chỉ tạo báo cáo này; giữ nguyên source, schema, migrations, Decision Log, historical reports/tests/evidence và deployment blockers.

## 1. Kết luận và phương án đề xuất

**Có thể hoàn thành MVP bằng kiến trúc đơn giản hơn ở tầng tích hợp:** Lifecycle Service đồng bộ, một scheduler CLI, các REST API đã xác định và một đợt integration testing/handover. Tái sử dụng calendar/revision/range, authorization, repository, audit và End assessment hiện có. Không cần thêm bảng, broker, generic workflow engine hoặc mở một chuỗi design substeps mới.

Phần có dấu hiệu overengineering chủ yếu là **ưu tiên giải quyết quy mô chưa được xác nhận và lặp lại quá nhiều vòng verification trước khi có API tiêu thụ**, không phải transaction/Data Scope/history guards là thừa. Không nên tháo bỏ code đã kiểm chứng chỉ để giảm số module.

**Khuyến nghị để duyệt: MVP đồng bộ, hoãn kích hoạt Durable Resume Preparation và persisted checkpoint orchestration.** Giữ nguyên code/schema đã có, đặc biệt migration #12; chưa tạo Resume operation cho đường đồng bộ. Đây là đề xuất tái phân kỳ D-B01–D-B04/D-A01–D-A03, không tự hủy các quyết định đã duyệt. Chỉ nghiệm thu phương án này khi workload MVP thực tế đã được thống nhất và kiểm chứng đủ khả năng hoàn tất nghiệp vụ trong transaction.

Không có phương án hợp lệ “giữ nguyên run cap100, gặp backlog thì rollback rồi yêu cầu retry mãi”. Nếu cần đáp ứng backlog vượt khả năng atomic đã đo, hoặc người dùng muốn cung cấp đầy đủ workflow D-B ngay trong MVP, **giữ fallback durable tối thiểu trên #12**. Khi đó durable progress/CAS/cancel/recovery là yêu cầu của workflow đó, không thể xếp tất cả thành NICE TO HAVE.

## 2. Nguồn đối chiếu và baseline

Nguồn yêu cầu task là **phạm vi và acceptance criteria do người dùng cung cấp trong phản hồi review này**: Backend kế hoạch/chu kỳ/kỳ hạn, Pause/Resume/End, generation trước hạn7 ngày, trạng thái/tiến độ, API và phân quyền. Chưa có Jira key/link hoặc bản export Jira để kiểm tra; **không gọi nội dung tổng hợp đó là trích xuất nguyên văn từ Jira**. Theo chỉ thị bổ sung của người dùng, thiếu key không chặn review.

Đối chiếu [FR-06 đầy đủ, đặc biệt §16](YeuCauChucNang_QuanLyBaoTri.md), [Decision Log](MAINTENANCE-DECISION-LOG.md), technical approvals [STEP01.2](MAINTENANCE-STEP-01.2-DECISION-REGISTER.md), các báo cáo STEP02–05.4 và actual implementation dưới `src/modules/maintenance/`. Trạng thái pending lịch sử phải đọc cùng addendum mới nhất trong Decision Log, không lấy pending ở STEP01.2 để phủ nhận Q1–Q7 đã được duyệt sau đó.

Baseline đo lại: branch `feat/maintenance-plan-cycle`, HEAD `ed0400fb92e92ca460a70434d23a97a78e181c08`, index rỗng, **1129 tracked/prior-untracked paths**. Sáu tracked diffs và các file untracked Maintenance đã tồn tại trước review, được bảo toàn. Aggregate SHA-256 của sorted `path + NUL + file SHA-256`, phân cách newline: `53c4b9ea35da1bf835fc38d27d609731fc3510d0408e973f2f0de9b91b53cd72`.

Không fetch/switch hoặc kết nối database để cập nhật baseline. Source chain có #1–#12; không suy ra Supabase đã migrate #11/#12. Kết quả356 leaf/4 parent PASS và các benchmarks trong [STEP05.4 continuation](MAINTENANCE-STEP-05.4-CONTINUATION.md) là **evidence lượt trước**, không kết quả test chạy mới của review này.

## 3. Ranh giới MVP và acceptance nghiệp vụ

| Phạm vi task đã được cung cấp | MVP phải bàn giao | Căn cứ |
| --- | --- | --- |
| Tạo/xem/sửa kế hoạch | Đúng asset, dữ liệu bắt buộc, một open plan/asset, current revision/version, lịch sử cập nhật | FR06-01/02/14; §16.2; Q1/Q6 |
| Chu kỳ/kỳ hạn | DAY/WEEK/MONTH/YEAR, k đầu tiên=1, fixed anchor, cuối tháng/năm nhuận, next due và next future due chính xác | §16.1; Q1/Q6 |
| Pause | Chặn IN_PROGRESS; giữ due/overdue period/work; hủy future unstarted đúng policy, có pause/history/audit | §16.3 kết hợp Q3/Q4 đã duyệt |
| Resume | Không revive NA/CANCELLED; giữ retained obligations; sinh đủ immediate work theo Q7; không success khi còn xử lý thiếu | Q2/Q3/Q4/Q7 |
| End | Chặn IN_PROGRESS hoặc applicable due debt, gồm virtual debt; chỉ loại future; atomic; không reopen | Q5 |
| Generation định kỳ | Trước hạn7 ngày, cùng generation logic với create/resume; chạy lại/crash/retry không tạo trùng hoặc replacement tự động | §16.1/16.4; Q7 |
| Trạng thái/tiến độ | Phân biệt NO_PLAN/PAUSED/overdue; projected +materialized không đếm trùng; COMPLETED lấy từ dữ liệu hoàn tất hợp lệ | FR06-03/11; §16.5/16.8 |
| API/quyền | Input validation, response/pagination/errors nhất quán, actual permission +Data Scope, audit và concurrency | FR06-13/14; §12/16.8 |

Phân công/thực hiện/ghi kết quả, inspection/CONDITION, FR-07, Maintenance Notification và Frontend **DEFERRED khỏi task này theo phạm vi người dùng vừa xác nhận**. Chúng vẫn là yêu cầu của toàn FR-06, không bị xóa hoặc đổi thành tùy chọn nghiệp vụ.

Vì chưa có workflow ghi kết quả trong task này, progress chỉ đọc trạng thái COMPLETED đã được ghi hợp lệ; không tự complete kỳ để demo End/progress. Integration tests có thể seed synthetic completed history trên database cô lập và ghi rõ giới hạn đó. Không hướng dẫn sửa production rows thủ công để vượt Q5. Retirement/execution integrations vẫn cần tham gia invariant/locking protocol trước khi các workflow đó được enable ở task tương ứng.

## 4. Phân loại thành phần

Mức ưu tiên dưới đây là **đề xuất cho MVP**, không làm thay đổi trạng thái phê duyệt hiện hữu khi chưa được review.

| Thành phần | Phân loại | Xử lý tối thiểu / điều có thể hoãn |
| --- | --- | --- |
| Plan core create/list/detail/update và schema #11 | **MUST HAVE** | Tái sử dụng; hoàn thiện read services còn thiếu, không rewrite foundation |
| Calendar/revision/global identity/NA semantics | **MUST HAVE** | Giữ fixed-anchor, S/K và history; không thay bằng cộng ngày đơn giản hoặc renumber |
| Lifecycle Pause/Resume/End | **MUST HAVE** | Tích hợp service/transaction thật; primitives PASS chưa phải lifecycle đã hoàn thành |
| Shared generation và idempotency/history guards | **MUST HAVE** | Một logic eligibility/persistence; không ba engine riêng cho API/resume/scheduler |
| Authentication/Authorization/Data Scope, audit, locks/version, transaction rollback | **MUST HAVE** | Không giảm để rút tiến độ; giữ non-owner runtime và approved security boundaries |
| End obligation assessment đúng Q5 | **MUST HAVE** | Phải xét missing virtual occurrences và CANCELLED history, không chỉ đếm OPEN/live work |
| Scheduler CLI và operational checkpoint đủ để không mất/starve công việc | **MUST HAVE** | External trigger, per-plan transaction/cursor, bounded run, report backlog/failure; không public job API |
| REST API, period/asset/progress reads, contract và FE handoff | **MUST HAVE** | Bàn giao đúng11 operations hiện được duyệt; không tự mở execution API |
| Input/body/page/window/query/time budgets và UNKNOWN/fail-closed | **MUST HAVE** | Guard hữu hạn; không biến budget thành lifetime business cap hoặc bỏ dữ liệu |
| STEP05.4 Bounded Metadata Repository | **SHOULD HAVE — giữ và tái sử dụng** | Đã có; dùng narrow facts/End path cần thiết, không bắt mọi create/read phải qua generic verification workflow |
| Three-file Range Engine extension | **SHOULD HAVE — giữ** | Shared arithmetic giúp skip pause dài; bỏ nó không làm task nhanh hơn. Long-pause correctness vẫn MUST HAVE |
| Optimized Global End C/A và private same-TX certificate | **SHOULD HAVE về cách thực hiện; Q5 là MUST** | Đã có nên ưu tiên reuse; không thiết kế End engine mới hoặc durable End |
| Migration #12 | **MUST HAVE về compatibility của source chain hiện tại** | Không phải yêu cầu tự thân của lịch bảo trì; giữ migration/model/tooling nguyên trạng, có thể chưa kích hoạt operation workflow |
| Durable Resume Preparation | **DEFERRED — đề xuất cần phê duyệt tái phân kỳ** | Không nằm trong AC task mới như một tính năng độc lập. Nếu vẫn bàn giao D-B workflow hoặc workload buộc có durable progress thì chuyển thành MUST HAVE |
| Persisted Resume Checkpoint Protocol | **DEFERRED về kích hoạt cùng durable Resume** | Giữ codec/schema đã có. Khi dùng durable: binding/progress/CAS/atomicity/revalidation là MUST, không tin JSON completion flags |
| Durable metadata verification nhiều pass cho arbitrary lifetime history | **DEFERRED** | Chưa có operating scale yêu cầu; không coi read-only05.4 đã giải quyết durable liveness |
| Logging an toàn, run summaries, bounded technical retry | **SHOULD HAVE** | Đủ chẩn đoán/failure recovery; không logging credentials hoặc nuốt lỗi FK/CHECK/ACL |
| Benchmark lại20k+ facts, 10001 cancelled rows và exhaustive telemetry mỗi thay đổi | **NICE TO HAVE theo mỗi lượt** | Giữ historical tests; chỉ chạy khi có risk/dependency phù hợp hoặc workload thực tương ứng |
| Async End/End operation table, lease, epoch, writer freeze, queue/broker | **DEFERRED** | Phần này đã deferred trong decisions; không mô tả như code đã triển khai rồi cần tháo bỏ |

## 5. Chúng ta đang overengineering ở đâu?

1. **Thứ tự ưu tiên:** đã có21 Maintenance source files và nhiều proof/test artifacts nhưng chưa có lifecycle service, scheduler runner hoặc Maintenance REST routes. Giá trị tiếp theo nằm ở tích hợp consumer và bàn giao API, không phải thêm một tầng chứng nhận mới.
2. **Quy mô chưa được xác nhận:** historical20.001-fact benchmark hữu ích để biết giới hạn; nó không phải AC vận hành vừa được người dùng cung cấp. Không bắt mọi feature tiếp theo chứng minh arbitrary-history throughput, RAM hoặc mọi phân bố revisions×tombstones.
3. **Workflow tổng quát trước workflow cần dùng:** không cần mở rộng typed checkpoints thành generic framework, thêm stage/schemaVersion, metadata epoch hoặc async fallback chỉ để đưa Pause/Resume/End ra API. Các safety checks đang có vẫn giữ nguyên.
4. **Vòng lặp kiểm thử và báo cáo:** chạy lại toàn308 regression leaves và các generated/performance sets sau mỗi thay đổi nhỏ/doc là trùng lặp. Chuyển sang tests theo tác động và một đợt tích hợp cuối; không viết lại historical reports hoặc xóa FAIL.
5. **Nguy cơ đơn giản hóa sai:** thay Global End bằng `count(OPEN)=0`, tăng/bỏ cap5000, bỏ CANCELLED history, nhảy generation cursor hoặc cho ACTIVE trước khi xử lý đủ Q7 không phải simplification hợp lệ.

Không nên dành thêm một task để gộp/xóa các module05.4 chỉ nhằm giảm số file. Giữ nguyên và chỉ nối đúng dependency mà consumer cần; review tối ưu tiếp khi có bottleneck thực.

## 6. Các giới hạn thực tế phải xử lý trước khi gọi MVP hoàn thành

Actual source cho thấy:

- `MaintenancePlanService` đã có4 operations; chưa có Pause/Resume/End. `views()` của list/detail vẫn gọi `loadComplete()`.
- `MaintenanceGenerationService.run()` yêu cầu ACTIVE, reload complete metadata≤5000 và chỉ xử lý≤100 logical slots/lần, **kể cả virtual skip**. Nó chưa phải writer entry dùng bounded DB facts hoặc retained-only PAUSED preparation.
- Gate STEP05 đã tái hiện150 retained obligations và365 skipped days khiến run không complete. Đó là counterexamples cụ thể, không thể bỏ qua bằng lập luận “dữ liệu MVP chắc nhỏ”.
- STEP05.4 streaming/proof đã có nhưng **chưa thay loader/generation callers hiện hành**; End proof20k PASS không chứng minh create/resume/list/detail/progress đều hỗ trợ20k.
- `MaintenanceAuthorization.authorize()` hiện chỉ nhận `maintenance.read`, `maintenance.plan.manage`, `asset.read`; cần nối `maintenance.progress.read` qua actual policy cho endpoint progress, không imply từ quyền khác. Contract1.4.0 đã có permission, không cần quyền mới.
- Audit TypeScript union/entity hiện chưa bao lifecycle/PAUSE, dù SQL đã có lifecycle action literals. Cần narrow extension đúng vocabulary hiện hữu khi triển khai.
- Chưa có Maintenance operations trong OpenAPI/Postman được tìm thấy; cần xuất contract thật, không chỉ trỏ FE đến design reports.

**Workload cần thống nhất trước acceptance:** số plans, history/plan, retained missing pairs khi outage, pause dài thông thường, acceptable request duration và scheduler catch-up window. Chưa có số đo vận hành để chốt các giá trị này. Candidate100 slots/5000 facts/128MiB/25s của các bước khác nhau không tự thành product policy.

Giữ bounds để chống cạn tài nguyên. Khi operation không fit, không commit một phần hoặc báo success. Đồng thời phải ghi rõ case đó chưa được phương án MVP xử lý trọn vẹn; không coi repeated UNKNOWN/rollback mà không có đường tiến triển là tính năng đã hoàn thành. BA đã duyệt temporary End overflow, **không phải blanket approval cho permanent Resume rejection hoặc lifetime history cap**.

## 7. Có thể làm lifecycle đơn giản hơn không?

### Phương án A — MVP đồng bộ, đề xuất ưu tiên để review

Một Lifecycle Service dùng caller transaction, existing repository/AuthZ/audit/pure engines và C/A End producer. Không operation orchestration, pending polling hoặc checkpoint writes trong đường đồng bộ.

| Lệnh | Hành vi bắt buộc |
| --- | --- |
| Pause | Authorize/scoped locate → asset→plan locks → recheck state/version/date → chặn IN_PROGRESS → preflight exact future effects → cancel unstarted future/NA periods +open pause +PAUSED/version/audit trong một TX. Giữ due≤P và assignments/history theo Q3 |
| Resume | Recheck PAUSED/open pause/version/scope, không đi xuyên live preparation nếu có. Preflight retained/skip/future workload; arithmetic skip qua virtual ranges, dừng tại materialized exceptions. Tạo đủ eligible retained/immediate pairs, close pause, ACTIVE/version/cursor/audit cùng commit. Candidate ACTIVE phải là database write thật trong chính TX, không đổi cờ in-memory để vượt guard; mọi lỗi rollback cả candidate state và generation |
| End | Giữ asset→plan locks; fresh business date và current authorization; dùng global assessment xét cả virtual debt; live Resume conflict/UNKNOWN/BLOCKER không End. Preflight exact future writes/audits rồi atomic cancel/exclude +ENDED/version/audit. End từPAUSED không giả resumedAt/resumedBy |

Không dùng vòng lặp `while (!complete) run(100)` không giới hạn trong một request. Nếu cần entry cho range skipping/generation, mở rộng tối thiểu generation nội bộ với **shared eligibility/persistence kernel**, giữ old wrapper semantics; không chép một engine thứ hai hoặc chỉ tăng100/5000 cho hết lỗi. Proof thực phải đi kèm DB membership/locks, raw ranked-gap math không tự cấp authority.

Đường đồng bộ có thể xử lý nhiều hơn100 obligations bằng một implementation được preflight/đo và bound rõ ràng; **chưa có evidence về generation/final writes để khẳng định hiện đã làm được**. Metadata05.4 PASS không thay benchmark writes cần thiết. Giữ fast path hiện hành cho empty/small histories phù hợp, tránh refactor mọi caller trước khi cần.

Phương án A không tự thay Q1–Q7 khi mọi successful command vẫn đầy đủ/atomic. Tuy nhiên hoãn giao diện/progress/cancel/restart và retained commits khi PAUSED của D-B là thay đổi phạm vi bàn giao đã được duyệt trước; phải được chủ phạm vi phê duyệt rõ, BA xác nhận nếu thay availability/visible behavior đã cam kết. Các quyết định D-B không bị xóa khỏi lịch sử.

### Phương án B — giữ workflow D-B, fallback durable tối thiểu khi cần

Nếu không duyệt tái phân kỳ hoặc workload không thể hoàn tất atomic, dùng bảng #12 và codec hiện hữu: bounded retained-only batches, actual auth/operation binding, rowVersion/CAS, pair+audit+checkpoint cùng transaction; PAUSED/live cursor giữ nguyên đến final, cancel giữ committed legitimate work, final fresh-date Q7 atomic.

Không thêm broker/worker/lease/End table/metadata epoch hoặc workflow framework. Pending/status/cancel wire contract còn D-A03/E-I01; **không tự quyết thêm endpoint thứ12, trả202 hoặc nhồi action mới vào `/resume`**. Cần chốt contract trong bước REST API nếu chọn B, gồm caller có manage nhưng không read. Phải kiểm thử crash/ambiguous response/revoke/cancel; đó là chi phí bắt buộc của durable business commits.

Chỉ triển khai phần metadata continuation khi cần để workload được hỗ trợ tiến triển. Verifier05.4 hiện quét lại required domains trong mỗi invocation, chưa có durable scan orchestration; không hứa arbitrary-history progress bằng cách chỉ lưu codec JSON. B không tự giải quyết final atomic write set quá lớn.

## 8. Migration #12 có cần trong MVP không?

**Về nghiệp vụ cơ bản: không bắt buộc có bảng Resume operation để lập lịch hoặc chạy lifecycle đồng bộ. Về source branch hiện tại: giữ #12 là phương án ngắn và an toàn nhất.**

Các dependency thực:

1. Prisma schema đã có `MaintenanceResumeOperation`; #12 đã có exact history/profile/catalog tooling và source tests. Các changes này đang local, không phải lý do được tự apply shared DB.
2. `openMetadataSession()` truy vấn `maintenance_resume_operations` cả ở purpose END để kiểm tra live Resume. Reuse End path05.4 trên DB chỉ có #11 sẽ gặp missing-table error; không thể nói “không dùng durable thì bỏ migrate12 vẫn chạy”.
3. Stage12 verifier pin exact chain #1–#12. Xóa/bỏ qua #12, sửa checksum hoặc render profile giả stage11 là một thay đổi architecture/deployment khác, không phải cleanup MVP.

Đề xuất: giữ model/migration/manifests/profiles/codec nguyên trạng, chưa tạo operation nếu chọn A. Runtime/deployment của source này phải tuân thủ approved stage12 requirements khi đến bước rollout được cấp phép. Nếu có live operations thực tế, phải kiểm tra/reconcile qua phương án được duyệt trước khi bật đường sync; không tự xóa/cancel hay bỏ live guard.

Nếu muốn release chỉ #11, cần proposal độc lập về source compatibility, End guard, Prisma/tooling/profile/test targets và tình trạng migration từng môi trường. **Không khuyến nghị làm việc đó để rút ngắn MVP.** Không tạo migration #13 hoặc thay database security profile trong lộ trình này khi chưa có nhu cầu được chứng minh/phê duyệt.

## 9. Quyết định nào cần xác nhận lại?

| Nội dung | Ai/phạm vi cần review | Điều không được tự suy |
| --- | --- | --- |
| Hoãn delivery Durable Resume D-B01–D-B04 khỏi MVP, giữ làm future feature | Chủ task/Backend owner; BA nếu đã cam kết pending visibility, retained PAUSED commits, cancel/restart trong release | Task mới không tự rewrite Decision Log hoặc tuyên bố D-B đã bị hủy |
| Synchronous supported workload và xử lý operation vượt khả năng đã đo | Product/BA cho ảnh hưởng nghiệp vụ; Backend cho capacity/timeout thực tế | Không tự giới hạn pause≤100 ngày, retained≤100, history≤5000 thành BA policy; không perpetual retry |
| Nếu chọn B: pending/status/cancel/reconciliation contract | Backend +FE, BA cho visible workflow | Không FE_APPROVED từ backend tests; không tự tăng11 endpoints |
| Phạm vi execution/results/Notification/FR07/FE được tách task | Người dùng đã xác nhận trong lượt này; đối chiếu lại nếu có Jira gốc khác | Không gọi task plan/cycle là hoàn thành toàn FR-06 |
| Giảm tần suất full/generated/extreme benchmark runs | Backend/reviewer phê duyệt kế hoạch kiểm thử theo tác động | Không xóa historical tests, bỏ assertions hoặc đổi FAIL thành PASS |

Không cần hỏi lại Q1–Q7 chỉ để reuse source, giữ cancellation history, kiểm tra nợ Q5 hoặc làm lifecycle atomic. Không BA reapproval cho giữ three-file patch hoặc không thêm queue. Nếu định bỏ virtual/retained debt, auto-replace cancelled work, End khi còn nợ, successful Resume thiếu việc hoặc partial cancellation thì **đó là thay đổi BA bắt buộc review**, không thuộc đề xuất này.

E-A01/E-W01/STEP05-GATE-01 giữ OPEN; D-A03/E-I01 PENDING; D-A04/E-A02/E-B01 theo trạng thái DEFERRED hiện hành. Tái phân kỳ cần một quyết định phạm vi chung khi duyệt báo cáo, không mở thêm nhiều design steps để thảo luận lại cùng vấn đề.

## 10. Lộ trình tối thiểu gồm sáu bước

Các path dưới là **dự kiến cho implementation sau phê duyệt**, không phải allowlist sửa file của review hiện tại. Hoàn thiện contract draft song song với service để FE có thông tin sớm; acceptance API chờ implementation/integration thực.

### 1. Lifecycle Service

- **Mục tiêu/chức năng:** Pause, Resume, End theo phương án A đã được duyệt hoặc B nếu giữ D-B trong MVP; state/version/history/audit và full Q7.
- **Reuse:** `maintenance-plan.repository.ts`, `maintenance-authorization.ts`, `maintenance-plan.mapper.ts`, calendar/revision/schedule/range, metadata/End assessment05.4, generation và audit hiện có.
- **Files dự kiến:** tạo `src/modules/maintenance/maintenance-lifecycle.types.ts`, `maintenance-lifecycle.repository.ts`, `maintenance-lifecycle.service.ts`; sửa tối thiểu `maintenance-generation.service.ts`/`maintenance-plan.repository.ts` cho shared writer entry và live-op guards cần thiết; extend đúng lifecycle action/entity PAUSE trong `maintenance-audit.repository.ts`; unit/native tests lifecycle mới. Không schema/profile change mặc định. Chỉ B mới cần resume-preparation persistence/service/tests riêng.
- **Acceptance:** transitions/replay/state-before-stale; six scopes; retained150+pause365 regression cho case cap100 đã biết; no revive/replacement/debt loss; all work/pause/state/version/cursor/audit commit hoặc rollback; End missing-row/CANCELLED debt vẫn blocked; fresh time/recheck sau lock.
- **Dependencies/blockers:** duyệt scope A/B; xác nhận workload và chứng minh generation/final writes phù hợp. Legacy ACTIVE/cap100/5000 là integration gap phải giải quyết trong phạm vi thực, không nguyên cớ thêm bảng mới hoặc báo done sớm.

### 2. Scheduler

- **Mục tiêu/chức năng:** server-only CLI do external scheduler gọi, UTC+7, D..D+7/catch-up đúng lịch, per-plan transaction và persistent plan cursor hiện hữu.
- **Reuse:** cùng generation kernel với create/resume, asset→plan locks, runtime guard, history/unique constraints, audit system actor NULL theo SQL vocabulary.
- **Files dự kiến:** `scripts/run-maintenance-scheduler.mjs`, `src/modules/maintenance/maintenance-scheduler.service.ts`, scheduler tests; narrow discovery/query additions vào existing plan repository nếu cần. Không queue hoặc scheduler table.
- **Acceptance:** rerun không duplicate, CANCELLED-only không auto-replace, failed unit rollback cursor/pairs/audit; skip PAUSED/ENDED/deleted/RETIRED/live preparation; version nghiệp vụ không bị bump bởi generation; báo HAS_BACKLOG/PARTIAL_FAILURE đúng thực tế. Discovery keyset có continuation khi hết run budget để không luôn quay lại ID nhỏ nhất gây starvation; error plans không bị quên.
- **Dependencies/blockers:** lifecycle/shared generation entry và workload/run budget. Credential server-only non-owner đã được approved profile cho phép; không HTTP actor override/auto ALL. External host/cron provisioning là vận hành riêng, không tự làm trong source task.

### 3. REST API và dữ liệu đọc

- **Mục tiêu/chức năng:** bọc core/lifecycle bằng controller mỏng; bổ sung period/asset/progress reads. Không để FE tự tính lịch hoặc nợ.
- **Reuse:** auth resolver, HTTP helpers/envelope/error mapping của Backend; plan service, projection/calendar và current scope engine. Narrow reads chỉ mở rộng tại nơi actual loader/window cần, không tự thay mọi caller.
- **Files dự kiến:** `src/modules/maintenance/maintenance.controller.ts`, `maintenance.schema.ts`, `maintenance-query.service.ts`, `maintenance-query.repository.ts`; bổ sung progress permission vào Maintenance authorization helper; create các Route Handlers theo bảng dưới; HTTP unit/contract tests. Chuẩn hóa canonical IDs/versions/query duplicates/body limits, không chỉ tin implicit coercion.
- **Acceptance:** đúng11 operations, permission theo action, scope trước items/count, consistent snapshot cho totals/projections; projected IDs null, không giả PK; progress trong resolved window và đúng toàn bộ filter, không chỉ một page; NO_PLAN khác PAUSED/overdue; asset projection chỉ opt-in `asset.read` +scope giao. Invalid/oversized/unauthenticated/forbidden/missing/stale/storage errors trả envelope/status an toàn.
- **Dependencies/blockers:** service ở bước1/2; GET periods/assets/progress chưa có. Manage/read/progress độc lập; FE cần thống nhất expectedVersion string/expectedRevisionNo và overflow contract. Nếu B còn pending wire contract thì không giấu nó bằng response ACTIVE giả.

| Method | Endpoint dưới /api/maintenance | Permission |
| --- | --- | --- |
| GET / POST | `/plans` | read / plan.manage |
| GET / PATCH | `/plans/{id}` | read / plan.manage |
| POST | `/plans/{id}/pause` | plan.manage |
| POST | `/plans/{id}/resume` | plan.manage |
| POST | `/plans/{id}/end` | plan.manage |
| GET | `/periods` | read |
| GET | `/periods/{id}` | read |
| GET | `/assets` | read |
| GET | `/progress` | progress.read |

### 4. Integration Testing

- **Mục tiêu/chức năng:** kiểm tra business→DB→HTTP trên exact supported stage/non-owner profile, gồm concurrency và failure injection tại integration boundaries mới.
- **Reuse:** historical pure/unit/native fixtures và tests; stage12 safety/role verifier; giữ raw evidence cũ tại chỗ.
- **Files dự kiến:** lifecycle/scheduler/API integration tests trong `tests/maintenance/`, additive fixture/controller khi cần; không sửa historical assertions để accept arbitrary stage.
- **Acceptance:** ma trận mục11 đạt, FAIL/SKIP được báo riêng; scope/atomicity/idempotency/no owner fallback; end-to-end create→pause→resume→scheduler→reads và End allowed/blocked. Có một release regression set liên quan, isolated typecheck/lint/contracts/build phù hợp; không dùng shared/dev DB fallback.
- **Dependencies/blockers:** service/API đã đủ để test; target phải cô lập. Execution/results full E2E ngoài task, nên completed fixtures phải ghi rõ synthetic, không gọi đó là workflow execution đã PASS.

### 5. API Documentation và Postman

- **Mục tiêu/chức năng:** FE có một contract thống nhất: request/response/examples/permissions/dates/version/errors/pagination và API-driven test scenarios.
- **Reuse:** OpenAPI format, shared Postman authentication/environment conventions hiện hữu, BA examples và correct source DTOs.
- **Files dự kiến:** `docs/api/MAINTENANCE-API.md`, `docs/api/MAINTENANCE-FRONTEND-INTEGRATION.md`, cập nhật `docs/api/openapi.yaml`, thêm `postman/Maintenance-API.postman_collection.json` và collection sync tests. Dùng environment template chung khi cần biến mới; không sửa local environment/đưa password vào repo.
- **Acceptance:** đủ11 operations, default/window/NO_PLAN/projected/materialized semantics; examples chạy được; token tự lấy theo local variables theo convention đã có; negative cases rõ; không lộ checkpoint/binding internals/credentials; FE không cần đọc28-section architecture report mới tích hợp được.
- **Dependencies/blockers:** final DTO/error/status decisions của bước3. Không tự ghi FE_APPROVED hoặc thêm pending API nếu chưa chốt.

### 6. Backend Handover và Pull Request

- **Mục tiêu/chức năng:** bàn giao task plan/cycle, known limits, scheduler/run instructions, migration/deployment prerequisites và reviewer manifest.
- **Reuse:** source/tests hiện có và historical reports theo link; một final handover summary, không viết lại toàn bộ design history.
- **Files dự kiến:** `docs/reports/MAINTENANCE-MVP-FINAL-REVIEW.md`, `docs/api/MAINTENANCE-DEPLOYMENT.md`; commit/PR text chuẩn bị theo dependency schema/tooling→core/lifecycle→scheduler→API/tests/docs.
- **Acceptance:** AC task được đối chiếu kết quả thực; ghi rõ A/B nào được duyệt, workload nào được kiểm chứng, mọi coverage gap/FAIL/deployment blocker; secret/artifact scan trên exact commit files; FE nhận contract/test data procedure; không claim toàn FR-06 hoàn thành.
- **Dependencies/blockers:** integration results và explicit Git approval. Source/PR readiness tách khỏi shared/production deployment readiness. Không commit/push/PR/migrate/provision cho đến khi được phép.

## 11. Kế hoạch kiểm thử gọn nhưng giữ tiêu chuẩn

| Nhóm bắt buộc | Cases trọng tâm | Khi chạy |
| --- | --- | --- |
| Business/calendar/revision | Bốn units; month-end/leap; first k1; future-only edit giữ frozen/NA IDs; same-day/long pause | Focused khi đổi mapping/lifecycle; reuse existing generated sets khi shared arithmetic đổi |
| Lifecycle/debt | Due=P retained; virtual missing debt; OPEN no-work/CANCELLED-only; early Resume không revive;150 retained +365 skip; End từPAUSED | Khi nối lifecycle/generation và final integration |
| Authorization/validation | NVKT actual grant; disallowed roles/ADMIN; missing/expired/revoked/inactive; six scopes/mismatch; strict IDs/body/query/window; independent asset projection/progress permission | Unit +native/HTTP integration theo boundary mới |
| Atomicity/concurrency | Fault sau effects/audit/trước final commit; same-version race; lifecycle vs generation; scope move lúc chờ lock; repeated requests không làm transition lần hai | Native targeted suite và final integration |
| Scheduler/idempotency | Rerun, crash trước/sau commit, catch-up, cancelled history, cursor không vượt gap, run exhaustion/fairness | Khi scheduler/shared persistence đổi |
| API/FE contracts | Đủ11 operations, status/envelope/pages, projection/count consistency, errors/permission denied | HTTP/contract/Postman sync trước handover |
| Security/database compatibility | Non-owner/NOBYPASSRLS thật, exact stage12, ACL/RLS/migration history không drift, no owner/shared fallback | Setup suite +final release checks; thêm native regression nếu SQL/security dependency đổi |
| Nếu chọn durable B | Pair+audit+checkpoint atomic; CAS/race; restart/ambiguous response; auth loss/cancel giữ prior commits; final fresh-date Q7 | Bắt buộc khi enable B; không thể thay bằng chỉ parse JSON tests |

Giảm các vòng trùng lặp bằng cách: doc-only chạy links/diff/preservation; controller-only chạy auth/validation/envelope +HTTP tests; lifecycle/generation chạy affected business/native/rollback suites; mapping change chạy fixed+generated+relevant integration. Trước PR chạy một release regression set liên quan và source checks phù hợp với final source.

Không yêu cầu lặp toàn356 leafs hoặc hai bộ1000 contexts sau mọi edit. Không bắt benchmark20.001 facts hoặc hàng triệu virtual slots mỗi bước khi không đổi thuật toán và chưa có SLA tương ứng. Dùng một representative workload benchmark để chốt atomic request/run envelope; nếu workload thực vượt mốc đã đo, mở lại capacity decision thay vì im lặng nới cap. Native security, debt detection, CANCELLED history, rollback và relevant regressions vẫn bắt buộc.

Historical tests/evidence giữ nguyên; chỉ đề xuất thay **tần suất và selection của những execution tương lai** sau khi scope review được duyệt. Không gọi NOT RUN/SKIP hoặc historical FAIL là PASS.

## 12. Blockers thực tế và điều kiện bàn giao

**Trong task:** chưa có lifecycle/scheduler/REST/query services cần thiết; legacy100-slot/5000-fact callers chưa dùng bounded facts; audit/progress authorization cần narrow integration; synchronous workload và D-B phasing cần được duyệt; contract/FE acknowledgement chưa hoàn tất. Đây là công việc cụ thể của sáu bước, không cần thêm một architecture review series để bắt đầu sau approval.

**Ngoài phạm vi task nhưng giữ nguyên:** SEC-03/DEP-01/DB-03 **BLOCKED**; Permission Admin isolated historical **5 PASS/9 FAIL**; Dedicated Client **DEFERRED TO DEP-01**; historical archive diagnostics/FE gaps không được đổi nhãn. Không remediating chúng dưới tên “MVP cleanup”.

**Phân biệt readiness:** review này chỉ sẵn sàng để duyệt phạm vi. Chưa nghiệm thu MVP Backend; PR sau này không đồng nghĩa deployment ready; không apply #11/#12/runtime profile lên Supabase trong review. Không tự đóng E-A01/E-W01/STEP05-GATE-01 vì đổi lộ trình, không tự mở STEP05.5 hoặc triển khai tiếp05.4.

## 13. Quyết định đề nghị người dùng review

1. Duyệt phạm vi task/AC vừa cung cấp làm cơ sở MVP, tách rõ khỏi toàn FR-06.
2. Chọn **A — synchronous MVP, hoãn delivery durable D-B workflow** với workload được kiểm chứng, hoặc **B — giữ minimal durable fallback** nếu không duyệt tái phân kỳ/atomic không đáp ứng workload. Không mặc định phương án nào đã được duyệt.
3. Giữ #12/three-file extension/05.4 code nguyên trạng; ưu tiên reuse, không rollback history hoặc viết thêm schema/abstraction.
4. Duyệt sáu bước implementation và test selection theo tác động; chốt API/FE decisions trong công việc API, không mở thêm nhiều substeps.

Đây là các quyết định để review báo cáo, không phải yêu cầu tạo thêm approval records ngay. **Dừng chờ phê duyệt phạm vi mới.**

## 14. Kiểm tra của chính lượt review

Chỉ đọc local source/docs/Git và tạo `docs/reports/MAINTENANCE-MVP-SCOPE-REVIEW.md`. Không chạy application/native/generated/performance suites mới, không mở database/cluster, không database writes hoặc dependency/network provisioning. Historical356 leaf/4 parent PASS vẫn là kết quả lượt05.4 trước.

Đối chiếu cuối:1129 baseline paths giữ nguyên aggregate SHA-256; thêm đúng một report, inventory1130; branch/HEAD/index và local configuration hashes không đổi. Kiểm tra Markdown links, whitespace và candidate secret patterns của báo cáo; không coi đó là full-repository secret audit hoặc nghiệm thu chức năng. Không sửa Decision Log, production source, schema, migrations, profiles, tests/evidence lịch sử; không stage/commit/push.
