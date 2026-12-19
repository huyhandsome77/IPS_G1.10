# Notification — ma trận sự kiện và phân quyền

Hiện hành tại bàn giao STEP 08, ngày 19/12/2026. Chín events **BUSINESS_APPROVED / IMPLEMENTED / VERIFIED_LOCALLY**, theo xác nhận nghiệp vụ và technical approval do người dùng cung cấp ở N-03 addendum/N-10; không tự tạo BA hoặc FE approval. [Decision Log](../reports/SPRINT-5-NOTIFICATION-DECISION-LOG.md), [API](NOTIFICATION-API.md), [coverage](NOTIFICATION-TEST-COVERAGE.md).

## Event matrix

Mọi header/reference ID bên dưới là persisted PK **`asset_transactions.id` (BIGINT)**. `header` và `item` là dữ liệu database Core đọc trong caller transaction, không lấy recipient/event key từ client. Actor là internal user gọi API nghiệp vụ đã xác thực; `handoverBy` vật lý không thay actor.

| Event type | Source/function | Trước → sau (status / receiptResult) | Actor | Recipient persisted | Permission eligibility / quyền API mở phiếu |
| --- | --- | --- | --- | --- | --- |
| ALLOCATION_HANDOVER_PENDING | AllocationService.create với mode SUBMIT (kể cả default); AllocationService.submit | Chưa có phiếu → PENDING/null; hoặc DRAFT/null → PENDING/null | Người tạo/submit | `item.toCustodianId` | `asset.handover.read` **và** `asset.handover.receive`; mở `GET /api/handovers/{referenceId}` cần read + scope |
| ALLOCATION_RECEIVED | AllocationService.receipt | PENDING/null → COMPLETED/RECEIVED | Designated receiver xác nhận | `header.createdBy` | `asset.allocation.read`; mở `GET /api/allocations/{referenceId}` |
| ALLOCATION_NOT_RECEIVED | AllocationService.receipt | PENDING/null → CANCELLED/NOT_RECEIVED | Designated receiver xác nhận | `header.createdBy` | `asset.allocation.read`; mở `GET /api/allocations/{referenceId}` |
| TRANSFER_HANDOVER_PENDING | MovementService.deliverTransfer | DRAFT/null → PENDING/null | Người thực hiện deliver | `header.expectedReceiverId`, phải khớp `item.toCustodianId` | `asset.transfer.read` **và** `asset.transfer.receive`; mở `GET /api/transfers/{referenceId}` cần read + scope |
| TRANSFER_RECEIVED | MovementService.confirmReceipt qua receiptTransfer | PENDING/null → COMPLETED/RECEIVED | Designated receiver xác nhận | `header.createdBy` | `asset.transfer.read`; mở `GET /api/transfers/{referenceId}` |
| TRANSFER_NOT_RECEIVED | MovementService.confirmReceipt qua receiptTransfer | PENDING/null → PENDING/NOT_RECEIVED | Designated receiver xác nhận | `header.createdBy` | `asset.transfer.read`; mở `GET /api/transfers/{referenceId}` |
| RECOVERY_HANDOVER_PENDING | MovementService.deliverRecovery | DRAFT/null → PENDING/null | Người thực hiện deliver | `header.expectedReceiverId`, **không** lấy `item.toCustodianId` (null) | `asset.recovery.read` **và** `asset.recovery.receive`; mở `GET /api/recoveries/{referenceId}` cần read + scope |
| RECOVERY_RECEIVED | MovementService.confirmReceipt qua receiptRecovery | PENDING/null → COMPLETED/RECEIVED | Designated receiver xác nhận | `header.createdBy` | `asset.recovery.read`; mở `GET /api/recoveries/{referenceId}` |
| RECOVERY_NOT_RECEIVED | MovementService.confirmReceipt qua receiptRecovery | PENDING/null → PENDING/NOT_RECEIVED | Designated receiver xác nhận | `header.createdBy` | `asset.recovery.read`; mở `GET /api/recoveries/{referenceId}` |

Movement NOT_RECEIVED có businessState **AWAITING_RECONCILIATION**; vẫn giữ responsibility/overlap guard. Reconcile xử lý CANCELLED theo nghiệp vụ, **không** tạo event mới. Không dùng ALLOCATION CANCELLED validator cho Movement.

## Authorization matrix

