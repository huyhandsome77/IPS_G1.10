# Báo cáo bàn giao G1GO-72 – Xây dựng và tích hợp phân quyền Backend (Sprint 4)

- **Jira Task:** G1GO-72 – Xây dựng và tích hợp phân quyền Backend
- **Dự án:** IPS_G1.10 – Hệ thống quản lý tài sản và thiết bị an ninh
- **Branch triển khai:** `feat/backend-authorization` (tạo từ `main` tại commit `d89f96c`)
- **Trạng thái:** Hoàn thành triển khai & kiểm thử trên branch riêng, sẵn sàng review trước khi commit/push.

---

## 1. Căn cứ nghiệp vụ

- Tài liệu ma trận quyền chính thức: [PERMISSION-MATRIX-FR01-FR03.md](./PERMISSION-MATRIX-FR01-FR03.md) (FR-01 Hồ sơ tài sản, FR-02 Phân bổ & Bàn giao, FR-03 Biến động tài sản).
- Nguyên tắc bảo mật bắt buộc:
  - **Deny by default**, không có bypass cho `ADMIN`.
  - Xác thực hoàn toàn bằng Bearer Access Token (Supabase Auth JWT + `auth.users` → internal `public.users`), không dùng header `x-user-id`, không tin tưởng `actorId`/role/scope do client gửi.
  - Chuỗi kiểm tra đầy đủ: `User → UserRole → Role → RolePermission → PermissionScopeGrant` (kiểm tra `is_active`, `revoked_at`, `expires_at`, và trạng thái `department.is_active` theo từng request, không cache quyền giữa các request).
  - Loại bỏ grant không hợp lệ ngay tại cạnh role cấp grant (role-edge ceiling enforcement).
  - Mọi thao tác ghi đều kiểm tra quyền trước và tái kiểm tra trong database transaction sau khi giữ row lock (`FOR UPDATE` trên thực thể nghiệp vụ, `FOR SHARE` trên chuỗi RBAC).

---

## 2. Source và migration chain thực tế

- **Branch nền:** `main` (đồng bộ `origin/main` tại commit `d89f96c`).
- **Migration chain thực tế trên `main` (6 migrations):**
  1. `20261119050000_init_assets`
  2. `20261119060000_add_asset_profile_fr01`
  3. `20261120000000_refine_asset_profile_constraints`
  4. `20261120010000_link_users_supabase_auth`
  5. `20261202000000_add_asset_allocation_handover`
  6. `20261204000000_add_rbac`
- **Lưu ý branch liên quan:** Migration thứ 7 (`20261208000000_add_asset_movement_sprint4`) hiện chỉ tồn tại trên `origin/feat/asset-movement-db`, chưa merge vào `main`. Theo đúng phạm vi G1GO-72, không tự merge feature branch khác và không chỉnh sửa historical migrations.
- **Công nghệ nền:** Next.js `16.4.6` (`cacheComponents: true`), TypeScript, Prisma `6.19.3`, PostgreSQL `17`, Supabase Auth.

---

## 3. Hiện trạng trước triển khai (Gap Analysis)

Qua rà soát baseline tại `d89f96c` (đã xác nhận clean `prisma validate`, `typecheck`, `lint`, offline tests):

1. **Chưa có Permission Contract trung tâm (`permission-contract.json`):** `databaseGrantSource` chưa lấy `role_code` và chưa giới hạn trần quyền/scope theo vai trò. Nếu `ADMIN` có stale grant `ALL` trong DB hoặc `NPT` có grant `ALL`/`DEPARTMENT`, runtime trước đó vẫn cộng gộp các grant này.
2. **Sai lệch quyền `GET /api/assets/eligible-for-allocation`:** Endpoint trước đó kiểm tra `asset.read + asset.allocation.read`, khiến `NVKT`, `NPT`, `NQL` có thể truy cập danh sách đủ điều kiện phân bổ (trái ma trận quyền, vốn chỉ cho phép `NVQLTS` với `asset.allocation.create`).
3. **`GET /api/allocations/options` lộ danh bạ toàn hệ thống:** Endpoint từng trả toàn bộ `users`, `email`, `departments`, `locations` không có scope/contract danh bạ được xác nhận.
4. **Hành động chưa có quyết định BA / bị cấm theo ma trận chưa bị chặn fail-closed ở tầng policy mặc định:** `asset.update` (mâu thuẫn B02), `asset.delete` (cấm mọi vai trò), `category.create`, `model.create` (B03), `asset.allocation.cancel` (B06) còn nằm trong tập quyền bật mặc định và có thể được `/api/auth/me` quảng bá.
5. **Chưa phân tách `FULL` và `PERSONAL` visibility cho phiếu & chống suy luận dữ liệu:** Response chưa có trường `visibility: FULL | PERSONAL`, chưa che source/destination/nested profile/notes/`allocationEvents` cho phiếu `PERSONAL`, chưa lọc anti-inference cho `?departmentId=` trên `GET /api/allocations` và `GET /api/handovers`, và chưa tối ưu batch check `asset.read` cho nested `asset`.
6. **Chưa có hợp đồng FR-03 dự phòng (`movement-contract.ts`)** với trạng thái `RESERVED_NOT_ENABLED` và quy tắc `noSubstituteReceipt: true`.
7. **Chưa có công cụ kiểm kê chỉ đọc (`authorization-inventory.mjs`), suite kiểm thử phân quyền chuyên biệt (offline + PG17 + Next.js HTTP + non-owner RLS) và Postman Collection phân quyền.**
8. **Phát hiện trong kiểm thử PostgreSQL 17 thực tế (đã xử lý triệt để):**
   - **Lỗi SQL 3-valued logic (`NULL`) trong `compileScopes`:** Mệnh đề Prisma `items: { every: ... }` dịch ra `NOT EXISTS (... AND NOT (...))`. Khi `from_department_id IS NULL` (tài sản từ kho) hoặc `asset.department_id IS NULL`, biểu thức `NOT (NULL IN (...))` trả về `NULL` (UNKNOWN) thay vì `TRUE`, làm `NOT EXISTS` trả về `TRUE` và lọt phiếu ngoài phạm vi cho user có scope `DEPARTMENT(A)`. Đã sửa bằng cách bọc điều kiện `{ not: null }` tường minh cho tất cả cột nullable trong `assets`, `sourceConds`, `destConds`.
   - **Tương tác `SELECT ... FOR SHARE` với RLS cho non-owner runtime role:** Trên PostgreSQL 17, `SELECT ... FOR SHARE` yêu cầu quyền bảng `UPDATE` và áp dụng `USING` của `FOR UPDATE` policy. Đã chứng minh mô hình chuẩn `GRANT SELECT, UPDATE` kết hợp RLS `FOR SELECT USING (true)` và `FOR UPDATE USING (true) WITH CHECK (false)` cho phép `FOR SHARE` hoạt động mà vẫn chặn tuyệt đối mọi lệnh `UPDATE` thực tế bằng lỗi RLS `42501`.

