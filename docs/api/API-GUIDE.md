# CẨM NANG TÍCH HỢP VÀ THAO TÁC ASSET APIS (API GUIDE)

**Quyết định nghiệp vụ 18/12/2026:** BA Nguyễn Thùy Linh đã xác nhận nội dung phân quyền, màn hình kết quả 05.4, tem QR/mã/tên, tra cứu RETIRED và sự kiện thông báo phân bổ theo thông tin người dùng cung cấp. Xem [nhật ký quyết định](../reports/SPRINT-5-G1GO-90-BA-DECISION-LOG.md). Quy tắc kỹ thuật hai quyền/giao phạm vi giữ nguyên và chưa có xác nhận BA riêng; kích thước tem, tích hợp giao diện và triển khai còn chờ duyệt. SEC-03, DEP-01, DB-03 vẫn BLOCKED.

**QR trên Supabase:** migration #9 đã áp dụng ngày 18/12, sau đó backfill 11 tài sản qua profile riêng được duyệt. [Xác minh READ ONLY/API](../reports/evidence/QR-BACKFILL-SCOPED-2026-12-18T17-04-16-693Z/post-apply-verification.json) xác nhận 11/11 có QR, không trùng UUID/asset_id; metadata/PNG/SVG/resolve và hồ sơ assetId 93 trả HTTP 200 với tài khoản NVQLTS. Dữ liệu hồ sơ/trạng thái/lịch sử giữ nguyên. Server local hiện phục vụ HTTPS; trang giao diện `/qr/[token]` chưa triển khai nên mở link QR còn 404. Backend resolve và backfill đã hoạt động, không tự đổi URL/UUID để xử lý thiếu trang FE. API/permission contract và blockers full runtime rollout giữ nguyên.

**Đăng nhập và quản trị quyền:** `/login`, `/permissions`. API mới: `/api/admin/permission-grants` (GET/POST), `/api/admin/permission-grants/{id}` (DELETE). Kiểm tra membership ADMIN còn hiệu lực từ DB; chỉ cấp theo vai trò đã có/scope rõ ràng, thu hồi mềm giữ lịch sử. Không ADMIN business bypass/tự ALL. Người không phải ADMIN chỉ xem quyền của mình. [Hướng dẫn và evidence](PERMISSION-ADMIN-UI.md). OpenAPI hiện **86 operations / 17 nhóm** (58 ngoài Maintenance, 11 Plan/Period và 17 Work/Inspection/Result).

**Bảo trì.** Trên stage 15 local, `REPAIR_REQUIRED` ghi nhận phát hiện độc lập. Start, Continue, PASSED/FOLLOW_UP và chuyển sửa chữa vẫn chờ nguồn FR-07 chính thức. Postman dùng shared environment. [Kế hoạch và chu kỳ](MAINTENANCE-API-INTEGRATION.md), [Công việc và kết quả](MAINTENANCE-WORK-RESULT-API.md).

**Thông báo cá nhân:** `GET /api/notifications`, `GET /api/notifications/unread-count`, `PATCH /api/notifications/{id}/read`, `PATCH /api/notifications/read-all`. Authenticated self-access bằng Bearer; không permission mới hoặc ADMIN override. List có `data` array và `pagination` tại root, ID là BIGINT string; cả bốn API không nhận body. [API contract](NOTIFICATION-API.md), [Frontend handoff](NOTIFICATION-FRONTEND-HANDOFF.md). STEP 05 tích hợp ba ALLOCATION events; STEP 06 tích hợp sáu TRANSFER/RECOVERY events trong cùng business transaction, kiểm chứng local. Movement NOT_RECEIVED giữ PENDING chờ đối chiếu; reconcile không emit. Không API tạo/xóa hoặc backfill; chưa shared deployment/FE approval.

**Bàn giao Backend Notification:** [final review](../reports/SPRINT-5-NOTIFICATION-FINAL-REVIEW.md), [event/authorization matrix](NOTIFICATION-EVENT-AUTHORIZATION-MATRIX.md), [migration/deployment runbook](NOTIFICATION-DEPLOYMENT.md), [test coverage](NOTIFICATION-TEST-COVERAGE.md). Đề xuất NOTIFICATION_BACKEND_COMPLETE_READY_FOR_HANDOVER trong phạm vi local; không phải toàn hệ thống hoặc production-ready. STEP 07.2 validation fix đã được người dùng nghiệm thu; kế hoạch live grant/revoke bị hủy, Dedicated Permission Admin Client DEFERRED TO DEP-01.

