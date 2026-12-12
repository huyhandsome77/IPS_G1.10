# TÀI LIỆU KỸ THUẬT ĐẶC TẢ CHI TIẾT ASSET APIS (ASSET API REFERENCE)
## Dự án: Asset Management System (`IPS_G1.10`) — FR-01 & Danh mục (Cập nhật G1GO-72)
**Phiên bản:** 2.0.0 — Supabase Bearer Auth, RBAC Permission Contract & Data Scope

> [!IMPORTANT]
> Tài liệu này đã được đồng bộ với [BACKEND-AUTHORIZATION.md](./BACKEND-AUTHORIZATION.md) và [permission-contract.json](../../src/lib/security/permission-contract.json). Header legacy `x-user-id` đã bị loại bỏ hoàn toàn ở mọi môi trường.

---

## 1. TỔNG QUAN XÁC THỰC & PHÂN QUYỀN FR-01

Mọi endpoint dưới `/api/assets`, `/api/categories`, `/api/models` yêu cầu:
- Header `Authorization: Bearer <Supabase JWT>` hợp lệ, ánh xạ tới bản ghi `public.users` đang hoạt động (`is_active = true`).
- Grant hiệu lực trong PostgreSQL (`user_roles`, `role_permissions`, `permission_scope_grants`) nằm trong trần vai trò cho phép bởi `permission-contract.json`.
- **Không có ADMIN bypass:** Vai trò `ADMIN` thuần túy luôn bị từ chối `403 FORBIDDEN`.
- **Phạm vi dữ liệu (`Data Scope`):**
  - `NVQLTS`, `NVKT`, `NQL`: `ALL`, `DEPARTMENT_TREE`, `DEPARTMENT`, `SELF` (theo grant thực tế của `asset.read`).
  - `NPT`: chỉ được phép `SELF` (`custodian_id = actorId`) trên `asset.read`. Khi hết trách nhiệm, `NPT` mất quyền đọc hồ sơ hiện tại (trả `404 ASSET_NOT_FOUND`), chỉ giữ quyền xem phiếu liên quan ở chế độ `PERSONAL`.

---

## 2. `POST /api/assets` — TẠO MỚI HỒ SƠ TÀI SẢN (`IMPLEMENTED`)

- **Authentication:** `Authorization: Bearer <accessToken>`
- **Required Permission:** `asset.create`
- **Role Eligibility:** Chỉ `NVQLTS` (hỗ trợ alias `ASSET_MANAGER`). `NVKT`, `NPT`, `NQL`, `ADMIN` bị từ chối `403 FORBIDDEN`.
- **Data Scope:** Hiện yêu cầu `ALL` tường minh vì tài sản mới chưa gán đơn vị/người phụ trách và schema chưa hỗ trợ phạm vi kho/dự án (Blocker B04; không tự cấp `ALL`).
- **Object-Level & Transaction Authorization:** Kiểm tra quyền trước và tái kiểm tra quyền trong `$transaction` (`FOR SHARE` trên chuỗi RBAC) trước khi ghi `Asset`, `AssetSpecification`, và `AssetHistory (CREATED)`.
- **Strict Input Validation (cấm mass assignment):**
  - Cho phép: `modelId`, `assetCode`, `assetName`, `serialNumber`, `description`, `conditionStatus`, `locationId`, `receivedDate`, `warrantyExpiryDate`, `specifications`.
  - Nghiêm cấm (trả `400 DISALLOWED_FIELD`): `categoryId`, `createdBy`, `lifecycleStatus`, `departmentId`, `custodianId`, `deletedAt`.
  - `createdBy`, `createdAt`, `lifecycleStatus = "IN_STOCK"` luôn do Backend xác định.
- **Error Responses:** `400` (`VALIDATION_ERROR`, `DISALLOWED_FIELD`, `MALFORMED_JSON`, `MODEL_INACTIVE`, `CATEGORY_INACTIVE`, `REQUIRED_SPECIFICATION_MISSING`, `INVALID_SPECIFICATION_VALUE`), `401` (`AUTH_REQUIRED`, `AUTH_INVALID_TOKEN`), `403` (`FORBIDDEN`, `INVALID_SECURITY_GRANT`), `404` (`MODEL_NOT_FOUND`), `409` (`ASSET_CODE_DUPLICATE`, `SERIAL_NUMBER_DUPLICATE`), `413` (`PAYLOAD_TOO_LARGE`), `415` (`UNSUPPORTED_MEDIA_TYPE`), `500`, `503`.

---

## 3. `GET /api/assets` — DANH SÁCH, TRA CỨU MÃ VÀ TÌM KIẾM CÓ LỌC (`IMPLEMENTED`)

### 3.1. Mode A (Không query hoặc chỉ `?assetCode=...`)
- **Authentication:** `Authorization: Bearer <accessToken>`
- **Required Permission:** `asset.read` (không yêu cầu `asset.allocation.read`).
- **Role Eligibility:** `NVQLTS`, `NVKT`, `NPT`, `NQL` (`ADMIN` thuần túy bị từ chối `403`).
- **Data Scope:** Áp dụng phạm vi `asset.read` trước truy vấn danh sách và tra cứu mã không phân biệt hoa/thường (`?assetCode=...`). Tài sản ngoài phạm vi không xuất hiện trong danh sách và trả `404 ASSET_NOT_FOUND` khi tra cứu theo mã.

