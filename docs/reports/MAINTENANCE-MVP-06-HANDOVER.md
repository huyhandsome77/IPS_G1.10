# FR-06 Maintenance — MVP06: Final Review, Backend Handover & PR Preparation

**MAINTENANCE_MVP_06_HANDOVER_READY_FOR_REVIEW** — bàn giao implementation local của task kế hoạch/chu kỳ bảo trì. **Chưa merge-ready hoặc production-ready:** required workspace build vẫn FAIL; shared deployment NOT AUTHORIZED. Người dùng đã chấp nhận MVP05 local và duyệt bước này; chưa có nghiệm thu cuối MVP06 hoặc FE acknowledgement.

## 1. Executive summary

Baseline đúng `feat/maintenance-plan-cycle`, HEAD `ed0400fb92e92ca460a70434d23a97a78e181c08`,1191 paths, index rỗng, exact migrations #1–#12 và Permission Contract1.4.0. Không fetch/pull/switch hoặc thay đổi Git state.

Đã sửa ví dụ successful rename trong OpenAPI, FE guide và Postman; thêm semantic regression vào test tài liệu hiện có. Focused runner thực chạy mới: **55 leaf PASS, 0 FAIL/SKIP/cancelled; Newman24 requests/87 assertions PASS**. Production source không đổi. Read-only source/Git review bao gồm tracked diff và từng untracked path, không mặc định mọi dirty file thuộc Maintenance.

Nguồn nghiệm thu phạm vi là chỉ thị task do người dùng cung cấp, [BA FR-06 §16](YeuCauChucNang_QuanLyBaoTri.md), [Decision Log](MAINTENANCE-DECISION-LOG.md) và [MVP Scope Review](MAINTENANCE-MVP-SCOPE-REVIEW.md). Chưa có original Jira key/export/acceptance criteria; không gọi các criteria tổng hợp là nguyên văn hoặc đã nghiệm thu Jira chính thức. Các báo cáo STEP/MVP cũ giữ nguyên trạng thái tại thời điểm viết; báo cáo này tổng hợp trạng thái bàn giao hiện tại.

## 2. Approved scope completion

| Deliverable | Implementation / verification | Căn cứ trực tiếp |
| --- | --- | --- |
| Database foundation | IMPLEMENTED / VERIFIED_LOCAL | Schema, additive #11/#12, pinned manifests và stage-aware safety; fresh/upgrade native fixture |
| Plan create/list/detail/update | IMPLEMENTED / VERIFIED_LOCAL | Plan Service/Repository, audit/revision; không DELETE plan API |
| DAY/WEEK/MONTH/YEAR, cuối tháng/năm nhuận | IMPLEMENTED / VERIFIED_LOCAL | Calendar/revision/schedule/range engine và fixed/generated tests hiện có |
| Name/calendar/checklist adjustment | IMPLEMENTED / VERIFIED_LOCAL | Rename version+1/revision giữ nguyên; calendar/checklist changed tạo revision; no-op không tăng version/revision |
| Pause/Resume/End | IMPLEMENTED / VERIFIED_LOCAL | Synchronous Lifecycle; giữ retained/virtual debt, NA/CANCELLED history; rollback khi incomplete/UNKNOWN |
| Periodic generation/Scheduler | IMPLEMENTED / VERIFIED_LOCAL | Trước hạn7 ngày inclusive, catch-up, idempotency, batch/run budgets, continuation và independent-plan progress |
| Plan/period/asset/progress reads | IMPLEMENTED / VERIFIED_LOCAL | Scope trước lookup/count/page/aggregate, projected/materialized dedup, histories/windows/NO_PLAN |
| RBAC/Data Scope/audit | IMPLEMENTED / VERIFIED_LOCAL | Actual grant chain, Role Ceiling, sáu scopes, non-owner runtime, transactional audit; no ADMIN bypass |
|11 REST operations | IMPLEMENTED / VERIFIED_LOCAL |9 route files → controller/validation → services/repositories; production Bearer resolver |
| OpenAPI/Postman/FE & Scheduler guide | IMPLEMENTED / VERIFIED_LOCAL / DOCUMENTED | Shared OpenAPI69 operations/17 groups; Maintenance11; shared collection24; current focused execution |
| Durable Resume orchestration, persisted progress UI/async End | DEFERRED | D-B01–D-B04 deferred delivery; #12 foundation/live guards vẫn được giữ |
| Execution/assignment/results, inspection/CONDITION, FR07, Maintenance Notifications, FE UI | OUT_OF_SCOPE | Một số table/status foundation có sẵn không đồng nghĩa workflow/API đã triển khai |
| Production build/shared deployment/runtime & Scheduler provisioning | BLOCKED / NOT AUTHORIZED | Các điều kiện tại mục8 và12 |

