# FR-06 Maintenance — MVP03: REST API & Query Services

**MAINTENANCE_MVP_03_REST_API_READY_FOR_REVIEW**

Người dùng chấp nhận MVP02 local và cho phép MVP03 qua chỉ thị hiện tại. Bàn giao Backend API local; chưa nghiệm thu toàn FR-06, Frontend hoặc deployment. Không triển khai MVP04 trong lượt này.

## 1. Đủ11 operations

Tất cả có Route Handler → Controller/validation → existing/new Service → Repository, dùng production Bearer resolver và actual non-owner PostgreSQL stage12 trong kiểm thử HTTP.

| Method | Endpoint dưới `/api/maintenance` | Permission | Implementation |
| --- | --- | --- | --- |
| GET | `/plans` | maintenance.read | Existing listPlans; scoped count/page |
| POST | `/plans` | maintenance.plan.manage | Existing createPlan,201, Q6/Q7 atomic |
| GET | `/plans/{id}` | maintenance.read | Existing getPlanDetail; nested history pagination |
| PATCH | `/plans/{id}` | maintenance.plan.manage | Existing updatePlan; ACTIVE/version/revision/no-op |
| POST | `/plans/{id}/pause` | maintenance.plan.manage | Existing pausePlan |
| POST | `/plans/{id}/resume` | maintenance.plan.manage | Existing synchronous resumePlan |
| POST | `/plans/{id}/end` | maintenance.plan.manage | Existing endPlan/Global End assessment |
| GET | `/periods` | maintenance.read | New scoped materialized/projected query |
| GET | `/periods/{id}` | maintenance.read | Actual persisted ID only; bounded work history |
| GET | `/assets` | maintenance.read | Current open-plan/NO_PLAN schedule summary |
| GET | `/progress` | maintenance.progress.read | Non-paginated aggregate across matching population/window |

Không public Scheduler endpoint hoặc pending/status/cancel Resume API. Unsupported methods được Next.js xử lý405 theo conventions hiện hữu; HEAD/OPTIONS tự động của framework không phải operations nghiệp vụ mới.

## 2. Files và preservation

Baseline: `feat/maintenance-plan-cycle`, HEAD `ed0400fb92e92ca460a70434d23a97a78e181c08`,1152 paths, index rỗng, exact #1–#12, Contract1.4.0. Không fetch/switch hoặc Git mutation. [Exact manifest](evidence/MAINTENANCE-MVP-03/exact-manifest.json): **24 files, 1 existing chỉnh sửa +23 mới**.

Preservation cuối PASS:1175 paths, đúng1 existing file được duyệt thay đổi và23 additions, không delete hoặc ngoài allowlist. Branch/HEAD/index, cấu hình `.env`/`.env.example`, historical evidence, schema/migrations/profiles/contracts và các dirty changes cũ giữ nguyên. Source hashes khớp bản đã test; diff/whitespace/UTF-8/links/secret-pattern checks trên exact24 files PASS, không gọi đó là full-repository secret audit.

| Nhóm | Files |
| --- | --- |
| Existing | [maintenance-authorization.ts](../../src/modules/maintenance/maintenance-authorization.ts): mở đúng permission literal `maintenance.progress.read` trong helper; reuse actual policy/grant source |
|5 modules mới | [controller](../../src/modules/maintenance/maintenance.controller.ts), [schema](../../src/modules/maintenance/maintenance.schema.ts), [query types](../../src/modules/maintenance/maintenance-query.types.ts), [query repository](../../src/modules/maintenance/maintenance-query.repository.ts), [query service](../../src/modules/maintenance/maintenance-query.service.ts) |
|9 Route Handlers mới | `src/app/api/maintenance/{plans,plans/[id],plans/[id]/pause,plans/[id]/resume,plans/[id]/end,periods,periods/[id],assets,progress}/route.ts`; exact paths trong manifest |
|4 test files mới | [unit](../../tests/maintenance/api-mvp.unit.test.mjs), [native/HTTP](../../tests/maintenance/api-mvp.postgres.test.mjs), [HTTP fixture](../../tests/maintenance/api-mvp.http.fixture.mjs), [runner](../../tests/maintenance/api-mvp-runner.mjs) |
| Docs/evidence mới | Báo cáo này; [manifest](evidence/MAINTENANCE-MVP-03/exact-manifest.json), [preservation](evidence/MAINTENANCE-MVP-03/preservation.json), [TAP](evidence/MAINTENANCE-MVP-03/tests.tap), [verification](evidence/MAINTENANCE-MVP-03/verification.json) |