---

## 4. Các thay đổi đã thực hiện

### 4.1. Permission Contract & Core Authorization
- Tạo [permission-contract.json](../../src/lib/security/permission-contract.json): định nghĩa 5 vai trò chuẩn (`NVQLTS` với alias `ASSET_MANAGER`, `NVKT`, `NPT`, `NQL`, `ADMIN`), 13 permission `ENABLED`, 5 permission `BLOCKED` (`asset.update`, `asset.delete`, `category.create`, `model.create`, `asset.allocation.cancel`) và 16 permission `RESERVED_NOT_ENABLED` cho FR-03.
- Cập nhật [database-grants.ts](../../src/lib/security/database-grants.ts): bổ sung `r.role_code AS "roleCode"` trong truy vấn `load()` (giữ `FOR SHARE OF g, ur, rp, r, p, u`) và `loadAll()` (không giữ khóa), lọc bỏ ngay grant thuộc `ADMIN`, role chưa xác nhận, permission bị chặn/dự phòng hoặc scope vượt trần của role.
- Cập nhật [grants.ts](../../src/lib/security/grants.ts):
  - Triển khai role-edge ceiling check trong `loadScopes()` và `loadEffectivePermissionCatalog()`.
  - Tách biệt `fullTransactions`, `personalTransactions`, `resolvedScope` trong `CompiledAccess`, bổ sung `isTransactionCoveredByFullScope()` yêu cầu bao phủ **đồng thời nguồn và đích** của mọi item.
  - Sửa lỗi SQL 3-valued `NULL` bằng `{ not: null }` guard trong `compileScopes()`.
- Cập nhật [auth.service.ts](../../src/modules/auth/auth.service.ts): `GET /api/auth/me` chỉ đánh giá trên `ENABLED_RUNTIME_PERMISSIONS`, không bao giờ quảng bá action bị chặn hoặc dự phòng.

### 4.2. FR-01, Danh mục & Fail-Closed Guard
- Cập nhật [asset-write-authorization.ts](../../src/modules/assets/asset-write-authorization.ts) và [catalog-authorization.ts](../../src/lib/security/catalog-authorization.ts): fail-closed `403 FORBIDDEN` cho mọi permission bị khóa (`asset.update`, `asset.delete`, `category.create`, `model.create`) trên `allocationPolicy` mặc định, đồng thời bảo toàn khả năng inject policy mock cho unit test khóa dòng hiện hữu.
- Cập nhật [route.ts](../../src/app/api/allocations/options/route.ts): giữ `unstable_rethrow(error)` tương thích Next.js 16 `cacheComponents`, xác thực Bearer (`401`) trước rồi fail-closed `403 AUTHORIZATION_NOT_CONFIGURED` không truy vấn DB (Blocker B05).

### 4.3. FR-02, `eligible-for-allocation`, `FULL`/`PERSONAL` Visibility & Anti-Inference
- Cập nhật [allocation.controller.ts](../../src/modules/asset-allocation/allocation.controller.ts) và [allocation.service.ts](../../src/modules/asset-allocation/allocation.service.ts):
  - `GET /api/assets/eligible-for-allocation` chỉ cho phép `NVQLTS` với quyền `asset.allocation.create` và scope riêng của quyền này (không dùng `asset.read + asset.allocation.read`).
  - Thao tác ghi (`create`, `patch`, `submit`) yêu cầu `fullTransactions` (cả nguồn & đích) và tái kiểm tra scope hiện tại của tài sản sau row lock `FOR UPDATE`.
  - Thao tác tiếp nhận (`receipt`) cho phép 4 vai trò nghiệp vụ (`NVQLTS`, `NVKT`, `NPT`, `NQL`) có `asset.handover.receive` khi `actorId === toCustodianId`, không cần kiêm `NPT`, không xác nhận thay, tái kiểm tra sau row lock.
  - Bổ sung phân loại `FULL | PERSONAL` và batch lookup `resolveReadableAssetIds()` (tránh N+1 query) cho `list`, `detail`, `history`, `create`, `patch`, `submit`, `receipt`.
  - Bổ sung chống suy luận (anti-inference): `?departmentId=` chỉ áp dụng trên nhánh `fullTransactions` đối với cả `GET /api/allocations` và `GET /api/handovers`, ngăn user `PERSONAL` dò phòng ban bị che qua `total`/kết quả lọc.
- Cập nhật [allocation.mapper.ts](../../src/modules/asset-allocation/allocation.mapper.ts): thêm `visibility: "FULL" | "PERSONAL"`, che đồng nhất ở header và items (`from`, `to.departmentId`, `to.department`, `asset`, `warnings`, `reason`, `items[].note`, `receiptNote` nhạy cảm); trả `allocationEvents: []` cho `PERSONAL` ở endpoint lịch sử; ở chế độ `FULL` chỉ nhúng nested `asset` khi người gọi còn quyền `asset.read` bao phủ tài sản đó.