Không tuyên bố toàn bộ FR-06 đã hoàn thành; không đóng E-A01/E-W01/STEP05-GATE-01 hoặc thay BA Q1–Q7.

## 3. Minor documentation correction

Actual `MaintenancePlanService.updatePlan()` so changedName/changedSchedule sau asset→plan lock và reauthorization. Rename thật gọi `applyUpdate()` tăng lockVersion, giữ persistedRevision hiện hành; không tạo revision. No-op return trước update; calendar/checklist đổi thật đi qua `proposeRevision/insertRevision` rồi version+1.

| PATCH example field | Trước | Sau |
| --- | --- | --- |
| name | Kế hoạch bảo trì | **Kế hoạch đã điều chỉnh** |
| version | string `1` | string **`2`** |
| revisionNo | integer1 | integer1 |
| updatedAt | 2026-12-24T00:00:00.000Z | **2026-12-24T00:05:00.000Z** |

Request expectedVersion=`"1"`, expectedRevisionNo=1; createdAt giữ00:00. Nguồn ví dụ chuẩn là PATCH response trong [OpenAPI](../api/openapi.yaml); [FE guide](../api/MAINTENANCE-API-INTEGRATION.md) và `MAINT-04` saved response được đồng bộ đúng JSON đó. Không thêm generator/hệ thống examples mới vào source. Shared `sync-postman --check` PASS.

Semantic review đủ11 operations: create ACTIVE/version1/revision1; rename tăng version/không revision; calendar/checklist/no-op theo source và accepted MVP04 scenario B; Pause/Resume/End state/version đúng; End success thuộc fixture riêng đã đủ điều kiện; projected identity null, history pagination, progress counts/rate nhất quán. Các examples là independent fixtures đã ghi rõ; không suy chúng thành cùng một workflow hoặc coi End example là cho phép bỏ qua debt. Không phát hiện actual business bug cần xin sửa source.

## 4. Final source/file review

Đã thực hiện read-only `git status --short`, `git diff --stat`, `git diff --name-status`, `git diff --check`, `git diff`, `git ls-files --others --exclude-standard`; inventory/hunk summaries và source imports/entry points lưu ở `docs/reports/evidence/MAINTENANCE-MVP-06/source-file-review.json` (review artifact local).

MVP06 chỉ chỉnh **4 existing files**: ba artifacts examples và `tests/maintenance/documentation-mvp.test.mjs` (thêm semantic assertion, không đổi assertions nghiệp vụ cũ). Thêm báo cáo này và7 review/evidence JSON/TAP files; exact changed-file manifest ở `docs/reports/evidence/MAINTENANCE-MVP-06/exact-manifest.json`. Final inventory1199; toàn bộ1187 baseline files ngoài allowlist giữ nguyên hash, bao gồm historical reports/evidence, production source/schema/#1–#12/profiles/contracts/package/.env.

