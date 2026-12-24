# FR-06 Maintenance — MVP 02: Maintenance Scheduler

**MAINTENANCE_MVP_02_SCHEDULER_READY_FOR_REVIEW**

Phạm vi: Scheduler Backend và CLI trên PostgreSQL stage12 cô lập. Người dùng đã chấp nhận MVP01 trong phạm vi local và cho phép MVP02 qua chỉ thị hiện tại. Chưa triển khai MVP03/REST hoặc cấp deployment approval.

## 1. Scheduler đã triển khai

Đã có `MaintenanceSchedulerService` và CLI thật. Scheduler discovery theo plan ID, xử lý một generation batch/plan/sweep, commit từng batch và tiếp tục qua các CLI runs. Không có transaction bao toàn run, bảng Scheduler, cron trong Next.js, HTTP trigger, broker hoặc Durable Resume.

Baseline đúng branch `feat/maintenance-plan-cycle`, HEAD `ed0400fb92e92ca460a70434d23a97a78e181c08`, index rỗng,1141 paths, exact migrations #1–#12, Permission Contract1.4.0. [Preservation](evidence/MAINTENANCE-MVP-02/preservation.json) ghi hashes baseline và kiểm tra cuối. Không fetch/switch/reset/stash hoặc thay đổi Git history.

Kết thúc1152 paths: đúng1 existing file trong allowlist thay đổi và11 files mới, không xóa file hoặc thay đổi ngoài scope. Toàn bộ MVP01/historical evidence, schema/migrations/manifests/profiles/contracts, cấu hình local và các tracked changes cũ được bảo toàn bằng hash. Branch/HEAD/index không đổi. Diff/whitespace/UTF-8, documentation links và secret-pattern scan trên exact12 files PASS; không gọi đó là full-repository secret audit.

## 2. Files tạo/chỉnh sửa

Exact manifest: [exact-manifest.json](evidence/MAINTENANCE-MVP-02/exact-manifest.json), **12 files: 1 existing chỉnh sửa +11 files mới**. Existing tính theo local baseline, gồm source Maintenance chưa commit.

| File/nhóm | Nội dung |
| --- | --- |
| [maintenance-scheduler.service.ts](../../src/modules/maintenance/maintenance-scheduler.service.ts) — mới | Per-batch transactions, cyclic discovery/continuation, bounded retries, safe run summary |
| [maintenance-scheduler.types.ts](../../src/modules/maintenance/maintenance-scheduler.types.ts) — mới | Strict operational config, canonical BIGINT state, summary types |
| [run-maintenance-scheduler.mjs](../../scripts/run-maintenance-scheduler.mjs) — mới | Local-only preflight, actual runtime client, atomic checkpoint/lock, exit codes |
| [maintenance-plan.repository.ts](../../src/modules/maintenance/maintenance-plan.repository.ts) — chỉnh sửa | Bốn helpers: high-water ID, keyset candidates, locked target reload, live Resume lookup |
| [unit](../../tests/maintenance/scheduler-mvp.unit.test.mjs), [native](../../tests/maintenance/scheduler-mvp.postgres.test.mjs), [runner](../../tests/maintenance/scheduler-mvp-runner.mjs) — mới | Focused tests và owned snapshot orchestration |
| Báo cáo này — mới | Hướng dẫn vận hành và kết quả thực tế |
| [manifest](evidence/MAINTENANCE-MVP-02/exact-manifest.json), [preservation](evidence/MAINTENANCE-MVP-02/preservation.json), [TAP](evidence/MAINTENANCE-MVP-02/tests.tap), [verification](evidence/MAINTENANCE-MVP-02/verification.json) — mới | Commands/exits, runtime/profile, metrics, test outputs, cleanup và preservation |

Không sửa generation kernel, Lifecycle, calendar/revision/range, audit/AuthZ, schema/migrations, manifests/profiles, Permission Contract, package.json/lockfile, Frontend hoặc `.env`. Không tạo npm wrapper vì CLI có thể chạy trực tiếp bằng Node. Không sửa historical tests/reports/evidence hoặc Decision Log.

## 3. Business rules và generation reuse

