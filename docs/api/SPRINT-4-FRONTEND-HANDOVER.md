# Sprint 4 — Frontend Handover

Contract hiện hành ngày **12/12/2026**, từ source `adf167d`, `movement.controller.ts`, `movement.schema.ts`, `movement.service.ts`, `movement.mapper.ts`, permission contract và [OpenAPI](openapi.yaml). Trạng thái thiết kế: **USER_APPROVED**; chưa BA_APPROVED/FE_APPROVED. Backend được kiểm thử trên PostgreSQL cô lập; [Supabase readiness](../reports/SPRINT-4-SUPABASE-DEPLOYMENT-READINESS.md) xác nhận database chung mới ở #7, còn #8 và điều kiện runtime trước tích hợp end-to-end.

## 1. Quy ước chung

- Base API cùng origin ứng dụng; tất cả 22 API cần `Authorization: Bearer <access token>` lấy từ luồng auth. Không gửi `x-user-id`, actorId hoặc role trong body để tự cấp quyền. Không log token.
- ID BIGINT truyền **string số dương**, tối đa 9223372036854775807; không ép Number. `{id}` trên phiếu là transaction ID; `{assetCode}` trên các API thay đổi vị trí và lịch sử theo mã tài sản là mã tài sản, không phải asset ID. Next.js dùng folder `[id]` cho cả hai trường hợp; FE dùng endpoint công khai trong bảng.
- JSON body strict, tối đa 32 KiB, `Content-Type: application/json`. Key thừa, key query trùng và PATCH rỗng bị từ chối. Reason trim, 1..1000 ký tự ở FR-03; timestamp ISO 8601 có timezone. Không gửi `allocationType`, source snapshot, status hoặc audit fields để ghi trực tiếp.
- Thành công phiếu: `{success:true,message?,data:<Ticket>}`; danh sách/options/history: `{success:true,data:...,pagination:{page,limit,total,totalPages}}`. Lỗi: `{success:false,message,error:{code,field,details}}`. Không suy ra HTTP status chỉ từ message.
- Response bigint là string, timestamp là ISO UTC. Các response bảo vệ dùng no-store, Pragma no-cache, Vary Authorization; 401 có WWW-Authenticate Bearer.

## 2. Danh sách 22 API

Tiền tố permission trong bảng là `asset.`. Schema response là tên chính xác trong OpenAPI; request/body được giải thích ở mục 3. Mapping Route Handler/service/Postman/test nằm trong [coverage matrix](SPRINT-4-TEST-COVERAGE.md).

| API | Method / Endpoint | Permission | Request | Response |
| --- | --- | --- | --- | --- |
| 01 | GET /api/assets/eligible-for-transfer | transfer.create | Eligible query | S4EligibleAssetListResponse |
| 02 | POST /api/transfers | transfer.create | S4CreateTransfer | 201 S4MovementTicketResponse |
| 03 | GET /api/transfers | transfer.read | List query | S4MovementListResponse |
| 04 | GET /api/transfers/{id} | transfer.read | Transaction ID | S4MovementTicketResponse |
| 05 | POST /api/transfers/{id}/receipt | transfer.receive | S3Receipt | S4MovementTicketResponse |
| 06 | GET /api/assets/eligible-for-recovery | recovery.create | Eligible query | S4EligibleAssetListResponse |
| 07 | POST /api/recoveries | recovery.create | S4CreateRecovery | 201 S4MovementTicketResponse |
| 08 | GET /api/recoveries | recovery.read | List query | S4MovementListResponse |
| 09 | GET /api/recoveries/{id} | recovery.read | Transaction ID | S4MovementTicketResponse |
| 10 | POST /api/recoveries/{id}/receipt | recovery.receive | S3Receipt | S4MovementTicketResponse |
| 11 | POST /api/assets/{assetCode}/location-change | relocation.create | S4LocationChange | 201 S4MovementTicketResponse |
| 12 | GET /api/assets/{assetCode}/transfer-history | movement.history.read | History query | S4MovementHistoryResponse |
| 13 | GET /api/assets/{assetCode}/recovery-history | movement.history.read | History query | S4MovementHistoryResponse |
| 14 | GET /api/assets/{assetCode}/movement-history | movement.history.read; allocation.history.read khi đọc ALLOCATION | Unified history query | S4MovementHistoryResponse |
| 15 | PATCH /api/transfers/{id} | transfer.update | S4PatchTransfer | S4MovementTicketResponse |
| 16 | POST /api/transfers/{id}/deliver | transfer.deliver | S4DeliverTransfer | S4MovementTicketResponse |
| 17 | POST /api/transfers/{id}/cancel | transfer.cancel | S4CancelMovement | S4MovementTicketResponse |
| 18 | PATCH /api/recoveries/{id} | recovery.update | S4PatchRecovery | S4MovementTicketResponse |
| 19 | POST /api/recoveries/{id}/deliver | recovery.deliver | S4DeliverRecovery | S4MovementTicketResponse |
| 20 | POST /api/recoveries/{id}/cancel | recovery.cancel | S4CancelMovement | S4MovementTicketResponse |
| 21 | POST /api/movements/{id}/reconcile | movement.reconcile | S4ReconcileMovement | S4MovementTicketResponse |
| 22 | GET /api/movements/options | Theo operation, mục 7 | Options query | S4OptionsResponse |