### 4.4. Chuẩn bị FR-03, Provisioning, Inventory, Tài liệu & Postman
- Tạo [movement-contract.ts](../../src/lib/security/movement-contract.ts): khai báo 16 permission FR-03 ở trạng thái `RESERVED_NOT_ENABLED`, `noSubstituteReceipt: true`, `receiptActorCondition: "actorId === expectedReceiverId"`, helper `assertMovementReceiptActorMatchesExpected()`.
- Cập nhật [security-provision.mjs](../../scripts/security-provision.mjs): đồng bộ trực tiếp với `permission-contract.json`, từ chối `ADMIN`, role chưa xác nhận, permission bị chặn/dự phòng và scope vượt trần role.
- Tạo [authorization-inventory.mjs](../../scripts/authorization-inventory.mjs): công cụ kiểm kê chỉ đọc (`SET TRANSACTION READ ONLY`), phát hiện `ADMIN_BUSINESS_GRANT`, `DISALLOWED_ROLE_PERMISSION`, `DISALLOWED_ROLE_SCOPE`, `BLOCKED_PERMISSION_GRANT`, `RESERVED_PERMISSION_GRANT`, `STALE_GRANT`, `APPROVED_ROLE_ALIAS`, `UNCONFIRMED_ROLE_CODE`, `DUPLICATE_PERMISSION_CODE` và xuất đề xuất thu hồi mà không tự ghi DB.
- Cập nhật tài liệu API ([openapi.yaml](../api/openapi.yaml), [BACKEND-AUTHORIZATION.md](../api/BACKEND-AUTHORIZATION.md), [API-GUIDE.md](../api/API-GUIDE.md), [ASSET-API.md](../api/ASSET-API.md)): bỏ toàn bộ hướng dẫn `x-user-id`, đồng bộ `eligible-for-allocation`, thêm `visibility`, thêm metadata phân quyền và `x-implementation-status` trên 26 operations.
- Cập nhật [Asset-Allocation-Handover-API.postman_collection.json](../../postman/Asset-Allocation-Handover-API.postman_collection.json) và tạo mới [Backend-Authorization.postman_collection.json](../../postman/Backend-Authorization.postman_collection.json) với negative cases, kiểm tra 5 vai trò, direct-ID 404, `FULL`/`PERSONAL` anti-inference và guard chặn write trên môi trường dùng chung.

---

## 5. Permission Mapping theo từng endpoint

