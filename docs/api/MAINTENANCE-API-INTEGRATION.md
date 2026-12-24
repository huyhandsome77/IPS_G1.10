# Tích hợp kế hoạch và chu kỳ bảo trì

**Backend contract: DOCUMENTED / READY_FOR_FE_REVIEW. D-A03/E-I01: FE_ACK_PENDING.** Tài liệu dành cho Đạt/Trí và người kiểm thử. Phạm vi gồm kế hoạch, chu kỳ/kỳ hạn, Pause/Resume/End, generation định kỳ và dữ liệu tiến độ; chưa có phân công/thực hiện/kết quả công việc, inspection/CONDITION, FR-07 hoặc thông báo bảo trì.

Nguồn wire contract là implementation MVP03, đã integration verification MVP04; [OpenAPI chung](openapi.yaml) và [Postman Maintenance](../../postman/Maintenance-API.postman_collection.json) chứa đầy đủ schemas và response examples. Xem trực tiếp tại `/api/docs` → **Kế hoạch và chu kỳ bảo trì**; tải `/api/docs?format=yaml`. Ví dụ dùng IDs giả lập, không phải dữ liệu đã tồn tại. Không có API Scheduler hoặc Durable Resume pending/status/cancel.

## Kiểm thử Supabase thật qua HTTPS 3000 — cập nhật 25/12/2026

**Base URL hiện dùng trên máy này: `https://localhost:3000`.** Đã áp dụng bộ runtime/activation SQL và ba grant Maintenance ALL theo phê duyệt riêng của người dùng. Backend dùng `ips_app_runtime_v1`; xác thực bằng **Supabase Auth thật**. Không sửa `.env`, source, schema hoặc migrations. Đây là cấu hình kiểm thử được duyệt, chưa phải production deployment acceptance.

Đã kiểm tra đăng nhập NVKT demo, `/api/auth/me`, `/api/maintenance/assets?dueStatus=NO_PLAN&page=1&limit=20&include=asset`, `/api/maintenance/plans` và `/api/maintenance/progress`: đều **HTTP200**; danh sách NO_PLAN có **12 tài sản thật**, danh sách kế hoạch hiện rỗng. Chưa tạo/sửa kế hoạch trên database chung. [Evidence thực chạy](../security/maintenance-supabase-runtime-review/SUPABASE-3000-VERIFICATION.json).

**Postman:** import lại file local `postman/IPS-Shared.postman_environment.json` đã cập nhật trên máy này (Git-ignored, không chia sẻ file có credentials). `baseUrl=https://localhost:3000`, `authEmail=nvkt.demo@assetmgmt.internal`, `autoLogin=true`; mật khẩu lấy từ cấu hình local hiện có. Token cache trong file đã xóa để lấy phiên Supabase mới. Chọn environment này khi gửi request; không dùng credentials/token của local test provider. Các cờ ghi tự động vẫn tắt vì đây là database chung; việc cấp quyền không đồng nghĩa đã duyệt chạy toàn bộ collection mutation.

**Khởi động lại đúng runtime:** sau khi dừng process3000, chạy file private `start-backend3000.cmd` tại `%LOCALAPPDATA%\IPS-G1.10\supabase-runtime-3000-2026-12-24T17-47-56-548Z\`. File này nạp credential Windows DPAPI vào process environment rồi chạy Next HTTPS3000. Không chứa password plaintext và không sửa `.env`. Chạy `npm run dev:https` thông thường sẽ đọc lại kết nối postgres cũ và có thể gặp lại503. Không đổi execution policy hệ thống; launcher chỉ đặt policy cho child process chứa script riêng này.

Permission Admin mutation trên runtime mới còn hạn chế đã được thông báo khi phê duyệt; Dedicated Client tiếp tục DEFERRED TO DEP-01. SEC-03/DEP-01/DB-03 vẫn BLOCKED, build FAIL lịch sử và FE acknowledgement PENDING. Các báo cáo local trước đó giữ nguyên như evidence lịch sử.

## Môi trường FE local đã chuẩn bị

Backend test riêng: **`http://127.0.0.1:3106`**, chỉ truy cập trên máy đang chạy launcher. Database PostgreSQL local cô lập, đủ 12 migrations, Permission Contract 1.4.0, runtime `ips_app_runtime_v1`; giữ nguyên runtime guard. Không dùng `.env` hoặc database Supabase của nhóm.

Từ thư mục gốc repository:

```powershell
node tests/maintenance/local-integration.mjs start
node tests/maintenance/local-integration.mjs status
node tests/maintenance/local-integration.mjs stop
```

`start` giữ terminal chạy; dùng `status`/`stop` ở terminal thứ hai hoặc Ctrl+C trong terminal chạy. Nếu môi trường đã chạy, chỉ dùng `status`. Launcher cần PostgreSQL binaries và bản backup local đã được kiểm chứng trên máy này; không tự tải dữ liệu từ Supabase. Dừng sẽ xóa database/app test riêng; khởi động lại tạo dữ liệu và mật khẩu local mới.

Frontend mặc định ở `http://localhost:3000`; cấu hình API base URL của FE sang `http://127.0.0.1:3106`. CORS chỉ mở origin này trong **bản app test**. Nếu FE dùng origin khác, dừng rồi chạy, ví dụ: `node tests/maintenance/local-integration.mjs start --fe-origin=http://localhost:5173`. Không sửa Backend hoặc Frontend của nhóm. Không dùng token Supabase/instance cũ cho instance test này.

| Nội dung | Địa chỉ / cách dùng |
| --- | --- |
| Tài khoản | `nvkt.demo@assetmgmt.internal`; ba quyền Maintenance phạm vi ALL. Các grant nghiệp vụ có sẵn trong bản clone vẫn qua Role Ceiling/Data Scope. |
| Mật khẩu local | Tạo ngẫu nhiên; chỉ có trong file Postman environment riêng ngoài Git, đường dẫn được `status` hiển thị. Không phải mật khẩu Supabase demo. |
| API Docs | `http://127.0.0.1:3106/api/docs` |
| OpenAPI | `http://127.0.0.1:3106/api/docs?format=yaml`; servers chỉ trỏ test instance. File OpenAPI gốc không thay đổi. |
| Collection | [Maintenance-API.postman_collection.json](../../postman/Maintenance-API.postman_collection.json), hoặc tải `/local-handoff/Maintenance-API.postman_collection.json` trên instance test. |
| Environment | Import file riêng do `status` chỉ ra; không thay environment đang dùng cho Backend của nhóm. Không export/chia sẻ file có credentials. |