Mọi success không ghi status khác trong bảng là HTTP 200. Quản lý ghi chỉ NVQLTS với scope nguồn **và** đích; đọc và transfer.receive theo role ceilings NVQLTS/NVKT/NPT/NQL, receipt bắt buộc đúng expectedReceiverId. Recovery.receive chỉ NVQLTS được chỉ định. ADMIN không có bypass. 15 quyền FR-03 đã implement; retirement vẫn RESERVED_NOT_ENABLED, 5 quyền BLOCKED giữ nguyên.

## 3. Request body thực tế

Ký hiệu `?`: optional; `null` chỉ được gửi ở field nêu rõ nullable. ID/timestamp theo mục 1. Không có endpoint bulk/multi-asset create trong 22 API này.

| Schema | Field bắt buộc | Optional / ràng buộc |
| --- | --- | --- |
| S4CreateTransfer | assetId, departmentId (ID hoặc null), custodianId, locationId, reason | expectedReceiverId? phải bằng custodianId; expectedHandoverAt? (timestamp hoặc null); note? (1..1000 hoặc null) |
| S4PatchTransfer | Ít nhất 1 field được phép | departmentId? (ID/null), custodianId?, expectedReceiverId? (phải bằng custodian mới/hiện hành), locationId?, expectedHandoverAt? (timestamp/null), reason?, note? (text/null). Cấm assetId. |
| S4DeliverTransfer | handoverBy, expectedHandoverAt | inspection? (object/null): result ELIGIBLE_FOR_TRANSFER hoặc NOT_ELIGIBLE, note? (text/null); DEGRADED/UNKNOWN bắt buộc ELIGIBLE_FOR_TRANSFER. NOT_ELIGIBLE bị chặn. |
| S4CreateRecovery | assetId, departmentId (ID/null), locationId, expectedReceiverId, expectedHandoverAt, reason | note? (text/null); location phải WAREHOUSE active; receiver phải có recovery.receive hợp lệ; cấm custodianId/allocationType |
| S4PatchRecovery | Ít nhất 1 field được phép | departmentId? (ID/null), locationId?, expectedReceiverId?, expectedHandoverAt? (timestamp, không null), reason?, note? (text/null). Cấm assetId/custodianId. |
| S4DeliverRecovery | handoverBy, expectedHandoverAt | Không có inspection input |
| S3Receipt | result: RECEIVED hoặc NOT_RECEIVED | RECEIVED bắt buộc conditionAfter: GOOD/DEGRADED/BROKEN/UNKNOWN. NOT_RECEIVED bắt buộc note không rỗng. note? tối đa 2000; conditionAfter? nullable khi không bắt buộc. |
| S4CancelMovement | reason | DRAFT: không gửi exceptionCategory/physicalVerification. PENDING chưa phản hồi: bắt buộc cả hai; exceptionCategory là RECEIVER_LOCKED/RECEIVER_PERMISSION_REVOKED/RECEIVER_INELIGIBLE; physicalVerification gồm verifiedAtSource:true, observedCondition, note không rỗng (<=1000). |
| S4ReconcileMovement | verifiedAtSource:true, observedCondition, note không rỗng (<=1000) | Chỉ PENDING+NOT_RECEIVED; observedCondition là một trong 4 condition kể trên |
| S4LocationChange | locationId, reason | Chỉ thay vị trí, không đổi department/custodian/lifecycle/condition |