Không sửa Plan Core/Lifecycle/Scheduler/generation/calendar/revision/range/proof, shared HTTP/auth helpers, Prisma schema/migrations, profiles/manifests, Contract/grants/provisioning, package/lockfile, Frontend hoặc `.env`. Giữ historical docs/tests/evidence và toàn bộ dirty changes có sẵn; final hashes/checks được ghi trong preservation manifest.

## 3. Request/response/error contract

IDs/version là canonical positive decimal strings≤9223372036854775807, không Number/coercion/leading0/whitespace/newline. Revision/sequence/occurrence là PostgreSQL INT≤2147483647; các coordinates nội bộ bigint được serialize thành INT numbers, không phải entity IDs. DATE đúng Gregorian `YYYY-MM-DD`, year0001–9999; timestamps ISO UTC.

Writes nhận JSON object≤256KiB qua existing bounded reader; reject unknown fields/query. Media types theo helper hiện hành: application/json, `+json`, text/plain/missing header vẫn được parse JSON nghiêm ngặt; media type khác415. GET không body. Query duplicate/unknown bị400; include chỉ literal `asset`. Pagination canonical decimal strings1..100000/1..100, default1/20.

Đặt **B**=`page,limit,assetId,q,departmentId,locationId,categoryId`.

| Endpoint | Exact query/body |
| --- | --- |
| GET plans | B + status(ACTIVE/PAUSED/ENDED),include |
| POST plans | Empty query; assetId,name,intervalUnit,intervalValue,anchorDate,checklist |
| GET plan detail | include,revisionPage,revisionLimit,pausePage,pauseLimit,auditPage,auditLimit |
| PATCH plan | Empty query; nonempty subset name/intervalUnit/intervalValue/anchorDate/checklist +reason,expectedVersion,expectedRevisionNo |
| pause/resume/end | Empty query; exactly reason,expectedVersion,expectedRevisionNo |
| GET periods | B +planId,from,to,dueStatus,include |
| GET period detail | include,workPage,workLimit |
| GET assets | B +dueStatus,include |
| GET progress | assetId,planId,q,departmentId,locationId,categoryId,from,to; không page/limit/include |

Name trim1..200; reason trim1..2000; intervalValue integer1..1000; DAY/WEEK/MONTH/YEAR. Checklist reuse Core:1..100 unique keys `[A-Za-z][A-Za-z0-9_-]{0,63}`, label trim1..500, required/measurementRequired booleans, strict fields. HTTP boundary bổ sung lexical guards cho ID/date/checklist key trước older Core validators; không rewrite Core.

Success sử dụng existing envelope `{success:true,message,data}`; lists `{success:true,data:[],pagination}`. Period list thêm root `queryWindow`; progress echo window trong `data.queryWindow`. Pagination=`{page,limit,total,totalPages}`; detail histories mỗi nhóm `{data,pagination}`. Writes201 create/200 còn lại. Lifecycle response dùng whitelist Plan DTO, không trả `generation`, proof/checkpoint/operation objects.

| HTTP/code | Contract |
| --- | --- |
|400 VALIDATION_ERROR | IDs/date/query/checklist/unknown fields/windows/query budgets; không partial totals |
|400 MALFORMED_JSON / INVALID_CONTENT_LENGTH | Existing body-reader validation |
|401 AUTH_REQUIRED / AUTH_INVALID_TOKEN | Existing provider/internal mapping checks; Bearer challenge |
|403 FORBIDDEN | Missing/expired/revoked grant, role ceiling; không imply permissions |
|404 MAINTENANCE_NOT_FOUND | Missing/soft-deleted/out-of-scope detail, cùng error để chống inference |
|409 ACTIVE_PLAN_EXISTS | Existing exact open-plan partial unique |
|409 REVISION_CONFLICT | Stale expectedVersion/revision sau lock |
|409 INVALID_STATE | Transition replay/state/in-progress/retired/debt/incomplete synchronous lifecycle; toàn bộ mutation rollback |
|413 PAYLOAD_TOO_LARGE /415 UNSUPPORTED_MEDIA_TYPE | Bounded body helper |
|500/503 | Existing sanitized INTERNAL_SERVER_ERROR, DATABASE_UNAVAILABLE và auth/provider/config availability codes |

Giữ code Lifecycle thực tế đã được MVP01 chấp nhận; không tự thêm WORK_IN_PROGRESS/ASSET_RETIRED codes chỉ vì từng được đề xuất trong STEP01.1. Query Services budget errors có `field:"filters",details:{budget:"PLANS"|"METADATA"|"OCCURRENCES"}`; existing Core errors giữ mapping hiện hữu. Technical error không bị redaction hoặc đổi thành success.