## Dự án: Hệ thống quản lý tài sản (`IPS_G1.10`) — Chuẩn hóa xác thực và phân quyền Backend
**Đối tượng sử dụng:** Frontend Developers, Backend Developers, QA Automation Engineers  
**Phiên bản:** 2.0.0 — Supabase Bearer Auth + RBAC & Data Scope (Loại bỏ hoàn toàn `x-user-id`)

> [!IMPORTANT]
> Xem đặc tả đầy đủ ma trận quyền, phạm vi dữ liệu và chế độ `FULL`/`PERSONAL` tại [BACKEND-AUTHORIZATION.md](./BACKEND-AUTHORIZATION.md) và OpenAPI 3.1 tại [openapi.yaml](./openapi.yaml).

---

## 1. KHỞI ĐỘNG NHANH (QUICK START)

Sprint 5 bổ sung [mã QR tài sản](./ASSET-QR-API.md): tạo hồ sơ tự cấp UUID trong cùng giao dịch. `GET /api/assets/{id}/qr` lấy thông tin, `GET /api/assets/{id}/qr/image` xem/tải/in lại; cả hai cần **asset.read + asset.qr.read và giao phạm vi**. `GET /api/qr/{token}` tra cứu tài sản chỉ cần asset.read. `{id}` là assetId BIGINT dạng chuỗi, không phải assetCode. POST chỉ trả data.qr khi đủ hai quyền/phạm vi; thiếu quyền xem vẫn cấp QR trong cơ sở dữ liệu. Ảnh PNG/SVG vuông 512 px, UUID giữ nguyên khi in lại. Xem [phân quyền và tích hợp giao diện](./ASSET-QR-API.md#phan-quyen), [phạm vi kiểm thử](./SPRINT-5-TEST-COVERAGE.md) và bộ Postman **Mã QR tài sản**.

### Bước 1: Khởi động Server
```bash
cd IPS_G1.10
npm run dev
```
> Server hoạt động tại: **`http://localhost:3000`**

### Bước 2: Đăng nhập lấy Bearer Access Token (`POST /api/auth/login`)
```bash
curl -X POST "http://localhost:3000/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "nvqlts@example.invalid",
    "password": "REPLACE_WITH_PASSWORD"
  }'
```
Lưu `data.accessToken` từ phản hồi (dùng làm `Authorization: Bearer <accessToken>` cho các API nghiệp vụ). Không lưu cứng hoặc commit JWT thật.

### Bước 3: Kiểm tra quyền hiệu lực (`GET /api/auth/me`) và gọi API hồ sơ tài sản
```bash
# Kiểm tra quyền và phạm vi hiệu lực từ PostgreSQL RBAC
curl -X GET "http://localhost:3000/api/auth/me" \
  -H "Authorization: Bearer <ACCESS_TOKEN>"

# Lấy danh sách hồ sơ tài sản trong phạm vi asset.read (Mode A)
curl -X GET "http://localhost:3000/api/assets" \
  -H "Authorization: Bearer <ACCESS_TOKEN>"

# Tra cứu nhanh theo mã tài sản trong phạm vi asset.read
curl -X GET "http://localhost:3000/api/assets?assetCode=TS-0001" \
  -H "Authorization: Bearer <ACCESS_TOKEN>"

# Tạo hồ sơ tài sản mới (chỉ NVQLTS có quyền asset.create với scope ALL)
curl -X POST "http://localhost:3000/api/assets" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -d '{
    "assetCode": "AST-QUICK-001",
    "assetName": "Dell Latitude 5420 Workstation",
    "modelId": "1",
    "serialNumber": "SN-QUICK-001",
    "description": "Máy tính kỹ thuật cấp phát nhanh",
    "receivedDate": "2026-11-25",
    "warrantyExpiryDate": "2028-11-25",
    "specifications": [
      { "definitionId": "1", "value": "Intel Core i7-1185G7" },
      { "definitionId": "2", "value": 16 },
      { "definitionId": "3", "value": 512 }
    ]
  }'
```

---

## 2. KIẾN TRÚC XÁC THỰC & PHÂN QUYỀN

```mermaid
sequenceDiagram
    autonumber
    actor Client as Frontend / Postman
    participant Route as Next.js Route Handler
    participant Auth as Supabase JWT + Internal User Resolver
    participant RBAC as RBAC Policy + Permission Contract
    participant Service as Domain Service (Prisma Tx)
    participant DB as PostgreSQL (RBAC + Business Tables)

    Client->>Route: API Request (Authorization: Bearer JWT)
    Route->>Auth: Verify JWT (JWKS + getUser) & active public.users
    Auth-->>Route: Verified internal actorId
    Route->>RBAC: Load active grants + role ceiling + Data Scope
    RBAC->>DB: SELECT ... FROM permission_scope_grants ... FOR SHARE
    DB-->>RBAC: Active unrevoked unexpired grants
    RBAC-->>Route: Compiled Data Scope (FULL / PERSONAL / Asset Scope)
    Route->>Service: Execute scoped query or locked transaction
    Service->>DB: Scoped query / FOR UPDATE + re-authorize + write
    DB-->>Service: Scoped entity
    Service-->>Route: Safe BigInt-to-String DTO
    Route-->>Client: HTTP Response (Cache-Control: no-store, Vary: Authorization)
```

---

## 3. GIAO DIỆN TƯƠNG TÁC SWAGGER UI TRỰC TIẾP

1. Mở trình duyệt tại: **[http://localhost:3000/api/docs](http://localhost:3000/api/docs)**
2. Bấm nút **Authorize**, dán `accessToken` thu được từ `POST /api/auth/login` (không kèm tiền tố `Bearer `).
3. Giao diện không sử dụng hay tự chèn header `x-user-id`, và không lưu lại token qua reload (`persistAuthorization: false`).

---

## 4. BẢNG TÓM TẮT ENDPOINTS CHÍNH

| Phương thức | Đường dẫn | Xác thực | Quyền bắt buộc | Vai trò hợp lệ | Trạng thái |
| :---: | :--- | :---: | :--- | :--- | :---: |
| `POST` | `/api/auth/login`, `/refresh` | Public | — | Active mapped user | `IMPLEMENTED` |
| `GET` | `/api/auth/me` | Bearer | — | Active mapped user | `IMPLEMENTED` |
| `POST` | `/api/auth/logout` | Bearer | — | Active mapped user | `IMPLEMENTED` |
| `GET` | `/api/assets` (Mode A) | Bearer | `asset.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `IMPLEMENTED` |
| `GET` | `/api/assets` (Mode B) | Bearer | `asset.read` + `asset.allocation.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `IMPLEMENTED` |
| `GET` | `/api/assets/{id}` | Bearer | `asset.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `IMPLEMENTED` |
| `POST` | `/api/assets` | Bearer | `asset.create` (`ALL`) | `NVQLTS` | `IMPLEMENTED` |
| `PATCH` | `/api/assets/{id}` | Bearer | `asset.update` | *(chặn theo B02)* | `BLOCKED_OR_DENIED` |
| `DELETE` | `/api/assets/{id}` | Bearer | `asset.delete` | *(chặn mọi vai trò)* | `BLOCKED_OR_DENIED` |
| `GET` | `/api/categories`, `/{id}` | Bearer | `category.read` (`ALL`) | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `IMPLEMENTED` |
| `POST` | `/api/categories` | Bearer | `category.create` | *(chặn theo B03)* | `BLOCKED_OR_DENIED` |
| `GET` | `/api/models`, `/{id}` | Bearer | `model.read` (`ALL`) | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `IMPLEMENTED` |
| `POST` | `/api/models` | Bearer | `model.create` | *(chặn theo B03)* | `BLOCKED_OR_DENIED` |
| `GET` | `/api/assets/eligible-for-allocation` | Bearer | `asset.allocation.create` | `NVQLTS` | `IMPLEMENTED` |
| `GET` | `/api/allocations/options` | Bearer | — | *(chặn theo B05)* | `BLOCKED_OR_DENIED` |
| `GET/POST` | `/api/allocations`, `/{id}` | Bearer | `asset.allocation.read` / `.create` / `.update` | Đọc: 4 vai trò; Ghi: `NVQLTS` | `IMPLEMENTED` |
| `GET/POST` | `/api/handovers`, `/{id}` | Bearer | `asset.handover.read` / `.create` | Đọc: 4 vai trò; Gửi: `NVQLTS` | `IMPLEMENTED` |
| `POST` | `/api/handovers/{id}/receipt` | Bearer | `asset.handover.receive` | 4 vai trò (đúng người nhận) | `IMPLEMENTED` |
| `GET` | `/api/assets/{assetCode}/allocation-history` | Bearer | `asset.allocation.history.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `IMPLEMENTED` |
| `GET` | `/api/assets/eligible-for-transfer` | Bearer | `asset.transfer.create` | `NVQLTS` | `IMPLEMENTED` |
| `POST/GET` | `/api/transfers`, `/{id}` (`GET/PATCH`) | Bearer | `asset.transfer.create` / `.read` / `.update` | Đọc: 4 vai trò; Ghi: `NVQLTS` | `IMPLEMENTED` |
| `POST` | `/api/transfers/{id}/deliver`, `/cancel` | Bearer | `asset.transfer.deliver` / `.cancel` | `NVQLTS` | `IMPLEMENTED` |
| `POST` | `/api/transfers/{id}/receipt` | Bearer | `asset.transfer.receive` | 4 vai trò (`actorId === expectedReceiverId`) | `IMPLEMENTED` |
| `GET` | `/api/assets/eligible-for-recovery` | Bearer | `asset.recovery.create` | `NVQLTS` | `IMPLEMENTED` |
| `POST/GET` | `/api/recoveries`, `/{id}` (`GET/PATCH`) | Bearer | `asset.recovery.create` / `.read` / `.update` | Đọc: 4 vai trò; Ghi: `NVQLTS` | `IMPLEMENTED` |
| `POST` | `/api/recoveries/{id}/deliver`, `/cancel` | Bearer | `asset.recovery.deliver` / `.cancel` | `NVQLTS` | `IMPLEMENTED` |
| `POST` | `/api/recoveries/{id}/receipt` | Bearer | `asset.recovery.receive` | **CHỈ `NVQLTS`** (`actorId === expectedReceiverId`) | `IMPLEMENTED` |
| `POST` | `/api/assets/{assetCode}/location-change` | Bearer | `asset.relocation.create` | `NVQLTS` (phạm vi nguồn & đích) | `IMPLEMENTED` |
| `GET` | `/api/assets/{assetCode}/transfer-history`, `/recovery-history`, `/movement-history` | Bearer | `asset.movement.history.read` (+ `asset.allocation.history.read` cho `ALLOCATION`) | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `IMPLEMENTED` |
| `POST` | `/api/movements/{id}/reconcile` | Bearer | `asset.movement.reconcile` | `NVQLTS` | `IMPLEMENTED` |
| `GET` | `/api/movements/options` | Bearer | Theo `operation` (`TRANSFER`/`RECOVERY`/`LOCATION_CHANGE`) | `NVQLTS` (lọc chặt Data Scope) | `IMPLEMENTED` |

---

## 5. CƠ CHẾ XÁC THỰC (AUTHENTICATION)

> [!CAUTION]
> **Không còn hỗ trợ `x-user-id` trong bất kỳ môi trường nào (`development`, `test`, `production`).**
> - Mọi API nghiệp vụ yêu cầu `Authorization: Bearer <Supabase Access Token>`.
> - Thiếu token, token sai chữ ký/hết hạn, tài khoản bị khóa hoặc chưa ánh xạ `public.users.auth_user_id` đều bị từ chối `401 AUTH_REQUIRED` hoặc `401 AUTH_INVALID_TOKEN` kèm `WWW-Authenticate: Bearer`.
> - Vai trò `ADMIN` thuần túy bị từ chối `403 FORBIDDEN` trên toàn bộ API nghiệp vụ FR-01..FR-03.

---

## 6. CẤU TRÚC PHẢN HỒI CHUẨN HÓA & MÃ LỖI

- **Thành công:** `{ "success": true, "message": "...", "data": ... }` (danh sách phân trang trả thêm `pagination: { page, limit, total, totalPages }`).
- **Thất bại:** `{ "success": false, "message": "...", "error": { "code": "...", "field": null, "details": null } }`.
- **Các mã lỗi phân quyền trọng yếu:**
  - `401 AUTH_REQUIRED` / `AUTH_INVALID_TOKEN`
  - `403 FORBIDDEN` / `RECEIPT_FORBIDDEN` / `AUTHORITY_FORBIDDEN` / `AUTHORIZATION_NOT_CONFIGURED` / `INVALID_SECURITY_GRANT`
  - `404 ASSET_NOT_FOUND` / `ALLOCATION_NOT_FOUND` / `HANDOVER_NOT_FOUND` / `TRANSFER_NOT_FOUND` / `RECOVERY_NOT_FOUND` / `TRANSACTION_NOT_FOUND` (không tiết lộ tài nguyên ngoài phạm vi)
  - `409 RECEIPT_ALREADY_CONFIRMED` / `ALLOCATION_NOT_EDITABLE` / `TRANSACTION_NOT_EDITABLE` / `HANDOVER_ALREADY_CREATED` / `ASSET_PENDING_TRANSACTION` / `RECONCILIATION_REQUIRED` / `EXCEPTION_CONDITION_NOT_MET` / `LOCATION_UNCHANGED` / `TRANSACTION_CONFLICT`
  - `422 ASSET_NOT_ELIGIBLE` / `ASSET_CONDITION_BLOCKED` / `INSPECTION_REQUIRED` / `INVALID_MOVEMENT_TARGET` / `INVALID_WAREHOUSE_LOCATION` / `INVALID_RECIPIENT` / `INVALID_HANDOVER_USER`

---

## 7. QUY TẮC DỮ LIỆU & SERIALIZATION

- **BigInt Safety:** Mọi định danh 64-bit (`id`, `modelId`, `createdBy`, `departmentId`, `locationId`, `custodianId`) luôn truyền dưới dạng chuỗi số nguyên dương (`string`), tuyệt đối không ép kiểu `Number(id)`.
- **Dynamic Specifications:** Kiểm tra chặt theo kiểu `STRING`, `NUMBER`, `BOOLEAN`, `DATE` (`YYYY-MM-DD`).
- **Scoped Options Sprint 4:** `/api/movements/options` chọn scope của permission hợp lệ đầu tiên theo `create → update → deliver` trong operation tương ứng; không trộn scope giữa permission. `locations` không trả `departmentId`, che `parentId` ngoài phạm vi thành `null`; `warehouses` chỉ trả `id`, `locationCode`, `locationName`, `locationType`. Xem [ma trận 22 API](./SPRINT-4-TEST-COVERAGE.md).

---

## 8. POSTMAN COLLECTIONS

Các collection chính thức trong thư mục `postman/` dùng chung **IPS-Shared.postman_environment.json**. Điền `baseUrl`, `authEmail`, `authPassword` ở giá trị local; token tự được lấy và dùng lại. Ca nhiều vai trò dùng tài khoản local riêng theo [hướng dẫn Postman](../../postman/README.md), không cần sao chép JWT thủ công.
- `Auth-API.postman_collection.json`: Đăng nhập, làm mới phiên, đọc `/api/auth/me`, đăng xuất.
- `Asset-Management-API.postman_collection.json`: Kiểm thử FR-01 và danh mục.
- `Asset-Allocation-Handover-API.postman_collection.json`: Kiểm thử luồng FR-02 phân bổ, bàn giao, tiếp nhận và lịch sử.
- `Backend-Authorization.postman_collection.json`: Kiểm thử phân quyền đa vai trò, negative cases, Data Scope, `FULL`/`PERSONAL` và chống suy luận (tất cả request ghi bị khóa mặc định, không chạy write trên Supabase dùng chung).
- `Asset-Movement-Sprint4-API.postman_collection.json` + `IPS-Shared.postman_environment.json`: Kiểm thử đầy đủ 22 API biến động thiết bị Sprint 4 (Điều chuyển, Thu hồi, Thay đổi vị trí, Lịch sử biến động, `POST /api/movements/{id}/reconcile` Đối chiếu, `GET /api/movements/options` Scoped Options và các case phân quyền âm tính, khóa ghi mặc định).

- `Asset-QR-Sprint5-API.postman_collection.json`: Kiểm thử mã QR tài sản, giao phạm vi hai quyền và các trường hợp thiếu quyền.

## Kế hoạch và chu kỳ bảo trì

Kế hoạch và chu kỳ có 11 operations dưới `/api/maintenance`. Permission Contract 1.5.0 giữ quyền Plan/Cycle của 1.4.0. Collection `postman/Maintenance-API.postman_collection.json` dùng shared environment với các biến fixture để trống. D-A03/E-I01 còn `FE_ACK_PENDING`. Kết quả build lỗi của MVP04 là evidence lịch sử. Build trên snapshot Work/Result stage 15 đã PASS local. SEC-03, DEP-01 và DB-03 vẫn BLOCKED. [Tích hợp Plan/Cycle và Scheduler](MAINTENANCE-API-INTEGRATION.md), [Bàn giao Work/Result](MAINTENANCE-WORK-RESULT-API.md#8-bàn-giao-kiểm-thử-frontend).