Server tự xác minh điều kiện ngoại lệ và quyền receiver, không tin exceptionCategory. Xác nhận `verifiedAtSource:true` chỉ sau khi người quản lý đã kiểm tra tài sản thực tế tại nguồn; không dùng checkbox mặc định để bỏ qua đối chiếu. conditionAfter/observedCondition là quan sát/audit; không tự động ghi đè assets.conditionStatus.

## 4. Response và cách hiển thị

Ticket do mapper trả: `id`, `visibility`, `businessState`, `transactionCode`, `transactionType`, `status`, `allocationType`, `reason`, actor IDs và nested names (`creator`, `handover`, `expectedReceiver`, `responder`, `receiver`, `completer`), receiptResult/receiptNote, thời điểm expected/responded/received/completed/created/updated, `inspection`, `reconciliation`, `cancellation`, `items[]` và các field tiện ích của item đơn (`assetId`, `assetCode`, `assetName`, `asset`, `from`, `to`, `designatedRecipient`, `conditionAfter`). FR-03 có allocationType:null.

`items[]` gồm ID, assetId, nested asset, snapshot from/to (department/location/custodian), designatedRecipient, conditionAfter, inspection, note, warnings. Inspection gồm inspectedBy/inspector/inspectedAt/result/note; reconciliation gồm reconciledBy/reconciler/reconciledAt/note; cancellation gồm cancelType NORMAL/EXCEPTIONAL, exceptionCategory, cancelledBy/canceller/cancelledAt/reason. Các object này có thể null; không tự dựng từ assets hiện tại.

Eligible response `data` là mảng tài sản: ID/code/name/serial, lifecycle/condition, department/location/custodian và nested names, model/category, warnings. History response `data` là `{assetCode,namesAreCurrent:true,history:[...]}`; mỗi entry mở rộng ticket với transactionId, effectiveAt, eventType, events. Tên là tên hiện tại; from/to IDs là snapshot lịch sử. FE không tạo event giả khi receipt bị từ chối hoặc khi reconcile.

| Field / quan hệ | FULL | PERSONAL |
| --- | --- | --- |
| reason, item.note, inspection, reconciliation, cancellation | Theo dữ liệu | null |
| asset / item.asset | Chỉ khi có asset.read riêng bao phủ asset | null |
| item.warnings | Theo condition khi có asset.read | [] |
| from/to department | Theo snapshot | null |
| from location/custodian | Theo snapshot | Chỉ khi actor là fromCustodian |
| to location/custodian và designatedRecipient | Theo snapshot | Chỉ khi actor là toCustodian/expectedReceiver/handoverBy |
| expected/responded/received/completed actors | Theo dữ liệu | Chỉ cho bên liên quan nhận/giao/phản hồi theo mapper |
| receiptNote | Theo dữ liệu | Chỉ cho expectedReceiver/receivedBy/respondedBy/toCustodian |
| history.events | Các event được phép | [] |

PERSONAL vẫn có thông tin nhận diện phiếu và tài sản tiện ích được mapper cho phép; `asset:null` không phải lỗi tải dữ liệu. FULL không tự cấp asset.read. Không gọi API khác để cố bù các field bị che, không hiển thị raw audit khi field null.

## 5. State Machine và nút thao tác

| businessState | status / receiptResult | Nút có thể hiển thị nếu có đúng permission/scope |
| --- | --- | --- |
| AWAITING_HANDOVER | DRAFT / null | Sửa (.update), Giao (.deliver), Hủy thường (.cancel) |
| AWAITING_RECEIPT | PENDING / null | Nhận/Từ chối (.receive, actor==expectedReceiverId); Hủy ngoại lệ (.cancel, manager đủ scope và điều kiện DB) |
| AWAITING_RECONCILIATION | PENDING / NOT_RECEIVED | Đối chiếu (movement.reconcile, manager FULL); không nhận lại, sửa hoặc cancel thay reconcile |
| COMPLETED | COMPLETED / RECEIVED (LOCATION_CHANGE có thể null) | Xem/lịch sử; không reopen/sửa/hủy |
| CANCELLED | CANCELLED / null hoặc NOT_RECEIVED | Xem/lịch sử; không reopen/sửa |

Nút cần đồng thời thỏa permission, scope, state và danh tính; `/api/auth/me` cung cấp các permission/scope được phép hiển thị, không dùng tên role làm bằng chứng duy nhất. Phân biệt quyền .create/.update/.deliver/.receive/.cancel: có một quyền không suy ra quyền khác. FE không thể tự chứng minh đầy đủ scope nguồn/đích từ DTO đã redacted; server là quyết định cuối và phải xử lý 403/404/409 sau refresh.