Discovery duyệt các plan trong watermark hữu hạn; eligibility được kiểm tra lại sau locks. Chỉ ACTIVE với asset còn tồn tại, chưa soft-delete/RETIRED và không live Resume preparation mới được generation. PAUSED/ENDED hoặc ineligible được skip, không tạo work.

Dùng nguyên `MaintenanceGenerationService.run` với `catchUp:true`, `initiator:null`, max100 logical slots/batch và horizon D..D+7 inclusive theo DB clock UTC+7; overdue eligible không bị loại vì due<D. Existing `generationEligibility`, private persistence, checklist snapshots, calendar/revision mapping, NA/history guards và cursor giữ nguyên. Không tăng100/5000, không thêm generation engine.

Existing period chưa có work có thể được bổ sung khi cursor đi đến vị trí đó. Bất kỳ work history nào, kể cả CANCELLED-only, đều ngăn replacement; NOT_APPLICABLE không sinh work. Scheduler không complete/assign/execute work. Cursor ghi nhận **classification/generation**, không chứng nhận nghĩa vụ đã hoàn thành: một sweep có thể COMPLETE về generation trong khi End vẫn bị chặn bởi OPEN/CANCELLED-only debt.

## 4. Transaction, concurrency và security

Mỗi batch dùng transaction READ COMMITTED, maxWait15s/timeout30s, statement timeout10s; assert actual dedicated runtime, asset→plan locks, reload target/state/asset, recheck live Resume rồi gọi generator. Period/work/cursor/audits cùng commit hoặc rollback. Đổi business date giữa batch phải rollback; batch tiếp theo lấy clock mới. Discovery dùng các transaction read-only ngắn riêng biệt.

Trusted server-only system entry không giả ADMIN/NVKT, không lấy actor hoặc scope từ CLI/client và không tự cấp quyền. Audit chỉ dùng MATERIALIZE_PERIOD/GENERATE_WORK/ADVANCE_CURSOR, actor=NULL. Generation không đổi business lockVersion/revisionNo. Human commands vẫn đi qua authorization/Data Scope hiện hữu; cả bảy native lock races và regression Lifecycle xác minh không làm mất các guards đó.

CLI dùng lại `resolveResumeLocalTarget`/`verifyResumeLocal`: exact twelve-migration checksums, catalog, ownership, constraints/indexes, RLS/policies/ACL/sequences và actual runtime identity trước business writes. Setup/admin connection chỉ phục vụ **read-only inspection**; business connection luôn `ips_app_runtime_v1`, non-owner/NOSUPERUSER/NOBYPASSRLS/NOINHERIT, không owner membership. Không owner fallback, migrate hoặc provision.

CLI chỉ chấp nhận existing owned local target:127.0.0.1:54329, `ips_maintenance_resume_*`, đúng data-directory marker/system identifier và identities của tooling đã duyệt. DATABASE_URL/DIRECT_URL không phải fallback. Native test đặt DATABASE_URL không truy cập được vẫn chạy đúng explicit target; shared-host override bị từ chối. Profile drift được kiểm thử bằng GRANT tạm trên **disposable database**, preflight chặn ghi, sau đó REVOKE và xác minh profile khớp lại; không sửa profile files hoặc Supabase.

## 5. CLI commands và run configuration

Yêu cầu Node22 và dependencies/tooling hiện hữu, gồm TypeScript compiler để CLI load các Backend TS modules trong memory. Không cài dependency hoặc phát sinh compiled output; loader chỉ áp dụng `src/` và được restore sau import. Đây là CLI local/tooling, chưa phải production artifact được nghiệm thu.

Trên terminal đã được cấu hình an toàn cho **cluster local stage12 được duyệt**, cần ba biến hiện hữu:

- `MAINTENANCE_RESUME_REVIEW_DATABASE_URL`: setup identity cho read-only inspection.
- `MAINTENANCE_RESUME_REVIEW_RUNTIME_URL`: explicit dedicated runtime.
- `MAINTENANCE_RESUME_REVIEW_DATA_DIR`: owned data directory với marker hợp lệ.

Không dùng `.env` trỏ database chung; CLI không tự đọc `.env`. Không đưa password/token vào args, báo cáo hoặc log.