Phân loại toàn bộ proposed PR theo mục9: Maintenance production source, database/schema, permission/runtime profiles, tests, API/Postman, developer/FE docs, historical reports/evidence và unrelated/local artifacts. Các tracked QR/Notification test diffs thực sự là compatibility cho Contract1.4.0/exact historical snapshots; không nhận chúng là QR/Notification feature mới. Các Notification reports/evidence chưa commit không thuộc task này.

Không stage/commit/push/PR. Không xóa/move/squash historical files. Secret-pattern scan áp dụng exact proposed files và MVP06 changed files, không là full-repository security audit. `.env`, ignored Postman environment, certificates, node_modules, .next/build output, archive/PG data, checkpoints, backups và temporary snapshots không nằm trong proposed commit.

Hai finding có sẵn được ghi nhận, giữ source nguyên vẹn: ba descriptions Maintenance trong `permission-contract.json` có literal `?` thay dấu tiếng Việt (canonical keys/ceilings vẫn đúng); README gốc còn bảng auth cũ `x-user-id`/public đọc. Đề xuất xử lý metadata/documentation riêng; khi tích hợp dùng OpenAPI/FE guide hiện hành. Đây không phải kết quả business regression mới hoặc lý do âm thầm sửa source trong bước bàn giao.

## 5. Database/runtime handover

### Migration order và quan hệ

Giữ nguyên tên/checksum của toàn chain, thực hiện đúng thứ tự khi có môi trường và approval phù hợp:

```text
01 20261119050000_init_assets
02 20261119060000_add_asset_profile_fr01
03 20261120000000_refine_asset_profile_constraints
04 20261120010000_link_users_supabase_auth
05 20261202000000_add_asset_allocation_handover
06 20261204000000_add_rbac
07 20261208000000_add_asset_movement_sprint4
08 20261212000000_extend_movement_audit_and_location_scope
09 20261216000000_add_asset_qr_codes
10 20261219080000_add_notifications
11 20261222173120_add_maintenance_foundation
12 20261224080000_add_maintenance_resume_preparation
```

#11 thêm7 bảng: `maintenance_plans`, `maintenance_plan_revisions`, `maintenance_periods`, `maintenance_pauses`, `maintenance_works`, `maintenance_audit_logs`, `maintenance_inspections`; identity/DATE/checks/partial unique/FKs/indexes và RLS default-deny. Không tự insert business permissions/grants hoặc apply runtime policies qua DDL này; Contract1.4.0 và provisioning là phần riêng. Inspection chỉ foundation, workflow CONDITION chưa bàn giao.

#12 thêm `maintenance_resume_operations` (23 columns),5 RESTRICT FKs, pause composite unique, one-live-operation partial unique, CHECK/index và additive audit vocabulary. **#12 bắt buộc với source hiện tại:** Plan/Lifecycle/Scheduler repositories đọc live operation guard; không thể bỏ bảng chỉ vì orchestration được hoãn. Không sửa/drop migration/schema hoặc reconcile operation thủ công.

Quan hệ: asset→plan→revisions/pauses/periods; period gắn đúng plan+asset+revision và có work history; PERIODIC work gắn period, CONDITION foundation gắn inspection; audit giữ asset/plan/entity/actor; resume operation gắn plan/pause/revision/initiator/canceller. Composite FKs ngăn cross-plan/cross-asset mismatch; CANCELLED work history không thay thế nghĩa vụ period hoặc hoàn thành kỳ.

### Permission và runtime

Contract1.4.0 có ba permission độc lập: `maintenance.read`, `maintenance.plan.manage`, `maintenance.progress.read`. Ceiling: NVKT cả ba/sáu scopes; NVQLTS và NQL read+progress/sáu scopes; NPT read/SELF; ADMIN không có Maintenance business quyền mặc định. Ceiling không là grant: cần active membership/role-permission/grant chain/scope thực tế, không auto ALL hoặc provisioning từ collection.