## 4. Query/aggregation semantics

- Period/progress window inclusive: default D−30..D+30 (61 ngày), clamp tại calendar boundaries; from/to phải cùng có; maximum366 ngày. D lấy từ DB theo UTC+7. Không window trên assets: summary tìm obligation chưa hoàn thành sớm nhất và next future riêng biệt.
- Reuse `projectSchedule` để merge persisted exceptions và applicable virtual occurrences, không enumerate từ anchor hoặc tạo engine thứ hai. Stored row thay projected row của cùng logical position. Projected `id/periodCode/workId=null`; actual period giữ ID/code. Period detail không nhận projected tuple làm ID và không materialize khi GET.
- Period order dueDate ASC,planId ASC,sequenceNo ASC; assets assetId ASC; plans/histories giữ Core order. Filter/scope trước count/page/aggregate. q periods/progress tìm metadata plan name/code hoặc period code bằng PostgreSQL case-insensitive matching; virtual row chỉ match q khi plan metadata match.
- Progress tổng hợp toàn bộ filtered scoped population/window: `total=sum(statusCounts)`, `planned=total−NOT_APPLICABLE`, `completed=COMPLETED`, completionRate=completed/planned×100, hai chữ số thập phân,0 khi planned0. Count completed dựa period status đã lưu hợp lệ; CANCELLED work không hoàn thành period, NA không thành COMPLETED. Không phân trang aggregate và không lấy count từ page hiện tại. Source chưa có aggregate helper nên chỉ thêm counting trên projection output, không thêm lịch/completion engine.
- PAUSED giữ retained due/overdue theo Q3; future pause skips/NA và ENDED cutoff giữ existing engine semantics. Cursor không tham gia completion calculation.
- Assets chỉ chọn open plan ACTIVE/PAUSED; không có open plan → `planStatus/dueStatus:"NO_PLAN",planId:null`, kể cả đã từng có ENDED plan. Có plan nhưng không có occurrence trong window không phải NO_PLAN. Asset dueStatus mô tả **next outstanding occurrence**; terminal period statuses xem ở periods/progress. PAUSED vẫn có thể OVERDUE/hasOutstandingObligations.
- Read transaction REPEATABLE READ, một today/snapshot cho data/count/projection, timeout30s và statement timeout10s. Không SET TRANSACTION READ ONLY vì actual grant source dùng FOR SHARE; không thay locked authorization bằng display-only grant loader. Các read paths không DML business data, được native snapshot kiểm chứng.

Budgets:≤1000 matching plans,≤50000 projected logical occurrences/request, existing≤5000 complete metadata facts/request (revisions/periods/pauses/works), limit+1 detection, không partial data/count. Asset list không dueStatus dùng scoped SQL count/page rồi hydrate open plans của page; dueStatus filter tính scoped matching open-plan population trước pagination. Plan Core read loaders giữ nguyên limits hiện hữu.

## 5. Authorization/Data Scope và HTTP protection

Production `resolveAuthenticatedUserId` xác thực Bearer/Supabase identity rồi resolve active internal user; không auth mechanism thứ hai hoặc client actor override. Services dùng actual database grants, Role Ceiling, active internal auth mapping và sáu scopes ALL/DEPARTMENT_TREE/DEPARTMENT/LOCATION_TREE/LOCATION/SELF. SELF=current asset custodian. Không ADMIN bypass/auto ALL/provisioning; progress độc lập read/manage.

Scope được apply tại SQL root trước lookup/count/pagination/aggregate, bao gồm related history. `include=asset` kiểm tra asset.read độc lập và giao scope từng asset: chỉ nested `{id,assetCode,assetName}` hoặc null; default không trả full asset relations. Expected FORBIDDEN/out-of-scope mới redaction; technical/hierarchy/config errors phải fail request. Assets q tìm assetCode/name chỉ trong giao maintenance.read và asset.read; thiếu quyền profile → empty search result, không dùng hidden name làm existence oracle.

Mọi response của11 operations, kể cả errors, có private,no-store; Pragma no-cache; Vary Authorization; nosniff;401 có WWW-Authenticate Bearer. Framework auto405/OPTIONS không được trình bày như Maintenance DTO response. Business transaction services giữ caller-owned tx, không dùng global client bên trong tx, không owner fallback hoặc đổi ACL/RLS để chạy API.

## 6. Kết quả kiểm thử thực tế

