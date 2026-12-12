# Sprint 4 — Test Coverage Matrix

Ngày đối chiếu: 12/12/2026. Đối chiếu source thực tế, OpenAPI và Postman với thiết kế v1.1.

Mỗi dòng dưới đây có request HTTP thật thành công với assertion nghiệp vụ trong suite ghi tại cột cuối. Mọi dòng còn có request thiếu Bearer (401), ADMIN có stale grant (403) và assertion security headers trong MOV-HTTP-01. Cả owner và non-owner chạy cùng 6 suite; non-owner thêm MOV-RLS-01. Runner bắt buộc xác nhận 22/22 operation có cả 2xx, 401 và 403; không chỉ kiểm tra file route hoặc compilation.

Schema Zod nằm tại `src/modules/asset-movement/movement.schema.ts` (Receipt/Id dùng chung FR-02). Controller cùng tên tại `movement.controller.ts` gọi service tại `movement.service.ts`; guard kiểm tra độc lập tại controller và service/transaction. Response là tên schema OpenAPI tại `docs/api/openapi.yaml`. Mỗi endpoint trong bảng chính là OpenAPI operation method/path tương ứng.

| API | Method / Endpoint | Route Handler thực tế | Zod schema | Controller / Service | Guard | Response OpenAPI | Postman S4-* | HTTP positive |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 01 | GET `/api/assets/eligible-for-transfer` | `src/app/api/assets/eligible-for-transfer/route.ts` | MovementEligibleQuerySchema | eligibleForTransfer | asset.transfer.create | S4EligibleAssetListResponse | TR-01 | MOV-HTTP-03 |
| 02 | POST `/api/transfers` | `src/app/api/transfers/route.ts` | CreateTransferSchema | createTransfer | asset.transfer.create | S4MovementTicketResponse | TR-02 | MOV-HTTP-03 |
| 03 | GET `/api/transfers` | `src/app/api/transfers/route.ts` | MovementListQuerySchema | listTransfers | asset.transfer.read | S4MovementListResponse | TR-03 | MOV-HTTP-03 |
| 04 | GET `/api/transfers/{id}` | `src/app/api/transfers/[id]/route.ts` | IdSchema | detailTransfer | asset.transfer.read | S4MovementTicketResponse | TR-04 | MOV-HTTP-03 |
| 05 | POST `/api/transfers/{id}/receipt` | `src/app/api/transfers/[id]/receipt/route.ts` | ReceiptSchema | receiptTransfer | asset.transfer.receive | S4MovementTicketResponse | TR-07/10 | MOV-HTTP-03 |
| 06 | GET `/api/assets/eligible-for-recovery` | `src/app/api/assets/eligible-for-recovery/route.ts` | MovementEligibleQuerySchema | eligibleForRecovery | asset.recovery.create | S4EligibleAssetListResponse | RC-01 | MOV-HTTP-05 |
| 07 | POST `/api/recoveries` | `src/app/api/recoveries/route.ts` | CreateRecoverySchema | createRecovery | asset.recovery.create | S4MovementTicketResponse | RC-02 | MOV-HTTP-05 |
| 08 | GET `/api/recoveries` | `src/app/api/recoveries/route.ts` | MovementListQuerySchema | listRecoveries | asset.recovery.read | S4MovementListResponse | RC-03 | MOV-HTTP-05 |
| 09 | GET `/api/recoveries/{id}` | `src/app/api/recoveries/[id]/route.ts` | IdSchema | detailRecovery | asset.recovery.read | S4MovementTicketResponse | RC-04 | MOV-HTTP-05 |
| 10 | POST `/api/recoveries/{id}/receipt` | `src/app/api/recoveries/[id]/receipt/route.ts` | ReceiptSchema | receiptRecovery | asset.recovery.receive | S4MovementTicketResponse | RC-07 | MOV-HTTP-05 |
| 11 | POST `/api/assets/{assetCode}/location-change` | `src/app/api/assets/[id]/location-change/route.ts` | LocationChangeSchema | changeLocation | asset.relocation.create | S4MovementTicketResponse | LC-01 | MOV-HTTP-06 |
| 12 | GET `/api/assets/{assetCode}/transfer-history` | `src/app/api/assets/[id]/transfer-history/route.ts` | MovementHistoryQuerySchema | transferHistory | asset.movement.history.read | S4MovementHistoryResponse | HS-01 | MOV-HTTP-06 |
| 13 | GET `/api/assets/{assetCode}/recovery-history` | `src/app/api/assets/[id]/recovery-history/route.ts` | MovementHistoryQuerySchema | recoveryHistory | asset.movement.history.read | S4MovementHistoryResponse | HS-02 | MOV-HTTP-06 |
| 14 | GET `/api/assets/{assetCode}/movement-history` | `src/app/api/assets/[id]/movement-history/route.ts` | UnifiedMovementHistoryQuerySchema | movementHistory | asset.movement.history.read + allocation.history.read cho ALLOCATION | S4MovementHistoryResponse | HS-03 | MOV-HTTP-06 |
| 15 | PATCH `/api/transfers/{id}` | `src/app/api/transfers/[id]/route.ts` | PatchTransferSchema | patchTransfer | asset.transfer.update | S4MovementTicketResponse | TR-05 | MOV-HTTP-03 |
| 16 | POST `/api/transfers/{id}/deliver` | `src/app/api/transfers/[id]/deliver/route.ts` | DeliverTransferSchema | deliverTransfer | asset.transfer.deliver | S4MovementTicketResponse | TR-06 | MOV-HTTP-03 |
| 17 | POST `/api/transfers/{id}/cancel` | `src/app/api/transfers/[id]/cancel/route.ts` | CancelMovementSchema | cancelTransfer | asset.transfer.cancel | S4MovementTicketResponse | TR-09 | MOV-HTTP-04 |
| 18 | PATCH `/api/recoveries/{id}` | `src/app/api/recoveries/[id]/route.ts` | PatchRecoverySchema | patchRecovery | asset.recovery.update | S4MovementTicketResponse | RC-05 | MOV-HTTP-05 |
| 19 | POST `/api/recoveries/{id}/deliver` | `src/app/api/recoveries/[id]/deliver/route.ts` | DeliverRecoverySchema | deliverRecovery | asset.recovery.deliver | S4MovementTicketResponse | RC-06 | MOV-HTTP-05 |
| 20 | POST `/api/recoveries/{id}/cancel` | `src/app/api/recoveries/[id]/cancel/route.ts` | CancelMovementSchema | cancelRecovery | asset.recovery.cancel | S4MovementTicketResponse | RC-08 | MOV-HTTP-05 |
| 21 | POST `/api/movements/{id}/reconcile` | `src/app/api/movements/[id]/reconcile/route.ts` | ReconcileMovementSchema | reconcile | asset.movement.reconcile | S4MovementTicketResponse | TR-08 | MOV-HTTP-03/05 |
| 22 | GET `/api/movements/options` | `src/app/api/movements/options/route.ts` | MovementOptionsQuerySchema | options | Theo operation: create/update/deliver hoặc relocation.create | S4OptionsResponse | OP-01/02 | MOV-HTTP-06 |

Các assertion âm nghiệp vụ bổ sung: BROKEN/inspection và mass assignment (03); fake exception/khóa receiver (04); kho không hợp lệ, receiver sai vai trò, PATCH sau giao, xác nhận thay, reconcile (05); source/destination, lịch sử thiếu quyền ALLOCATION, options ngoài phạm vi (06). PG tests MOV-PG-01..13 kiểm tra khóa PENDING toàn cục, rollback, history, assignmentStartedAt, các lỗi constraint thật và options có tree grant/reparenting. MOV-UNIT-04 kiểm tra riêng P2002 target:null/undefined/named/array và P2010 23505 có/không có dấu hiệu constraint.

15 permission FR-03: transfer.read/create/update/cancel/deliver/receive, recovery.read/create/update/cancel/deliver/receive, relocation.create, movement.history.read, movement.reconcile (đều có tiền tố `asset.`). `asset.retirement.create` vẫn RESERVED_NOT_ENABLED; 5 permission BLOCKED giữ nguyên.

Postman được kiểm tra cấu trúc, script và biến qua offline tests; các API được thực thi bằng HTTP runner, không tuyên bố đã chạy Newman. Hai biến cho phép ghi và xác nhận database cô lập trong Postman mặc định đều false, token để trống.
