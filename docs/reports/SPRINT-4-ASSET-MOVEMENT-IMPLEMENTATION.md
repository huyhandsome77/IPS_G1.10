# BÁO CÁO TRIỂN KHAI BACKEND — SPRINT 4 ASSET MOVEMENT (22 APIS + MIGRATION #8 + LOCATION DATA SCOPE)

> Báo cáo triển khai ban đầu. Kết quả kiểm thử, findings, tổ chức commit và trạng thái bàn giao cuối cùng được cập nhật tại [SPRINT-4-ASSET-MOVEMENT-FINAL-REVIEW.md](./SPRINT-4-ASSET-MOVEMENT-FINAL-REVIEW.md). Không dùng số liệu bên dưới thay cho final regression trên source sau sửa lỗi. Các bản DOCX v0.2/v0.3/v1.0 và review trung gian chưa tracked được giữ nguyên tại máy, không đưa vào PR; bản thiết kế đưa vào PR là v1.1.

- **Branch:** `feat/asset-movement-api` (dựa trực tiếp trên `origin/main` commit `139dbc1` — đã gồm Migration #7 PR #13 và G1GO-72 PR #14; không trộn các thay đổi chưa merge của `feat/auth-account-management`).
- **Base PR:** `main` | **Tiêu đề PR dự kiến:** `feat(api): implement asset movement management`
- **Tài liệu thiết kế đối chiếu:** `docs/reports/Thiet_ke_API_Quan_ly_bien_dong_thiet_bi_Sprint4_v1.1.docx` (ghi nhận `USER_APPROVED`; không tự ghi `BA_APPROVED` / `FE_APPROVED` khi chưa có văn bản xác nhận riêng).
- **Trạng thái Git:** Chưa commit, chưa push, chưa merge — sẵn sàng để người dùng review và phê duyệt thực hiện chuỗi 10 commit.

---

## 1. Phạm vi đã hoàn thành

### 1.1. Migration #8 & Location-Based Data Scope (`DEC-DB-01`, `DEC-DB-02`, `DEC-BA-07`)
- **Migration #8:** `prisma/migrations/20261212000000_extend_movement_audit_and_location_scope/migration.sql` (100% additive; giữ nguyên checksum 7 migration lịch sử; không backfill dữ liệu audit giả).
  - Kiểm tra thực tế cấp item trên `asset_transaction_items` (`inspected_by`, `inspected_at`, `inspection_result`, `inspection_note`) tách biệt khỏi `condition_after` và `assets.condition_status`.
  - Audit đối chiếu (`reconciled_by`, `reconciled_at`, `reconcile_note`) và audit hủy/hủy ngoại lệ (`cancelled_by`, `cancelled_at`, `cancel_reason`, `exception_category`) loại trừ lẫn nhau trên `asset_transactions`, kèm mở rộng `asset_histories_event_type_check` thêm `'RECONCILED'`.
  - Chuẩn hóa `locations.department_id` (nullable FK), `locations_location_type_check` (`WAREHOUSE`, `ROOM`, `AREA`), `locations_parent_not_self_check`.
  - Mở rộng `permission_scope_grants` với `LOCATION`, `LOCATION_TREE`, `location_id`, `NULLS NOT DISTINCT`, bảo toàn `psg_scope_department_check`, `psg_scope_location_check`, `psg_scope_target_exclusive_check` và toàn bộ chính sách RLS non-owner.
- **Authorization Engine:** `src/lib/security/{grants.ts, database-grants.ts, permission-contract.json, movement-contract.ts}`, `scripts/{security-provision.mjs, authorization-inventory.mjs}`, `prisma/deployment-safety.mjs`.
  - Kích hoạt đúng **15 quyền FR-03** sau khi triển khai đầy đủ Authorization Guard trên toàn bộ 22 API.
  - Giữ nguyên `asset.retirement.create` ở trạng thái **`RESERVED_NOT_ENABLED`** và giữ nguyên 5 quyền bị chặn (`asset.update`, `asset.delete`, `category.create`, `model.create`, `asset.allocation.cancel`) ở trạng thái **`BLOCKED`**.
  - Giữ nguyên `GET /api/allocations/options` ở trạng thái fail-closed `403 AUTHORIZATION_NOT_CONFIGURED`.

### 1.2. Kiến trúc Module `src/modules/asset-movement/` & 22 API Endpoints
- `movement.types.ts`: Kiểu nghiệp vụ, `MovementPolicy`, `MovementBusinessState`.
- `movement.schema.ts`: 14 strict Zod schemas (`create`/`patch`/`deliver`/`cancel`/`reconcile`/`location-change`/`list`/`history`/`options`), cấm mass assignment, cấm `allocationType` trên FR-03, cấm đổi `assetId` trên `PATCH`, từ chối `RETIREMENT` trên lịch sử thống nhất.
- `movement.rules.ts`: State Machine 5 trạng thái (`AWAITING_HANDOVER`, `AWAITING_RECEIPT`, `AWAITING_RECONCILIATION`, `COMPLETED`, `CANCELLED`), kiểm tra `BROKEN`/`DEGRADED`/`UNKNOWN`, kiểm tra xung đột `PENDING` toàn cục, ánh xạ lỗi Prisma 6.19.3 (`P2002 target: null` / `P2010 23505` -> `409 ASSET_PENDING_TRANSACTION`).
- `movement.mapper.ts`: Ticket DTO thống nhất (`visibility: FULL | PERSONAL`, `businessState`, `items[]`, `inspection`, `reconciliation`, `cancellation`, `events[]`, `namesAreCurrent`), bảng Redaction chuẩn Design v1.1 Mục 8.2.
- `movement.policy.ts`: `RbacMovementPolicy` xác thực quyền, kiểm tra người giao hợp lệ (`DEC-BA-04`), người nhận (`DEC-BA-03`, chỉ `NVQLTS` cho `RECOVERY`), tự xác minh 3 điều kiện hủy ngoại lệ trong DB (`DEC-BA-05`), kiểm tra nguồn/đích cho `LOCATION_CHANGE` (`DEC-BA-06`, `DEC-BA-07`).
- `movement.repository.ts`: Row locking (`FOR UPDATE`), batch queries, truy vấn options tối giản không lộ PII (`email`, `phone`, `username`, `authUserId`).
- `movement.service.ts`: Xử lý đầy đủ 22 API trong transaction `READ COMMITTED`, `maxWait: 15000`, `timeout: 60000`, khóa `header -> asset`, tái kiểm tra `FOR SHARE` sau khóa dòng, anti-inference (`?departmentId`, `?custodianId`, `?search`), `API-14` kiểm tra độc lập `asset.allocation.history.read`.
- `movement.controller.ts`: Xác thực Bearer JWT, guard phân quyền, chặn query trùng key, `readBoundedJsonBody` (`32 KiB`), chuẩn `ApiResponse` & security headers (`Cache-Control: no-store`, `Pragma: no-cache`, `Vary: Authorization`, `WWW-Authenticate: Bearer`).
- Đồng bộ tương thích:
  - `src/modules/asset-allocation/allocation.service.ts`: `assignmentStartedAt` cập nhật cho cả `ALLOCATION` và `TRANSFER` có hiệu lực, bảo toàn khi `LOCATION_CHANGE` trong đúng 1 truy vấn batch, trả `null` sau `RECOVERY`.
  - `src/modules/assets/asset.repository.ts`: `softDeleteAssetWithHistory` kiểm tra xung đột `PENDING` toàn cục trên cả 5 loại giao dịch.

---

## 2. Ma trận Kiểm thử & Độ phủ 22 API (Test Coverage Matrix)

| API ID | Method & Endpoint | Permission | Unit | PG17 Integration | Live HTTP | Non-Owner RLS | Postman | Kịch bản chính đã chứng minh |
| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **API-01** | `GET /api/assets/eligible-for-transfer` | `asset.transfer.create` | PASS | PASS (`MOV-PG-01`) | PASS (`MOV-HTTP-01..03`) | PASS | `S4-TR-01`, `S4-SEC-02` | Loại `BROKEN`/`IN_STOCK`/`PENDING`; trả `warnings[]` cho `DEGRADED`; lọc scope trước phân trang; chặn `ADMIN` & dual-role stale grant |
| **API-02** | `POST /api/transfers` | `asset.transfer.create` | PASS | PASS (`MOV-PG-02..03, 08`) | PASS (`MOV-HTTP-03`) | PASS | `S4-TR-02` | Luôn tạo `DRAFT`; cấm `allocationType`/`BROKEN`/location-only; đồng bộ `expectedReceiverId=custodianId`; kiểm tra nguồn & đích |
| **API-03** | `GET /api/transfers` | `asset.transfer.read` | PASS | PASS (`MOV-PG-06`) | PASS (`MOV-HTTP-03`) | PASS | `S4-TR-03`, `S4-SEC-01` | Lọc `businessState`; `FULL`/`PERSONAL`; anti-inference `?departmentId` -> `total: 0` trên `PERSONAL` |
| **API-04** | `GET /api/transfers/{id}` | `asset.transfer.read` | PASS | PASS (`MOV-PG-02`) | PASS (`MOV-HTTP-03`) | PASS | `S4-TR-04` | Redaction đầy đủ trên `PERSONAL`; ngoài phạm vi trả `404 TRANSFER_NOT_FOUND` |
| **API-05** | `POST /api/transfers/{id}/receipt` | `asset.transfer.receive` | PASS | PASS (`MOV-PG-02, 08`) | PASS (`MOV-HTTP-03`) | PASS | `S4-TR-07, 10`, `S4-SEC-04` | Cấm xác nhận thay (`403 RECEIPT_FORBIDDEN`); `NOT_RECEIVED` giữ `(PENDING, NOT_RECEIVED)` khóa tài sản; `RECEIVED` cập nhật `assets` & `TRANSFERRED` không ghi đè `conditionStatus`; race receipt -> 1 thắng, 1 `409` |
| **API-15** | `PATCH /api/transfers/{id}` | `asset.transfer.update` | PASS | PASS (`MOV-PG-02`) | PASS (`MOV-HTTP-03`) | PASS | `S4-TR-05` | Chỉ sửa `DRAFT`; cấm đổi `assetId`; từ chối `PENDING` bằng `409 TRANSACTION_NOT_EDITABLE` |
| **API-16** | `POST /api/transfers/{id}/deliver` | `asset.transfer.deliver` | PASS | PASS (`MOV-PG-02, 08`) | PASS (`MOV-HTTP-03`) | PASS | `S4-TR-06` | `DEGRADED`/`UNKNOWN` bắt buộc `inspection=ELIGIBLE_FOR_TRANSFER` (`422 INSPECTION_REQUIRED`); kiểm tra `handoverBy`; race deliver -> 1 thắng, 1 `409 ASSET_PENDING_TRANSACTION` |
| **API-17** | `POST /api/transfers/{id}/cancel` | `asset.transfer.cancel` | PASS | PASS (`MOV-PG-02, 03`) | PASS (`MOV-HTTP-03, 04`) | PASS | `S4-TR-09` | Hủy thường `DRAFT` (`NORMAL`); hủy ngoại lệ `PENDING` xác minh DB cả 3 nhóm (`RECEIVER_LOCKED`/`PERMISSION_REVOKED`/`INELIGIBLE`, lỗi `409 EXCEPTION_CONDITION_NOT_MET` nếu người nhận còn hợp lệ); chặn `(PENDING, NOT_RECEIVED)` bằng `409 RECONCILIATION_REQUIRED` |
| **API-06** | `GET /api/assets/eligible-for-recovery` | `asset.recovery.create` | PASS | PASS (`MOV-PG-01`) | PASS (`MOV-HTTP-05`) | PASS | `S4-RC-01` | Cho phép `BROKEN`; loại `IN_STOCK`/`PENDING`; áp dụng Data Scope |
| **API-07** | `POST /api/recoveries` | `asset.recovery.create` | PASS | PASS (`MOV-PG-04`) | PASS (`MOV-HTTP-05`) | PASS | `S4-RC-02` | Tạo `DRAFT`; bắt buộc `locationType=WAREHOUSE` (`422 INVALID_WAREHOUSE_LOCATION`), `expectedReceiverId` là `NVQLTS` (`403` cho `NVKT`/`NPT`/`NQL`/`ADMIN`), kho `departmentId=null` bắt buộc `LOCATION`/`LOCATION_TREE` hoặc `ALL` |
| **API-08** | `GET /api/recoveries` | `asset.recovery.read` | PASS | PASS (`MOV-PG-04`) | PASS (`MOV-HTTP-05`) | PASS | `S4-RC-03` | `PERSONAL` gồm `expectedReceiverId`; anti-inference |
| **API-09** | `GET /api/recoveries/{id}` | `asset.recovery.read` | PASS | PASS (`MOV-PG-04`) | PASS (`MOV-HTTP-05`) | PASS | `S4-RC-04` | Redaction `PERSONAL`; `404 RECOVERY_NOT_FOUND` ngoài phạm vi |
| **API-10** | `POST /api/recoveries/{id}/receipt` | `asset.recovery.receive` | PASS | PASS (`MOV-PG-04`) | PASS (`MOV-HTTP-05`) | PASS | `S4-RC-07` | Chỉ `NVQLTS` được chỉ định; `RECEIVED` chuyển `IN_STOCK`, `custodianId=null`, giữ nguyên `BROKEN` (không `RETIRED`), ghi `RECOVERED` |
| **API-18** | `PATCH /api/recoveries/{id}` | `asset.recovery.update` | PASS | PASS (`MOV-PG-04`) | PASS (`MOV-HTTP-05`) | PASS | `S4-RC-05` | Chỉ sửa `DRAFT`; cấm đổi `assetId`/`custodianId` |
| **API-19** | `POST /api/recoveries/{id}/deliver` | `asset.recovery.deliver` | PASS | PASS (`MOV-PG-04`) | PASS (`MOV-HTTP-05`) | PASS | `S4-RC-06` | `DRAFT -> PENDING`, cho phép `BROKEN`, xác thực `handoverBy` |
| **API-20** | `POST /api/recoveries/{id}/cancel` | `asset.recovery.cancel` | PASS | PASS (`MOV-PG-04`) | PASS (`MOV-HTTP-05`) | PASS | `S4-RC-08` | Hủy thường `DRAFT` và hủy ngoại lệ có kiểm soát `PENDING` |
| **API-11** | `POST /api/assets/{assetCode}/location-change` | `asset.relocation.create` | PASS | PASS (`MOV-PG-05, 08`) | PASS (`MOV-HTTP-06`) | PASS | `S4-LC-01` | Chỉ đổi `location_id` trên `IN_STOCK`/`IN_USE`; kiểm tra `LOCATION` scope cho `IN_STOCK` & vị trí `departmentId=null`; chặn chuyển chéo đơn vị (`422 INVALID_MOVEMENT_TARGET`) và trùng vị trí (`409 LOCATION_UNCHANGED`); bảo toàn `assignmentStartedAt`; rollback nguyên tử khi lỗi |
| **API-12** | `GET /api/assets/{assetCode}/transfer-history` | `asset.movement.history.read` | PASS | PASS (`MOV-PG-06`) | PASS (`MOV-HTTP-06`) | PASS | `S4-HS-01` | Trả lịch sử `TRANSFER`, `namesAreCurrent: true`, `events[]` rỗng khi `PERSONAL` |
| **API-13** | `GET /api/assets/{assetCode}/recovery-history` | `asset.movement.history.read` | PASS | PASS (`MOV-PG-06`) | PASS (`MOV-HTTP-06`) | PASS | `S4-HS-02` | Trả lịch sử `RECOVERY` theo `FULL`/`PERSONAL` |
| **API-14** | `GET /api/assets/{assetCode}/movement-history` | `asset.movement.history.read` (+ `asset.allocation.history.read`) | PASS | PASS (`MOV-PG-06`) | PASS (`MOV-HTTP-06`) | PASS | `S4-HS-03`, `S4-SEC-03` | Kiểm tra độc lập `asset.allocation.history.read` cho `ALLOCATION` (`403` nếu lọc `?transactionType=ALLOCATION` mà thiếu quyền; ẩn dòng `ALLOCATION` khi không lọc); từ chối `RETIREMENT` |
| **API-21** | `POST /api/movements/{id}/reconcile` | `asset.movement.reconcile` | PASS | PASS (`MOV-PG-02`) | PASS (`MOV-HTTP-03`) | PASS | `S4-TR-08` | Chuyển `(PENDING, NOT_RECEIVED)` -> `(CANCELLED, NOT_RECEIVED)`, bảo toàn `receipt_note`, lưu `reconciled_*` + `asset_histories(RECONCILED)`, giải phóng khóa trigger PG |
| **API-22** | `GET /api/movements/options` | Theo `operation` | PASS | PASS (`MOV-PG-07`) | PASS (`MOV-HTTP-06`) | PASS | `S4-OP-01, 02` | Trả `deliverers`/`receivers`/`departments`/`locations`/`warehouses` theo đúng Data Scope, không lộ `email`/`phone`/`username`/`authUserId`; `RECOVERY` receivers chỉ `NVQLTS`; chặn `NPT`/`ADMIN` (`403`) |

---

## 3. Kết quả kiểm thử thực tế trên PostgreSQL 17 cô lập (12/12 PASS, 0 FAIL)

| STT | Hạng mục kiểm thử | Lệnh thực thi | Kết quả thực tế |
| :---: | :--- | :--- | :--- |
| 0 | Build & Static Quality | `prisma validate`, `typecheck`, `lint`, `npm run build` | **PASS** (0 errors, 0 warnings; build đủ 18 route Sprint 4) |
| 1 | Migration #7 + Upgrade 6→8 + Trigger contention | `node --test tests/movement/migration.test.mjs` | **7 PASS, 0 FAIL, 0 SKIP** |
| 2 | Migration #8 (Fresh 8, 7→8, Abort bad `location_type`, Non-owner RLS) | `node --test tests/movement/migration-extension.test.mjs` | **10 PASS, 0 FAIL, 0 SKIP** |
| 3 | Deploy chuỗi 8 migrations trên DB sạch cô lập | `npx prisma migrate deploy` | **PASS** (8/8 applied) |
| 4 | Offline Unit + OpenAPI + Docs + Postman + Contract | `npm run test:offline` | **369 PASS, 0 FAIL, 44 SKIP** *(44 test PG cô lập được skip ở chế độ offline)* |
| 5 | Sprint 3 Allocation & Auth/RBAC PostgreSQL 17 | `npm run test:postgres` | **29 PASS, 0 FAIL, 1 SKIP** |
| 6 | G1GO-72 + Location Scope PostgreSQL 17 | `npm run test:authorization` | **39 PASS, 0 FAIL, 0 SKIP** |
| 7 | Sprint 4 Movement Unit + PG17 + Concurrency + Rollback | `npm run test:movement` | **15 PASS, 0 FAIL, 0 SKIP** |
| 8 | G1GO-72 Live Next.js Production HTTP | `npm run test:authorization:http` | **26 PASS, 0 FAIL** |
| 9 | G1GO-72 Live HTTP + Non-Owner RLS (`ips_runtime` + `ips_no_policy`) | `npm run test:authorization:nonowner` | **27 PASS, 0 FAIL** |
| 10 | Sprint 4 All 22 APIs Live Next.js Production HTTP | `npm run test:movement:http` | **6 PASS, 0 FAIL** |
| 11 | Sprint 4 All 22 APIs Live HTTP + Non-Owner RLS (`ips_runtime` + `ips_no_policy`) | `npm run test:movement:nonowner` | **7 PASS, 0 FAIL** |
| 12 | Schema Drift Check | `npx prisma migrate status` | **PASS** (`8 migrations found`, `Database schema is up to date!`) |

---

## 4. Kế hoạch tổ chức 10 Commit chuẩn bị sẵn (chờ phê duyệt commit/push)

| STT | Commit Message | Các file thuộc commit |
| :---: | :--- | :--- |
| 1 | `feat(db): extend asset movement audit and location scopes` | `prisma/migrations/20261212000000_extend_movement_audit_and_location_scope/`, `prisma/schema.prisma`, `prisma/deployment-safety.mjs`, `tests/movement/migration.test.mjs`, `tests/movement/migration-extension.test.mjs` |
| 2 | `feat(auth): integrate FR03 movement permissions` | `src/lib/security/permission-contract.json`, `src/lib/security/grants.ts`, `src/lib/security/database-grants.ts`, `src/lib/security/movement-contract.ts`, `src/modules/asset-allocation/allocation.policy.ts`, `src/modules/asset-allocation/allocation.mapper.ts`, `scripts/security-provision.mjs`, `scripts/authorization-inventory.mjs` |
| 3 | `feat(api): implement shared asset movement module` | `src/modules/asset-movement/movement.types.ts`, `src/modules/asset-movement/movement.schema.ts`, `src/modules/asset-movement/movement.rules.ts`, `src/modules/asset-movement/movement.mapper.ts`, `src/modules/asset-movement/movement.policy.ts`, `src/modules/asset-movement/movement.repository.ts`, `src/modules/asset-movement/movement.service.ts`, `src/modules/asset-movement/movement.controller.ts`, `src/modules/asset-allocation/allocation.service.ts`, `src/modules/assets/asset.repository.ts` |
| 4 | `feat(api): implement asset transfer workflows` | `src/app/api/assets/eligible-for-transfer/route.ts`, `src/app/api/transfers/route.ts`, `src/app/api/transfers/[id]/route.ts`, `src/app/api/transfers/[id]/deliver/route.ts`, `src/app/api/transfers/[id]/cancel/route.ts`, `src/app/api/transfers/[id]/receipt/route.ts` |
| 5 | `feat(api): implement asset recovery workflows` | `src/app/api/assets/eligible-for-recovery/route.ts`, `src/app/api/recoveries/route.ts`, `src/app/api/recoveries/[id]/route.ts`, `src/app/api/recoveries/[id]/deliver/route.ts`, `src/app/api/recoveries/[id]/cancel/route.ts`, `src/app/api/recoveries/[id]/receipt/route.ts` |
| 6 | `feat(api): implement asset reconciliation workflows` | `src/app/api/movements/[id]/reconcile/route.ts`, `src/app/api/movements/options/route.ts` |
| 7 | `feat(api): implement asset location changes` | `src/app/api/assets/[id]/location-change/route.ts` |
| 8 | `feat(api): implement asset movement history` | `src/app/api/assets/[id]/transfer-history/route.ts`, `src/app/api/assets/[id]/recovery-history/route.ts`, `src/app/api/assets/[id]/movement-history/route.ts` |
| 9 | `test(api): add sprint 4 movement integration tests` | `package.json`, `scripts/test-allocation-offline.mjs`, `scripts/test-movement-http.mjs`, `tests/allocation/api-docs.test.mjs`, `tests/allocation/auth-rbac.test.mjs`, `tests/allocation/backend-authorization.test.mjs`, `tests/allocation/fixture.cjs`, `tests/allocation/location-scope.test.mjs`, `tests/allocation/location-scope-postgres.test.mjs`, `tests/allocation/openapi.test.mjs`, `tests/movement/movement.unit.test.mjs`, `tests/movement/movement-postgres.test.mjs` |
| 10 | `docs(api): document sprint 4 asset movement APIs` | `docs/api/openapi.yaml`, `docs/api/API-GUIDE.md`, `docs/api/BACKEND-AUTHORIZATION.md`, `docs/database/DATABASE-ERD-AND-SCHEMA.md`, `docs/security/LOCATION-DATA-SCOPE.md`, `docs/reports/SPRINT-4-DATABASE-EXTENSION-IMPLEMENTATION.md`, `docs/reports/SPRINT-4-ASSET-MOVEMENT-IMPLEMENTATION.md`, `docs/reports/Thiet_ke_API_Quan_ly_bien_dong_thiet_bi_Sprint4_v0.2.docx`, `docs/reports/Thiet_ke_API_Quan_ly_bien_dong_thiet_bi_Sprint4_v0.3.docx`, `docs/reports/Thiet_ke_API_Quan_ly_bien_dong_thiet_bi_Sprint4_v1.0.docx`, `docs/reports/Thiet_ke_API_Quan_ly_bien_dong_thiet_bi_Sprint4_v1.1.docx`, `docs/reviews/`, `postman/Asset-Movement-Sprint4-API.postman_collection.json`, `postman/Asset-Movement-Sprint4.postman_environment.json` |