Trong request đang chạy: disable nút lặp. Sau ghi thành công: dùng ticket trả về, invalidation danh sách/eligible/history liên quan. Khi timeout/mất mạng: GET lại phiếu trước khi retry ghi; không giả định giao dịch thất bại hoặc tự mở lại phiếu.

## 6. Quy trình nghiệp vụ

**Điều chuyển:** gọi `GET /api/assets/eligible-for-transfer`; chọn asset IN_USE, có custodian, không BROKEN và không có giao dịch PENDING toàn cục. Chọn đích làm thay đổi department hoặc custodian (đổi location đơn thuần dùng `POST /api/assets/{assetCode}/location-change`). `POST /api/transfers` tạo DRAFT; `PATCH /api/transfers/{id}` sửa khi còn DRAFT; `POST /api/transfers/{id}/deliver` ghi giao, chốt handoverBy và kiểm tra kỹ thuật. Chỉ người nhận được chỉ định gọi `POST /api/transfers/{id}/receipt`. RECEIVED hoàn tất và cập nhật trách nhiệm; NOT_RECEIVED giữ PENDING và khóa tài sản để đối chiếu.

**Thu hồi:** `GET /api/assets/eligible-for-recovery` cho phép BROKEN; `POST /api/recoveries` tạo DRAFT về WAREHOUSE active, expectedReceiver là NVQLTS hợp lệ. `PATCH /api/recoveries/{id}` sửa, `POST /api/recoveries/{id}/deliver` giao, đúng expectedReceiver dùng `POST /api/recoveries/{id}/receipt`. RECEIVED chuyển IN_STOCK, custodianId=null và không RETIRED; tình trạng kỹ thuật không bị tự sửa. NOT_RECEIVED chuyển sang chờ đối chiếu, vẫn khóa tài sản.

**Đối chiếu:** manager có movement.reconcile xác minh tài sản đã được tiếp nhận lại đúng nguồn; `POST /api/movements/{id}/reconcile` đóng CANCELLED, bảo toàn receipt/responded metadata, lưu reconciliation và RECONCILED event. Không tạo thay đổi trách nhiệm quản lý. Phiếu cũ kết thúc; nếu cần lập giao dịch mới, tạo phiếu mới.

**Hủy:** DRAFT dùng `POST /api/transfers/{id}/cancel` hoặc `POST /api/recoveries/{id}/cancel` với reason. Hủy ngoại lệ PENDING chưa phản hồi cần điều kiện receiver thực tế trong DB và physicalVerification; có thể bị 409 dù FE chọn loại ngoại lệ. PENDING+NOT_RECEIVED chỉ reconcile.

**Thay đổi vị trí:** asset IN_STOCK/IN_USE, không có PENDING; manager có relocation.create bao phủ vị trí nguồn và đích dùng `POST /api/assets/{assetCode}/location-change`. Không chuyển sang đơn vị khác bằng location-change; không reset assignmentStartedAt. Kho/vị trí departmentId=null không công khai và không được tự fallback ALL.

**Lịch sử:** `GET /api/assets/{assetCode}/transfer-history` chỉ TRANSFER, `GET /api/assets/{assetCode}/recovery-history` chỉ RECOVERY, `GET /api/assets/{assetCode}/movement-history` gồm TRANSFER/RECOVERY/LOCATION_CHANGE và ALLOCATION khi có allocation.history.read độc lập. Lọc ALLOCATION thiếu quyền trả 403; không lọc thì các dòng ALLOCATION không được phép sẽ không được đưa vào. RETIREMENT không thuộc history filter này. assignmentStartedAt trên asset search của FR-02 dùng ALLOCATION/TRANSFER hiệu lực, giữ nguyên qua relocation và null sau recovery khi không còn custodian.

## 7. Pagination, filtering và Options API

| Nhóm | Query được phép |
| --- | --- |
| Eligible | page, limit, search, categoryId, modelId, departmentId, locationId, custodianId, conditionStatus |
| Transfer/recovery list | page, limit, search, assetId, assetCode, status, receiptResult, businessState, departmentId, custodianId, fromDate, toDate |
| Transfer/recovery history | page, limit, status, fromDate, toDate, sortOrder |
| Unified history | Như history + transactionType: ALLOCATION/TRANSFER/RECOVERY/LOCATION_CHANGE |
| Options | operation, target bắt buộc; assetId, departmentId, search, page, limit optional |