Environment local đã điền `baseUrl`, `authEmail`, `authPassword`, `autoLogin=true`, các cờ cho phép ghi **database test cô lập**, asset/plan/period IDs và ngày hợp lệ. `assetId` là tài sản synthetic chưa có plan để thử Create; `planId/periodId` ban đầu thuộc kế hoạch smoke trên tài sản synthetic khác. Request Create thành công sẽ cập nhật plan variables. Các fixture End/debt/ADMIN/outside-scope của full collection chưa chuẩn bị; không chạy toàn bộ 24 requests như một bộ E2E đã sẵn sàng.

Lấy token bằng `POST {{baseUrl}}/api/auth/login`, `Content-Type: application/json`, body `{"email":"{{authEmail}}","password":"{{authPassword}}"}`. Dùng `data.accessToken` làm Bearer; collection tự đăng nhập bằng shared pre-request script. FE cũng gọi API login này. API Docs dùng token vừa lấy qua nút Authorize; không lưu token trong source/tài liệu.

**Xác thực local:** tái sử dụng signed-token fixture, có kiểm tra mật khẩu local, SDK xác minh chữ ký JWT và internal mapping hiện hành. Không inject user ID hoặc bypass production controller. Provider này chỉ phục vụ password login và JWT/getUser verification; không cung cấp refresh/logout đầy đủ. Token hết hạn sau một giờ thì đăng nhập lại. Live Supabase Auth vẫn NOT RUN. Docs UI dùng Swagger CDN như giao diện hiện có nên cần truy cập được CDN; YAML và API không phụ thuộc CDN.

Smoke bàn giao ngày 24/12/2026: **8 checks PASS**; Newman chạy 2 collection items + 1 automatic login request, **11 assertions PASS / 0 FAIL**. Không chạy lại full collection hoặc historical suites. Plan smoke là `1` trên tài sản synthetic `108`; tài sản `109–111` còn dùng để thử tạo kế hoạch. Kết quả và các lần launcher dừng trước đó nằm ở thư mục private mà `status` chỉ ra; lỗi trước đó chỉ thuộc cách đếm subrequest của Newman trong launcher, không sửa assertions của collection hoặc production source.

Trạng thái: **MAINTENANCE_BACKEND_READY_FOR_FE_LOCAL_INTEGRATION**. Môi trường này phục vụ Maintenance API; không chạy scheduler nền, Permission Admin hoặc full-system regression. SEC-03/DEP-01/DB-03, production build FAIL lịch sử, shared cutover BLOCKED, shared deployment NOT AUTHORIZED và FE acknowledgement PENDING giữ nguyên.

## 1. Xác thực, quyền và phạm vi

Gửi `Authorization: Bearer <accessToken>` trên cả 11 operations. Dùng đăng nhập hiện hành `POST /api/auth/login`; không gửi `x-user-id`, actorId hoặc recipient override. Không đặt JWT vào URL. Ba quyền độc lập:

| Permission | Chức năng |
| --- | --- |
| `maintenance.read` | Danh sách/chi tiết kế hoạch, kỳ và lịch bảo trì tài sản |
| `maintenance.plan.manage` | Tạo/điều chỉnh/Pause/Resume/End; không tự có quyền đọc hoặc progress |
| `maintenance.progress.read` | Aggregate tiến độ; không tự có quyền đọc hoặc quản lý |

Tên vai trò không đồng nghĩa có quyền. ADMIN không có business bypass. Backend kiểm tra grant chain, Role Ceiling, tài khoản nội bộ và Data Scope hiện hành (ALL, DEPARTMENT_TREE, DEPARTMENT, LOCATION_TREE, LOCATION, SELF); SELF theo người quản lý tài sản hiện tại. Scope được áp dụng trước detail/count/pagination/aggregate/history. FE có thể ẩn thao tác theo quyền; Backend luôn kiểm tra lại khi request đến.

`include=asset` cần `asset.read` độc lập và giao scope để trả `{id,assetCode,assetName}`; thiếu quyền/giao scope trả `asset:null`, không full asset profile. Với `/assets?q=...`, tìm mã/tên tài sản cũng chỉ trong giao `asset.read`; không đủ quyền không được dùng tìm kiếm để suy ra asset ẩn. Đọc hồ sơ đầy đủ qua FR-01 `/api/assets/{assetId}` theo quyền riêng.

## 2. Quy ước dữ liệu và truy vấn

- Entity IDs và `version`: **string decimal canonical** `1..9223372036854775807`; giữ string xuyên suốt FE, không `Number`, leading zero, dấu cộng, whitespace hoặc newline. `revisionNo/sequenceNo/occurrenceIndex/expectedRevisionNo`: integer `1..2147483647`.
- DATE: Gregorian `YYYY-MM-DD`, năm 0001–9999; timestamp ISO UTC kết thúc `Z`. Business date D lấy từ database theo UTC+7, không dùng đồng hồ FE làm nguồn quyết định nghiệp vụ.
- `page=1..100000`, `limit=1..100`, mặc định 1/20; query wire là decimal canonical string. Không gửi query rỗng, lặp hoặc tên ngoài danh sách. GET không body, kể cả `{}`. Mutation không nhận query.
- Writes nhận JSON object tối đa **262144 bytes (256 KiB)**. Dùng `Content-Type: application/json`; helper hiện hành còn parse JSON với `+json`, `text/plain` hoặc thiếu header; loại khác 415. Không unknown fields.
- `name` trim 1..200; `reason` trim 1..2000. `intervalValue` integer 1..1000; `intervalUnit`: DAY/WEEK/MONTH/YEAR. `checklist` 1..100 entries, key duy nhất `[A-Za-z][A-Za-z0-9_-]{0,63}`, label trim 1..500, `required` và `measurementRequired` là boolean bắt buộc; mỗi entry strict fields.

Đặt F = `assetId,q,departmentId,locationId,categoryId`. `q` trim 1..100. `include` chỉ có giá trị `asset`.

| GET | Query hợp lệ |
| --- | --- |
| `/plans` | F, page, limit, status ACTIVE/PAUSED/ENDED, include |
| `/plans/{id}` | include, revisionPage/revisionLimit, pausePage/pauseLimit, auditPage/auditLimit |
| `/periods` | F, page, limit, planId, from, to, dueStatus, include |
| `/periods/{id}` | include, workPage, workLimit |
| `/assets` | F, page, limit, dueStatus (thêm NO_PLAN), include |
| `/progress` | F, planId, from, to; **không** page/limit/include/dueStatus |