| Hoạt động | Xác thực/định danh | Kiểm tra quyền và phạm vi |
| --- | --- | --- |
| List, unread-count, mark-read, read-all | Bearer resolver hiện hành → active internal mapped user | Authenticated **self-access**, mọi query giới hạn recipient hiện tại; không permission Notification mới, không recipient override/ADMIN bypass |
| Pending emission | Internal designated receiver phải tồn tại, isActive=true, authUserId khác null | Hai permission đọc/nhận độc lập qua grant chain, Role Ceiling và đúng FULL/PERSONAL visibility policy của phiếu; không chỉ kiểm tra role hoặc department |
| Result emission | Persisted createdBy, cùng điều kiện tài khoản nội bộ | Quyền read nghiệp vụ hiện tại và visibility của đúng phiếu; không yêu cầu creator giữ NVQLTS vĩnh viễn hoặc creator-alone tự tạo PERSONAL visibility |
| Mở liên kết Notification | User đang đăng nhập tại thời điểm mở | API nghiệp vụ kiểm tra lại read permission/Data Scope; lịch sử Notification không là capability và không cấp quyền receive/deliver/cancel |
| Truy cập database | Dedicated server-only runtime trong profile local đã verify | Non-owner/NOSUPERUSER/NOBYPASSRLS, không owner membership; RLS server-only không tự tách từng end-user, Backend chịu recipient isolation |

Không bắt buộc `asset.read` chung cho mọi event; không fanout theo role/đơn vị, tự cấp quyền, tự chọn ALL hoặc thay recipient. Thiếu business permission của ADMIN không ngăn ADMIN xem inbox cá nhân, cũng không cấp quyền đọc phiếu.

Expected ineligibility trả `SKIPPED` với reason an toàn: RECIPIENT_NOT_FOUND, RECIPIENT_INACTIVE, RECIPIENT_UNMAPPED, RECIPIENT_PERMISSION_DENIED hoặc RECIPIENT_OUT_OF_SCOPE. Chỉ skip Notification nếu nghiệp vụ vốn hợp lệ; không sửa business validation để cho qua người nhận sai. Lỗi kỹ thuật authorization/configuration/hierarchy/storage/FK/CHECK/ACL phải throw và rollback toàn transaction, không đổi thành skip.

N-05 chỉ dùng trạng thái tài khoản **nội bộ** để emission; không gọi provider-ban API trong transaction. Inbox caller vẫn qua Auth resolver/provider checks. Không tuyên bố đã loại trừ mọi recipient bị ban trực tiếp ở Supabase.

## Transaction, occurrence và concurrency

Allocation có ba call sites tại create SUBMIT, submit và receipt. Movement có ba call sites tại deliverTransfer, deliverRecovery và confirmReceipt; không hook lại receipt wrappers. Tất cả **await cùng caller transaction**, sau business writes/post-check và trước mapper/commit. Technical error hoặc mapper failure rollback asset/header/item/history và Notification; không queue, nested transaction hoặc emission sau commit.

Core khóa header `FOR UPDATE`, đọc post-state persisted và kiểm tra recipient/state đúng từng module. Key server-side **`{referenceType}:{headerId}:{eventType}:V1`**; unique `(recipient_id,event_key)`, parameterized exact-conflict `DO NOTHING`. Duplicate giữ ID, content, createdAt và readAt. FK/CHECK/ACL errors không bị bỏ qua. Nghiệp vụ retry vẫn có thể 409 theo state machine; idempotency Notification không làm API nghiệp vụ trở thành success-on-retry.

V1 chỉ hỗ trợ **một chu kỳ** hiện hành trên mỗi header. Reopen/redelivery cần thiết kế occurrence mới trước khi triển khai nghiệp vụ; không history giả, ledger mới, UUID/timestamp occurrence hoặc notification backfill.

## Nội dung và sự kiện không phát

| Nhóm | Title | Message |
| --- | --- | --- |
| *_HANDOVER_PENDING | Phiếu chờ tiếp nhận | Bạn có phiếu bàn giao chờ tiếp nhận. |
| *_RECEIVED | Đã tiếp nhận tài sản | Phiếu bàn giao đã được xác nhận tiếp nhận. |
| *_NOT_RECEIVED | Chưa tiếp nhận tài sản | Phiếu bàn giao được xác nhận chưa tiếp nhận. |

Templates cố định, không chứa tên/giá trị/vị trí tài sản, lý do từ chối, PII, notes, token hoặc arbitrary URL. Reference ID vẫn được trả theo N-09, không tự redact. Giữ self-notification và lịch sử sau khi mất business quyền; không DELETE API/retention/cron/soft-delete.

Không emit cho create/edit DRAFT, cancel thông thường, reconcile, location-change, đọc phiếu, request thất bại, rollback hoặc retry bị state machine từ chối. Điều này không tắt ba result NOT_RECEIVED đã được duyệt ở bảng trên.
