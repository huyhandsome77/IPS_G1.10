# API thông báo cá nhân

Backend contract N-08; bốn REST API triển khai STEP 04, ba ALLOCATION events tích hợp STEP 05 và sáu TRANSFER/RECOVERY events tích hợp STEP 06, kiểm chứng local. [OpenAPI](openapi.yaml), [handoff Frontend](NOTIFICATION-FRONTEND-HANDOFF.md), [schema/runtime profile](NOTIFICATION-DATABASE.md). Không có API tạo/xóa hoặc notification backfill.

Bàn giao STEP 08: [event/authorization matrix](NOTIFICATION-EVENT-AUTHORIZATION-MATRIX.md), [deployment runbook](NOTIFICATION-DEPLOYMENT.md), [test coverage và giới hạn](NOTIFICATION-TEST-COVERAGE.md), [final review](../reports/SPRINT-5-NOTIFICATION-FINAL-REVIEW.md). Local Backend được đề xuất **NOTIFICATION_BACKEND_COMPLETE_READY_FOR_HANDOVER**; FE integration và production deployment chưa được nghiệm thu, SEC-03/DEP-01/DB-03 vẫn BLOCKED.

Stage 14 hỗ trợ NT-BT-04–07. Stage 15 thêm NT-BT-08 giai đoạn ghi nhận phát hiện, dùng `MAINTENANCE_RESULT` hoặc `MAINTENANCE_INSPECTION`. Chỉ NVQLTS có quyền đọc và đúng phạm vi nhận được thông báo sau khi nguồn commit. Mở thông báo qua API đích để kiểm tra quyền hiện tại. Giai đoạn thông báo tiếp nhận đang chờ ACK của FR-07. Inbox tiếp tục dùng cùng DTO, với vocabulary event/reference mở rộng và writer opt-in local. [Ma trận và cách kiểm thử Maintenance](MAINTENANCE-WORK-RESULT-API.md#7-notification-cho-work-và-result).

## Xác thực và cách ly

Gửi `Authorization: Bearer <access_token>` cho cả bốn endpoint. Dùng resolver hiện hành: official SDK xác minh token/expiry, kiểm tra tài khoản provider/ban và ánh xạ `users.authUserId`, yêu cầu tài khoản nội bộ active. Không dùng userId/recipientId/query/body/header tùy biến để chọn inbox. ADMIN chỉ xem/sửa inbox của mình, không business permission Notification mới.

Thông báo lịch sử vẫn thuộc inbox sau khi quyền nghiệp vụ bị thu hồi. Mở phiếu phải qua API đích và kiểm tra quyền hiện tại. `id` và `referenceId` không phải capability/access token.

## Endpoints

| Method | Endpoint | Input |
| --- | --- | --- |
| GET | `/api/notifications` | Chỉ page, limit, status |
| GET | `/api/notifications/unread-count` | Không query |
| PATCH | `/api/notifications/{id}/read` | Path BIGINT canonical; không query |
| PATCH | `/api/notifications/read-all` | Không query |

**Cả bốn không nhận body**, kể cả `{}`, `null`, plaintext hoặc whitespace. Dùng PATCH rỗng, không gửi `{}`. Controller kiểm tra framing và actual stream; không chỉ dựa Content-Length, dừng/cancel khi thấy bytes, không buffer toàn payload. Content-Length sai cú pháp có thể bị HTTP transport chặn trước controller; phản hồi đó không phải API validation envelope.

### Danh sách

`GET /api/notifications?page=1&limit=20&status=UNREAD`

| Query | Mặc định | Giới hạn |
| --- | --- | --- |
| page | 1 | Integer canonical 1–100000 |
| limit | 20 | Integer canonical 1–100 |
| status | ALL | ALL / READ / UNREAD, phân biệt hoa thường |

Reject unknown/duplicate keys sau URL decode, bao gồm hai cách encode cùng tên key. Không trim/coerce `01`, `1e2`, `1.5`, `+1`/`%2B1`, chuỗi rỗng hoặc khoảng trắng. Ba endpoint còn lại reject mọi query.

```json
{
  "success": true,
  "data": [
    {
      "id": "101",
      "eventType": "ALLOCATION_HANDOVER_PENDING",
      "title": "Phiếu chờ tiếp nhận",
      "message": "Bạn có phiếu bàn giao chờ tiếp nhận.",
      "referenceType": "ALLOCATION",
      "referenceId": "25",
      "readAt": null,
      "createdAt": "2026-12-19T08:00:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

`data` là array, `pagination` ở root. Inbox rỗng: `data=[]`, `total=0`, `totalPages=0`. Page vượt tổng vẫn 200 và giữ page yêu cầu. Sắp xếp `createdAt DESC, id DESC`, filter trước count/pagination. Count/items cùng một REPEATABLE READ snapshot; các request/page khác nhau có thể thấy snapshot khác nhau.

DTO chỉ có tám field trong ví dụ. Không recipientId/actorId/eventKey/href/isRead hoặc grant/entity metadata. IDs là decimal strings dương tối đa **9223372036854775807**; giữ chuỗi khi truyền ở Frontend, không dùng Number. Timestamp ISO 8601 UTC, unread có `readAt=null`.

### Số chưa đọc

`GET /api/notifications/unread-count` → HTTP 200:

```json
{
  "success": true,
  "message": "Lấy số thông báo chưa đọc thành công.",
  "data": { "unreadCount": 5 }
}
```

JSON number, chỉ đếm recipient hiện tại và `read_at IS NULL`. Không có unread trả 0.

### Đọc một thông báo

`PATCH /api/notifications/101/read`, không body → HTTP 200:

```json
{
  "success": true,
  "message": "Đánh dấu thông báo đã đọc thành công.",
  "data": { "id": "101", "readAt": "2026-12-19T08:05:00.000Z" }
}
```

Conditional UPDATE theo id AND recipient_id AND read_at IS NULL, timestamp `GREATEST(created_at,statement_timestamp())`. Retry/concurrent reader giữ thời điểm đọc đầu tiên. Missing, foreign và ADMIN foreign cùng HTTP 404/code/message, không 403. ID như `0`, `-1`, `01`, `+1`, `1e3`, số thực hoặc overflow trả 400; ID vượt Number.MAX_SAFE_INTEGER vẫn chính xác.

### Đọc tất cả

`PATCH /api/notifications/read-all`, không body → HTTP 200:

```json
{
  "success": true,
  "message": "Đánh dấu tất cả thông báo đã đọc thành công.",
  "data": { "updatedCount": 5 }
}
```

Một UPDATE unread của current user, giữ timestamp đã đọc và inbox người khác. updatedCount là affected-row count JSON number; retry khi không còn unread trả 0. Notification commit sau UPDATE snapshot có thể vẫn unread; không khóa mọi thông báo tương lai.

## Errors và security headers

```json
{
  "success": false,
  "message": "Không tìm thấy thông báo.",
  "error": { "code": "NOTIFICATION_NOT_FOUND", "field": null, "details": null }
}
```

| HTTP | Code | Ý nghĩa |
| --- | --- | --- |
| 400 | VALIDATION_ERROR | Query/path/body ngoài contract |
| 401 | AUTH_REQUIRED | Thiếu Bearer hoặc inactive/unmapped internal identity |
| 401 | AUTH_INVALID_TOKEN | Token invalid/expired, provider account/ban không hợp lệ |
| 404 | NOTIFICATION_NOT_FOUND | Missing hoặc foreign, cùng message |
| 500 | INTERNAL_SERVER_ERROR | Technical error không phân loại; không lộ exception |
| 503 | DATABASE_UNAVAILABLE | Theo common Prisma mapper, gồm verified 6.19.3 missing-code connection failure |
| 503 | AUTH_PROVIDER_UNAVAILABLE / AUTH_NOT_CONFIGURED | Giữ status/code từ authentication layer |

Không bổ sung 403 cho foreign ID hoặc 429 riêng. Lỗi AppError có status/code riêng được giữ theo Core hiện hành; 5xx message được chuẩn hóa an toàn. Không trả SQL/stack/Prisma/raw credentials. Common mapper chỉ có fallback hẹp cho đúng Prisma 6.19.3, đúng initialization class, thiếu errorCode và dòng diagnostic mất kết nối chuẩn; không đổi mọi initialization/configuration failure thành 503.

Mọi response **do controller tạo**, success và error:

```http
Cache-Control: private, no-store
Vary: Authorization
Pragma: no-cache
X-Content-Type-Options: nosniff
```

Vary có thể có thêm các token của Next; merge thay vì overwrite. HTTP 401 có `WWW-Authenticate: Bearer`. Framework-generated 404/405 hoặc transport rejection trước route không được mô tả như controller envelope/header guarantees. Cache Components dùng Node runtime mặc định; route không export runtime/dynamic config không tương thích, không có use-cache/ISR cho inbox.

## Event/reference và trạng thái tích hợp

| Event | Reference | Quyết định |
| --- | --- | --- |
| ALLOCATION_HANDOVER_PENDING | ALLOCATION | IMPLEMENTED / VERIFIED_LOCALLY: create SUBMIT (kể cả default) hoặc submit DRAFT → PENDING |
| ALLOCATION_RECEIVED | ALLOCATION | IMPLEMENTED / VERIFIED_LOCALLY: receipt RECEIVED, PENDING → COMPLETED |
| ALLOCATION_NOT_RECEIVED | ALLOCATION | IMPLEMENTED / VERIFIED_LOCALLY: receipt NOT_RECEIVED, PENDING → CANCELLED |
| TRANSFER_HANDOVER_PENDING / RECEIVED / NOT_RECEIVED | TRANSFER | BUSINESS_APPROVED / IMPLEMENTED / VERIFIED_LOCALLY: deliver DRAFT → PENDING/null; receipt → COMPLETED/RECEIVED hoặc PENDING/NOT_RECEIVED |
| RECOVERY_HANDOVER_PENDING / RECEIVED / NOT_RECEIVED | RECOVERY | BUSINESS_APPROVED / IMPLEMENTED / VERIFIED_LOCALLY: deliver DRAFT → PENDING/null; receipt → COMPLETED/RECEIVED hoặc PENDING/NOT_RECEIVED |

Schema hỗ trợ chín event Allocation/Transfer/Recovery và sáu event Maintenance được liệt kê trong OpenAPI. NT-BT-08 hiện phát ở giai đoạn ghi nhận hư hỏng trên stage 15 local. Runtime security profile được kiểm chứng local. SEC-03, DEP-01 và DB-03 vẫn BLOCKED.

### Tích hợp phân bổ và bàn giao

Các điểm gọi nằm trong `AllocationService.create`, `submit`, `receipt`, sau business writes và post-condition checks hiện có, trước visibility mapper, bằng **cùng caller transaction**. Nếu mapper hoặc notification gặp lỗi kỹ thuật thì toàn bộ business writes/history/notification rollback; không nested transaction/network/queue hoặc emit sau commit. Business response không thêm notificationId/status/object; state machine và các lỗi retry 409 giữ nguyên.

Pending recipient lấy từ persisted item.toCustodianId, cần **asset.handover.read và asset.handover.receive** độc lập, với grant chain/ceiling/FULL-PERSONAL scope hiện hành. Result recipient là persisted header.createdBy, cần **asset.allocation.read** hiện tại; đổi role không tự làm mất eligibility nếu quyền/scope vẫn hợp lệ. Không yêu cầu asset.read chung, không fanout/ADMIN bypass hoặc tự cấp quyền.

Core xác định actor từ authenticated business actorId; physical handoverBy không thay actor/recipient. Reference ID là asset_transactions.id. Key V1 `ALLOCATION:{headerId}:{eventType}:V1` và atomic unique insert được tái sử dụng, không sinh lại tại business service, không history ID/timestamp/random occurrence. Chỉ hỗ trợ một chu kỳ hiện hành, không reopen/redelivery.

Recipient nội bộ inactive/unmapped/missing permission/out of scope theo policy → expected skip và reason code an toàn, business vẫn commit **nếu vốn hợp lệ**. Core policy dùng SKIPPED_RECIPIENT_INELIGIBLE; emission result hiện hành là SKIPPED + reason, không trả ra business API. Nếu business validation đã chặn recipient thiếu receive/inactive/không tồn tại thì giữ nguyên rejection, không ép thành notification skip. Configuration/hierarchy/storage/FK/CHECK/ACL errors phải throw/rollback.

Không phát khi create/patch DRAFT, đọc phiếu, failed validation/auth/state/write hoặc rollback. Không có event riêng cho hủy thông thường, đổi vị trí hoặc đối chiếu. Sáu event điều chuyển/thu hồi được mô tả tại phần STEP 06 bên dưới và matrix hiện hành. Self-notification được giữ khi workflow hợp lệ. Eligibility V1 vẫn không gọi provider ban API cho recipient; account resolver của người truy cập inbox giữ nguyên.

## Postman và kiểm chứng

[Collection Notification](../../postman/Notification-API.postman_collection.json) dùng một shared environment, 35 requests và write guards hiện hành. Xem [hướng dẫn biến/fixtures](../../postman/README.md). Thiếu fixture là SKIP, không phải PASS; không bật cờ ghi trên shared database.

Tests: `tests/notifications/api.unit.test.mjs`, `api.http.test.mjs`, `api.contracts.test.mjs`, `prisma-errors.test.mjs`. HTTP fixture serve bản sao nguyên vẹn Route Handlers/Backend qua Next dev thật, provider ký token local, PostgreSQL migrate #1–#10 và dedicated runtime non-owner. Không dùng Supabase thật hoặc public create API để seed. Kết quả/commands tại [báo cáo STEP 04 — lưu local/OneDrive](NOTIFICATION-EVIDENCE-INDEX.md).

Workflow ALLOCATION: [báo cáo STEP 05 — lưu local/OneDrive](NOTIFICATION-EVIDENCE-INDEX.md). Workflow TRANSFER/RECOVERY: [báo cáo STEP 06 — lưu local/OneDrive](NOTIFICATION-EVIDENCE-INDEX.md), các suites `movement-core*`, `movement-hooks.unit`, `movement-integration`, `movement-parity`, `movement-concurrency`, `movement-http`. Local evidence không thay deployment approval.

## Tích hợp điều chuyển/thu hồi — STEP 06

`MovementService.deliverTransfer` và `deliverRecovery` phát pending sau writes/FULL post-check; `confirmReceipt` phát result sau toàn bộ asset/history/item/header writes. Không gắn trùng hook tại receipt wrappers. Cùng caller transaction READ COMMITTED, await emission trước mapper/commit; technical failure hoặc mapper failure rollback cả hai phần. Không đổi business response/retry/conflict.

Pending recipient là **persisted header.expectedReceiverId**, cần read **và** receive của đúng nghiệp vụ, độc lập theo grant chain/Role Ceiling/Data Scope. TRANSFER kiểm tra receiver khớp item.toCustodianId; RECOVERY item.toCustodianId null và recipient vẫn lấy từ header. Result gửi persisted createdBy có quyền read hiện tại, không bắt giữ role cũ; creator alone không tạo PERSONAL visibility. Không asset.read bắt buộc chung/fanout/auto-grant/ADMIN bypass.

NOT_RECEIVED của Movement giữ **PENDING/NOT_RECEIVED (AWAITING_RECONCILIATION)**, không giải phóng responsibility/overlap guard. Reconcile chuyển CANCELLED theo nghiệp vụ, không emit thêm; CANCELLED sau reconcile không được dùng như post-state để emit lại NOT_RECEIVED. ALLOCATION_NOT_RECEIVED vẫn CANCELLED theo contract riêng.

Event Key V1 là `TRANSFER:{headerId}:{eventType}:V1` hoặc `RECOVERY:{headerId}:{eventType}:V1`; duplicate giữ ID/content/createdAt/readAt. Generic templates N-09 giữ nguyên, không chép inspection/refusal/business notes. Không notification khi tạo/sửa nháp, cancel, location-change, reconcile, đọc hoặc failed/rejected retry. Expected recipient skip và technical rollback như phần phân bổ; không network provider-ban lookup lúc emission (giới hạn N-05).

Target API: TRANSFER_* → `GET /api/transfers/{referenceId}`, RECOVERY_* → `GET /api/recoveries/{referenceId}`. API đích kiểm tra quyền hiện tại; thông báo lịch sử không cấp capability. Chưa FE_APPROVED hoặc shared deployment approval.