Runtime `ips_app_runtime_v1`, owner riêng `ips_migration_owner_v1`; runtime non-owner, NOSUPERUSER/NOBYPASSRLS/NOINHERIT, không owner membership/DDL/GRANT OPTION. Profiles `ips-maintenance-runtime/1.0.0` và `ips-maintenance-resume-runtime/1.0.0` đều `sharedDeploymentApproved:false`. Bảng/sequence/function privileges, column UPDATE ceilings, RLS/policies/default ACL phải khớp pinned manifest; không thay profile hoặc dùng owner/BYPASSRLS để API chạy nhanh. Server-only RLS không thay Backend user-level Data Scope.

### Kiểm tra và ranh giới triển khai

- **Local test migration:** approved runners tạo disposable PostgreSQL exact stage12 và kiểm tra fresh#1–#12/upgrade#9→#12. `node tests/maintenance/maintenance-mvp.integration-runner.mjs` là release regression đã được chạy ở MVP04; không rerun trong MVP06. Current focused command: `node tests/maintenance/documentation-mvp-runner.mjs`; trong lượt này chạy ở outer owned copy để original evidence không bị ghi lại.
- **Local read-only stage12 preflight:** `node scripts/verify-maintenance-resume-local.mjs`, cần explicit `MAINTENANCE_RESUME_REVIEW_DATABASE_URL`, `MAINTENANCE_RESUME_REVIEW_RUNTIME_URL`, `MAINTENANCE_RESUME_REVIEW_DATA_DIR`. Chỉ127.0.0.1:54329, exact test database/owned marker/systemIdentifier, không password/URL fallback. Admin inspection connection không là business runtime. Không sao chép connection strings vào tài liệu/Postman.
- **Historical stage11:** verifier/tooling phải dùng supported exact source snapshot; MVP04 runner đã restore/check schema bytes trong copy. Không tùy ý chạy stage11 helper trên root#12 hoặc nới exact-chain guard.
- **Shared database deployment:** chưa có approval #11/#12 hoặc shared runtime rollout. `npm run db:migrate` hiện là legacy guarded runner, không phải phương án deploy Maintenance12; không trình bày nó như lệnh apply#11/#12. Cần runbook/target/history/checksum/catalog/ownership/constraints/indexes/RLS/policies/ACL/default privileges/sequence và permissions được review riêng; drift/unknown migration phải dừng.
- **Backup/recovery:** cần logical backup/recovery/catalog/sequence ACL fingerprints và kiểm thử restore cô lập, cùng phương án managed recovery/approval theo DB-03 trước shared deployment. Không suy ngoại lệ QR trước đây thành miễn backup cho Maintenance. Giữ SEC-03/DEP-01/DB-03 BLOCKED; không reset, migrate/db push, provision role/grants hoặc ghi Supabase trong bước này.
- **Runtime provisioning và Scheduler provisioning** là hai việc triển khai riêng, chưa được phép; source/profile SQL render local không là shared approval. Không có scheduled job được tạo.

## 6. Frontend/Scheduler handover

**Bản tóm tắt sẵn để người dùng chuyển cho Đạt/Trí; chưa gửi ra ngoài:** Backend đã IMPLEMENTED/VERIFIED_LOCAL và DOCUMENTED cho11 operations trong [guide hiện hữu](../api/MAINTENANCE-API-INTEGRATION.md), API Docs `/api/docs`, OpenAPI `docs/api/openapi.yaml`, collection `postman/Maintenance-API.postman_collection.json`, environment `postman/IPS-Shared.template.json`. Không tạo guide API trùng lặp.