Chỉ periods/progress có window. `from` và `to` phải cùng có hoặc cùng bỏ, inclusive **1..366 ngày**. Bỏ cả hai: D−30..D+30, clamp tại calendar bounds. Dùng window do API trả để hiển thị, không tự suy ngày từ múi giờ trình duyệt. `/periods` trả `queryWindow` tại root; `/progress` trả `data.queryWindow`.

Envelope list: `{success:true,data:[],pagination:{page,limit,total,totalPages}}` (không bắt buộc message). Detail/mutation/progress: `{success:true,message,data}`. Lịch sử revisions/pauses/audit/cancelledWorks mỗi nhóm có `{data,pagination}` độc lập. `totalPages=ceil(total/limit)`, bằng 0 khi không có dữ liệu. Không lấy `data.length` thay total.

Mọi response của 11 operations, kể cả lỗi: `Cache-Control: private, no-store`, `Pragma: no-cache`, `Vary` chứa Authorization, `X-Content-Type-Options: nosniff`; 401 có Bearer challenge. Framework tự xử lý unsupported method 405 và HEAD/OPTIONS; đây không phải thêm business operations hoặc cam kết Maintenance JSON envelope cho 405.

## 3. Tích hợp từng chức năng

Các request/response JSON hoàn chỉnh cho từng operation ở phần **Ví dụ 11 operations** cuối tài liệu và saved responses trong Postman. Ví dụ ngày cố định chỉ minh họa contract; khi tạo thật phải chọn first occurrence không ở quá khứ theo Q6.

| Chức năng / API | Hiển thị / xử lý FE | Điều kiện thao tác và lỗi |
| --- | --- | --- |
| GET `/plans` | planCode/name/status, version/revisionNo, nextDueDate/dueStatus/nextFutureDueDate, hasOutstandingObligations, asset projection | maintenance.read; loading/empty/error riêng; filter đổi thì reset page |
| POST `/plans` | Form assetId/name/anchorDate/interval/checklist; response 201 nhận Plan mutation DTO | manage; asset hợp lệ, chưa có ACTIVE/PAUSED plan; first due không quá khứ. 400 invalid; 404 không thấy/ngoài scope; 409 ACTIVE_PLAN_EXISTS hoặc INVALID_STATE |
| GET `/plans/{id}` | Plan read DTO + revisions/pauses/audit; pause.effectiveTo là resumedAt hoặc endedAt, có thể null | read; phân trang từng history riêng; 404 không phân biệt không tồn tại/ngoài scope |
| PATCH `/plans/{id}` | Gửi subset name/anchorDate/interval/checklist **không rỗng** + reason/version/revision; không gửi assetId | manage và ACTIVE, asset còn hợp lệ. Name-only không tạo revision lịch; no-op không tăng version/revision hoặc thêm audit. 409 stale refresh; state/debt/unknown không retry mù |
| POST `/plans/{id}/pause` | reason, expectedVersion, expectedRevisionNo; response 200 PAUSED | manage + ACTIVE; IN_PROGRESS chặn. Giữ due/overdue obligations, chỉ hủy future unstarted work và đánh dấu NA theo policy |
| POST `/plans/{id}/resume` | Cùng command; response 200 ACTIVE chỉ khi xử lý đầy đủ | manage + PAUSED; **đồng bộ**, không pending/job/polling API. Giữ lịch sử NA/CANCELLED, không revive; rollback toàn bộ khi incomplete/UNKNOWN/budget |
| POST `/plans/{id}/end` | Cùng command; response 200 ENDED, endedAt/endReason | manage + ACTIVE/PAUSED và đủ điều kiện server; còn OPEN due/overdue, virtual debt, CANCELLED-only debt hoặc PERIODIC IN_PROGRESS thì chặn; UNKNOWN cũng chặn. Không reopen ENDED |
| GET `/periods` | dueDate/status/dueStatus, revision/sequence/occurrence, checklist, nullable identity/work/asset; pagination và root queryWindow | read; phối hợp API projection, không tự tính lịch hoặc dựng IDs |
| GET `/periods/{id}` | persisted period + currentWork nullable; cancelledWorks history có page riêng | read, chỉ gọi khi id thật khác null; không gọi bằng logicalIdentity |
| GET `/assets` | planStatus, nextDueDate, nextFutureDueDate, dueStatus, hasOutstandingObligations, optional asset | read; NO_PLAN là không có open plan, kể cả đã từng ENDED; PAUSED vẫn có thể OVERDUE |
| GET `/progress` | queryWindow, total/planned/completed/notApplicable/completionRate/statusCounts | progress.read độc lập; aggregate toàn bộ matching scoped population/window, không page hiện tại |

### Version, lịch sử và ngày đến hạn

Lấy `version` (string) và `revisionNo` (integer) từ response mới nhất. Gửi thành `expectedVersion`/`expectedRevisionNo`; không tự tăng hoặc suy revision ở FE. Refetch sau mutation để có read metrics, histories, periods/assets/progress mới; mutation chỉ trả whitelist Plan DTO, không metrics/proof/generation/checkpoint/operation objects. Scheduler có thể thay đổi period/work/cursor mà **không tăng business version/revision**, nên không dùng version làm cache key duy nhất của toàn bộ trang.

Calendar/checklist adjustment giữ completed/frozen/NA identities và CANCELLED history; FE không remap occurrence. Engine xử lý cuối tháng/năm nhuận. Retained/virtual obligations không biến mất khi Pause hoặc khi không có work hiện tại. `CANCELLED` là trạng thái lịch sử work, **không** COMPLETED. `NOT_APPLICABLE` là kỳ không áp dụng, không được cộng completed. UI chỉ gợi ý enable/disable; kể cả snapshot có vẻ đủ điều kiện End, Backend vẫn là nơi kiểm tra toàn bộ obligations và concurrency.

### Kỳ dự kiến và các DTO liên quan

`isProjected:true` là occurrence chưa materialize; `id`, `periodCode`, `workId` đều null. `logicalIdentity={planId,revisionNo,sequenceNo,occurrenceIndex}` dùng để mô tả logical position hiện hành, không là PK/capability hoặc guarantee identity qua schedule edit. FE không tạo fake ID; chỉ hiện nút chi tiết kỳ khi có persisted `id`. GET không materialize và không ghi business data. Stored row thay projected row cùng position, không cộng cả hai.

