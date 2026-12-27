# API công việc và kết quả bảo trì

Base path: `/api/maintenance`. Tất cả operations cần `Authorization: Bearer <accessToken>` được xác minh qua resolver hiện có; không có `x-user-id` hoặc ADMIN bypass. Base URL do môi trường kiểm thử cung cấp; không mặc định máy chủ localhost dùng database cô lập.

Có 17 operations Work/Inspection/Result và 11 operations kế hoạch/kỳ. Trên DB local stage 15, `REPAIR_REQUIRED` lưu riêng phát hiện để chuyển sửa chữa sau. Start, Continue, PASSED và FOLLOW_UP vẫn cần trạng thái Repair được xác minh. Inbox hỗ trợ NT-BT-04–07 và NT-BT-08 giai đoạn ghi nhận khi bật cấu hình local. Tiếp nhận, recheck và Common Asset Assessment đang chờ Owner. [API kế hoạch/kỳ](MAINTENANCE-API-INTEGRATION.md).

Wire schemas và ví dụ body nằm trong nhóm Maintenance tại `/api/docs` hoặc bản YAML. [OpenAPI](openapi.yaml), [Postman Work/Result](../../postman/Maintenance-Work-Result-API.postman_collection.json), [Bàn giao kiểm thử Frontend](#8-bàn-giao-kiểm-thử-frontend).

## 1. Quyền và dữ liệu

Permission dưới đây có prefix `maintenance.`; role ceiling không tự cấp grants.

| API | Quyền | Input chính | Kết quả khi đủ điều kiện |
| --- | --- | --- | --- |
| GET `/inspections` | work.read | assetId, from/to, page/limit | Danh sách inspection theo visibility |
| POST `/inspections` | inspection.create | assetId, observedAt, observation, measurements?, finding, requestKey | 201 mới / 200 exact replay |
| GET `/inspections/{id}` | work.read | ID | Inspection; REPAIR_NEEDED trả repairHandoffStatus=UNAVAILABLE, chưa chuyển sửa chữa |
| GET `/works` | work.read | assetId, source, status, assignedTo, q, departmentId, locationId, categoryId, from/to, page/limit, include=asset | Danh sách Work theo visibility |
| POST `/works` | work.create | inspectionId, dueDate, checklist, reason, requestKey | CONDITION Work từ MAINTENANCE_NEEDED; 201/200 replay |
| GET `/works/{id}` | work.read | auditPage/auditLimit, include=asset | Work, version, repairStatus/blockReasons, audit phân trang |
| PATCH `/works/{id}/assignment` | work.assign | assignedTo, expectedWorkVersion, reason | Phân công/đổi người trước start; 200 |
| POST `/works/{id}/cancel` | work.cancel | expectedWorkVersion, reason | Hủy trước start, giữ Period và history; 200 |
| POST `/periods/{id}/replacement` hoặc `/periods/{id}/replacement-work` | work.replace | cancelledWorkId, expectedWorkVersion của Work cũ, reason, requestKey | PERIODIC Work mới đúng kỳ, 201/200 replay dùng chung giữa hai đường dẫn |
| POST `/works/{id}/start` | work.execute | expectedWorkVersion, recheckEvidence? | BLOCKED: production dependency UNKNOWN |
| POST `/works/{id}/continue` | work.execute | expectedWorkVersion, recheckEvidence | BLOCKED: production dependency UNKNOWN |
| POST `/works/{id}/results` | result.create **và** work.execute cho lần ghi mới | Idempotency-Key header, Result body | `REPAIR_REQUIRED` lưu phát hiện 201 trên stage 15; replay hợp lệ 200. PASSED/FOLLOW_UP cần Repair được xác minh |
| GET `/works/{id}/results` | work.read | Work ID và bộ lọc lịch sử bên dưới | Lịch sử của Work, mới đến cũ |
| GET `/results/{id}` | work.read | Result ID | Chi tiết và thông tin liên kết Work/Kỳ |
| GET `/assets/{id}/history` | work.read | Asset ID và bộ lọc lịch sử bên dưới | Lịch sử kết quả theo tài sản |
| GET `/results` | work.read | **workId hoặc assetId**, from/to, page/limit | Kết quả bất biến và resolution links |

NVKT đọc Work trong asset scope **và** (được giao hoặc CONDITION do mình tạo). Creator không tự có quyền execute/result; các mutation đó bắt buộc đúng assignee. NVQLTS điều phối và đọc theo grants/scope; NQL chỉ đọc; NPT chỉ SELF theo người phụ trách asset hiện tại. Role kép được ghép theo issuing role, không dùng một manager grant hẹp để mở rộng visibility của NVKT ALL.

Assignment kiểm người nhận active, có auth mapping và effective NVKT work.execute grant bao phủ asset. Không tự cấp quyền, ALL hoặc chọn người thay thế. `include=asset` chỉ ở Work list/detail, trả projection id/assetCode/assetName khi đủ asset.read độc lập; thiếu quyền trả asset:null.

## 2. Validation và DTO

- ID/version là positive canonical BIGINT **string** (tối đa 9223372036854775807); không gửi number, leading zero, dấu cộng hoặc dạng khoa học. Plan version/revision và Work version là các concurrency tokens khác nhau.
- Query/body strict whitelist; query trùng bị từ chối. List mặc định page=1/limit=20, tối đa page=100000/limit=100; auditPage/auditLimit độc lập. `from ≤ to`; ngày YYYY-MM-DD hợp lệ. Work filter theo dueDate; inspection theo observedAt, Result theo performedAt; ngày lịch theo UTC+7, to bao gồm cả ngày đó.
- Trường văn bản có ký tự null `U+0000` trả `400 VALIDATION_ERROR`, gồm nội dung ghi nhận, nhãn checklist và từ khóa tìm kiếm.
- Body tối đa 256 KiB, đối tượng JSON; actor/subject/createdBy/status/completedAt không do client gửi. Timestamp thực tế có offset hoặc Z, không ở tương lai; performedAt trong khoảng startedAt..DB now.
- Checklist 1..100, keys hợp lệ/không trùng. PASSED/FOLLOW_UP nhận 1..100 items thuộc snapshot Work. Required items/measurement phải đủ theo outcome; scalar đo là text không rỗng, finite number hoặc boolean. REPAIR_REQUIRED nhận riêng mô tả phát hiện với items rỗng hoặc bỏ trường này.
- Work response chứa id/assetId/source/periodId/inspectionId/dueDate/checklist/status/version, assignment và các mốc actor/time; nullable references giữ null. Không trả requestKey/hash. Inspection có observations/measurements/finding/creator/time. Result có snapshot/items/outcome/condition/evidence/nguồn tồn tại/resolution links; mutation response thêm summary Work/Period hiện tại.
- List envelope `{success:true,data:[],pagination:{page,limit,total,totalPages}}`; detail/mutation `{success:true,message,data}`. Work detail có `audit:{data,pagination}`. Empty list trả 200, không đồng nghĩa resource ngoài scope tồn tại; detail không tìm thấy/ngoài visibility trả 404.
- Responses thành công/lỗi đều private,no-store; Pragma:no-cache; Vary:Authorization; nosniff; 401 có Bearer challenge. Không dựa nguyên văn message để xử lý nghiệp vụ.

## 3. Thao tác và retry

Inspection và CONDITION creation bắt buộc requestKey trong body; replacement dùng key riêng. Cùng creator/key và payload canonical trả lại bản ghi cũ, kể cả Work đã CANCELLED; muốn tạo lại sau hủy phải chủ động dùng key mới. Mỗi Inspection tối đa một CONDITION Work khác CANCELLED, kể cả COMPLETED. Replacement không revive Work cũ, không đổi cursor hoặc để Scheduler tự sinh lại.

Assignment/cancel/start/continue dùng expectedWorkVersion. Sau mutation/refetch lấy version mới từ server; không tự tăng ở FE. Reassignment cùng người có thể no-op. Đây là CAS/state handling, không cam kết replay 200 cho mọi command; stale retry có thể trả 409. PERIODIC yêu cầu plan ACTIVE/period OPEN và không live Resume; PAUSED không mở manual cancellation để xóa retained debt.

Result đặt key trong header, không trong body:

```http
POST /api/maintenance/works/{workId}/results
Authorization: Bearer <accessToken>
Idempotency-Key: result-request-01
Content-Type: application/json
```

```json
{
  "expectedWorkVersion": "3",
  "performedAt": "2026-12-25T10:00:00+07:00",
  "content": "Đã kiểm tra các hạng mục.",
  "items": [{"key": "inspect", "completed": true, "measurement": 12.5}],
  "outcome": "PASSED",
  "conditionAfter": "UNKNOWN",
  "updateAssetCondition": false,
  "resolutions": []
}
```

Ví dụ mô tả input với ID/version, thời gian và checklist lấy từ Work thật. Với cấu hình hiện tại, request PASSED hoặc FOLLOW_UP hợp lệ đến bước kiểm phụ thuộc trả `503 REPAIR_STATUS_UNAVAILABLE`. FOLLOW_UP yêu cầu `outstanding`.

Để ghi nhận hư hỏng từ Work `IN_PROGRESS`, dùng cùng endpoint và header với body tối thiểu sau.

```json
{
  "expectedWorkVersion": "3",
  "performedAt": "2026-12-25T10:00:00+07:00",
  "outcome": "REPAIR_REQUIRED",
  "defectDescription": "Thiết bị mất tín hiệu khi kiểm tra."
}
```

201 xác nhận đã lưu nguồn và audit cùng transaction. Result có `repairHandoffStatus=UNAVAILABLE`, `items: []`, và `conditionAfter=UNKNOWN` biểu thị chưa ghi đánh giá qua thao tác này. Work giữ `IN_PROGRESS` và trả version mới. Period và tình trạng tài sản giữ nguyên. FE hiển thị “Đã ghi nhận hư hỏng, chờ tiếp nhận sửa chữa”. Retry sau lỗi mạng giữ key và body ban đầu để lấy lại Result đã commit. Inspection `REPAIR_NEEDED` cũng trả `repairHandoffStatus=UNAVAILABLE`. Khi chưa có Repair tiếp nhận, nguồn vẫn xem được qua API lịch sử hiện hành.

`recheckEvidence` là ghi chú dạng chuỗi và vẫn là trường bắt buộc của Continue. Khi nguồn yêu cầu recheck, Backend trả `409 REPAIR_RECHECK_REQUIRED` cho tới khi có căn cứ xác minh. Phát hiện còn mở chặn thực thi bằng `409 UNRESOLVED_REPAIR_FINDING` khi trạng thái Repair đã xác minh là `CLEAR`.

Sau khi được phép tích hợp Repair, các invariants service vẫn phải giữ: FOLLOW_UP để Work IN_PROGRESS/Period OPEN; nhiều PARTIAL resolutions được phép; mỗi source chỉ đóng RESOLVED một lần; PASSED không còn nguồn tồn tại, required checklist đủ; PERIODIC hoàn thành đúng Period cùng transaction, CONDITION không hoàn thành Period. Các positive native test có CLEAR fixture chỉ kiểm invariants này.

Exact Result replay cần K=result.create/scope hiện tại, đúng assignee, cùng key và payload (kể cả expectedWorkVersion); nếu request yêu cầu condition update thì quyền đó vẫn phải còn. Replay không yêu cầu E=work.execute để chạy effect mới, không lặp repair/condition/history/completion; Work/Period summary là hiện tại. Thu hồi K vẫn chặn replay. Submission mới cần **E ∩ K**, thu hồi/hết hạn/mất scope E riêng cũng chặn.

`updateAssetCondition=true` hiện còn cần condition.update với giao scope và conditionEvidence; service chỉ SET condition_status/updated_at, kiểm đúng 1 affected row rồi append AssetHistory MAINTENANCE reference Result. Thiếu/lỗi bất kỳ effect rollback toàn transaction. Đây **chưa phải Common Asset Assessment** chống assessed_at cũ theo FR-07; không mở production nhánh này chỉ bằng cách thay adapter UNKNOWN.

## 4. Lịch sử và frontend

- Timeline Work dùng GET `/works/{id}?auditPage=1&auditLimit=20` cho audit và GET `/works/{id}/results` cho kết quả. Inspection nguồn dùng `inspectionId`.
- Lịch sử Asset dùng GET `/assets/{id}/history`. Hai API lịch sử trả `source`, `assetId`, `periodId`, `workCode`, `periodCode` và `performedByName` cùng Result DTO. `periodId` và `periodCode` là `null` đối với CONDITION. Sắp `performedAt DESC, id DESC` sau khi áp visibility và Data Scope.
- Bộ lọc lịch sử gồm `outcome`, `source`, `from`/`to` theo ngày thực hiện, `assignedTo`, `q`, `departmentId`, `locationId`, `categoryId`, `page`/`limit`. Lịch sử theo Work nhận thêm `assetId`. `q` khớp mã Work/Result tương ứng hoặc mã/tên tài sản có quyền xem. Các filter dựa trên thông tin hồ sơ cần `asset.read` độc lập và đúng scope. Count và dữ liệu dùng cùng điều kiện lọc. Parent đúng scope chưa có kết quả trả 200, `data: []`, `total: 0`. Parent ngoài phạm vi trả 404.
- GET `/results/{id}` mở chi tiết từ lịch sử bằng Result ID. POST `/works/{id}/continue` là lệnh tái sử dụng cho thao tác Resume trong thiết kế.
- Khi tải: loading riêng cho Work/history; 200 empty hiển thị chưa có dữ liệu trong filter/quyền; giữ input khi 409/503 hoặc lỗi mạng. Mutation thành công thì refetch Work/version/history. Không auto-submit lại với version mới; exact retry phải cùng key/payload sau khi kiểm tra trạng thái.
- 403 báo thiếu quyền/không đúng assignee; 404 không suy ra record có tồn tại. 409 cho tải lại và review dữ liệu. 503 Repair unavailable hiển thị đang chờ tích hợp; không thông báo đã bắt đầu/đã chuyển sửa chữa/đã hoàn thành.
- Repair status/blockReasons của detail là projection tham khảo, không là capability hoặc đầy đủ allowed actions. Mọi mutation reauthorize/revalidate phía server. QR/notification ID không cấp quyền thao tác.

## 5. Postman dùng environment chung

Import collection Work/Result và [IPS-Shared.template.json](../../postman/IPS-Shared.template.json); giữ credentials/token ở local values, không export chúng vào Git. `authEmail/authPassword` là actor NVKT; `nvqltsEmail/nvqltsPassword` dùng assignment/cancel/replacement, ADMIN test dùng `adminEmail/adminPassword`. Shared script tự login/cache theo origin và tài khoản; không nhập mật khẩu vào collection.

Workflow 26 requests cần **database stage 15 cô lập** và dữ liệu:

| Biến | Nguồn |
| --- | --- |
| baseUrl | Backend test instance được cung cấp, không đổi cấu hình Backend chung |
| assetId | Asset test active, chưa xóa, thuộc scopes của các actors |
| wrAssigneeId | Internal users.id của NVKT đủ execute grant, không phải Supabase UUID |
| wrExecutionWorkId / wrExecutionWorkVersion | Work IN_PROGRESS trong fixture cô lập đã xác minh; không tạo bằng SQL trên shared DB hoặc giả repair-clear để chuẩn bị production |
| wrResultId | Result đã lưu của Work fixture, lấy từ response lịch sử hoặc điền vào giá trị local |
| wrReplacementPeriodId / wrCancelledWorkId / wrCancelledWorkVersion | Period OPEN/plan ACTIVE và old PERIODIC Work CANCELLED thuộc cùng kỳ |
| wrRunKey / wrObservedAt | Request đầu workflow tự đặt; không đổi giữa create và replay |
| wrInspectionId / wrWorkId / wrWorkVersion | Response trước tự lưu vào environment |

Chỉ trên target đã xác nhận DB cô lập mới đặt allowWriteTests=true, databaseIsolatedConfirmed=true, testTarget=isolated-test và isolatedTestBaseUrl=baseUrl. Shared guard giữ nguyên; localhost không tự chứng minh database cô lập. Không sửa `.env` hoặc environment local để collection chạy xanh. Nếu thiếu fixture IN_PROGRESS thì không chạy trọn workflow và không báo SKIP thành PASS; có thể gọi riêng các API read/Inspection/CONDITION/assignment/cancel đủ điều kiện.

Các request Start, Continue và PASSED kiểm tra 503. Ca REPAIR_REQUIRED kiểm tra 201 và `UNAVAILABLE` trên fixture IN_PROGRESS. Fixture cục bộ cung cấp Work đang thực hiện và lịch sử kỹ thuật cho Newman. ACK và recheck của Repair thật cần kiểm thử riêng sau khi bàn giao nguồn.

## 6. Lỗi và giới hạn

| HTTP | Mã tiêu biểu | Xử lý |
| --- | --- | --- |
| 400 | VALIDATION_ERROR, MALFORMED_JSON, INVALID_CONTENT_LENGTH | Sửa query/body/key/ID/time/checklist; không gửi actor/status do client chọn |
| 401 / 403 / 404 | AUTH_REQUIRED, AUTH_INVALID_TOKEN / FORBIDDEN / MAINTENANCE_NOT_FOUND | Re-login hoặc kiểm quyền/scope/assignee; không tự cấp grants |
| 409 | WORK_VERSION_CONFLICT, INVALID_STATE, ACTIVE_WORK_EXISTS, IDEMPOTENCY_CONFLICT | Refetch và review; key cũ khác payload không được tái sử dụng |
| 409 | UNRESOLVED_RESULTS, UNRESOLVED_REPAIR_FINDING, RESULT_RESOLUTION_CONFLICT, REPAIR_OPEN, REPAIR_RECHECK_REQUIRED | Xử lý nghĩa vụ hoặc bổ sung căn cứ hợp lệ. Giữ lịch sử |
| 409 | ASSET_CONDITION_CONFLICT, CONCURRENT_MODIFICATION | Effect không đủ hoặc concurrent transaction; rollback, tải lại trước thao tác tiếp |
| 413 / 415 | PAYLOAD_TOO_LARGE / UNSUPPORTED_MEDIA_TYPE | Giảm body; dùng JSON; không nới Backend limits |
| 500 / 503 | INTERNAL_SERVER_ERROR / DATABASE_UNAVAILABLE, AUTHORIZATION_NOT_CONFIGURED, AUTHORIZATION_UNAVAILABLE và Auth provider errors | Lỗi hạ tầng/storage được sanitize; không giải thích là Repair CLEAR |
| 503 | REPAIR_STATUS_UNAVAILABLE | Chờ nguồn xác minh trước khi thực thi tiếp. REPAIR_REQUIRED cần stage 15, nếu thiếu trả AUTHORIZATION_NOT_CONFIGURED |

Stage 15 thuộc phạm vi local review. Dùng backend kết nối dedicated non-owner/NOBYPASSRLS. FE_ACK_PENDING, SEC-03/DEP-01/DB-03 và các findings lịch sử tiếp tục theo dõi. Migration trên database dùng chung cần phê duyệt riêng.

## 7. Notification cho Work và Result

| Sự kiện | Người nhận còn quyền đọc Work trong phạm vi | Tham chiếu | Định danh lần phát sinh |
| --- | --- | --- | --- |
| NT-BT-04 / `MAINTENANCE_WORK_ASSIGNED` | NVKT mới | `MAINTENANCE_WORK` | ID audit phân công |
| NT-BT-05 / `MAINTENANCE_WORK_REASSIGNED` | NVKT cũ và mới nếu từng người còn quyền xem dữ liệu liên quan | `MAINTENANCE_WORK` | ID audit đổi người |
| NT-BT-06 / `MAINTENANCE_RESULT_FOLLOW_UP` | NVQLTS phụ trách phạm vi | `MAINTENANCE_RESULT` | Result ID |
| NT-BT-07 / `MAINTENANCE_WORK_COMPLETED` | NVQLTS phụ trách phạm vi và NPT đang phụ trách tài sản | `MAINTENANCE_WORK` | Work ID |
| NT-BT-08 / `MAINTENANCE_RESULT_DEFECT_FOUND` | NVQLTS có quyền đọc Result qua Work | `MAINTENANCE_RESULT` | Result ID |
| NT-BT-08 / `MAINTENANCE_INSPECTION_DEFECT_FOUND` | NVQLTS có quyền đọc Inspection | `MAINTENANCE_INSPECTION` | Inspection ID |

Notification dùng cùng giao dịch với nguồn và audit, chỉ xuất hiện sau commit, chống trùng theo `(recipientId, eventKey)`. Mở theo reference qua GET `/works/{id}`, `/results/{id}` hoặc `/inspections/{id}` với quyền hiện tại. NT-BT-08 giai đoạn 2 chờ ACK cùng người nhận từ FR-07 và phải dùng lại khóa nguồn/người nhận để tránh gửi trùng. [API thông báo cá nhân](NOTIFICATION-API.md).

Đặt `MAINTENANCE_NOTIFICATIONS_ENABLED=true` trong process Backend kết nối PostgreSQL test stage 15 để thử cả NT-BT-04–08 giai đoạn ghi nhận. Mặc định tắt phát Maintenance events. Reader cần hỗ trợ giá trị mới trước khi bật ghi vì inbox giữ lịch sử sau khi tắt flag. [Migration #14](../../prisma/migrations/20261226080000_add_maintenance_notification_events/migration.sql), [Migration #15](../../prisma/migrations/20261226090000_add_maintenance_repair_findings/migration.sql).

## 8. Bàn giao kiểm thử Frontend

1. Kết nối Backend local đã xác nhận dùng PostgreSQL stage 15 và tài khoản qua Bearer thật của môi trường test. Dùng NVKT được giao Work và NVQLTS có đúng scope. Runner HTTP dưới đây tự tạo và dọn môi trường cô lập, dùng fixture `IN_PROGRESS` để kiểm tra luồng ghi nhận.
2. Dùng GET `/works`, GET `/works/{id}` và các API lịch sử để dựng màn hình. Giữ mọi ID/version dạng chuỗi. Dùng `repairStatus`, `blockReasons` và server permission để hướng dẫn thao tác. Khi nhận 409 do version, đọc lại Work.
3. Với `REPAIR_REQUIRED`, hiển thị “Đã ghi nhận hư hỏng, chờ tiếp nhận sửa chữa” khi nhận 201 hoặc replay 200. Giữ nguyên body và `Idempotency-Key` khi gửi lại sau lỗi mạng. Lấy Work version mới từ response hoặc tải lại chi tiết.
4. Start, Continue và Result kỹ thuật có thể trả `503 REPAIR_STATUS_UNAVAILABLE` khi chạm Repair Guard. Dữ liệu kiểm lại theo lần đóng, ACK và NT-BT-08 giai đoạn 2 chờ backend FR-07. Các ca thành công về kỹ thuật hiện được kiểm với adapter của suite native.

```powershell
node tests/maintenance/work-result-step03-runner.mjs all docs/reports/evidence/MAINTENANCE-WORK-RESULT-STEP-04-LOCAL
```

Runner cần bộ PostgreSQL local của workspace trong `archive/qr-postgres/pgsql`, cổng loopback 54329 trống và Newman sẵn trong môi trường kiểm thử. Dùng tài liệu API và collection cho tích hợp. Phê duyệt migration dùng chung và triển khai production là hai bước riêng.