FE dùng Bearer và ba permissions độc lập/Data Scope; `include=asset` cần asset.read giao scope. Giữ IDs/version dạng string, revision/coordinates integer; gửi expectedVersion/expectedRevisionNo từ response mới nhất. ACTIVE/PAUSED/ENDED; Resume đồng bộ, End kiểm tra toàn bộ debt/in-progress/UNKNOWN. Projected id/code/workId null, chỉ persisted ID mở detail. NO_PLAN nghĩa không có open plan; PAUSED vẫn có thể overdue. Progress là toàn bộ filtered population/window, không page. Xử lý401/403/404/409 và500/503/transport uncertainty; không retry mù hoặc tự tính lịch/completion. Refetch sau mutation và khi refresh Scheduler vì generation không tăng business version/revision. **D-A03/E-I01 FE_ACK_PENDING**, checklist trong guide, chưa xác nhận FE tích hợp thành công.

Scheduler handover dùng [operation guide §6](../api/MAINTENANCE-API-INTEGRATION.md#6-vận-hành-scheduler-local):

```text
node scripts/run-maintenance-scheduler.mjs --help
node scripts/run-maintenance-scheduler.mjs --page-size 50 --batch-slots 100 --run-slots 2000 --max-plans 200 --run-ms 120000 --retries 1
```

Exact local stage12 guard; các giá trị trên là defaults/max guards, không production SLA. Exit COMPLETE0/HAS_BACKLOG2/PARTIAL_FAILURE3/STOPPED1. Giữ bound checkpoint trong `archive/maintenance-scheduler-state`, hỗ trợ continuation/commit replay/idempotency và failure carry; chỉ transient serialization/deadlock retry hữu hạn, không retry FK/CHECK/ACL hoặc sửa checkpoint để vượt guard. Backlog chạy thêm invocation hữu hạn sau kiểm tra counters/causes; COMPLETE không đồng nghĩa nghĩa vụ đã hoàn thành. **00:05 UTC+7 là lịch đề xuất**, chưa provision/chạy tự động trên shared environment. Không cron/Windows Scheduled Task/Actions/job hoặc Scheduler HTTP trigger.

## 7. Verification summary

| Giai đoạn | Leaf PASS / parent | Newman | Nguồn và tính chất |
| --- | --- | --- | --- |
| [MVP01 Lifecycle](MAINTENANCE-MVP-01-LIFECYCLE.md) |95 /2|—|Historical accepted local evidence, không rerun |
| [MVP02 Scheduler](MAINTENANCE-MVP-02-SCHEDULER.md) |103 /3|—|Historical accepted local evidence, không rerun |
| [MVP03 REST API](MAINTENANCE-MVP-03-REST-API.md) |106 /3|—|Historical accepted local evidence, không rerun |
| [MVP04 Integration](MAINTENANCE-MVP-04-INTEGRATION.md) |417 /7|—|Historical accepted local evidence, build FAIL riêng |
| [MVP05 Documentation](MAINTENANCE-MVP-05-DOCUMENTATION.md) |54 /0|24 requests/87 assertions|Historical accepted local evidence, giữ nguyên files |
| **MVP06 focused verification mới** |**55 /0**|**24 requests/87 assertions**|**0 FAIL/SKIP/cancelled**, exact non-owner stage12 HTTP |

Không cộng các hàng thành unique coverage toàn task vì overlap; không cộng87 Newman assertions vào55 Node leaf tests. Lượt mới gồm7 focused documentation/semantic/HTTP tests và48 relevant API/schema/OpenAPI/API Docs/shared Postman/QR/Notification contracts. Typecheck/lint Maintenance đã PASS ở các lượt có source thay đổi, không nhận thành test mới. Full typecheck/build/417 integration và Permission Admin **NOT RUN** ở MVP06 vì chỉ sửa documentation/test.

Existing focused runner được chạy trong một outer source copy riêng, output chuyển về `docs/reports/evidence/MAINTENANCE-MVP-06/verification.json` và `tests.tap`; cả inner/outer copy đã cleanup. Có checksum/correction record, tracked/untracked classification, manifest, secret-pattern/links/JSON/YAML/JS syntax/relevant ESLint/Postman sync/diff/preservation results trong evidence cùng thư mục. Không sửa assertion để chấp nhận response sai; semantic test mới bắt buộc đúng rename name/version/revision/updatedAt và equality ba artifacts.

## 8. Known limitations/blockers

- **Workspace build FAIL theo MVP04:**31 TS2344 diagnostics trên25 existing route files ngoài Maintenance, Route Handler Context typing incompatibility; không Maintenance route trong diagnostics. Chưa rerun, không đổi nhãn PASS. Đề xuất task riêng **“Khắc phục Next Route Handler Context typing để khôi phục required build gate”**: đối chiếu required context signatures, giữ authentication/wire contract và native guards; typegen/full production build thực chạy PASS cùng relevant route regressions; không tắt TypeScript/Next validation. Cần xử lý trước merge/deploy.
- **SEC-03/DEP-01/DB-03 BLOCKED**; Permission Admin historical5PASS/9FAIL, Dedicated Client DEFERRED TO DEP-01, không remediation/rerun/live grant-revoke trong task này. Shared deployment NOT AUTHORIZED.
- Metadata5000, matching plans1000, projection50000, window366 ngày; technical guards, không lifetime BA caps. Giảm page/window không giải quyết mọi metadata overflow; chưa arbitrary-history scalability hoặc guarantee retry sẽ tiến triển.
- Synchronous Lifecycle max512 steps/200 new pairs/1000 future effects/8MiB audit/25s operation, statement10s/transaction30s. Supported representative workload đã đo tại MVP01; guards không phải capacity/SLA tại mọi phân bố. Không partial success khi incomplete/UNKNOWN.
- Hot database outage có thể sanitized500 hoặc không có HTTP response; không hứa mọi outage503 hoặc tự replay mutation.
- D-B01–D-B04 **DEFERRED_DELIVERY_IN_MVP**; không Durable Resume orchestration hoặc async End. D-A03/E-I01 **FE_ACK_PENDING**; E-A01/E-W01/STEP05-GATE-01 **OPEN**.
- Existing metadata/README quality findings tại mục4 chưa sửa; không che giấu trong proposed scope. Không tuyên bố official Jira acceptance hoặc toàn FR-06 DONE.

## 9. Proposed PR file manifest

**Đề xuất150 files** theo6 nhóm dưới đây, so với toàn bộ712 dirty candidates lúc chốt; **562 paths loại khỏi PR nhưng giữ nguyên trong working tree**. Danh sách exact từng path/status/hash/reason và exclusions nằm ở `docs/reports/evidence/MAINTENANCE-MVP-06/proposed-pr-manifest.json`. Đây là review artifact local, không lệnh staging hoặc cam kết commit tất cả candidate files.

| Nhóm theo thứ tự commit | Files | Lý do giữ |
| --- | ---: | --- |
| Database/Contract/profiles/tooling +3 compatibility tests |18|Schema,2 migrations,4 safety/catalog files,2 profiles,4 render/verify scripts,2 permission files; compatibility QR/Notification đi cùng baseline#12/Contract1.4.0 |
| Core/engine/query/auth/controller/schema |29|Đầy đủ import dependencies cho existing approved implementation |
| Scheduler/REST |12|Scheduler service/types/CLI và9 route handlers |
| API/Postman +2 inventory tests |9|Shared OpenAPI/guide/environment/collection/sync và tests count đúng69 operations/8 collections |
| Maintenance regression/tests và pinned inputs |59|54 test/helper/runner files +5 required JSON inputs |
| BA/Decision/Maintenance reports/handover |23|Giữ các quyết định và báo cáo Maintenance có liên kết phụ thuộc để reviewer đối chiếu phạm vi/historical acceptance, không nhúng toàn lịch sử vào PR description |

**5 evidence files là test inputs thực sự, giữ trong proposal:** STEP05 `gate-results.json`, STEP05.3 `preservation-before.json` (exact stage11 schema hash), MVP01/MVP02/MVP03 `exact-manifest.json` được runners đọc. Không được bỏ chỉ vì nằm dưới evidence. QR permission-contract-before input kế thừa đã tracked trên HEAD, không cần thêm vào changed-file manifest. Raw TAP, intermediate attempts, benchmark outputs, diagnostic SQL/JSON khác và MVP06 preparation artifacts giữ local; chúng không là runtime/test dependency.

Các nhóm bị loại có exact paths/reasons trong manifest: raw Maintenance evidence, toàn bộ unrelated Notification/Permission Admin historical reports/evidence chưa commit, original DOCX/DBML và review preparation outputs. Original thiết kế vẫn ở working tree/OneDrive folder hiện hành; không tuyên bố đã kiểm chứng backup hay đã upload artifact bên ngoài.

**Lưu ý truy cập evidence:** links evidence trong các báo cáo lịch sử trỏ tới files local được bảo toàn; phần không được chọn vào PR sẽ không có trên GitHub. Manifest phân biệt chúng với test dependencies ở trên. Trước khi mở Draft PR cho người không có workspace, người dùng cần chọn vị trí artifact review được phép hoặc chọn thêm sanitized evidence cần chia sẻ; chưa có upload/location approval, không tự publish. Links bàn giao tới source/API/BA/Maintenance reports được kiểm tra theo proposed tree; các links historical/unrelated report ngoài scope cũng được liệt kê để reviewer biết giới hạn truy cập, không giả định đã tồn tại remote.

Không `git add .`. Việc phân loại là proposal, chưa stage bất kỳ file nào.

## 10. PR draft và commit plan

**Proposed title:** `feat(maintenance): implement maintenance plans and periodic scheduling`

**Trạng thái đề xuất: Draft PR khi được người dùng duyệt**, phục vụ team review; **không merge-ready** khi required build vẫn FAIL. Repository không có `.github` PR template hiện hành; dùng Conventional Commits theo Git history. Nội dung PR đề xuất:

> ### Nội dung thay đổi
>
> Bổ sung Backend quản lý kế hoạch/chu kỳ bảo trì: database foundation#11/#12, calendar DAY/WEEK/MONTH/YEAR và revision; tạo/xem/điều chỉnh kế hoạch, Pause/Resume/End đồng bộ; Scheduler local sinh công việc trước hạn7 ngày, catch-up và chống trùng. Bàn giao11 REST APIs với RBAC/Data Scope/audit, OpenAPI và Postman dùng chung environment. Không có DELETE plan hoặc workflow thực hiện/kết quả bảo trì trong PR này.
>
> ### Kiểm thử
>
> MVP04 local integration417 leaf PASS; relevant typecheck/lint PASS trong lượt source verification. MVP06 focused55 leaf PASS; Newman24 requests/87 assertions PASS,0 FAIL/SKIP trên actual non-owner PostgreSQL stage12 và HTTP routes. Các giai đoạn có overlap, không cộng thành tổng test mới. Workspace production build vẫn FAIL theo blocker bên dưới.
>
> ### Hướng dẫn tích hợp
>
> API Docs `/api/docs`; OpenAPI `docs/api/openapi.yaml`; FE guide `docs/api/MAINTENANCE-API-INTEGRATION.md`; collection `postman/Maintenance-API.postman_collection.json`, template `postman/IPS-Shared.template.json`. Cần exact migrations#1–#12, Contract1.4.0, dedicated runtime và approved catalog/ACL/RLS; migration12 vẫn cần cho live guards. Xem báo cáo bàn giao cho local verification và deployment prerequisites.
>
> ### Lưu ý
>
> Required build FAIL:31 TS2344 trên25 existing routes ngoài Maintenance, cần task typing riêng trước merge/deploy. SEC-03/DEP-01/DB-03 BLOCKED; shared database chưa triển khai/không được phép. FE acknowledgement pending, Scheduler chưa provision;00:05 UTC+7 chỉ là đề xuất. Durable Resume/async End và workflow assignment/execution/results/FR07/Notifications/FE ngoài phạm vi. Evidence không đi kèm PR giữ local, cần thống nhất nơi review; không chứa credentials.

Commit sequence đề xuất (chưa thực hiện):

1. `feat(maintenance): add foundation schema and scoped permission contract` —18 files, gộp compatibility tests cùng Contract/migration chain.
2. `feat(maintenance): implement calendar and transactional plan lifecycle` —29 core/query/controller files; phụ thuộc1.
3. `feat(maintenance): expose scoped APIs and add local periodic scheduler` —12 files; phụ thuộc1–2.
4. `docs(maintenance): document APIs and synchronize shared Postman tooling` —9 files, gồm inventory assertions; phụ thuộc1–3.
5. `test(maintenance): verify lifecycle scheduling and API regressions` —59 tests/inputs; cần source/contracts của1–4 và inherited test helpers đã có trên HEAD.
6. `docs(maintenance): finalize backend handover and decision context` —23 BA/decision/review files; hoàn tất cùng toàn bundle.

Các commit là grouping để review, chưa khẳng định từng intermediate commit đã chạy mọi gate. Trước staged commit thật cần recheck exact diffs/hashes và evidence publication decisions; không reset/stash/cherry-pick/rebase/amend/force-push hoặc rewrite history.

## 11. Jira completion summary

**Nội dung sẵn để người dùng cập nhật, chưa gửi Jira:**

> Đã triển khai Backend quản lý kế hoạch và chu kỳ bảo trì trong approved synchronous MVP: database foundation, calendar/revision, create/read/update kế hoạch, Pause/Resume/End, periodic generation/Scheduler,11 REST APIs, RBAC/Data Scope/audit và dữ liệu period/asset/progress. Đã bàn giao OpenAPI/Postman/shared environment và FE/Scheduler guides. Local integration được kiểm chứng ở MVP04; MVP06 documentation/semantic verification55 leaf và Newman24 requests/87 assertions PASS. Evidence theo từng giai đoạn trong các báo cáo Maintenance, không cộng trùng tests. Còn workspace build typing blocker, SEC-03/DEP-01/DB-03, FE acknowledgement và shared deployment/Scheduler provisioning approval. Đề xuất **Ready for Review**; chưa đánh dấu Jira Done hoặc toàn FR-06 hoàn thành.

## 12. Final readiness và remaining approvals

| Readiness | Trạng thái |
| --- | --- |
| Approved Backend MVP implementation | IMPLEMENTED / VERIFIED_LOCAL |
| Documentation/handover | DOCUMENTED / READY_FOR_REVIEW; minor correction đã verify |
| Commit/PR preparation | PROPOSED_MANIFEST_READY, chờ final user approval; chưa stage/commit/PR |
| Draft PR/team review | Có nội dung chuẩn bị; cần duyệt phạm vi150 files và phương án truy cập evidence |
| Merge readiness | **BLOCKED** bởi required workspace build; các finding/gates khác vẫn phải review |
| FE integration acceptance | **FE_ACK_PENDING** |
| Runtime/shared deployment/Scheduler provisioning | **NOT AUTHORIZED / BLOCKED**, không suy từ local acceptance |

Remaining decisions: nghiệm thu bàn giao và correction; duyệt exact PR/commit scope và vị trí sanitized evidence khi cần remote review; xử lý task build riêng và quyết định metadata/README cleanup; FE xác nhận checklist; vận hành/security review remediation/backup/recovery và shared/runtime/Scheduler provisioning riêng. Không tự tạo approval hoặc đóng gates.

**Dừng tại MVP06 chờ nghiệm thu cuối.** Không mở MVP07, không stage/commit/push/tạo PR/merge/deploy/migrate Supabase/provision Scheduler hoặc gửi thông báo ra ngoài.
