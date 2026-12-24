# FR-06 Maintenance — MVP 01: Lifecycle Service

**MAINTENANCE_MVP_01_LIFECYCLE_READY_FOR_REVIEW**

Chỉ bàn giao bước Lifecycle theo phương án A được người dùng duyệt; chưa triển khai Scheduler hoặc REST API. Kết quả kiểm thử local không thay thế deployment approval.

## 1. Chức năng đã hoàn thành

Đã có production service `pausePlan`, `resumePlan`, `endPlan`. Pause/End preflight future effects rồi ghi atomic; Resume đóng pause và chuyển ACTIVE thật trong cùng transaction, sinh đủ work trước khi commit. Không tạo Resume operation/checkpoint/pending workflow.

Baseline xác minh: branch `feat/maintenance-plan-cycle`, HEAD `ed0400fb92e92ca460a70434d23a97a78e181c08`, index rỗng, 1130 paths trước thay đổi, exact migration chain #1–#12. Không fetch/switch hoặc thay đổi Git history. [Preservation manifest](evidence/MAINTENANCE-MVP-01/preservation.json) ghi hashes trước/sau và kết quả kiểm tra các file ngoài phạm vi.

Kết thúc1141 paths: đúng3 existing files trong allowlist thay đổi và11 file mới, không file bị xóa hoặc thay đổi ngoài allowlist. Historical Decision Log prefix và các thay đổi cũ được bảo toàn bằng hash; branch/HEAD/index, `.env`/`.env.example`, schema/migrations/profiles/contracts và historical evidence không đổi.

Theo authorization trong chỉ thị hiện tại, [Decision Log](MAINTENANCE-DECISION-LOG.md) chỉ append việc **hoãn delivery D-B01–D-B04 khỏi MVP**, giữ quyết định lịch sử và Q1–Q7. Không tạo BA/FE/shared deployment approval mới.

## 2. Files tạo/chỉnh sửa

Exact allowlist: [exact-manifest.json](evidence/MAINTENANCE-MVP-01/exact-manifest.json), **14 files: 3 existing được chỉnh sửa, 11 file mới**. “Existing” tính theo baseline local, bao gồm source Maintenance chưa commit từ các bước trước.

| Nhóm | Files | Thay đổi |
| --- | --- | --- |
| Lifecycle mới | [types](../../src/modules/maintenance/maintenance-lifecycle.types.ts), [repository](../../src/modules/maintenance/maintenance-lifecycle.repository.ts), [service](../../src/modules/maintenance/maintenance-lifecycle.service.ts) | Strict command validation, bounded effects, actual persistence, transaction/AuthZ integration |
| Generation hiện có | [maintenance-generation.service.ts](../../src/modules/maintenance/maintenance-generation.service.ts) | Extract private persistence dùng chung; thêm internal synchronous entry với virtual range skipping; giữ entry `run(maxSlots≤100)` và cap5000 hiện hữu |
| Audit hiện có | [maintenance-audit.repository.ts](../../src/modules/maintenance/maintenance-audit.repository.ts) | Thêm lifecycle actions/entity PAUSE đã tồn tại trong SQL CHECK |
| Tests mới | [unit](../../tests/maintenance/lifecycle-mvp.unit.test.mjs), [PostgreSQL](../../tests/maintenance/lifecycle-mvp.postgres.test.mjs), [runner](../../tests/maintenance/lifecycle-mvp-runner.mjs) | Native stage12, fault injection/concurrency và isolated regression/check orchestration |
| Docs | Báo cáo này; [Decision Log](MAINTENANCE-DECISION-LOG.md) | Kết quả và append phạm vi đã duyệt |
| Evidence mới | [exact manifest](evidence/MAINTENANCE-MVP-01/exact-manifest.json), [preservation](evidence/MAINTENANCE-MVP-01/preservation.json), [TAP](evidence/MAINTENANCE-MVP-01/tests.tap), [verification](evidence/MAINTENANCE-MVP-01/verification.json) | Commands/exits, kết quả mới và lần chạy trước trong lượt này, profile/versions, metrics, cleanup |

Không sửa plan repository, calendar/revision/range/proof modules, schema, migration #1–#12, manifests, profiles, Permission Contract1.4.0, Frontend, dependencies hoặc `.env`. Historical evidence/tests giữ nguyên.

## 3. Business rules đã xử lý

| Lệnh | Hành vi |
| --- | --- |
| Pause ACTIVE→PAUSED | Chặn PERIODIC IN_PROGRESS ở mọi ngày; giữ due≤P, assignments và completed history; chỉ cancel future unstarted work và exclude future OPEN periods; mở pause, version+1 và human audits |
| Resume PAUSED→ACTIVE | Đúng một open pause, không live preparation; không revive NA/CANCELLED hoặc replacement khi có bất kỳ work history; giữ Q3, skip `(P,R]` bằng Range Engine và dừng tại stored exceptions; sinh đầy đủ retained/immediate eligible đến D+7, đóng pause, cursor/version/audits cùng commit |
| End ACTIVE/PAUSED→ENDED | Dùng Global End Assessment STEP05.4; chặn IN_PROGRESS, virtual/missing due debt, OPEN CANCELLED-only debt, live preparation, UNKNOWN/incomplete context; chỉ cancel/exclude future unstarted; version+1/audit; End PAUSED giữ open pause nguyên trạng, không giả resumed fields |

