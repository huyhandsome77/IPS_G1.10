# Đặc tả phân quyền Backend

- **Dự án:** IPS_G1.10 — Hệ thống quản lý tài sản và thiết bị an ninh
- **Nguồn đặc tả nghiệp vụ:** [PERMISSION-MATRIX-FR01-FR03.md](../reports/PERMISSION-MATRIX-FR01-FR03.md)
- **Nguồn hợp đồng quyền runtime:** [permission-contract.json](../../src/lib/security/permission-contract.json)
- **Hợp đồng dự phòng FR-03:** [movement-contract.ts](../../src/lib/security/movement-contract.ts)

---

## 1. Kiến trúc Authorization 9 bước (Fail-Closed)

Mọi API nghiệp vụ (FR-01, danh mục, FR-02) bắt buộc đi qua chuỗi kiểm tra dùng chung sau:

1. **Bearer Access Token:** Bắt buộc header `Authorization: Bearer <JWT>`. Mọi header định danh legacy (`x-user-id`, `x-role`, `x-scope`) bị bỏ qua và từ chối `401 AUTH_REQUIRED`.
2. **Supabase Auth Identity Verification:** Xác minh chữ ký JWT qua JWKS (`getClaims`) và kiểm tra trạng thái tài khoản trực tiếp (`getUser`, từ chối tài khoản bị ban/xóa).
3. **Internal User Mapping:** Ánh xạ `auth.users.id` (`sub`) sang `public.users.auth_user_id`. Không tự tạo user.
4. **Trạng thái tài khoản:** Yêu cầu `public.users.is_active = true` ở cả bước xác thực và trong transaction ghi.
5. **Role & Permission hợp lệ:** Truy vấn chuỗi PostgreSQL `users -> user_roles -> roles -> role_permissions -> permission_scope_grants` (kiểm tra `is_active`, `revoked_at IS NULL`, `expires_at > statement_timestamp()`), lọc chặt qua trần vai trò `permission-contract.json` ngay tại role cấp grant.
6. **Data Scope theo từng permission:** Biên dịch độc lập từng permission (`ALL`, `DEPARTMENT_TREE`, `DEPARTMENT`, `LOCATION_TREE`, `LOCATION`, `SELF`); không gộp phạm vi đọc rộng sang quyền ghi; không coi `department_id = NULL` là công khai.
7. **Object-Level Authorization:** Áp dụng phạm vi dữ liệu trước search, filter, count, pagination, direct ID lookup, assetCode lookup và nested relations.
8. **Điều kiện nghiệp vụ:** Kiểm tra trạng thái phiếu, điều kiện kỹ thuật, quyền nguồn và đích, và đúng người nhận được chỉ định (`toCustodianId === actorId`).
9. **Transaction Authorization & Row Locking:** Trong thao tác ghi, khóa dòng (`SELECT ... FOR UPDATE`), tải lại grant với khóa `FOR SHARE OF g, ur, rp, r, p, u`, tái kiểm tra phạm vi tài sản hiện tại và điều kiện nghiệp vụ trước khi ghi dữ liệu và `AssetHistory`.

### Nguyên tắc bắt buộc
- **Deny by default:** Thiếu grant, role lạ, permission bị chặn (`BLOCKED`) hoặc dự phòng (`RESERVED_NOT_ENABLED`) đều bị từ chối `403 FORBIDDEN`.
- **Không ADMIN bypass:** Vai trò `ADMIN` có `allowedPermissions: {}` cho nghiệp vụ FR-01..FR-03. Mọi stale grant gắn vào `ADMIN` bị loại bỏ ngay tại tầng `databaseGrantSource` và `loadScopes`.
- **Kiêm nhiệm an toàn:** Người dùng kiêm `ADMIN` (có stale grant `ALL`) và `NVQLTS` (có grant `DEPARTMENT B`) chỉ nhận phạm vi `DEPARTMENT B` từ `NVQLTS`; tuyệt đối không mở rộng thành `ALL`.
- **Không cache quyền giữa các request:** Thu hồi hoặc hết hạn grant có hiệu lực ngay lập tức.
- **Bảo vệ HTTP Headers:** Mọi protected API luôn trả `Cache-Control: no-store`, `Pragma: no-cache`, `Vary: Authorization`, và `WWW-Authenticate: Bearer` khi `401`.