`currentWork` chỉ summary: id, workCode, status, dueDate, createdAt, cancelledAt, cancelReason; có thể null. `cancelledWorks` giữ lịch sử hủy, không là completion evidence. Audit giữ action/entityType/entityId/actorId nullable/beforeData/afterData/reason/createdAt; snapshot JSON là lịch sử opaque, không để FE tự dựng business state.

Asset summary chọn open plan ACTIVE/PAUSED: NO_PLAN có planId và next dates null, outstanding false. `nextDueDate` là earliest outstanding occurrence toàn lịch, `nextFutureDueDate` là next future riêng; chúng không bị giới hạn bởi window progress hiện tại. `dueStatus` của asset có thể null nếu open plan không còn occurrence phù hợp. Không yêu cầu progress window hiện tại phản ánh mọi historical debt toàn lịch.

Progress: `total=sum(statusCounts)`, `planned=total−notApplicable`, `completed=statusCounts.COMPLETED`, completionRate phần trăm làm tròn hai chữ số, 0 khi planned=0. Có sáu counts NOT_DUE/UPCOMING/DUE/OVERDUE/COMPLETED/NOT_APPLICABLE. FE sử dụng response, không tính lại từ period page hoặc work status.

## 4. Loading, empty state và lỗi

Trong khi gửi mutation, disable nút gửi lặp ở giao diện; không tự replay sau lỗi mạng. Thành công thì refetch; empty list là dữ liệu hợp lệ trong quyền/filter/window hiện tại, không đồng nghĩa mọi asset NO_PLAN. Tách loading, empty và error; không dùng dữ liệu page cũ làm tổng mới khi request thất bại. Các requests riêng biệt không bảo đảm cùng snapshot; refresh khi filter, scope/custodian hoặc dữ liệu thay đổi.

Error envelope: `{success:false,message,error:{code,field,details}}`; không phụ thuộc nguyên văn message để phân nhánh. Technical errors đã sanitize, không trông chờ SQL/internal detail.

| HTTP / code | FE cần làm |
| --- | --- |
| 400 VALIDATION_ERROR | Kiểm tra ID/date/query/body/checklist/window. Budget error có thể `field:"filters",details:{budget:"PLANS"|"METADATA"|"OCCURRENCES"}`; không có partial totals. Core errors khác có thể field/details null |
| 400 MALFORMED_JSON / INVALID_CONTENT_LENGTH | Sửa serialization/header; không tự gửi lại cùng payload lỗi |
| 401 AUTH_REQUIRED / AUTH_INVALID_TOKEN | Yêu cầu đăng nhập lại; không tự replay mutation |
| 403 FORBIDDEN | Thiếu/quyền hết hiệu lực hoặc role ceiling; báo không đủ quyền; không tự đổi role/grant |
| 404 MAINTENANCE_NOT_FOUND | Không khả dụng trong phạm vi truy cập; không suy ra resource có tồn tại |
| 409 ACTIVE_PLAN_EXISTS | Asset đã có ACTIVE/PAUSED plan; refresh danh sách phù hợp |
| 409 REVISION_CONFLICT | Refetch version/revision và để người dùng review trước thao tác lại |
| 409 INVALID_STATE | Có thể lifecycle conflict, retired/in-progress/debt hoặc incomplete/UNKNOWN synchronous operation; không tự retry mọi 409, không coi đã ACTIVE/ENDED |
| 413 PAYLOAD_TOO_LARGE / 415 UNSUPPORTED_MEDIA_TYPE | Giảm body/đổi media type; không thay Backend limits |
| 500 INTERNAL_SERVER_ERROR | Thông báo lỗi an toàn; refresh xác minh trạng thái sau uncertainty trước khi thao tác tiếp |
| 503 DATABASE_UNAVAILABLE / AUTH_NOT_CONFIGURED / AUTH_PROVIDER_UNAVAILABLE / AUTHORIZATION_NOT_CONFIGURED | Hạ tầng/config/auth unavailable; báo tạm thời chưa sử dụng được, vận hành kiểm tra safe code |

**Không cam kết mọi database outage trả 503.** MVP04 quan sát hot pool trả sanitized 500 hoặc transport failure không có HTTP response; cold-client availability fallback chỉ map các trường hợp SDK cụ thể. Không coi timeout/mất mạng là xác nhận mutation rollback hoặc thành công; đọc lại trạng thái khi hệ thống phục hồi.

## 5. Postman: import, fixture và chạy an toàn

1. Import [Maintenance collection](../../postman/Maintenance-API.postman_collection.json) và [IPS shared template](../../postman/IPS-Shared.template.json). Dùng cùng environment với các collection khác. Nếu đã có file local dùng thực thì chỉ bổ sung các key mới trống; không ghi đè hoặc export credentials. Không cần plan trả phí.
2. `baseUrl` mặc định localhost; **localhost không chứng minh Backend đang nối DB cô lập**. Chỉ dùng stage12 exact #1–#12/runtime profile đã verify cho mutation. File template giữ mọi email/password/token và Maintenance ID/version/date trống. Điền `authEmail/authPassword` ở giá trị local để shared script tự login/cache; hoặc `autoLogin=false` với accessToken local. Không đưa password/JWT/refresh token/database URL/service-role key vào Git.
3. Đọc từng request trong các folder đọc với planId/periodId/assetId có thật và quyền/scope hợp lệ. `fromDate/toDate` là DATE thực trong cùng window; không để một đầu rỗng. projected-only page không có persisted ID thì không chạy period detail, không fake ID.
4. Chỉ sau khi xác nhận DB cô lập được phép ghi, bật `allowWriteTests=true`, `databaseIsolatedConfirmed=true`, `testTarget=isolated-test` và `isolatedTestBaseUrl` khớp baseUrl loopback. Thiếu bất kỳ điều kiện nào, shared script SKIP; **SKIP không PASS**. Không bật các cờ này để chạy Backend đang nối Supabase.
5. Chạy toàn collection đúng thứ tự chỉ khi đã chuẩn bị đủ fixture ở bảng dưới. Create → reads/update → Pause/Resume → End fixture riêng → periods/assets/progress → negatives. Sau mutation scripts chỉ capture response thành công; request fail/assertion fail giữ nguyên FAIL. Chạy lại create trên cùng asset có open plan sẽ 409, không coi là positive PASS; chuẩn bị fixture mới hoặc chỉ chạy folder cần kiểm tra.