Q1/Q6 calendar/revision/identity semantics giữ nguyên. Q7 dùng cùng `generationEligibility` và private `persistEligible` cho entry cũ/mới. Synchronous scan kiểm tra cả obligations trước original cursor; không coi cursor là chứng nhận hoàn thành nghĩa vụ. Proof arithmetic chỉ áp dụng virtual gaps của complete persisted context dưới locks; không dùng raw ranked-gap calculation làm authority.

Repeated/invalid transitions không phát sinh work/audit lần hai. Business state được kiểm tra trước version/revision stale. Technical errors không bị chuyển thành skip hoặc success; failures rollback cả candidate ACTIVE, pause, period/work, cursor, version và audit.

## 4. Transaction và authorization

Một caller transaction READ COMMITTED, maxWait15s/timeout30s; assert dedicated runtime; scoped locate → asset lock → plan lock → reauthorize/current scoped asset → state/version/revision/live-operation checks. Dùng DB clock và UTC+7, kiểm tra lại quyền/phạm vi/thời gian trước final mutation và trước trả kết quả trong transaction; đổi business date phải rollback.

Chỉ yêu cầu actual `maintenance.plan.manage` qua grant chain, Role Ceiling và Data Scope. Không imply `maintenance.read`/`asset.read`, không ADMIN bypass, không tự cấp ALL. Native tests sử dụng NVKT có quyền manage độc lập, đủ sáu scopes; không dùng owner credential làm business actor/runtime. Owner chỉ migrate/profile/seed synthetic fixtures trên database cô lập.

End certificate được assert trên **cùng MetadataSession và transaction** trước các mutation của lệnh; không serialize, clone hoặc tái sử dụng sau khi đổi facts. RLS/ACL/profile guards hiện hữu được giữ nguyên. Không có global client, nested transaction hoặc owner fallback trong service.

## 5. Kết quả kiểm thử thực tế

Các kết quả dưới được chạy trong **lượt implementation này**, tách khỏi historical356 PASS của STEP05.4. Không cộng trùng executions lặp lại hoặc tính parent group thành leaf test.

| Bộ kiểm thử | Leaf PASS | Parent PASS | FAIL / SKIP |
| --- | ---: | ---: | --- |
| Lifecycle strict inputs/limits/no-DB-on-invalid | 3 | 0 | 0 / 0 |
| Existing plan core unit, unchanged | 8 | 0 | 0 / 0 |
| Existing Range Engine fixed, unchanged | 20 | 0 | 0 / 0 |
| Lifecycle native stage12 | 34 | 1 | 0 / 0 |
| Existing plan core native, unchanged exact stage11 snapshot | 30 | 1 | 0 / 0 |
| **Tổng unique coverage** | **95** | **2** | **0 / 0** |

Native matrix gồm 150 retained, 365 skipped, kết hợp, same-day, CANCELLED-only/multiple history, NA exceptions; all six scopes/missing/expired/revoked/inactive/unmapped/ADMIN; stale/version exhaustion; deleted/retired; faults sau work/period/audit/final writes, incomplete Resume và future-effects overflow. End UNKNOWN được tạo bằng persisted mapping mâu thuẫn và được xác nhận bằng actual assessment. Có DB-date rollover rollback.

**9 cuộc đua có native lock wait thực tế:** pause/pause, resume/resume, end/end, pause/end, resume/end, end/resume, pause/generation, generation/pause và asset scope move/pause. Kiểm tra one commit hoặc hai ordered commits phù hợp semantics, không duplicate work/lifecycle audit; scope move trả404 sau khi chờ lock.

JS syntax checks, typecheck toàn bộ `src` dùng private generated stage12 Prisma client và ESLint năm source files: **PASS, exit0**. Exact PostgreSQL17.12, Prisma6.19.3, Node22.23.4; profile stage12 PASS, runtime `ips_app_runtime_v1` non-owner/NOSUPERUSER/NOBYPASSRLS/NOINHERIT, không owner membership. Fresh #1–#12 và upgrade #9→#10→#11→#12 nằm trong fixture preflight; không thay lịch sử để chấp nhận stage tùy ý.

Lệnh tái lập: `node tests/maintenance/lifecycle-mvp-runner.mjs`. Lượt cuối dùng `--affected-only`: rerun affected unit/native/source checks, không lặp native core cũ đã PASS sau extraction; lần chạy và TAP đó được giữ trong `previousAttempts` của verification JSON. Mọi fixed-path evidence của fixture cũ chỉ ghi vào source snapshot riêng. Không chạy lại toàn legacy system, QR/Notification HTTP suites hoặc extreme generated/performance sets vì không đổi consumers, schema/security contract hay arithmetic; không tuyên bố chúng PASS trên lượt này.