```powershell
node scripts/run-maintenance-scheduler.mjs --help
node scripts/verify-maintenance-resume-local.mjs
node scripts/run-maintenance-scheduler.mjs
$LASTEXITCODE
```

Ví dụ giảm budget để kiểm thử continuation trên target local đó:

```powershell
node scripts/run-maintenance-scheduler.mjs --page-size 2 --batch-slots 100 --run-slots 100 --max-plans 5
node scripts/run-maintenance-scheduler.mjs
```

| Option | Default / allowed |
| --- | --- |
| `--page-size` |50 /1..50 candidates |
| `--batch-slots` |100 /1..100 logical slots |
| `--run-slots` |2000 /1..2000 committed logical slots |
| `--max-plans` |200 /1..200 visited candidates, bao gồm skip/failure |
| `--run-ms` |120000 /1..120000ms, soft business-run budget |
| `--retries` |1 /0..1 retry bổ sung/plan, chỉ rollback-safe serialization/deadlock |
| `--state` |Mặc định `archive/maintenance-scheduler-state/<target-binding-hash>.json`; custom file phải cùng thư mục, đuôi `.json` |

Các giá trị là technical defaults/guards, không phải BA business limits. Soft deadline chặn bắt đầu batch mới; batch đã chạy vẫn chịu TX timeout, nên elapsed có thể vượt soft budget. Service summary timing bắt đầu sau preflight; workload wall-clock bên dưới đo cả preflight/commit response.

| Exit | Status | Xử lý external runner |
| ---: | --- | --- |
|0 |COMPLETE |Sweep sạch trong phạm vi discovery quan sát; chạy tiếp theo lịch |
|2 |HAS_BACKLOG |Còn discovery/generation; chạy lượt tiếp theo với cùng checkpoint |
|3 |PARTIAL_FAILURE |Có failure/pending retry; giữ checkpoint, điều tra safe codes; independent plans có thể đã commit |
|1 |STOPPED |Config/preflight/checkpoint/infrastructure fatal; sửa nguyên nhân trước khi thử lại |

Summary có start/end, DB businessDate/businessDatesSeen, scanned/processed/skipped/failed, periods/works created, cursor advances/logical slots/retries, backlog/discovery/pendingRetry, duration, planId+safe error codes và continuation. Không log raw SQL errors, credentials hoặc business payload. Preflight fatal trả STOPPED; không giả business summary khi chưa xác minh được target.

**Lịch đề xuất:** mỗi ngày00:05 Asia/Ho_Chi_Minh bằng external scheduler. Windows Task Scheduler: Program=`node.exe` có absolute path ổn định; Arguments trỏ CLI; Start in=repo root; account chạy có ba biến an toàn và quyền vào state directory. OS trigger dùng timezone tương ứng; DB logic tự dùng UTC+7. Exit2 cần thêm invocation để drain backlog, không chỉ chờ ngày hôm sau; exit3 cần quan sát/điều tra. Giữ cùng state path. Chưa tạo Task Scheduler task, cron hoặc cloud job trong bước này.

## 6. Backlog/continuation behavior

Checkpoint lưu target/schema/profile binding, `afterId`/`throughId`, businessDate, finished và các cờ sweep; không lưu credentials hoặc cả danh sách plans. `throughId` là high-water lúc bắt đầu sweep, discovery dùng keyset50 rows; plan mới sau watermark chờ sweep sau.

Mỗi plan nhận tối đa một batch/sweep. Hết budget thì lưu vị trí và tiếp tục từ plan kế tiếp ở invocation sau; generation progress nằm ở durable **database plan cursor**. Khi hết sweep, invocation tiếp theo bắt đầu từ0 với watermark mới. Plan backlog được thăm lại ở sweep sau, không monopolize run budget bằng vòng lặp xử lý đến hết một plan.

Failed plan được ghi nhận bằng `hadFailure`; `retrySweep` giữ pending retry cho đến khi có một **full sweep sạch**. Không cần queue IDs: sweep kế tiếp bắt buộc thăm lại mọi ID trong cohort hữu hạn, kể cả failed plan; failure không chặn plan ID cao hơn. PARTIAL_FAILURE có thể còn được báo ở invocation không có failure mới trong lúc đang xác minh lại sweep. Không COMPLETE khi discovery chưa hết, batch incomplete, metadata overflow hoặc failure chưa được xác minh lại. Cờ backlog bảo thủ có thể cần một sweep sạch tiếp theo để clear.