page mặc định 1, limit mặc định 20/max100; options max50. History sortOrder mặc định desc. fromDate inclusive, toDate exclusive, lọc **createdAt**, không phải effectiveAt; fromDate phải trước toDate. Các list xếp createdAt/id giảm dần. Tránh truyền filter trạng thái mâu thuẫn; không gửi query lạ. Empty result/total=0 có thể do scope, không chứng minh tài nguyên không tồn tại toàn hệ thống. PERSONAL lọc departmentId chỉ khớp FULL nên có thể trả rỗng; custodianId của người khác cũng chịu anti-inference theo quan hệ được phép.

`GET /api/movements/options` operation là TRANSFER, RECOVERY hoặc LOCATION_CHANGE. TRANSFER/RECOVERY chọn permission đầu tiên hợp lệ theo create → update → deliver và dùng **scope riêng của permission đó**, không union; LOCATION_CHANGE cần relocation.create. Không gọi GET /api/allocations/options cũ (vẫn fail-closed).

| target | Data item thực tế | Lưu ý |
| --- | --- | --- |
| deliverers | id, fullName, departmentId | Có assetId để lấy custodian nguồn và manager có thẩm quyền nguồn; asset ngoài scope trả 404 |
| receivers | id, fullName, departmentId | TRANSFER cần transfer.receive; RECOVERY chỉ NVQLTS có recovery.receive; departmentId ngoài scope có thể null |
| departments | id, departmentCode, departmentName, parentId | Active, trong scope; parent ngoài scope được che null |
| locations | id, locationCode, locationName, locationType, parentId | Active và trong scope; không có departmentId; parent inactive/ngoài scope được che null |
| warehouses | id, locationCode, locationName, locationType | locationType=WAREHOUSE, không parentId/departmentId |

LOCATION_CHANGE không hỗ trợ target deliverers/receivers (400). Options không trả email/phone/username/authUserId. Giá trị parentId:null có thể là redaction, không chứng minh root thật. Các option là dữ liệu gợi ý; server vẫn kiểm tra lại khi create/deliver/receipt.

## 8. Error handling

| HTTP / code | FE xử lý |
| --- | --- |
| 400 VALIDATION_ERROR / RECEIPT_NOTE_REQUIRED | Hiển thị field/details phù hợp; giữ dữ liệu form |
| 401 AUTH_REQUIRED / AUTH_INVALID_TOKEN | Dùng luồng auth hiện có để làm mới phiên/đăng nhập; không retry vô hạn |
| 403 FORBIDDEN / AUTHORITY_FORBIDDEN / RECEIPT_FORBIDDEN / INVALID_SECURITY_GRANT / AUTHORIZATION_NOT_CONFIGURED | Refresh quyền khi phù hợp, thông báo không được phép; không cho xác nhận thay |
| 404 ASSET_NOT_FOUND / TRANSFER_NOT_FOUND / RECOVERY_NOT_FOUND / TRANSACTION_NOT_FOUND | Không phân biệt tài nguyên không có với ngoài scope |
| 409 ASSET_PENDING_TRANSACTION / TRANSACTION_CONFLICT | Refresh asset/ticket, hướng dẫn kiểm tra giao dịch đang khóa; không tạo lại tự động |
| 409 RECEIPT_ALREADY_CONFIRMED / INVALID_TRANSACTION_STATUS / TRANSACTION_NOT_EDITABLE | Refresh state, ẩn thao tác cũ |
| 409 RECONCILIATION_REQUIRED / EXCEPTION_CONDITION_NOT_MET / LOCATION_UNCHANGED | Chuyển đúng luồng hoặc yêu cầu chọn lại, không bypass |
| 422 ASSET_NOT_ELIGIBLE / ASSET_CONDITION_BLOCKED / INSPECTION_REQUIRED | Kiểm tra eligibility hoặc bổ sung kiểm tra thực tế đúng quy trình |
| 422 INVALID_MOVEMENT_TARGET / INVALID_WAREHOUSE_LOCATION / INVALID_RECIPIENT / INVALID_DEPARTMENT / INVALID_LOCATION / RECIPIENT_DEPARTMENT_MISMATCH / INVALID_HANDOVER_USER | Tải lại option/đích/receiver và sửa lựa chọn |
| 413 PAYLOAD_TOO_LARGE / 415 UNSUPPORTED_MEDIA_TYPE | Giới hạn body/đặt JSON Content-Type |
| 503 DATABASE_UNAVAILABLE / AUTHORIZATION_UNAVAILABLE / AUTHORIZATION_NOT_CONFIGURED | Thông báo tạm chưa sẵn sàng; không kết luận phiếu đã hủy |
| 500 INTERNAL_SERVER_ERROR | Thông báo chung, không hiện raw SQL hoặc token; tải lại trạng thái trước retry |