| Biến/profile local | Chuẩn bị |
| --- | --- |
| assetId, anchorDate | Asset hợp lệ chưa có open plan. E2E dùng DAY1 với anchor D−1 để first due=D; tự chọn theo business date, không dùng timestamp hoặc ngày ví dụ cũ |
| planId, expectedVersion, expectedRevisionNo | Create capture; get detail/mutation cập nhật. Version string; expectedRevisionNo đặt biến string nhưng **body JSON không bọc placeholder bằng dấu ngoặc kép**, wire phải là integer |
| periodId | Capture persisted ID khác null từ list; không có persisted row thì cần fixture đúng, không tạo SQL/manual public endpoint để vượt test |
| fromDate, toDate | E2E chọn D..D+7 để có retained work/kỳ sau Pause/Resume; API hỗ trợ tối đa366 ngày |
| endPlanId, endExpectedVersion, endExpectedRevisionNo | **Fixture riêng** ACTIVE/PAUSED không due/overdue/virtual/CANCELLED debt hoặc IN_PROGRESS và complete context. Không giả định plan vừa create có thể End. End script chỉ cập nhật các biến end, không ghi đè planId/version luồng chính |
| debtPlanId, debtExpectedVersion, debtExpectedRevisionNo | Fixture riêng còn outstanding debt, End phải 409 INVALID_STATE |
| adminEmail/adminPassword hoặc adminToken | Actor không có maintenance.read để ca thiếu quyền trả403; ADMIN không bypass |
| outsideScopeEmail/outsideScopePassword hoặc otherUserToken | Actor có maintenance.read nhưng scope không chứa planId chính, để404 đúng nguyên nhân scope |

24 requests: 11 positive +13 negative (missing/invalid token, permission, scope, canonical ID/date/pagination/window, duplicate open plan, stale version, invalid transition, End debt, unknown field). Mỗi request có method/URL/header/query/body nếu cần, mô tả, saved response giả lập và exact status/basic assertions. Shared scripts không provision tài khoản/quyền, không gọi execution/results APIs và không tự thay actor để làm test PASS. Thiếu fixture dừng/skip có lý do; không tự seed vào shared environment.

Tái lập kiểm chứng local: `node tests/maintenance/documentation-mvp-runner.mjs`. Runner tái sử dụng HTTP fixture/actual Bearer resolver và PostgreSQL stage12, chạy Newman hiện hữu nếu được cài sẵn, token test chỉ trong bộ nhớ rồi cleanup. Không cài dependency, không đọc `.env`/environment local, không ghi Supabase. Nếu máy không có Newman thì không tự cài; ghi NOT RUN và dùng focused static/API harness verification, không tuyên bố collection executed E2E. Kết quả thực tế của lượt bàn giao ghi trong [MVP05 report](../reports/MAINTENANCE-MVP-05-DOCUMENTATION.md).

## 6. Vận hành Scheduler local

Scheduler CLI server-side, không do FE gọi. Sinh PERIODIC/UNASSIGNED trước hạn **7 ngày inclusive**, catch-up nghĩa vụ đủ điều kiện, không sinh trùng khi rerun và không cấp quyền/thực hiện work. PAUSED/ENDED/ineligible/live Resume operation bị skip theo policy; CANCELLED history không được replacement hoặc tính complete. COMPLETE của generation sweep không có nghĩa mọi nghĩa vụ đã hoàn thành.

Chỉ cho exact **local stage12**, loopback 127.0.0.1:54329, database/data-directory marker/system identifier và schema/profile hashes được verifier chấp nhận. Runtime là `ips_app_runtime_v1` non-owner/NOSUPERUSER/NOBYPASSRLS/NOINHERIT/no owner membership. Cấu hình rõ ở process environment, không fallback DATABASE_URL/shared database:

- `MAINTENANCE_RESUME_REVIEW_DATABASE_URL`: inspection identity của **cluster test cô lập**, chỉ phục vụ preflight; không dùng làm business credential.
- `MAINTENANCE_RESUME_REVIEW_RUNTIME_URL`: đúng dedicated runtime của cùng target.
- `MAINTENANCE_RESUME_REVIEW_DATA_DIR`: đúng owned data directory có marker do tooling local đã xác minh.

Không sao chép URL/credentials vào docs hoặc Postman. Fixture tự cleanup sau tests, không lấy URL trong evidence làm cluster vận hành còn tồn tại. Tài liệu này không tạo/provision cluster, role, migration hoặc scheduled job.

```text
node scripts/run-maintenance-scheduler.mjs --help
node scripts/run-maintenance-scheduler.mjs --page-size 50 --batch-slots 100 --run-slots 2000 --max-plans 200 --run-ms 120000 --retries 1
```

| Option | Default / range |
| --- | --- |
| --page-size | 50 / 1..50 candidates/page |
| --batch-slots | 100 / 1..100 logical positions/plan batch |
| --run-slots | 2000 / 1..2000 logical positions/invocation |
| --max-plans | 200 / 1..200 candidates/invocation |
| --run-ms | 120000 / 1..120000ms, soft budget trước batch mới |
| --retries | 1 / 0..1 transient retry/plan |
| --state | Tùy chọn file `.json` trực tiếp trong `archive/maintenance-scheduler-state`; không traversal/symlink/đường dẫn bất kỳ |

| Status | Exit | Hành động |
| --- | ---: | --- |
| COMPLETE | 0 | Sweep sạch trong discovery quan sát; chạy tiếp theo lịch, không suy ra không còn business debt |
| HAS_BACKLOG | 2 | Chạy bổ sung hữu hạn với cùng checkpoint sau khi xem budget/counters; không tự xóa cursor |
| PARTIAL_FAILURE | 3 | Independent plans có thể đã commit; giữ checkpoint/pending retry, điều tra safe planId/code và nguyên nhân, rồi chạy tiếp phù hợp |
| STOPPED | 1 | Guard/config/catalog/checkpoint lỗi trước hoặc trong vận hành; không bỏ guard, không dùng owner fallback |