Cleanup xác nhận: test databases đã drop, clients còn0, owned clusters dừng và xóa; parent đã xóa source snapshots cùng private generated clients sau khi native DLL được nhả. Field `temporaryArtifactsRemoved:false` ở child cleanup chỉ phản ánh DLL chờ parent; `generatedClientsRemovedWithSnapshot:true` xác nhận cleanup cuối. Không dừng process của người dùng. `git diff --check`, whitespace/UTF-8, Markdown links và secret-pattern scan trên exact14 files PASS; đây không phải full-repository secret audit.

## 6. Representative workload và synchronous envelope

Số đo lượt cuối trên local isolated PostgreSQL; thời gian từ gọi service đến nhận commit response, không gồm seed/setup. Checklist synthetic có một item; không phải SLA production hoặc benchmark cực đại. SQL counts gồm TX/authorization/audits, bytes audit đo persisted `to_jsonb(row)::text`, không phải wire/RAM size.

| Case | Kết quả ghi thực tế | Physical steps / virtual skipped | SQL | Thời gian | Audit rows / bytes |
| --- | --- | --- | ---: | ---: | ---: |
| 150 retained, gồm nghĩa vụ trước cursor | 150 existing OPEN +7 new periods; 157 new work | 158 /0 | 379 | 1384ms | 167 /65748 |
| 365 ngày pause | 7 new periods +7 work; không materialize skipped rows | 9 /365 | 79 | 207ms | 17 /6616 |
| 150 retained +365 ngày pause | 7 new periods +157 work; cursor522, complete | 159 /365 | 379 | 1200ms | 167 /66169 |
| End120 future pairs +completed history | Cancel120 work, exclude120 periods; giữ completed history | Assessment streaming +240 effect mutations | 853 | 1787ms | 241 /74600 |

**Đề xuất operating envelope đã chứng minh:** các cấu hình trên, tối đa150 retained missing work và365 ngày skipped trong case kết hợp, hoặc120 future period/work pairs cho final cancellation; chỉ với history/checklist shape được đo. Chưa khẳng định mọi phân bố revisions/history/payload cùng số lượng đều đạt thời gian này.

Technical safeguards hiện tại: synchronous classification512 bước, max200 new work pairs, max1000 future row effects, audit-byte budget8MiB, application precommit deadline25s, statement timeout10s và outer transaction30s. Max200/1000 là guard có headroom, **không phải capacity đã benchmark ở ngưỡng đó**. Range complete-context cap5000 và legacy100-slot entry không tăng; End vẫn dùng bounded streaming proof riêng. Không có vòng lặp gọi `run(100)` đến khi xong.

Vượt guard/incomplete/unknown phải rollback; không trả success hoặc để ACTIVE một phần. Đây không phải BA lifetime cap hoặc lời hứa retry sẽ tiến triển. Với workload ngoài envelope, cần đo/điều chỉnh supported implementation trước release; nếu atomic không đáp ứng, proposal tối thiểu là reuse #12 cho retained batches + audit/checkpoint atomic/CAS/revalidation và final Q7 atomic, **chỉ để review**, không tự kích hoạt B. Không cần B để vượt các regression150/365 đã đo.

## 7. Known limitations và blockers

- Resume vẫn dùng existing full-context loader≤5000 facts; chưa chuyển toàn bộ writer/read callers sang streaming. Ngoài budget này fail closed, chưa có workflow durable tiến triển. Không coi đây là từ chối nghiệp vụ vĩnh viễn đã được BA duyệt. Legacy loader overflow giữ error mapping hiện hữu; public API overflow contract còn ở bước REST.
- Chưa có operating scale/SLA production được phê duyệt; giữ **E-A01/E-W01/STEP05-GATE-01 OPEN** để review evidence. D-A03/E-I01 PENDING API/FE; D-B01–D-B04 deferred delivery, không hủy quyết định.
- Scheduler, REST/query/progress endpoints, FE, execution/results, inspection/CONDITION, FR07, Maintenance Notifications chưa thuộc bước này. COMPLETED/IN_PROGRESS fixtures là synthetic owner seed trên database cô lập; không gọi đó là workflow execution đã hoàn thành.
- **SEC-03/DEP-01/DB-03 BLOCKED**. Permission Admin isolated historical **5 PASS/9 FAIL**; Dedicated Client **DEFERRED TO DEP-01**. Không remediation hoặc đổi nhãn findings ngoài phạm vi.

## 8. Readiness cho Scheduler và điểm dừng

Lifecycle/generation integration và known150/365 cases đã đủ evidence để review bước1: **MAINTENANCE_MVP_01_LIFECYCLE_READY_FOR_REVIEW**. Chưa nghiệm thu toàn MVP/FR06, FE integration hoặc deployment readiness.

Scheduler có thể tái sử dụng shared eligibility/persistence, locking và cursor semantics ở bước được duyệt tiếp theo; chưa tạo CLI/service/schema/endpoint Scheduler trong lượt này. Không ghi Supabase, migrate/provision database chung, stage/commit/push/deploy. Dừng tại STEP01 chờ người dùng review.