Checkpoint chỉ advance sau TX commit hoặc rollback đã được ghi nhận thành failure; không advance trước commit thành công. Write temp→fsync→atomic rename, canonical JSON/strict schema, binding gồm local server system identifier, target, stage12, exact source checksums và profile fingerprint. Corrupt/mismatch/duplicate-key JSON fail closed, không tự reset. Crash sau commit trước file update replay từ state cũ; generator đọc actual DB cursor/history nên không duplicate. Đổi ngày trong một sweep không reset cursor discovery gây starvation; đánh dấu backlog và cần sweep fresh-date tiếp theo.

Cùng file có exclusive `.lock` để hai CLI không ghi đè state; concurrent runs với state files riêng vẫn được DB locks bảo vệ. Process crash có thể để stale lock: operator phải xác minh PID trong lock đã dừng trước khi xóa **riêng file `.lock`**, giữ JSON checkpoint và chạy lại. Không tự steal lock hoặc xóa/reset checkpoint. State directory là local trusted runtime state ngoài Git; không thiết kế distributed checkpoint/HA hoặc power-loss recovery protocol.

## 7. Kết quả kiểm thử thực tế

| Bộ kiểm thử chạy trong lượt MVP02 | Leaf PASS | Parent PASS | FAIL / SKIP |
| --- | ---: | ---: | --- |
| Scheduler unit/CLI parsing/checkpoint/retry/preflight |5|0|0 /0|
| Existing plan core unit, unchanged |8|0|0 /0|
| Existing Lifecycle unit, unchanged |3|0|0 /0|
| Scheduler native stage12 |23|1|0 /0|
| Existing Lifecycle native stage12, unchanged |34|1|0 /0|
| Existing plan core native, unchanged exact stage11 snapshot |30|1|0 /0|
| **Unique coverage** |**103**|**3**|**0 /0**|

Native: eligibility/skip/live conflict, D..D+7/D+8, overdue batches, existing missing work, CANCELLED/NA, rerun, pages/budgets/fairness/cross-run failure retry, simulated crash before commit and after commit/before checkpoint, bounded technical retry, metadata overflow, soft duration, midnight rollback, owner/profile rejection và actual CLI exit0/1/2/3. FK/CHECK/ACL retry classification dùng injected SDK errors; profile drift và runtime identity kiểm tra trên PostgreSQL thật. Crash cases dùng controlled exceptions tại transaction/checkpoint boundary, không tuyên bố đã test OS power loss.

**7 races có actual native lock wait:** Scheduler/Scheduler, Scheduler/Pause, Scheduler/End, Scheduler/Update và chiều ngược Pause/End/Update trước Scheduler. Kiểm tra no duplicate, ordered commits, reloaded state/revision, NULL system actor và version chỉ đổi bởi human mutation. Không sửa historical assertions để đạt PASS.

Syntax bốn JS files, typecheck toàn bộ `src` với private generated stage12 client, ESLint ba TS source files/CLI: **PASS, exit0**. Runtime Node22.23.4, Prisma6.19.3, PostgreSQL17.12. Exact profile stage12 PASS:27 tables,304 columns,204 constraints,122 indexes,3 triggers,4 functions,27 sequences,74 policies. Fresh #1–#12 và upgrade qua #9/#10/#11/#12 trong fixture preflight; không migrate database chung.

Tái lập: `node tests/maintenance/scheduler-mvp-runner.mjs`. Lượt cuối `--affected-only` chỉ chạy Scheduler/unit/source checks sau hardening các file mới; unchanged Lifecycle/core native đã PASS sau repository additions, source dùng chung không thay đổi sau đó. `verification.json.previousAttempts` giữ commands, stdout/TAP và cleanup của lượt đầy đủ; không cộng trùng runs. Historical evidence chỉ được ghi bởi fixtures **trong owned source snapshots**, không đè root evidence.