Checkpoint lưu atomic sau committed batch, có binding stage/host/port/database/systemIdentifier/migration checksums/profile; crash sau commit replay an toàn từ persisted cursor. Giữ discovery continuation và failure qua sweep, không báo COMPLETE khi còn pending retry. File corrupt/mismatch/lock phải được điều tra, không sửa hand-crafted checkpoint để vượt preflight. Chỉ retry serialization/deadlock rollback-safe trong số lần cho phép; FK/CHECK/ACL không được retry như transient hoặc bỏ qua. Không guarantee lặp vô hạn giải quyết UNKNOWN/metadata overflow.

**Lịch đề xuất: 00:05 UTC+7**, chưa provision. Khi backlog có thể chạy thêm invocation với cùng binding/state sau kiểm tra vận hành; soft budget có thể bị vượt bởi batch đang chạy vốn có transaction timeout riêng. Production scheduler provisioning/deployment approval vẫn ngoài phạm vi.

## 7. Giới hạn và readiness

Complete metadata cap5000, matching plans cap1000, projection cap50000, window366 ngày là technical guards, không BA lifetime caps. Overflow không partial data/totals hoặc fake success; giảm filter/window phù hợp, nhưng **thu hẹp page/window không giải quyết plan đã vượt complete-metadata cap**. Chưa arbitrary-history scalability.

Lifecycle đồng bộ hiện có max512 steps, max200 new period/work pairs, max1000 future effects, max8MiB audit payload, 25s operation budget, 10s statement timeout và 30s transaction timeout. Vượt operating envelope rollback, không partial ACTIVE/ENDED hoặc durable progress; không hứa retry sẽ tiến triển. Các con số không thay business Q1–Q7 hoặc acceptance đang mở.

Workspace production build **FAIL** theo MVP04: 31 TS2344 diagnostics trên25 existing route files ngoài Maintenance, Context typing incompatibility; không Maintenance route trong diagnostics. Đề xuất task kỹ thuật riêng, không tắt Next route type validation. `SEC-03/DEP-01/DB-03 BLOCKED`; shared deployment NOT AUTHORIZED; Permission Admin historical5 PASS/9 FAIL, Dedicated Client deferred to DEP-01. D-B01–D-B04 deferred delivery, E-A01/E-W01/STEP05-GATE-01 OPEN. Không tuyên bố toàn hệ thống hoặc production ready.

## 8. Checklist FE cần xác nhận

- [ ] Request/response schemas và ba permissions độc lập/Data Scope.
- [ ] Version string/revision integer, refetch sau mutation/Scheduler refresh.
- [ ] Lifecycle 409/debt/incomplete handling, không auto retry mọi conflict.
- [ ] Projected identity nullable, chỉ persisted ID mới gọi detail.
- [ ] Pagination toàn bộ và từng history; queryWindow inclusive.
- [ ] Asset NO_PLAN/PAUSED/outstanding và progress aggregate semantics.
- [ ] Loading/empty/401/403/404/500/503/transport uncertainty UX.

Trạng thái vẫn **FE_ACK_PENDING**, không FE_APPROVED. Backend không triển khai giao diện trong MVP05.

## Ví dụ 11 operations

JSON responses đầy đủ lấy từ OpenAPI chung (dữ liệu giả lập, không phải bản ghi production). Request path IDs `1001`/`4001`, asset `2001` phải được thay bằng ID của fixture thực. Ví dụ create dùng D=2026-12-24; ngày khác phải điều chỉnh anchor để Q6 hợp lệ. Lifecycle examples là các fixture trạng thái khác nhau, không ghép máy móc thành một chuỗi với cùng version.

<details>
<summary>GET /api/maintenance/plans — Danh sách kế hoạch</summary>

Quyền: `maintenance.read`. Enable/disable và lỗi theo bảng chức năng/mục 4.

```text
GET /api/maintenance/plans?page=1&limit=20
Authorization: Bearer <accessToken>
```

Response HTTP 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "1001",
      "assetId": "2001",
      "planCode": "MP-EXAMPLE",
      "name": "Kế hoạch bảo trì",
      "status": "ACTIVE",
      "version": "1",
      "revisionNo": 1,
      "anchorDate": "2026-12-23",
      "intervalValue": 1,
      "intervalUnit": "DAY",
      "checklist": [
        {
          "key": "inspect",
          "label": "Kiểm tra định kỳ",
          "required": true,
          "measurementRequired": false
        }
      ],
      "createdBy": "3001",
      "updatedBy": "3001",
      "createdAt": "2026-12-24T00:00:00.000Z",
      "updatedAt": "2026-12-24T00:00:00.000Z",
      "endedAt": null,
      "endReason": null,
      "nextDueDate": "2026-12-24",
      "dueStatus": "DUE",
      "nextFutureDueDate": "2026-12-25",
      "hasOutstandingObligations": true,
      "asset": null
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

</details>

<details>
<summary>POST /api/maintenance/plans — Tạo kế hoạch</summary>

Quyền: `maintenance.plan.manage`. Enable/disable và lỗi theo bảng chức năng/mục 4.

```text
POST /api/maintenance/plans
Authorization: Bearer <accessToken>
```

Request body (`application/json`):

```json
{
  "assetId": "2001",
  "name": "Kế hoạch bảo trì",
  "anchorDate": "2026-12-23",
  "intervalValue": 1,
  "intervalUnit": "DAY",
  "checklist": [
    {
      "key": "inspect",
      "label": "Kiểm tra định kỳ",
      "required": true,
      "measurementRequired": false
    }
  ]
}
```

Response HTTP 201:

```json
{
  "success": true,
  "message": "Tạo kế hoạch thành công.",
  "data": {
    "id": "1001",
    "assetId": "2001",
    "planCode": "MP-EXAMPLE",
    "name": "Kế hoạch bảo trì",
    "status": "ACTIVE",
    "version": "1",
    "revisionNo": 1,
    "anchorDate": "2026-12-23",
    "intervalValue": 1,
    "intervalUnit": "DAY",
    "checklist": [
      {
        "key": "inspect",
        "label": "Kiểm tra định kỳ",
        "required": true,
        "measurementRequired": false
      }
    ],
    "createdBy": "3001",
    "updatedBy": "3001",
    "createdAt": "2026-12-24T00:00:00.000Z",
    "updatedAt": "2026-12-24T00:00:00.000Z",
    "endedAt": null,
    "endReason": null
  }
}
```

</details>

<details>
<summary>GET /api/maintenance/plans/{id} — Chi tiết kế hoạch và lịch sử</summary>

Quyền: `maintenance.read`. Enable/disable và lỗi theo bảng chức năng/mục 4.