| Bộ chạy trong lượt MVP03 | Leaf PASS | Parent PASS | FAIL /SKIP |
| --- | ---: | ---: | --- |
| API/schema/controller unit |8|0|0 /0|
| Existing Plan Core unit |8|0|0 /0|
| Existing Lifecycle unit |3|0|0 /0|
| New native + actual Next HTTP matrix |23|1|0 /0|
| Existing Lifecycle native stage12 |34|1|0 /0|
| Existing Plan Core native exact stage11 snapshot |30|1|0 /0|
| **Unique coverage** |**106**|**3**|**0 /0**|

HTTP fixture dùng unmodified Route Handlers/controller/Core/resolver, local signed-token provider và actual non-owner PostgreSQL.23 native/HTTP cases gồm11 operations, auth invalid/expired/inactive/unmapped, independent permissions/ADMIN, expired/revoked grants, six scopes/no detail/count/aggregate leakage, include/q intersection, BigInt>2^53, all input/body/media/GET-body cases, projection dedup, bounded histories, PAUSED/NO_PLAN, progress whole-filter, no-op/stale/replay, End virtual/CANCELLED debt và Resume rollback.

Query proof gồm RR count/items khi owner chèn concurrent row; GET business snapshots không đổi; actual projection50000, metadata5000 và matching-plan1000 limits trả400 không partial totals.1001-plan seed chỉ để kiểm tra limit+1 rejection, không benchmark arbitrary scale. Completed/IN_PROGRESS/history fixtures là owner seed synthetic trên DB cô lập; không gọi đó là execution/results workflow đã hoàn thành.

Syntax4 new JS files, full-src typecheck với private generated stage12 Prisma client và ESLint15 TS files (including9 routes): **PASS, exit0**. Node22.23.4, Prisma6.19.3, Next16.4.6, PostgreSQL17.12. Exact stage12 profile PASS:27 tables,304 columns,204 constraints,122 indexes,3 triggers,4 functions,27 sequences,74 policies; runtime ips_app_runtime_v1 non-owner/NOSUPERUSER/NOBYPASSRLS/NOINHERIT/no owner membership. Existing fixture kiểm tra fresh #1–#12 và upgrade #9..#12 trước tests.

Tái lập `node tests/maintenance/api-mvp-runner.mjs`. Lượt cuối `--affected-only` thêm raw GET-body/limit+1 assertions, không lặp unchanged native Core/Lifecycle đã PASS cùng shared source. Commands/exits/stdout và lần trước giữ trong verification.previousAttempts, latest TAP tách riêng; không cộng trùng executions. Initial development test import `next/server` trong ESM bị ERR_MODULE_NOT_FOUND trước business assertions; sửa **new test** sang `next/server.js`, ghi nhận failure trong evidence, các lượt sau PASS. Không sửa historical assertions.

Không rerun Scheduler native, QR/Notification HTTP, Permission Admin hoặc extreme generated benchmarks vì không đổi consumers/engine/shared implementations đó; không tính historical PASS thành kết quả mới. MVP04 sẽ chạy final cross-module integration/release regression. Cleanup: owned Next child/app, local provider, DB clients/databases/clusters và snapshots/private generated clients đã dừng/xóa; không dừng user processes. Child generated-DLL pending cleanup được parent xác nhận removed.

## 7. Known limitations

- Complete-context5000/plan-population1000/occurrence50000 là technical query guards, không BA lifetime caps. Vượt budget phải thu hẹp filter/window/page phù hợp hoặc review implementation; không trả partial totals. Plan detail/list vẫn dùng existing full metadata loader dù histories có pagination. Chưa arbitrary-history streaming read/write scalability.
- Thu hẹp window không giảm complete metadata cần để xác minh một plan đã vượt5000 facts; trường hợp đó cần review loader/operating envelope, không hứa retry hoặc giảm history page sẽ giải quyết được.
- Synchronous Lifecycle limits giữ nguyên MVP01.409 incomplete/UNKNOWN không đồng nghĩa đã ACTIVE/ENDED, không kích hoạt durable operation, không guarantee repeated retry sẽ tiến triển. Existing service/storage errors được sanitize, không expose proof/context hoặc biến technical failure thành redaction.
- Read requests riêng biệt không hứa cùng snapshot; client refetch sau mutation, đổi scope/current custodian hoặc revision. Projected coordinate thuộc revision hiện hành, không là capability và không hứa giữ calendar coordinate qua edit.
- Local implementation chỉ được kiểm chứng trên exact stage12 dedicated runtime. Không làm API hoạt động trên owner/shared configuration bằng cách nới profiles; deployment requirements vẫn cần được đáp ứng riêng.

## 8. Frontend integration contract draft