---

### Bổ sung QR 17/12/2026 — Contract v1.3.0

`asset.qr.read` là quyền riêng để xem thông tin/ảnh và in lại mã QR tài sản, chỉ có trần quyền cho NVQLTS/ASSET_MANAGER; không tự cấp quyền thực tế. Hai API xem thông tin/ảnh cần đồng thời asset.read và asset.qr.read, áp dụng **giao hai phạm vi được xác định độc lập**. Tra cứu `/api/qr/{token}` chỉ cần asset.read. POST luôn cấp QR nguyên tử, chỉ trả data.qr khi đủ hai quyền/phạm vi trong giao dịch. Công cụ cấp/kiểm kê quyền đọc cùng hợp đồng, không tự cấp ALL hoặc sao chép quyền. Xem [phân quyền mã QR tài sản](./ASSET-QR-API.md#phan-quyen); không đổi quyền FR-01/02/03 hoặc bỏ qua kiểm tra cho ADMIN.

## 2. Vai trò, Alias và Trần Quyền (`permission-contract.json`)

| Role Code | Alias hỗ trợ | Mô tả | Phạm vi tối đa theo hợp đồng |
|---|---|---|---|
| `NVQLTS` | `ASSET_MANAGER` | Nhân viên quản lý tài sản | Hồ sơ (`asset.read`, `asset.create` [ALL]), danh mục đọc (`category.read`/`model.read` [ALL]), toàn bộ nghiệp vụ FR-02 đang bật (`asset.allocation.*`, `asset.handover.*`, `asset.allocation.history.read`). |
| `NVKT` | — | Nhân viên kỹ thuật | Tra cứu hồ sơ (`asset.read`), danh mục đọc (`ALL`), tra cứu FR-02 (`allocation.read`, `handover.read`, `history.read`), tiếp nhận (`handover.receive`), đại diện đơn vị (`allocation.represent` khi được cấp). Không tạo hồ sơ, không xem `eligible-for-allocation`, không lập/sửa/gửi phiếu. |
| `NPT` | — | Người phụ trách thiết bị | **Chỉ `SELF`** cho `asset.read` (theo `custodian_id` hiện tại), `asset.allocation.read`, `asset.handover.read`, `asset.handover.receive`, `asset.allocation.history.read`; `category.read`/`model.read` (`ALL`); `asset.allocation.represent` (`DEPARTMENT` nếu được cấp). Mọi grant `ALL`/`DEPARTMENT`/`DEPARTMENT_TREE` gắn nhầm cho `NPT` trên các quyền hồ sơ/phiếu bị loại bỏ ngay tại role edge. |
| `NQL` | — | Người quản lý | Tra cứu/giám sát hồ sơ (`asset.read`), danh mục đọc (`ALL`), tra cứu FR-02 (`allocation.read`, `handover.read`, `history.read`), tiếp nhận (`handover.receive`), đại diện đơn vị (`allocation.represent`). Không lập/sửa/gửi phiếu, không xem `eligible-for-allocation`, không phê duyệt trong MVP. |
| `ADMIN` | — | Quản trị viên hệ thống | **Không có bất kỳ quyền nghiệp vụ FR-01..FR-03 nào.** Chỉ có quyền quản trị ngoài phạm vi ba FR; không xác nhận thay. |

> **Lưu ý:** `permission-contract.json` chỉ là **trần tối đa (ceiling)** theo vai trò, **không phải** cơ chế tự cấp quyền. Runtime luôn yêu cầu bản ghi grant hoạt động trong PostgreSQL.

---

## 3. Ma trận Permission Mapping theo Endpoint

| Endpoint | Auth | Required Permission | Role Eligibility | Data Scope | Object-Level / Business Conditions | Errors | Status |
|---|---|---|---|---|---|---|---|
| `POST /api/auth/login` | Public | — | Active mapped user | — | Kiểm tra Supabase Auth + active `public.users.auth_user_id`; tự động thu hồi phiên local nếu unmapped/inactive. | 400, 401, 413, 415, 429, 503 | `IMPLEMENTED` |
| `POST /api/auth/refresh` | Public | — | Active mapped user | — | Kiểm tra active internal user sau refresh; revoke phiên mồ côi nếu lỗi. | 400, 401, 413, 415, 429, 503 | `IMPLEMENTED` |
| `GET /api/auth/me` | Bearer | — | Active mapped user | Per-permission scopes | Chỉ trả các quyền `ENABLED` đã lọc qua `permission-contract.json`; bỏ qua grant từ `ADMIN`, grant sai phạm vi `NPT`, và đơn vị `is_active=false` (không mở rộng thành `ALL`). | 401, 403, 503 | `IMPLEMENTED` |
| `POST /api/auth/logout` | Bearer | — | Active mapped user | — | Thu hồi phiên `local` trên Supabase Auth. | 401, 503 | `IMPLEMENTED` |
| `GET /api/assets` (Mode A: rỗng hoặc `?assetCode=`) | Bearer | `asset.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `ALL`, `DEPARTMENT_TREE`, `DEPARTMENT`, `SELF` (`NPT`: `SELF` only) | Áp dụng scope trước list/lookup; ngoài phạm vi trả `404 ASSET_NOT_FOUND` (code lookup) hoặc không xuất hiện trong mảng. Không yêu cầu `asset.allocation.read`. | 401, 403, 404, 500, 503 | `IMPLEMENTED` |
| `GET /api/assets` (Mode B: filter/phân trang) | Bearer | `asset.read` + `asset.allocation.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | Giao phạm vi hai quyền | Chỉ yêu cầu `asset.allocation.read` khi trả metadata phân bổ (`allocationStatus`, `assignmentStartedAt`); lọc trước count/pagination; không lộ phiếu PENDING ngoài phạm vi. | 400, 401, 403, 500, 503 | `IMPLEMENTED` |
| `GET /api/assets/{id}` | Bearer | `asset.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `ALL`, `DEPARTMENT_TREE`, `DEPARTMENT`, `SELF` (`NPT`: `SELF` only) | Chặn direct ID lookup ngoài phạm vi (`404 ASSET_NOT_FOUND`). | 400, 401, 403, 404, 500, 503 | `IMPLEMENTED` |
| `POST /api/assets` | Bearer | `asset.create` | `NVQLTS` | `ALL` (Blocker B04) | Strict schema (cấm `createdBy`, `lifecycleStatus`, `departmentId`, `custodianId`); tái kiểm tra quyền trong transaction. | 400, 401, 403, 404, 409, 413, 415, 500, 503 | `IMPLEMENTED` |
| `PATCH /api/assets/{id}` | Bearer | `asset.update` | *(none)* | — | Chặn fail-closed do mâu thuẫn ma trận (Blocker B02); không cho mass assignment / sửa trực tiếp `departmentId`, `custodianId`, `locationId`, `lifecycleStatus`. | 401, 403 | `BLOCKED_OR_DENIED` |
| `DELETE /api/assets/{id}` | Bearer | `asset.delete` | *(none)* | — | Chặn với mọi vai trò theo ma trận FR-01 (không xóa hồ sơ/lịch sử). | 401, 403 | `BLOCKED_OR_DENIED` |
| `GET /api/categories`, `GET /api/categories/{id}` | Bearer | `category.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `ALL` tường minh | Danh mục global không có ownership; Admin thuần túy bị từ chối `403`. | 400, 401, 403, 404, 500, 503 | `IMPLEMENTED` |
| `POST /api/categories` | Bearer | `category.create` | *(none)* | — | Chặn fail-closed do thiếu ma trận CRUD danh mục (Blocker B03). | 401, 403 | `BLOCKED_OR_DENIED` |
| `GET /api/models`, `GET /api/models/{id}` | Bearer | `model.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `ALL` tường minh | Mẫu tài sản global; Admin thuần túy bị từ chối `403`. | 400, 401, 403, 404, 500, 503 | `IMPLEMENTED` |
| `POST /api/models` | Bearer | `model.create` | *(none)* | — | Chặn fail-closed do thiếu ma trận CRUD danh mục/mẫu (Blocker B03). | 401, 403 | `BLOCKED_OR_DENIED` |
| `GET /api/assets/eligible-for-allocation` | Bearer | **`asset.allocation.create`** | **`NVQLTS` only** | Phạm vi riêng của `asset.allocation.create` | Chỉ `NVQLTS`; `NVKT`/`NPT`/`NQL`/`ADMIN` bị từ chối `403`. Không dùng `asset.read + asset.allocation.read`. Stale grant từ `ADMIN` không mở rộng scope. | 400, 401, 403, 500, 503 | `IMPLEMENTED` |
| `GET /api/allocations/options` | Bearer | — | *(none)* | — | Chặn fail-closed (`403 AUTHORIZATION_NOT_CONFIGURED`) do chưa có contract danh bạ/vị trí có phạm vi (Blocker B05); không trả danh bạ toàn hệ thống. | 401, 403 | `BLOCKED_OR_DENIED` |
| `GET /api/allocations`, `GET /api/allocations/{id}` | Bearer | `asset.allocation.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `FULL` (nguồn & đích) \| `PERSONAL` | Phân biệt `visibility: FULL \| PERSONAL`; chống suy luận `?departmentId=` và `?custodianId=`; direct ID ngoài phạm vi trả `404 ALLOCATION_NOT_FOUND`. | 400, 401, 403, 404, 500, 503 | `IMPLEMENTED` |
| `POST /api/allocations` | Bearer | `asset.allocation.create` (+ `asset.handover.create` khi `SUBMIT`) | `NVQLTS` | `FULL` (tài sản hiện tại + nguồn & đích) | Khóa `assets FOR UPDATE`, tái kiểm tra scope tài sản hiện tại và nguồn/đích, kiểm tra người nhận (`handover.receive`, + `allocation.represent` khi `DEPARTMENT`) và người giao (`handover.deliver`, chỉ `NVQLTS`). | 400, 401, 403, 404, 409, 413, 415, 422, 500, 503 | `IMPLEMENTED` |
| `PATCH /api/allocations/{id}` | Bearer | `asset.allocation.update` | `NVQLTS` | `FULL` (tài sản hiện tại + nguồn & đích) | Chỉ sửa `DRAFT`; khóa header -> asset; kiểm tra phạm vi tài sản hiện tại (không dùng phiếu lịch sử sửa tài sản ngoài scope) và tái kiểm tra nguồn/đích sau cập nhật. | 400, 401, 403, 404, 409, 413, 415, 422, 500, 503 | `IMPLEMENTED` |
| `GET /api/handovers`, `GET /api/handovers/{id}` | Bearer | `asset.handover.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `FULL` (nguồn & đích) \| `PERSONAL` | Chỉ gồm phiếu đã gửi (`PENDING`, `COMPLETED`, `CANCELLED` có bàn giao); `visibility: FULL \| PERSONAL`; chống suy luận `?departmentId=`. | 400, 401, 403, 404, 500, 503 | `IMPLEMENTED` |
| `POST /api/handovers` | Bearer | `asset.handover.create` | `NVQLTS` | `FULL` (tài sản hiện tại + nguồn & đích) | Chuyển `DRAFT -> PENDING`; khóa header -> asset; tái kiểm tra phạm vi tài sản hiện tại, nguồn/đích, người nhận và người giao. | 400, 401, 403, 404, 409, 413, 415, 422, 500, 503 | `IMPLEMENTED` |
| `POST /api/handovers/{id}/receipt` | Bearer | `asset.handover.receive` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `PERSONAL` (người nhận được chỉ định) | Bắt buộc `item.toCustodianId === actorId` (`403 RECEIPT_FORBIDDEN` nếu sai người nhận/xác nhận thay); `PENDING` + chưa phản hồi; không cần gán thêm `NPT`; không đổi role sau nhận; khóa header -> asset -> tái kiểm tra quyền. | 400, 401, 403, 404, 409, 413, 415, 422, 500, 503 | `IMPLEMENTED` |
| `GET /api/assets/{assetCode}/allocation-history` | Bearer | `asset.allocation.history.read` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `FULL` \| `PERSONAL` | Người hết trách nhiệm vẫn xem được phiếu liên quan (`PERSONAL`, che dữ liệu, `allocationEvents: []`) nhưng không mặc định xem được hồ sơ hiện tại qua `GET /api/assets`. | 400, 401, 403, 404, 500, 503 | `IMPLEMENTED` |
| `GET /api/assets/eligible-for-transfer`, `POST/GET /api/transfers`, `GET/PATCH /api/transfers/{id}`, `POST /api/transfers/{id}/deliver`, `POST /api/transfers/{id}/cancel` | Bearer | `asset.transfer.create` / `.read` / `.update` / `.deliver` / `.cancel` | Đọc: 4 vai trò; Ghi: `NVQLTS` | `ALL`, `DEPARTMENT_TREE`, `DEPARTMENT`, `LOCATION_TREE`, `LOCATION`, `SELF` (`NPT`: `SELF` only) | State Machine 5 trạng thái (`DRAFT` trước `deliver`); cấm `BROKEN`; kiểm tra thực tế bắt buộc cho `DEGRADED`/`UNKNOWN`; hủy ngoại lệ tự xác minh trong DB; nguồn & đích bắt buộc. | 400, 401, 403, 404, 409, 413, 415, 422, 500, 503 | `IMPLEMENTED` |
| `POST /api/transfers/{id}/receipt` | Bearer | `asset.transfer.receive` | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `PERSONAL` (`actorId === expectedReceiverId`) | Cấm xác nhận thay (`403 RECEIPT_FORBIDDEN`); `NOT_RECEIVED` giữ `(PENDING, NOT_RECEIVED)` khóa tài sản chờ đối chiếu. | 400, 401, 403, 404, 409, 413, 415, 422, 500, 503 | `IMPLEMENTED` |
| `GET /api/assets/eligible-for-recovery`, `POST/GET /api/recoveries`, `GET/PATCH /api/recoveries/{id}`, `POST /api/recoveries/{id}/deliver`, `POST /api/recoveries/{id}/cancel` | Bearer | `asset.recovery.create` / `.read` / `.update` / `.deliver` / `.cancel` | Đọc: 4 vai trò; Ghi: `NVQLTS` | `ALL`, `DEPARTMENT_TREE`, `DEPARTMENT`, `LOCATION_TREE`, `LOCATION`, `SELF` (`NPT`: `SELF` only) | Cho phép `BROKEN`; kho đích bắt buộc `locationType=WAREHOUSE`; kho `departmentId=null` yêu cầu `LOCATION`/`LOCATION_TREE` hoặc `ALL`; người nhận dự kiến chỉ `NVQLTS`. | 400, 401, 403, 404, 409, 413, 415, 422, 500, 503 | `IMPLEMENTED` |
| `POST /api/recoveries/{id}/receipt` | Bearer | `asset.recovery.receive` | **`NVQLTS` only** | `PERSONAL` (`actorId === expectedReceiverId`) | Từ chối `NVKT`/`NPT`/`NQL`/`ADMIN`; `RECEIVED` đưa về `IN_STOCK`, `custodianId=null`, giữ nguyên `conditionStatus`; `NOT_RECEIVED` giữ khóa chờ đối chiếu. | 400, 401, 403, 404, 409, 413, 415, 422, 500, 503 | `IMPLEMENTED` |
| `POST /api/assets/{assetCode}/location-change` | Bearer | `asset.relocation.create` | `NVQLTS` | `ALL`, `DEPARTMENT_TREE`, `DEPARTMENT`, `LOCATION_TREE`, `LOCATION`, `SELF` | Chỉ đổi `assets.location_id`; `IN_STOCK` hoặc vị trí `departmentId=null` bắt buộc `LOCATION`/`LOCATION_TREE` hoặc `ALL`; cấm chuyển chéo đơn vị (`422 INVALID_MOVEMENT_TARGET`). | 400, 401, 403, 404, 409, 413, 415, 422, 500, 503 | `IMPLEMENTED` |
| `GET /api/assets/{assetCode}/transfer-history`, `/recovery-history`, `/movement-history` | Bearer | `asset.movement.history.read` (+ `asset.allocation.history.read` độc lập cho `ALLOCATION`) | `NVQLTS`, `NVKT`, `NPT`, `NQL` | `FULL` \| `PERSONAL` | Không dùng `asset.movement.history.read` để tự mở đọc `ALLOCATION`; `PERSONAL` che dữ liệu & `events: []`. | 400, 401, 403, 404, 500, 503 | `IMPLEMENTED` |
| `POST /api/movements/{id}/reconcile` | Bearer | `asset.movement.reconcile` | `NVQLTS` | `FULL` (nguồn & đích) | Chỉ `(PENDING, NOT_RECEIVED)` của `TRANSFER`/`RECOVERY`; bảo toàn `receipt_note`, lưu `reconciled_*` và ghi `RECONCILED`, mở khóa tài sản. | 400, 401, 403, 404, 409, 413, 415, 500, 503 | `IMPLEMENTED` |
| `GET /api/movements/options` | Bearer | Theo `operation` (`TRANSFER`/`RECOVERY`/`LOCATION_CHANGE`) | `NVQLTS` | Phạm vi của permission tương ứng | Thay thế có phân quyền cho `/api/allocations/options` (endpoint cũ giữ `403`); chỉ trả trường tối giản (cấm `email`/`phone`/`username`). | 400, 401, 403, 404, 500, 503 | `IMPLEMENTED` |
| FR-03 Asset Retirement API | Bearer | `asset.retirement.create` (`movement-contract.ts`) | `NVQLTS` (dự kiến) | `FULL` | Chưa triển khai API ngừng sử dụng; giữ nguyên trạng thái `RESERVED_NOT_ENABLED`, không mở runtime hoặc provisioning. | — | `RESERVED_NOT_ENABLED` |

---

## 4. Quy tắc Hiển thị Phiếu `FULL` và `PERSONAL` & Chống suy luận

### 4.1. Chế độ `FULL`
- Áp dụng **chỉ khi** grant của đúng permission (`asset.allocation.read`, `asset.handover.read`, `asset.allocation.history.read`) bao phủ **đồng thời cả nguồn (`from`) VÀ đích (`to`)** của mọi item trong phiếu (`scope.all === true`, hoặc mọi item có nguồn và đích nằm trong `scope.departments` / `SELF` với `departmentId === null`).
- **Không** dùng `asset.departmentId` hiện tại thay thế quyền nguồn/đích; **không** cho `FULL` nếu chỉ có quyền một phía.
- Nested current `asset` profile và `items[].warnings` chỉ được trả nếu batch check `asset.read` (1 truy vấn cho cả trang, không N+1) xác nhận người dùng còn quyền đọc hồ sơ tài sản hiện tại; nếu không, `asset: null`, `warnings: []`.

### 4.2. Chế độ `PERSONAL`
- Áp dụng khi người dùng có permission đọc phiếu hợp lệ nhưng không đủ phạm vi `FULL`, đồng thời liên quan trực tiếp đến phiếu (`toCustodianId === actorId`, `fromCustodianId === actorId`, `handoverBy === actorId`, `expectedReceiverId === actorId`, `receivedBy === actorId`, hoặc `respondedBy === actorId`).
- Response trả `visibility: "PERSONAL"` và áp dụng che dữ liệu đồng bộ ở **cả header và `items[]`**:
  - `asset: null`, `items[].asset: null`, `items[].warnings: []` (không trả nested technical/profile data).
  - `from`: che toàn bộ (`departmentId/department/locationId/location/custodianId/custodian = null`), trừ khi `actorId === fromCustodianId` thì chỉ giữ location/custodian của chính mình và vẫn che `departmentId/department: null`.
  - `to`: che toàn bộ trừ khi `actorId === toCustodianId || actorId === handoverBy` thì chỉ giữ location/custodian đích và vẫn che `departmentId/department: null`.
  - `designatedRecipient`: chỉ giữ khi `actorId === toCustodianId || actorId === handoverBy`, ngược lại `null`.
  - `reason: null`, `items[].note: null`, `receiptNote: null` (trừ khi là người nhận/người phản hồi).
  - `allocationEvents: []` trên `/allocation-history`.

### 4.3. Chống suy luận dữ liệu bị che (Anti-Inference)
- Trên cả `GET /api/allocations` và `GET /api/handovers`:
  - Bộ lọc `?departmentId=...` **chỉ áp dụng cho các phiếu `FULL`**; phiếu `PERSONAL` không bao giờ khớp `?departmentId=...`, ngăn dò `departmentId` bị che qua `data` hoặc `pagination.total`.
  - Bộ lọc `?custodianId=...` với ID khác `actorId` chỉ áp dụng cho phiếu `FULL` hoặc phiếu mà `handoverBy === actorId`.

---

## 5. Contract với Frontend & Mã lỗi chuẩn

| HTTP | Error Code tiêu biểu | Ý nghĩa & Hướng dẫn Frontend |
|---|---|---|
| `401` | `AUTH_REQUIRED`, `AUTH_INVALID_TOKEN`, `AUTH_INVALID_CREDENTIALS` | Chưa xác thực, token hết hạn/sai chữ ký, tài khoản bị khóa/unmapped. Redirect đăng nhập hoặc thử refresh 1 lần. |
| `403` | `FORBIDDEN`, `RECEIPT_FORBIDDEN`, `AUTHORITY_FORBIDDEN`, `AUTHORIZATION_NOT_CONFIGURED`, `INVALID_SECURITY_GRANT` | Không đủ quyền, sai người nhận được chỉ định, action bị chặn/chưa mở (`PATCH/DELETE /api/assets/{id}`, `POST /api/categories`, `POST /api/models`, `GET /api/allocations/options`). |
| `404` | `ASSET_NOT_FOUND`, `ALLOCATION_NOT_FOUND`, `HANDOVER_NOT_FOUND` | Tài nguyên không tồn tại **hoặc** nằm ngoài phạm vi (không phân biệt để tránh resource existence oracle). |
| `409` | `RECEIPT_ALREADY_CONFIRMED`, `ALLOCATION_NOT_EDITABLE`, `HANDOVER_ALREADY_CREATED`, `ASSET_PENDING_TRANSACTION`, `TRANSACTION_CONFLICT` | Xung đột trạng thái hoặc cạnh tranh đồng thời; tải lại trạng thái mới nhất. |

- Frontend đọc `GET /api/auth/me` để quyết định hiển thị menu và nút thao tác (chỉ nhận các quyền `ENABLED`), kiểm tra `visibility === "PERSONAL"` để hiển thị an toàn các field `null` bị che, và không bao giờ coi tên vai trò là rào cản bảo mật duy nhất.

---

## 6. Provisioning và Kiểm kê Read-Only

- **Provisioning (`scripts/security-provision.mjs`):**
  - Chạy mặc định ở chế độ `DRY_RUN`; chỉ ghi khi có `--apply` và target vượt qua `deployment-safety.mjs`.
  - Kiểm tra trần vai trò từ `permission-contract.json`: chặn cấp quyền nghiệp vụ cho `ADMIN`, chặn cấp quyền bị khóa (`asset.update`, `asset.delete`, `category.create`, `model.create`, `asset.allocation.cancel`) và quyền `RESERVED_NOT_ENABLED`, chặn phạm vi vượt trần của `NPT`.
- **Inventory (`scripts/authorization-inventory.mjs`):**
  - Chỉ đọc (`SET TRANSACTION READ ONLY`), phát hiện `ADMIN_BUSINESS_GRANT`, `DISALLOWED_ROLE_PERMISSION`, `DISALLOWED_ROLE_SCOPE`, `BLOCKED_PERMISSION_GRANT`, `RESERVED_PERMISSION_GRANT`, `STALE_GRANT`, `APPROVED_ROLE_ALIAS`, `UNCONFIRMED_ROLE_CODE`, và `DUPLICATE_PERMISSION_CODE`.
  - Không tự cấp `ALL`, không tự đổi tên role, không tự apply thay đổi.