Không chạy toàn hệ thống, QR/Notification HTTP hoặc extreme arithmetic benchmarks vì không đổi các consumers/engines/contracts đó; không tính chúng là PASS của MVP02. Cleanup actual: databases drop, clients0, owned clusters dừng/xóa, source snapshots và private generated clients đã xóa ở parent; không dừng user processes. Child `temporaryArtifactsRemoved:false` chỉ là DLL pending parent cleanup, không phải tài nguyên còn sót sau `generatedClientsRemovedWithSnapshot:true`.

## 8. Representative workload

Local isolated, synthetic checklist một item; wall-clock bao gồm preflight và service commit response, không gồm seed/setup. SQL counts là queries trên business runtime client, không bao gồm inspector connection. Không phải SLA production hoặc extreme benchmark.

| Case | Scanned / processed | Periods / works mới | Logical slots | Runtime SQL | Wall time | Status |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
|51 plans, page50, due D+7 |51 /51|51 /51|51|1500|1295ms|COMPLETE|
|Rerun cùng cohort |51 /51|0 /0|0|1194|802ms|COMPLETE|
|Overdue batch1 |1 /1|100 /100|100|440|570ms|HAS_BACKLOG|
|Overdue batch2, fresh full sweep |53 /53|57 /57|57|1471|1108ms|COMPLETE|

Fairness:5 plans, mỗi plan216 eligible positions, budget100 slots/run và page2; năm invocations đầu lần lượt cho mỗi plan100 work/cursor100. Hai sweep tiếp theo hoàn thành216 work/plan. Failed low-ID plan không ngăn healthy neighbor commit7 work; state carry qua các invocation, sau sửa lỗi sweep sạch mới COMPLETE. Không tăng cap để vượt backlog.

Đây là envelope đã đo theo fixture shape trên; default200 plans/2000 slots/120s là guard, chưa benchmark tại mọi ngưỡng hoặc payload/revision distribution.

## 9. Known limitations và gates

- Existing complete-context cap5000 facts/plan vẫn giữ; overflow là PARTIAL_FAILURE, không skip/COMPLETE. Chưa arbitrary-history streaming writer; cần giải pháp được review nếu workload vượt cap. Long virtual skipped ranges trong entry legacy vẫn tiêu thụ logical slots và tiếp tục qua batches; không tăng100 hoặc nhảy bỏ unresolved positions.
- Scheduler dựa cursor/history hợp lệ do writer protocol duy trì; không repair dữ liệu/cursor bị sửa thủ công hoặc tự replacement CANCELLED history. COMPLETE mô tả generation trong sweep quan sát, không phải toàn bộ công việc đã hoàn thành hoặc global snapshot barrier; concurrent mutations về sau được nhìn ở sweep tiếp theo.
- Local checkpoint cần persistent state directory và cùng state path; stale lock cần operator xử lý. Không multi-host HA/distributed locks, retention hoặc durable Resume. CLI hiện chỉ hỗ trợ approved isolated profile, chưa cho phép target Supabase/shared.
- TypeScript là tooling dependency hiện hữu để chạy CLI local; production artifact/credential/profile rollout phải review riêng. Không thay package/dependencies để xử lý SEC-03 trong task này.
- **E-A01/E-W01/STEP05-GATE-01 OPEN; D-A03/E-I01 PENDING; D-B01–D-B04 deferred delivery; SEC-03/DEP-01/DB-03 BLOCKED; shared deployment NOT AUTHORIZED.** Permission Admin historical5 PASS/9 FAIL và Dedicated Client DEFERRED TO DEP-01 giữ nguyên, không chạy lại hoặc đổi nhãn.

## 10. Readiness cho REST API và điểm dừng

Đề xuất **MAINTENANCE_MVP_02_SCHEDULER_READY_FOR_REVIEW** trong phạm vi local. Đã có service/CLI, generation trước hạn/catch-up, continuation/fairness, failure reporting, non-owner/concurrency và relevant regression evidence.

Lifecycle và Scheduler có thể làm nền cho MVP03 sau review; chưa triển khai REST/query/progress endpoints, Frontend, execution/results, inspection/CONDITION, FR07 hoặc Maintenance Notifications. Không tạo migration, thay security profile files, ghi Supabase, stage/commit/push/PR/deploy hoặc tạo external scheduled task. Dừng tại MVP02 chờ người dùng review.