Backend contract của D-A03/E-I01 đã xác định cho MVP đồng bộ; **FE_ACK_PENDING**, không FE_APPROVED. Frontend xác nhận cách dùng expectedVersion string/expectedRevisionNo, nested history pagination, nullable projected identity, resolved windows và error/overflow UX. Final OpenAPI/Postman/handoff documentation thuộc MVP05, không sửa trong bước này.

**Plan DTO:** id,assetId,planCode,name,status,version,revisionNo,anchorDate,intervalValue,intervalUnit,checklist,createdBy,updatedBy,createdAt,updatedAt,endedAt,endReason. Reads thêm nextDueDate,dueStatus,nextFutureDueDate,hasOutstandingObligations,asset. Detail thêm revisions/pauses/audit `{data,pagination}`; pause có effectiveTo=resumedAt hoặc endedAt, không ghi resume giả. Create/update/commands chỉ trả whitelist kết quả mutation, không metrics/internal objects.

**Period DTO:** id/periodCode nullable,planId,assetId,revisionNo,sequenceNo,occurrenceIndex,logicalIdentity,isProjected,dueDate,status,dueStatus,workId nullable,checklist,asset. Detail persisted thêm currentWork và cancelledWorks `{data,pagination}`. Work summaries chỉ id,workCode,status,dueDate,createdAt,cancelledAt,cancelReason; không full user/asset relations.

**Asset schedule DTO:** assetId,planId nullable,planStatus,nextDueDate,nextFutureDueDate,dueStatus,hasOutstandingObligations,asset nullable. `NO_PLAN` mô tả không có open plan; full profile lấy qua existing `/api/assets/{assetId}` với quyền FR-01.

Ví dụ create body (IDs/ngày minh họa, không phải hướng dẫn ghi database chung):

```json
{"assetId":"93","name":"Bảo trì định kỳ","intervalUnit":"MONTH","intervalValue":1,"anchorDate":"2027-01-31","checklist":[{"key":"inspect","label":"Kiểm tra","required":true,"measurementRequired":false}]}
```

PATCH body hoặc lifecycle command dùng version từ response mới nhất; PATCH thêm subset fields cần sửa:

```json
{"reason":"Tạm dừng theo kế hoạch","expectedVersion":"2","expectedRevisionNo":1}
```

Projected identity minh họa; gọi detail chỉ khi id đã có giá trị thật:

```json
{"id":null,"periodCode":null,"workId":null,"isProjected":true,"logicalIdentity":{"planId":"101","revisionNo":1,"sequenceNo":3,"occurrenceIndex":3}}
```

Progress response theo synthetic case3 periods (1 completed,1 NA,1 upcoming):

```json
{"success":true,"message":"Thao tác thành công","data":{"queryWindow":{"from":"2026-12-23","to":"2026-12-25"},"total":3,"planned":2,"completed":1,"notApplicable":1,"completionRate":50,"statusCounts":{"NOT_DUE":0,"UPCOMING":1,"DUE":0,"OVERDUE":0,"COMPLETED":1,"NOT_APPLICABLE":1}}}
```

Error envelope/budget example:

```json
{"success":false,"message":"Maintenance query exceeds its budget; narrow the filters/window.","error":{"code":"VALIDATION_ERROR","field":"filters","details":{"budget":"OCCURRENCES"}}}
```

FE dùng pagination.total của API, không tính toàn population từ page hiện tại; không tự tính lịch, debt hoặc completed từ work status.401 yêu cầu đăng nhập lại;403/404 hiển thị lỗi quyền/resource theo API;409 refresh plan/version và hiển thị nguyên nhân an toàn;400 budget thu hẹp truy vấn. Không poll pending Resume hoặc coi retry vô hạn là cơ chế hoàn tất.

## 9. Readiness cho MVP04 và điểm dừng

Đề xuất **MAINTENANCE_MVP_03_REST_API_READY_FOR_REVIEW** trong phạm vi local:11 operations, Query Services, permission/scope correctness, real native/HTTP tests, contract draft và relevant checks đã có evidence.

Giữ **E-A01/E-W01/STEP05-GATE-01 OPEN**, D-B01–D-B04 deferred delivery, D-A03/E-I01 FE acknowledgement pending; **SEC-03/DEP-01/DB-03 BLOCKED**, shared deployment NOT AUTHORIZED. Permission Admin historical5 PASS/9 FAIL, Dedicated Client DEFERRED TO DEP-01 không đổi.

Không Frontend, work assignment/execution/results, inspection/CONDITION, FR07, Maintenance Notifications, Durable Resume/async End, migration#13 hoặc Scheduler provisioning. Không ghi Supabase, stage/commit/push/PR/deploy. Dừng tại MVP03 chờ người dùng review trước MVP04.