```text
GET /api/maintenance/plans/1001
Authorization: Bearer <accessToken>
```

Response HTTP 200:

```json
{
  "success": true,
  "message": "Thao tác thành công",
  "data": {
    "id": "1001",
    "assetId": "2001",
    "planCode": "MP-EXAMPLE",
    "name": "Kế hoạch bảo trì",
    "status": "ACTIVE",
    "version": "1",
    "revisionNo": 1,
    "anchorDate": "2026-12-23",
    "intervalValue": 1,
    "intervalUnit": "DAY",
    "checklist": [
      {
        "key": "inspect",
        "label": "Kiểm tra định kỳ",
        "required": true,
        "measurementRequired": false
      }
    ],
    "createdBy": "3001",
    "updatedBy": "3001",
    "createdAt": "2026-12-24T00:00:00.000Z",
    "updatedAt": "2026-12-24T00:00:00.000Z",
    "endedAt": null,
    "endReason": null,
    "nextDueDate": "2026-12-24",
    "dueStatus": "DUE",
    "nextFutureDueDate": "2026-12-25",
    "hasOutstandingObligations": true,
    "asset": null,
    "revisions": {
      "data": [
        {
          "id": "6001",
          "revisionNo": 1,
          "anchorDate": "2026-12-23",
          "intervalUnit": "DAY",
          "intervalValue": 1,
          "effectiveFrom": "2026-12-23",
          "effectiveSequenceNo": 1,
          "firstOccurrenceIndex": 1,
          "checklist": [
            {
              "key": "inspect",
              "label": "Kiểm tra định kỳ",
              "required": true,
              "measurementRequired": false
            }
          ],
          "reason": "Initial plan",
          "createdBy": "3001",
          "createdAt": "2026-12-24T00:00:00.000Z"
        }
      ],
      "pagination": {
        "page": 1,
        "limit": 20,
        "total": 1,
        "totalPages": 1
      }
    },
    "pauses": {
      "data": [],
      "pagination": {
        "page": 1,
        "limit": 20,
        "total": 0,
        "totalPages": 0
      }
    },
    "audit": {
      "data": [
        {
          "id": "7001",
          "entityType": "PLAN",
          "entityId": "1001",
          "action": "CREATE_PLAN",
          "actorId": "3001",
          "beforeData": null,
          "afterData": {
            "name": "Kế hoạch bảo trì"
          },
          "reason": null,
          "createdAt": "2026-12-24T00:00:00.000Z"
        }
      ],
      "pagination": {
        "page": 1,
        "limit": 20,
        "total": 1,
        "totalPages": 1
      }
    }
  }
}
```

</details>

<details>
<summary>PATCH /api/maintenance/plans/{id} — Điều chỉnh kế hoạch</summary>

Quyền: `maintenance.plan.manage`. Enable/disable và lỗi theo bảng chức năng/mục 4.

```text
PATCH /api/maintenance/plans/1001
Authorization: Bearer <accessToken>
```

Request body (`application/json`):

```json
{
  "name": "Kế hoạch đã điều chỉnh",
  "reason": "Điều chỉnh tên",
  "expectedVersion": "1",
  "expectedRevisionNo": 1
}
```

Response HTTP 200:

```json
{
  "success": true,
  "message": "Thao tác thành công",
  "data": {
    "id": "1001",
    "assetId": "2001",
    "planCode": "MP-EXAMPLE",
    "name": "Kế hoạch đã điều chỉnh",
    "status": "ACTIVE",
    "version": "2",
    "revisionNo": 1,
    "anchorDate": "2026-12-23",
    "intervalValue": 1,
    "intervalUnit": "DAY",
    "checklist": [
      {
        "key": "inspect",
        "label": "Kiểm tra định kỳ",
        "required": true,
        "measurementRequired": false
      }
    ],
    "createdBy": "3001",
    "updatedBy": "3001",
    "createdAt": "2026-12-24T00:00:00.000Z",
    "updatedAt": "2026-12-24T00:05:00.000Z",
    "endedAt": null,
    "endReason": null
  }
}
```

</details>

<details>
<summary>POST /api/maintenance/plans/{id}/pause — Tạm dừng kế hoạch</summary>

Quyền: `maintenance.plan.manage`. Enable/disable và lỗi theo bảng chức năng/mục 4.

```text
POST /api/maintenance/plans/1001/pause
Authorization: Bearer <accessToken>
```

Request body (`application/json`):

```json
{
  "reason": "Thao tác theo kế hoạch",
  "expectedVersion": "1",
  "expectedRevisionNo": 1
}
```

Response HTTP 200:

```json
{
  "success": true,
  "message": "Thao tác thành công",
  "data": {
    "id": "1001",
    "assetId": "2001",
    "planCode": "MP-EXAMPLE",
    "name": "Kế hoạch bảo trì",
    "status": "PAUSED",
    "version": "2",
    "revisionNo": 1,
    "anchorDate": "2026-12-23",
    "intervalValue": 1,
    "intervalUnit": "DAY",
    "checklist": [
      {
        "key": "inspect",
        "label": "Kiểm tra định kỳ",
        "required": true,
        "measurementRequired": false
      }
    ],
    "createdBy": "3001",
    "updatedBy": "3001",
    "createdAt": "2026-12-24T00:00:00.000Z",
    "updatedAt": "2026-12-24T00:00:00.000Z",
    "endedAt": null,
    "endReason": null
  }
}
```

</details>

<details>
<summary>POST /api/maintenance/plans/{id}/resume — Tiếp tục kế hoạch đồng bộ</summary>

Quyền: `maintenance.plan.manage`. Enable/disable và lỗi theo bảng chức năng/mục 4.

```text
POST /api/maintenance/plans/1001/resume
Authorization: Bearer <accessToken>
```

Request body (`application/json`):

```json
{
  "reason": "Thao tác theo kế hoạch",
  "expectedVersion": "1",
  "expectedRevisionNo": 1
}
```

Response HTTP 200:

```json
{
  "success": true,
  "message": "Thao tác thành công",
  "data": {
    "id": "1001",
    "assetId": "2001",
    "planCode": "MP-EXAMPLE",
    "name": "Kế hoạch bảo trì",
    "status": "ACTIVE",
    "version": "2",
    "revisionNo": 1,
    "anchorDate": "2026-12-23",
    "intervalValue": 1,
    "intervalUnit": "DAY",
    "checklist": [
      {
        "key": "inspect",
        "label": "Kiểm tra định kỳ",
        "required": true,
        "measurementRequired": false
      }
    ],
    "createdBy": "3001",
    "updatedBy": "3001",
    "createdAt": "2026-12-24T00:00:00.000Z",
    "updatedAt": "2026-12-24T00:00:00.000Z",
    "endedAt": null,
    "endReason": null
  }
}
```