| Endpoint | Auth | Permission yêu cầu | Vai trò đủ điều kiện | Data Scope | Object/Business Guard | Trạng thái |
| --- | --- | --- | --- | --- | --- | --- |
| `GET /api/health/db` | Public | None | All | N/A | Chỉ trả status kỹ thuật | `IMPLEMENTED` |
| `GET /api/docs` | Public | None | All | N/A | Phục vụ OpenAPI spec | `IMPLEMENTED` |
| `POST /api/auth/login` | Public | None | Active users | N/A | Supabase Auth sign-in | `IMPLEMENTED` |
| `POST /api/auth/refresh` | Public | None | Active users | N/A | Refresh token | `IMPLEMENTED` |
| `POST /api/auth/logout` | Bearer | None | Authenticated | SELF | Revoke session | `IMPLEMENTED` |
| `GET /api/auth/me` | Bearer | None (lọc grant hợp lệ) | Authenticated | Theo từng permission | Chỉ trả `ENABLED` permissions, loại bỏ `ADMIN`/stale/blocked | `IMPLEMENTED` |
| `GET /api/categories` | Bearer | `category.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `ALL` tường minh | Không tự cấp ALL | `IMPLEMENTED` |
| `GET /api/categories/{id}` | Bearer | `category.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `ALL` tường minh | Direct ID kiểm tra quyền | `IMPLEMENTED` |
| `POST /api/categories` | Bearer | `category.create` | None (B03) | N/A | Fail-closed `403 FORBIDDEN` | `BLOCKED_OR_DENIED` |
| `GET /api/models` | Bearer | `model.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `ALL` tường minh | Không tự cấp ALL | `IMPLEMENTED` |
| `GET /api/models/{id}` | Bearer | `model.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `ALL` tường minh | Direct ID kiểm tra quyền | `IMPLEMENTED` |
| `POST /api/models` | Bearer | `model.create` | None (B03) | N/A | Fail-closed `403 FORBIDDEN` | `BLOCKED_OR_DENIED` |
| `GET /api/assets` | Bearer | `asset.read` (+ `asset.allocation.read` cho Mode B) | `NVQLTS`, `NVKT`, `NPT` (`SELF`), `NQL` | `ALL`/`DEPT_TREE`/`DEPT`/`SELF` | Scope áp trước search/filter/count/pagination; không yêu cầu `allocation.read` cho Mode A | `IMPLEMENTED` |
| `GET /api/assets/{id}` | Bearer | `asset.read` | `NVQLTS`, `NVKT`, `NPT` (`SELF`), `NQL` | `ALL`/`DEPT_TREE`/`DEPT`/`SELF` | Direct ID/code ngoài phạm vi → `404` | `IMPLEMENTED` |
| `POST /api/assets` | Bearer | `asset.create` | `NVQLTS` | `ALL` (B04) | Strict input fields, chặn gán trực tiếp ownership/lifecycle | `IMPLEMENTED` |
| `PATCH /api/assets/{id}` | Bearer | `asset.update` | None (B02) | N/A | Fail-closed `403 FORBIDDEN`, chặn mass assignment | `BLOCKED_OR_DENIED` |
| `DELETE /api/assets/{id}` | Bearer | `asset.delete` | None | N/A | Cấm xóa hồ sơ với mọi vai trò → `403 FORBIDDEN` | `BLOCKED_OR_DENIED` |
| `GET /api/assets/eligible-for-allocation` | Bearer | `asset.allocation.create` | `NVQLTS` | Scope riêng của `asset.allocation.create` | Chặn `NVKT`/`NPT`/`NQL`/`ADMIN`; không dùng `asset.read+allocation.read` | `IMPLEMENTED` |
| `GET /api/assets/{assetCode}/allocation-history` | Bearer | `asset.allocation.history.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `FULL` hoặc `PERSONAL` | Route folder `[id]` nhận `assetCode`; `PERSONAL` trả `allocationEvents: []` và che source/dest | `IMPLEMENTED` |
| `GET /api/allocations/options` | Bearer | Unconfigured (B05) | None | N/A | `401` nếu thiếu token; `403 AUTHORIZATION_NOT_CONFIGURED` | `BLOCKED_OR_DENIED` |
| `GET /api/allocations` | Bearer | `asset.allocation.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `FULL` (nguồn+đích) hoặc `PERSONAL` | Anti-inference `?departmentId` chỉ áp cho `FULL` | `IMPLEMENTED` |
| `POST /api/allocations` | Bearer | `asset.allocation.create` (+ `asset.handover.create` nếu `SUBMIT`) | `NVQLTS` | `FULL` (nguồn+đích) + current asset scope | `FOR UPDATE` + re-authorize + kiểm tra representative/handover | `IMPLEMENTED` |
| `GET /api/allocations/{id}` | Bearer | `asset.allocation.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `FULL` hoặc `PERSONAL` | Ngoài phạm vi → `404`; `PERSONAL` bị che | `IMPLEMENTED` |
| `PATCH /api/allocations/{id}` | Bearer | `asset.allocation.update` | `NVQLTS` | `FULL` (nguồn+đích) + current asset scope | Chỉ sửa `DRAFT`; tái kiểm tra sau `FOR UPDATE` | `IMPLEMENTED` |
| `DELETE /api/allocations/{id}` | Bearer | `asset.allocation.cancel` | None (B06) | N/A | Chưa mở handler (`405 Method Not Allowed`), không khai báo operation trong OpenAPI; `asset.allocation.cancel = BLOCKED` | `BLOCKED_OR_DENIED` |
| `GET /api/handovers` | Bearer | `asset.handover.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `FULL` hoặc `PERSONAL` | Anti-inference `?departmentId` chỉ áp cho `FULL` | `IMPLEMENTED` |
| `POST /api/handovers` | Bearer | `asset.handover.create` | `NVQLTS` | `FULL` (nguồn+đích) + current asset scope | Chuyển `DRAFT → PENDING`; tái kiểm tra sau `FOR UPDATE` | `IMPLEMENTED` |
| `GET /api/handovers/{id}` | Bearer | `asset.handover.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `FULL` hoặc `PERSONAL` | Ngoài phạm vi → `404`; `PERSONAL` bị che | `IMPLEMENTED` |
| `POST /api/handovers/{id}/receipt` | Bearer | `asset.handover.receive` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `SELF` (hoặc phạm vi cho phép) | Bắt buộc `actorId === toCustodianId`, trạng thái `PENDING`, không xác nhận thay | `IMPLEMENTED` |

---

## 6. Đối chiếu ma trận quyền

| Vai trò | Hồ sơ (FR-01) | Danh mục | Phân bổ & Bàn giao (FR-02) | Tiếp nhận bàn giao | Biến động (FR-03) | Kiểm chứng |
| --- | --- | --- | --- | --- | --- | --- |
| `NVQLTS` (`ASSET_MANAGER`) | Đọc theo scope; Tạo (`ALL`, B04); Sửa/Xóa chặn | Đọc (`ALL`); Tạo chặn (B03) | Đủ quyền `eligible`, tạo/sửa/gửi bàn giao khi đủ nguồn & đích | Có, khi đúng người nhận | Hợp đồng dự phòng (`RESERVED_NOT_ENABLED`) | PASS |
| `NVKT` | Đọc theo scope; Tạo/Sửa/Xóa chặn | Đọc (`ALL`); Tạo chặn | Đọc phiếu theo scope (`FULL`/`PERSONAL`); chặn quản lý & `eligible` | Có, khi đúng người nhận | Tiếp nhận điều chuyển (`RESERVED`); chặn nhận lại thu hồi | PASS |
| `NPT` | Chỉ đọc `SELF` (custodian hiện tại); grant rộng bị loại bỏ | Đọc (`ALL`); Tạo chặn | Chỉ xem phiếu liên quan (`PERSONAL`); chặn quản lý & `eligible` | Có, khi đúng người nhận | Tiếp nhận điều chuyển (`RESERVED`); chặn nhận lại thu hồi | PASS |
| `NQL` | Đọc giám sát theo scope; chặn tạo/sửa/xóa | Đọc (`ALL`); Tạo chặn | Đọc giám sát theo scope; chặn quản lý & `eligible` | Có, khi đúng người nhận | Tiếp nhận điều chuyển (`RESERVED`); chặn phê duyệt/thu hồi | PASS |
| `ADMIN` | Từ chối hoàn toàn (kể cả khi có stale `ALL` grant) | Từ chối | Từ chối hoàn toàn | Không xác nhận thay | Từ chối hoàn toàn | PASS |
| Kiêm nhiệm (`ADMIN` + `NVQLTS` Dept B) | Loại bỏ stale grant `ADMIN`, chỉ giữ phạm vi Dept B | Theo grant hợp lệ của vai trò nghiệp vụ | Chỉ quản lý & `eligible` trong Dept B | Chỉ nhận phiếu của bản thân | Theo vai trò nghiệp vụ khi FR-03 bật | PASS |

---

## 7. FULL và PERSONAL Visibility

- **Điều kiện `FULL`:** Grant hợp lệ của đúng permission hiện tại bao phủ **cả nguồn (`from`) và đích (`to`)** của mọi item trong phiếu (tính theo `fromDepartmentId`/`toDepartmentId` và `fromCustodianId`/`toCustodianId`, không thay thế bằng `asset.departmentId` hiện tại).
- **Điều kiện `PERSONAL`:** Không thỏa `FULL`, nhưng người dùng là bên liên quan trực tiếp (`handoverBy`, `receivedBy`, `respondedBy`, `fromCustodianId`, `toCustodianId`).
- **Quy tắc che dữ liệu cho `PERSONAL`:**
  - Header & item: ẩn `from` (`departmentId`, `department`, `locationId`, `location`, `custodianId`, `custodian` → `null`), ẩn `to.departmentId` & `to.department` (`null`), ẩn `reason`, `items[].note`, ẩn `receiptNote` nhạy cảm.
  - Nested asset: trả `asset: null`, `warnings: []` (không tự cấp quyền xem hồ sơ tài sản hiện tại từ quyền xem phiếu; người hết trách nhiệm vẫn chỉ thấy phiếu liên quan, không thấy hồ sơ hiện tại).
  - Lịch sử phân bổ: `allocationEvents: []`.
- **Quy tắc cho `FULL`:** Chỉ nhúng nested `asset` và `warnings` khi người dùng còn quyền `asset.read` bao phủ tài sản tương ứng; sử dụng 1 truy vấn batch (`resolveReadableAssetIds`) cho toàn bộ trang danh sách, không phát sinh N+1 query.
- **Chống suy luận (Anti-Inference):** Bộ lọc `?departmentId=...` trên cả `GET /api/allocations` và `GET /api/handovers` chỉ khớp với nhánh `fullTransactions`. Tài khoản chỉ có `PERSONAL` gửi `?departmentId=<dept>` nhận về `items: []`, `total: 0`, không thể dò được phòng ban bị che.

---

## 8. Data Scope

- Kế thừa 4 cấp scope: `ALL`, `DEPARTMENT_TREE`, `DEPARTMENT`, `SELF`.
- **Độc lập theo từng permission:** Không gộp scope giữa các permission khác nhau (ví dụ: `NQL` đọc Dept A + `NVQLTS` quản lý Dept B → đọc được Dept A & B theo grant đọc, nhưng chỉ quản lý được Dept B).
- **Ràng buộc theo vai trò:** `NPT` chỉ được phép `SELF` cho `asset.read` và các quyền đọc/nhận phiếu từ vai trò `NPT`; nếu DB có grant rộng sai cấu hình cho `NPT`, runtime tự động loại bỏ tại role edge.
- **Kháng lỗi SQL 3-valued `NULL` & chống vacuous truth của `every`:**
  - Mọi điều kiện trên cột nullable trong `compileScopes` (`departmentId`, `custodianId`, `fromDepartmentId`, `toDepartmentId`, `fromCustodianId`, `toCustodianId`) đều có guard `{ not: null }` tường minh để mệnh đề Prisma `every` (`NOT EXISTS (... AND NOT (...))`) luôn có giá trị logic 2 trạng thái (`TRUE`/`FALSE`), không bao giờ trả `UNKNOWN`/`NULL`.
  - **Phiếu không có item (0 items):** `fullTransactions` ghép bắt buộc `{ items: { some: {}, every: ... } }` và mọi truy vấn phiếu (`getTransactionWithAccess`, `list`, `history`) đều có `items: { some: ... }`; hàm JS `isTransactionCoveredByFullScope` trả `false` khi `!items.length` → chặn triệt để vacuous truth của `every`.
  - **Phiếu nhiều item (multi-item):** Chỉ khớp `FULL` khi **tất cả** item đều thỏa đồng thời scope nguồn (`sourceConds`) và scope đích (`destConds`); chỉ cần 1 item có nguồn/đích ngoài phạm vi hoặc `NULL` không được phủ thì toàn bộ phiếu bị từ chối `FULL`.
  - **Mệnh đề `NOT` khác:** `allocationStatusWhere` dùng `{ NOT: { transactionItems: { some: ... } } }` (dịch sang `NOT (EXISTS (...))`), luôn là biểu thức 2 trạng thái chuẩn SQL.
- **Không tự ánh xạ dự án/kho/vị trí:** Schema hiện chưa có bảng/cột scope cho project/warehouse/location; không tự quy đổi sang `departmentId`/`locationId` và không tự cấp `ALL` (ghi nhận tại Blocker B04).

---

## 9. Provisioning Readiness & Non-Owner RLS

- [security-provision.mjs](../../scripts/security-provision.mjs) đã tích hợp kiểm tra trần hợp đồng quyền cho cả 5 vai trò (hỗ trợ alias `ASSET_MANAGER → NVQLTS`), chặn cấp quyền cho `ADMIN`, chặn các permission `BLOCKED`/`RESERVED_NOT_ENABLED`, và không tự cấp `ALL`.
- [authorization-inventory.mjs](../../scripts/authorization-inventory.mjs) chạy trong `SET TRANSACTION READ ONLY`, không sửa dữ liệu, đã kiểm chứng trên PostgreSQL 17 cô lập ([inventory.json](./evidence/G1GO-72/inventory.json)). **Chưa chạy trên Supabase dùng chung** theo giới hạn phạm vi (Blocker B08).
- **Phân biệt cấu hình Non-Owner RLS giữa môi trường kiểm thử và Production:**
  - **Cấu hình kiểm thử cục bộ (Isolated Docker PG17 — đã xác minh qua `NONOWNER-RLS-01`):**
    - Tạo 3 role tách biệt: `ips_migrator` (chủ sở hữu bảng), `ips_runtime` (`NOSUPERUSER NOINHERIT NOBYPASSRLS`, không sở hữu bảng), `ips_no_policy` (`NOSUPERUSER NOINHERIT NOBYPASSRLS`, chỉ có `GRANT SELECT` không có RLS policy).
    - Vì `databaseGrantSource.load()` dùng `SELECT ... FOR SHARE` để chống thu hồi quyền đồng thời trong transaction ghi, PostgreSQL yêu cầu bảng có quyền `UPDATE` và đánh giá `USING` của `FOR UPDATE` policy. Trên DB test cục bộ đã thiết lập:
      1. `GRANT SELECT, UPDATE ON public.roles, public.permissions, public.user_roles, public.role_permissions, public.permission_scope_grants TO ips_runtime;` (không cấp `INSERT`/`DELETE`).
      2. RLS bật trên cả 5 bảng RBAC với `FOR SELECT TO ips_runtime USING (true)` và `FOR UPDATE TO ips_runtime USING (true) WITH CHECK (false)`.
    - Kết quả xác minh thực tế: `SELECT ... FOR SHARE` khóa dòng đọc thành công trên cả 5 bảng; mọi lệnh `UPDATE` lên dòng thật trên cả 5 bảng bị chặn bởi RLS (`SQLSTATE 42501`); mọi lệnh `DELETE` bị từ chối (`42501`); `ips_no_policy` thấy `0` dòng trên cả 5 bảng (deny-by-default).
  - **Môi trường Production / Supabase dùng chung:**
    - **Không triển khai bất kỳ RLS policy, database role hay grant nào lên Supabase trong phạm vi G1GO-72.**
    - Khi triển khai production, DBA/DevOps cần xác minh connection runtime không dùng superuser/`BYPASSRLS`/table owner, rà soát tổ hợp database `GRANT` + RLS policy tương ứng (nếu giữ `FOR SHARE`, bắt buộc có `WITH CHECK (false)` trên `FOR UPDATE` và tuyệt đối không cấp `INSERT`/`DELETE` trên 5 bảng RBAC).

---

## 10. Kết quả kiểm thử thực tế

Môi trường kiểm thử cô lập: Docker PostgreSQL `17` (`127.0.0.1:54329`, DB `ips_sprint3_test`, 6 migrations, 3 role độc lập `ips_migrator` / `ips_runtime` / `ips_no_policy`), Next.js `16.4.6` production server (`next start`), local loopback RS256 JWKS/Auth stub trong test harness (không dùng Supabase dùng chung, không có auth bypass trong runtime).

| Hạng mục | Lệnh chạy | Kết quả thực tế | Minh chứng |
| --- | --- | --- | --- |
| Prisma validate & generate | `npx prisma validate`, `npx prisma generate` | **PASS** (0 lỗi) | [checks.txt](./evidence/G1GO-72/checks.txt) |
| Typecheck | `npm run typecheck` (`next typegen && tsc --noEmit`) | **PASS** (0 lỗi) | [checks.txt](./evidence/G1GO-72/checks.txt) |
| Lint | `npm run lint` | **PASS** (0 lỗi, 0 cảnh báo) | [checks.txt](./evidence/G1GO-72/checks.txt) |
| Production build | `npm run build` | **PASS** | [checks.txt](./evidence/G1GO-72/checks.txt) |
| DB Readiness (non-owner `ips_runtime`) | `node scripts/allocation-test-readiness.mjs` | **READY_READ_ONLY** (PG17, 6 migrations, `isSuperuser=false`, `bypassRls=false`, `ownsRbacTables=false`) | [readiness.txt](./evidence/G1GO-72/readiness.txt) |
| Offline suite | `npm run test:offline` | **355 PASS, 0 FAIL, 39 SKIP** (tổng 394; 39 SKIP là các test yêu cầu PG local & 1 test `CANCEL` bị block) | [offline.txt](./evidence/G1GO-72/offline.txt) |
| PostgreSQL integration & concurrency | `npm run test:postgres` | **29 PASS, 0 FAIL, 1 SKIP** (tổng 30; 1 SKIP: `CANCEL vs RECEIVED` – B06) | [postgres.txt](./evidence/G1GO-72/postgres.txt) |
| Authorization suite (offline + PG17) | `npm run test:authorization` | **27 PASS, 0 FAIL, 0 SKIP** (18 offline + 9 PG17) | [postgres.txt](./evidence/G1GO-72/postgres.txt) |
| Real Next.js HTTP suite | `npm run test:authorization:http` | **26 PASS, 0 FAIL, 0 SKIP** | [next-http.txt](./evidence/G1GO-72/next-http.txt) |
| Non-owner HTTP + RLS suite | `npm run test:authorization:nonowner` | **27 PASS, 0 FAIL, 0 SKIP** (`NONOWNER-RLS-01` + 26 HTTP) | [nonowner-http.txt](./evidence/G1GO-72/nonowner-http.txt) |
| Read-only inventory (local PG17) | `node scripts/authorization-inventory.mjs --local-test` | **PASS** (6 roles, 18 permissions, 527 grants, 180 findings, 128 recommendations) | [inventory.json](./evidence/G1GO-72/inventory.json) |
| Tổng hợp JSON | — | Đầy đủ số liệu không gộp SKIP vào PASS | [summary.json](./evidence/G1GO-72/summary.json) |

### Đối chiếu độ phủ kiểm thử (so với số liệu tham chiếu lần triển khai trước)
- **`test:authorization` (27 PASS so với 32 PASS lịch sử):** Lần triển khai lại tổ chức gọn thành 27 bài test tổng hợp nhiều assertion (18 offline `G1GO72-01..18` + 9 PostgreSQL 17 `PG-AUTHZ-01..09`) kết hợp 26 HTTP case (`HTTP-01..26`) và `NONOWNER-RLS-01`. Đã đối chiếu toàn bộ yêu cầu bảo mật (xác thực Bearer/JWKS/inactive/unmapped/`x-user-id`, 5 vai trò & kiêm nhiệm, `eligible-for-allocation`, Data Scope & direct ID/code lookup, `FULL`/`PERSONAL` & anti-inference `?departmentId`, tiếp nhận 4 vai trò & chống xác nhận thay, hợp đồng tĩnh FR-03, provisioning, inventory, Postman) — **không có test bảo mật quan trọng nào bị xóa, bỏ qua hoặc làm yếu assertion**.
- **Offline SKIP (39 SKIP so với 30 SKIP ở baseline):** `scripts/test-allocation-offline.mjs` tự động quét toàn bộ `tests/allocation/*.test.mjs` khi tắt biến DB. 39 SKIP gồm đúng `30 SKIP` baseline (`2` từ `auth-rbac-postgres.test.mjs` + `27` PG và `1` `CANCEL` từ `postgres.test.mjs`) cộng `9 SKIP` từ file mới `backend-authorization-postgres.test.mjs`. Toàn bộ 9 test PG mới đều chạy thật và đạt `9/9 PASS` trong `npm run test:authorization`, trong khi offline PASS tăng từ `337` lên `355` (+18 test mới).
- **Assertion concurrency `DELETE` trong `tests/allocation/postgres.test.mjs`:** Đã cập nhật test `Sprint 2 DELETE locks before RECEIVED` để khớp đúng nghiệp vụ hiện hữu tại `src/modules/assets/asset.repository.ts` (từ chối xóa mềm tài sản đang có giao dịch `PENDING` bằng mã `ASSET_IN_USE`, giữ nguyên giao dịch `RECEIVED` tiếp theo thành công và `deletedAt === null`), đồng nhất với bản sửa đã được xác nhận trên `origin/feat/asset-movement-db`.

---

## 11. Blocker còn lại (đã rà soát trên `main` hiện tại)

| ID | Nội dung | Trạng thái trên `main` (`d89f96c`) | Xử lý an toàn hiện tại |
| --- | --- | --- | --- |
| **B02** | Mâu thuẫn quyền sửa hồ sơ (`asset.update`) giữa mô tả vai trò và bảng thao tác trong ma trận | Chưa có quyết định BA mới | Chặn fail-closed `403 FORBIDDEN` cho mọi vai trò, không quảng bá ở `/api/auth/me` |
| **B03** | Thiếu ma trận CRUD cho danh mục (`category.create`, `model.create`, sửa/xóa) | Chưa có đặc tả BA | Giữ quyền đọc (`ALL` tường minh), chặn fail-closed `category.create` & `model.create` |
| **B04** | Schema chưa hỗ trợ scope dự án/kho/vị trí và scoped `asset.create` | Chưa có cột/bảng scope trên 6 migrations | Giữ yêu cầu `ALL` tường minh cho `asset.create`, không tự quy đổi scope |
| **B05** | `GET /api/allocations/options` chưa có contract danh bạ/vị trí theo phạm vi | Chưa có đặc tả FE/BA | Chặn fail-closed `403 AUTHORIZATION_NOT_CONFIGURED` sau khi kiểm tra Bearer (`401`) |
| **B06** | Nghiệp vụ hủy phiếu (`asset.allocation.cancel`), đối chiếu, bàn giao lại chưa có đặc tả state machine & audit | Chưa mở trên `main` | Giữ `BLOCKED`, không tự thay đổi state machine |
| **B07** | API và service nghiệp vụ FR-03 chưa triển khai trên `main` (migration #7 ở branch chưa merge) | Chưa triển khai | Chỉ chuẩn bị hợp đồng tĩnh `RESERVED_NOT_ENABLED`, không kích hoạt runtime |
| **B08** | Chưa chạy kiểm kê & đối chiếu grant thực tế trên Supabase dùng chung | Chưa thực hiện theo giới hạn phạm vi | Đã sẵn sàng `scripts/authorization-inventory.mjs --read-only-direct` chờ phê duyệt chạy đọc |
| **B09** | Frontend cần đồng bộ xử lý `visibility: FULL | PERSONAL`, nested field `null` và các action bị chặn | Ngoài phạm vi BE (không sửa FE) | Đã cập nhật OpenAPI, `BACKEND-AUTHORIZATION.md` và contract `/api/auth/me` |
| **B10** | Làm rõ ma trận vai trò cho permission đại diện đơn vị `asset.allocation.represent` | Chưa xác nhận mở rộng ngoài `NVQLTS` | Giữ trong tập cho phép hợp đồng và yêu cầu grant tường minh trong DB |
| **B11** | Chưa chạy Postman live end-to-end với tài khoản Supabase Auth thật trên môi trường dùng chung | Chưa thực hiện (cấm ghi Supabase dùng chung) | Đã bàn giao [Backend-Authorization.postman_collection.json](../../postman/Backend-Authorization.postman_collection.json) kèm fail-closed write guard |

---

## 12. Trạng thái tích hợp FR-03

- **Trạng thái hiện tại:** `RESERVED_NOT_ENABLED` (chưa có API/service FR-03 trên `main`, migration `20261208000000_add_asset_movement_sprint4` chưa merge).
- **Thành phần đã chuẩn bị:** [movement-contract.ts](../../src/lib/security/movement-contract.ts) và mục `reservedMovementPermissions` trong [permission-contract.json](../../src/lib/security/permission-contract.json) gồm 16 permission:
  - Điều chuyển: `asset.transfer.read`, `asset.transfer.create`, `asset.transfer.update`, `asset.transfer.cancel`, `asset.transfer.deliver`, `asset.transfer.receive` (tiếp nhận: 4 vai trò nghiệp vụ).
  - Thu hồi: `asset.recovery.read`, `asset.recovery.create`, `asset.recovery.update`, `asset.recovery.cancel`, `asset.recovery.deliver`, `asset.recovery.receive` (nhận lại thu hồi: chỉ `NVQLTS` được chỉ định).
  - Khác: `asset.relocation.create`, `asset.movement.history.read`, `asset.retirement.create`, `asset.movement.reconcile`.
- **Ràng buộc chống xác nhận thay:** `noSubstituteReceipt: true`, bắt buộc `actorId === expectedReceiverId` (`assertMovementReceiptActorMatchesExpected`), không cho phép xác nhận thay ngay cả khi schema DB cho phép lưu `received_by` khác `expected_receiver_id`.
- **Mức kiểm thử:** Chỉ kiểm thử hợp đồng tĩnh (`G1GO72-15`); **không** báo cáo thực thi live cho transfer/recovery receipt.

---

## 13. Danh sách file thay đổi

### Chỉnh sửa (Modified)
- `package.json`
- `src/lib/security/database-grants.ts`
- `src/lib/security/grants.ts`
- `src/lib/security/catalog-authorization.ts`
- `src/modules/auth/auth.service.ts`
- `src/modules/assets/asset-write-authorization.ts`
- `src/modules/asset-allocation/allocation.policy.ts`
- `src/modules/asset-allocation/allocation.controller.ts`
- `src/modules/asset-allocation/allocation.service.ts`
- `src/modules/asset-allocation/allocation.mapper.ts`
- `src/app/api/allocations/options/route.ts`
- `scripts/security-provision.mjs`
- `docs/api/openapi.yaml`
- `docs/api/API-GUIDE.md`
- `docs/api/ASSET-API.md`
- `postman/Asset-Allocation-Handover-API.postman_collection.json`
- `tests/allocation/api-docs.test.mjs`
- `tests/allocation/auth-rbac.test.mjs`
- `tests/allocation/auth-rbac-postgres.test.mjs`
- `tests/allocation/contracts.mjs`
- `tests/allocation/postgres.test.mjs`
- `tests/allocation/security-remediation.test.mjs`
- `tests/allocation/service.test.mjs`

### Tạo mới (Added)
- `src/lib/security/permission-contract.json`
- `src/lib/security/movement-contract.ts`
- `scripts/authorization-inventory.mjs`
- `scripts/test-authorization-http.mjs`
- `docs/api/BACKEND-AUTHORIZATION.md`
- `postman/Backend-Authorization.postman_collection.json`
- `tests/allocation/backend-authorization.test.mjs`
- `tests/allocation/backend-authorization-postgres.test.mjs`
- `docs/reports/SPRINT-4-BACKEND-AUTHORIZATION.md`
- `docs/reports/evidence/G1GO-72/` (`checks.txt`, `offline.txt`, `postgres.txt`, `next-http.txt`, `nonowner-http.txt`, `readiness.txt`, `inventory.json`, `summary.json`)

*(Ghi chú: `docs/reports/PERMISSION-MATRIX-FR01-FR03.md` là tài liệu đầu vào có sẵn dưới dạng untracked file trong workspace, được giữ nguyên không chỉnh sửa.)*

---

## 14. Nội dung Pull Request

- **Branch:** `feat/backend-authorization`
- **Commit message:** `feat(auth): implement backend authorization`
- **Pull Request Title:** `G1GO-72: Implement backend authorization`

### Pull Request Description

```markdown
## Summary
- Implement shared backend authorization.
- Enforce role permissions and data scopes.
- Prevent unauthorized access and data leakage.
- Protect personal transaction data.
- Update API documentation and authorization tests.
- Prepare permission contracts for asset movement APIs.

### Verification Results (Isolated Local PostgreSQL 17 + Real Next.js)
- `npx prisma validate`, `npx prisma generate`, `npm run typecheck`, `npm run lint`, `npm run build`: **PASS**
- `npm run test:offline`: **355 PASS, 0 FAIL, 39 SKIP** (30 baseline PG/blocked skips + 9 new PG17 tests in `backend-authorization-postgres.test.mjs` executed in `test:authorization`)
- `npm run test:postgres`: **29 PASS, 0 FAIL, 1 SKIP** (SKIP: `CANCEL vs RECEIVED` — B06)
- `npm run test:authorization`: **27 PASS, 0 FAIL, 0 SKIP** (18 offline + 9 real PostgreSQL 17)
- `npm run test:authorization:http`: **26 PASS, 0 FAIL**
- `npm run test:authorization:nonowner`: **27 PASS, 0 FAIL** (verifies `NOSUPERUSER`/`NOINHERIT`/`NOBYPASSRLS`, non-owner, `SELECT ... FOR SHARE`, blocked `UPDATE`/`DELETE` on all 5 RBAC tables, and `0 rows` RLS deny-by-default on no-policy role)
- Handover report & sanitized evidence: `docs/reports/SPRINT-4-BACKEND-AUTHORIZATION.md`, `docs/reports/evidence/G1GO-72/`

### Open Blockers
- **B02**: `asset.update` role/table conflict in matrix (kept fail-closed `403`).
- **B03**: Missing BA CRUD matrix for categories/models (`category.create`, `model.create` kept fail-closed `403`).
- **B04**: Schema lacks project/warehouse/location scope and scoped `asset.create` (`asset.create` requires explicit `ALL`).
- **B05**: `GET /api/allocations/options` lacks scoped directory contract (kept fail-closed `403 AUTHORIZATION_NOT_CONFIGURED`).
- **B06**: Cancellation (`asset.allocation.cancel`), reconciliation, and re-handover state machine/audit not specified.
- **B07**: FR-03 movement APIs not implemented on `main` (static contract `RESERVED_NOT_ENABLED` only).
- **B08**: Shared Supabase read-only grant inventory not executed (out of scope for write-free/shared-DB policy).
- **B09**: Frontend handling of `visibility: FULL | PERSONAL`, redacted/null nested fields, and blocked actions.
- **B10**: Role matrix confirmation for `asset.allocation.represent`.
- **B11**: Live Postman run against shared Supabase Auth accounts (not executed on shared environment).
```