### 3.2. Mode B (Có bất kỳ bộ lọc / phân trang nào: `search`, `departmentId`, `custodianId`, `locationId`, `allocationStatus`, `page`, `limit`)
- **Required Permission:** `asset.read` **VÀ** `asset.allocation.read` (vì trả metadata phân bổ `allocationStatus`, `assignmentStartedAt`).
- **Data Scope:** Giao phạm vi hai quyền được áp dụng trước filter, count, pagination và truy vấn batch `assignmentStartedAt`. Giao dịch `PENDING` ngoài phạm vi không bị lộ qua `allocationStatus=PENDING_RECEIPT`.
- **Error Responses:** `400` (`VALIDATION_ERROR`), `401`, `403`, `404` (chỉ Mode A `?assetCode=`), `500`, `503`.

---

## 4. `GET /api/assets/{id}` — CHI TIẾT HỒ SƠ TÀI SẢN THEO ID (`IMPLEMENTED`)

- **Authentication:** `Authorization: Bearer <accessToken>`
- **Required Permission:** `asset.read`
- **Role Eligibility:** `NVQLTS`, `NVKT`, `NPT`, `NQL` (`ADMIN` bị từ chối `403`).
- **Object-Level Authorization:** Chặn direct ID lookup ngoài phạm vi bằng `404 ASSET_NOT_FOUND` (không phân biệt ID không tồn tại và ID ngoài phạm vi).
- **Error Responses:** `400` (`INVALID_ASSET_ID`), `401`, `403`, `404` (`ASSET_NOT_FOUND`), `500`, `503`.

---

## 5. `PATCH /api/assets/{id}` — CẬP NHẬT HỒ SƠ TÀI SẢN (`BLOCKED_OR_DENIED`)

- **Implementation Status:** `BLOCKED_OR_DENIED` (Blocker B02).
- **Authentication:** `Authorization: Bearer <accessToken>` (`401` nếu thiếu/sai token).
- **Required Permission:** `asset.update` (đang bị khóa trong `permission-contract.json` do mâu thuẫn giữa phần mô tả vai trò và bảng thao tác FR-01).
- **Role Eligibility:** `[]` (từ chối `403 FORBIDDEN` với mọi vai trò, kể cả khi tồn tại stale grant trong CSDL).
- **Ràng buộc khi BA xác nhận mở lại:** Nghiêm cấm mass assignment và sửa trực tiếp `departmentId`, `custodianId`, `locationId`, `lifecycleStatus`.

---

## 6. `DELETE /api/assets/{id}` — XÓA HỒ SƠ TÀI SẢN (`BLOCKED_OR_DENIED`)

- **Implementation Status:** `BLOCKED_OR_DENIED`.
- **Authentication:** `Authorization: Bearer <accessToken>` (`401` nếu thiếu/sai token).
- **Required Permission:** `asset.delete` (bị chặn với mọi vai trò theo ma trận FR-01: không cho phép xóa hồ sơ hoặc lịch sử qua API nghiệp vụ).
- **Role Eligibility:** `[]` (từ chối `403 FORBIDDEN` với mọi vai trò).

---

## 7. API DANH MỤC HỖ TRỢ (`/api/categories`, `/api/models`)

| Endpoint | Permission | Role Eligibility | Scope | Implementation Status |
|---|---|---|---|---|
| `GET /api/categories`, `GET /api/categories/{id}` | `category.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `ALL` tường minh | `IMPLEMENTED` |
| `POST /api/categories` | `category.create` | `[]` | — | `BLOCKED_OR_DENIED` (B03) |
| `GET /api/models`, `GET /api/models/{id}` | `model.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `ALL` tường minh | `IMPLEMENTED` |
| `POST /api/models` | `model.create` | `[]` | — | `BLOCKED_OR_DENIED` (B03) |

- Danh mục và mẫu tài sản là dữ liệu tham chiếu global không có ownership, nên giữ yêu cầu grant `ALL` tường minh và không tự cấp grant.
- `ADMIN` thuần túy bị từ chối `403 FORBIDDEN` trên toàn bộ endpoint danh mục/mẫu.
- `POST /api/categories` và `POST /api/models` bị chặn fail-closed `403 FORBIDDEN` cho đến khi BA xác nhận ma trận CRUD danh mục (Blocker B03).

---

## 8. QUY CHUẨN THÔNG SỐ KỸ THUẬT ĐỘNG & MÃ LỖI

| Kiểu dữ liệu (`dataType`) | Giá trị hợp lệ | Giá trị bị từ chối (`400 INVALID_SPECIFICATION_VALUE`) |
| :--- | :--- | :--- |
| **`STRING`** | `"Intel Core i7"`, `"4 MP"` | `""`, `"   "`, `true`, `false` |
| **`NUMBER`** | `16`, `512`, `14.5`, `"16"` | `""`, `"16GB"`, `NaN`, `Infinity`, `true` |
| **`BOOLEAN`** | `true`, `false`, `"true"`, `"false"` | `1`, `0`, `"yes"`, `"no"`, `""` |
| **`DATE`** | `"2026-11-25"` | `"2026-02-30"`, `"25/11/2026"`, `""` |

- Toàn bộ API trả header `Cache-Control: no-store`, `Pragma: no-cache`, `Vary: Authorization` (và `WWW-Authenticate: Bearer` khi `401`).
- Chi tiết bảng mã lỗi đầy đủ xem tại [BACKEND-AUTHORIZATION.md](./BACKEND-AUTHORIZATION.md#5-contract-với-frontend--mã-lỗi-chuẩn) và [openapi.yaml](./openapi.yaml).