</details>

<details>
<summary>POST /api/maintenance/plans/{id}/end — Kết thúc kế hoạch</summary>

Quyền: `maintenance.plan.manage`. Enable/disable và lỗi theo bảng chức năng/mục 4.

```text
POST /api/maintenance/plans/1001/end
Authorization: Bearer <accessToken>
```

Request body (`application/json`):

```json
{
  "reason": "Thao tác theo kế hoạch",
  "expectedVersion": "1",
  "expectedRevisionNo": 1
}
```

Response HTTP 200:

```json
{
  "success": true,
  "message": "Thao tác thành công",
  "data": {
    "id": "1001",
    "assetId": "2001",
    "planCode": "MP-EXAMPLE",
    "name": "Kế hoạch bảo trì",
    "status": "ENDED",
    "version": "2",
    "revisionNo": 1,
    "anchorDate": "2026-12-23",
    "intervalValue": 1,
    "intervalUnit": "DAY",
    "checklist": [
      {
        "key": "inspect",
        "label": "Kiểm tra định kỳ",
        "required": true,
        "measurementRequired": false
      }
    ],
    "createdBy": "3001",
    "updatedBy": "3001",
    "createdAt": "2026-12-24T00:00:00.000Z",
    "updatedAt": "2026-12-24T00:00:00.000Z",
    "endedAt": "2026-12-24T00:00:00.000Z",
    "endReason": "Thao tác theo kế hoạch"
  }
}
```

</details>

<details>
<summary>GET /api/maintenance/periods — Danh sách kỳ thực và kỳ dự kiến</summary>

Quyền: `maintenance.read`. Enable/disable và lỗi theo bảng chức năng/mục 4.

```text
GET /api/maintenance/periods?from=2026-12-24&to=2026-12-24
Authorization: Bearer <accessToken>
```

Response HTTP 200:

```json
{
  "success": true,
  "data": [
    {
      "id": "4001",
      "periodCode": "PER-EXAMPLE",
      "planId": "1001",
      "assetId": "2001",
      "revisionNo": 1,
      "sequenceNo": 1,
      "occurrenceIndex": 1,
      "logicalIdentity": {
        "planId": "1001",
        "revisionNo": 1,
        "sequenceNo": 1,
        "occurrenceIndex": 1
      },
      "isProjected": false,
      "dueDate": "2026-12-24",
      "status": "OPEN",
      "dueStatus": "DUE",
      "workId": "5001",
      "checklist": [
        {
          "key": "inspect",
          "label": "Kiểm tra định kỳ",
          "required": true,
          "measurementRequired": false
        }
      ],
      "asset": null
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  },
  "queryWindow": {
    "from": "2026-12-24",
    "to": "2026-12-24"
  }
}
```

</details>

<details>
<summary>GET /api/maintenance/periods/{id} — Chi tiết kỳ đã lưu và lịch sử công việc</summary>

Quyền: `maintenance.read`. Enable/disable và lỗi theo bảng chức năng/mục 4.

```text
GET /api/maintenance/periods/4001
Authorization: Bearer <accessToken>
```

Response HTTP 200:

```json
{
  "success": true,
  "message": "Thao tác thành công",
  "data": {
    "id": "4001",
    "periodCode": "PER-EXAMPLE",
    "planId": "1001",
    "assetId": "2001",
    "revisionNo": 1,
    "sequenceNo": 1,
    "occurrenceIndex": 1,
    "logicalIdentity": {
      "planId": "1001",
      "revisionNo": 1,
      "sequenceNo": 1,
      "occurrenceIndex": 1
    },
    "isProjected": false,
    "dueDate": "2026-12-24",
    "status": "OPEN",
    "dueStatus": "DUE",
    "workId": "5001",
    "checklist": [
      {
        "key": "inspect",
        "label": "Kiểm tra định kỳ",
        "required": true,
        "measurementRequired": false
      }
    ],
    "asset": null,
    "currentWork": {
      "id": "5001",
      "workCode": "WORK-EXAMPLE",
      "status": "UNASSIGNED",
      "dueDate": "2026-12-24",
      "createdAt": "2026-12-24T00:00:00.000Z",
      "cancelledAt": null,
      "cancelReason": null
    },
    "cancelledWorks": {
      "data": [],
      "pagination": {
        "page": 1,
        "limit": 20,
        "total": 0,
        "totalPages": 0
      }
    }
  }
}
```

</details>

<details>
<summary>GET /api/maintenance/assets — Tình trạng lịch bảo trì của tài sản</summary>

Quyền: `maintenance.read`. Enable/disable và lỗi theo bảng chức năng/mục 4.

```text
GET /api/maintenance/assets
Authorization: Bearer <accessToken>
```

Response HTTP 200:

```json
{
  "success": true,
  "data": [
    {
      "assetId": "2001",
      "planId": "1001",
      "planStatus": "ACTIVE",
      "nextDueDate": "2026-12-24",
      "nextFutureDueDate": "2026-12-25",
      "dueStatus": "DUE",
      "hasOutstandingObligations": true,
      "asset": null
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

</details>

<details>
<summary>GET /api/maintenance/progress — Tiến độ toàn bộ tập dữ liệu phù hợp</summary>

Quyền: `maintenance.progress.read`. Enable/disable và lỗi theo bảng chức năng/mục 4.

```text
GET /api/maintenance/progress?from=2026-12-24&to=2026-12-24
Authorization: Bearer <accessToken>
```

Response HTTP 200:

```json
{
  "success": true,
  "message": "Thao tác thành công",
  "data": {
    "queryWindow": {
      "from": "2026-12-24",
      "to": "2026-12-24"
    },
    "total": 1,
    "planned": 1,
    "completed": 0,
    "notApplicable": 0,
    "completionRate": 0,
    "statusCounts": {
      "NOT_DUE": 0,
      "UPCOMING": 0,
      "DUE": 1,
      "OVERDUE": 0,
      "COMPLETED": 0,
      "NOT_APPLICABLE": 0
    }
  }
}
```

</details>