## 9. Swagger và Postman

**Swagger:** chạy ứng dụng trên môi trường phù hợp, mở `/api/docs`; tải spec tại `/api/docs?format=yaml`. Chọn Authorize của SupabaseBearer, nhập access token (UI Bearer quản lý tiền tố), xem schema request/response và operation. Try it out là request thật; không chạy thao tác ghi lên database chung khi chưa có phê duyệt. Không dùng production token ở môi trường không tin cậy.

**Postman:** import `postman/Asset-Movement-Sprint4-API.postman_collection.json` và `postman/IPS-Shared.postman_environment.json`, chọn environment dùng chung, điền email/mật khẩu local của đúng vai trò theo [hướng dẫn Postman](../../postman/README.md) và các ID dữ liệu kiểm thử. Token tự động cập nhật; allowWriteTests và databaseIsolatedConfirmed mặc định false. Chỉ bật hai biến này cho database cô lập đã xác nhận; không export environment đã chứa token/credentials lên Git. Collection có request assertion và các ID được lưu theo luồng; kiểm tra draftTransferId/draftRecoveryId thuộc đúng lần chạy trước khi tiếp tục. Không tự chạy collection ghi trên Supabase dùng chung.

## 10. Danh sách xác nhận BA/FE và điều kiện merge

Tất cả quyết định bên dưới giữ **USER_APPROVED**. Cột xác nhận độc lập đang **PENDING**; không tự gắn BA_APPROVED/FE_APPROVED.

| Quyết định | Nội dung cần xác nhận | Chủ thể xác nhận |
| --- | --- | --- |
| DEC-BA-01 | 5-state machine; NOT_RECEIVED giữ khóa và bắt buộc reconcile; không reopen/xác nhận thay | BA |
| DEC-BA-02 | BROKEN cấm transfer, cho recovery; DEGRADED/UNKNOWN cần inspection cấp item trước giao | BA |
| DEC-BA-03 | expectedReceiverId=custodianId ở transfer; không allocationType/represent | BA |
| DEC-BA-04 | Tách actor/custodian/người giao/receiver/custodian mới; handoverBy là custodian hoặc manager có quyền nguồn | BA |
| DEC-BA-05 | Ba ngoại lệ receiver; kiểm tra DB, xác minh vật lý tại nguồn và audit trước unlock | BA |
| DEC-BA-06 | Recovery về WAREHOUSE, receiver NVQLTS; location-change chỉ đổi vị trí | BA |
| DEC-BA-07 | LOCATION/LOCATION_TREE theo permission; NULL không công khai, không auto ALL | BA |
| DEC-BA-08 | History 4 loại; ALLOCATION cần quyền riêng; assignmentStartedAt theo snapshot hiệu lực | BA |
| DEC-FE-01 | Error envelope, code/HTTP và hành vi retry | FE |
| DEC-FE-02 | Ticket/history DTO, FULL/PERSONAL, audit/null fields, namesAreCurrent | FE |
| DEC-FE-03 | Scope trước count/filter; anti-inference và empty result | FE |
| DEC-FE-04 | Đủ 22 API; `[id]`/assetCode; deliver/receipt/reconcile/cancel; nút theo state/identity/permission | FE |
| DEC-FE-05 | Options theo operation/scope, DTO tối giản, không mở endpoint cũ | FE |

BE/FE cần chốt xử lý redaction thay vì tải bù, bigint string, null/optional, date interval, đồng bộ state sau lỗi mạng, người được phép xác nhận, điều kiện vật lý để unlock và cách xử lý permission bị revoke khi form đang mở. Trước merge: có sign-off độc lập và review PR; trước deployment/FE end-to-end: xác nhận backup, runner safety, schema #8, runtime non-owner/policies/grants và smoke test được duyệt. PR #15 vẫn Draft cho tới khi điều kiện merge được xác nhận; chưa migrate Supabase trong công việc tài liệu này.
