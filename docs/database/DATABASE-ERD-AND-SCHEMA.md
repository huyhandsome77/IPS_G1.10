# THIẾT KẾ CSDL & SƠ ĐỒ ERD — IPS_G1.10 (CHUỖI 9 MIGRATIONS SPRINT 5)

- **Hệ quản trị:** PostgreSQL 15+ (đã kiểm chứng thực tế trên PostgreSQL 17)
- **ORM:** Prisma `6.19.3` (`prisma/schema.prisma`)
- **Tổng số bảng nghiệp vụ & phân quyền (`public`):** **18 bảng** (+ tham chiếu FK SQL-only tới `auth.users(id)` của Supabase Auth)
- **Chuỗi migration trong source:** **9 migrations** (`20261119050000_init_assets` → `20261216000000_add_asset_qr_codes`). Migration #9 mới được kiểm chứng trên PostgreSQL cô lập; chưa triển khai Supabase dùng chung.

---

## 1. Sơ đồ quan hệ thực thể (ERD — 18 Bảng)

```mermaid
erDiagram
    AUTH_USERS ||--o| users : "auth_user_id (UUID FK)"
    departments ||--o{ departments : "parent_id"
    departments ||--o{ locations : "department_id (Mig #8)"
    departments ||--o{ users : "department_id"
    departments ||--o{ assets : "department_id"
    departments ||--o{ permission_scope_grants : "department_id"

    locations ||--o{ locations : "parent_id"
    locations ||--o{ assets : "location_id"
    locations ||--o{ permission_scope_grants : "location_id (Mig #8)"

    roles ||--o{ user_roles : "role_id"
    roles ||--o{ role_permissions : "role_id"
    users ||--o{ user_roles : "user_id"
    permissions ||--o{ role_permissions : "permission_id"
    user_roles ||--o{ permission_scope_grants : "(user_role_id, role_id)"
    role_permissions ||--o{ permission_scope_grants : "(role_permission_id, role_id)"

    asset_categories ||--o{ asset_categories : "parent_id"
    asset_categories ||--o{ asset_models : "category_id"
    asset_categories ||--o{ asset_spec_definitions : "category_id"
    manufacturers ||--o{ asset_models : "manufacturer_id"
    asset_models ||--o{ assets : "model_id"

    assets ||--o{ asset_specifications : "asset_id"
    asset_spec_definitions ||--o{ asset_specifications : "definition_id"
    assets ||--o{ asset_histories : "asset_id"
    assets ||--o| asset_qr_codes : "asset_id UNIQUE (Mig #9)"
    users ||--o{ asset_histories : "changed_by"

    users ||--o{ asset_transactions : "created/handover/expected_receiver/responded/received/completed/reconciled/cancelled"
    asset_transactions ||--o{ asset_transaction_items : "transaction_id"
    assets ||--o{ asset_transaction_items : "asset_id"
    users ||--o{ asset_transaction_items : "from/to_custodian & inspected_by (Mig #8)"
    departments ||--o{ asset_transaction_items : "from/to_department"
    locations ||--o{ asset_transaction_items : "from/to_location"
```

---

## 2. Lịch sử Chuỗi 9 Migrations

| # | Migration | Phạm vi chính | SHA-256 Checksum |
| :-: | --- | --- | --- |
| 1 | `20261119050000_init_assets` | Khởi tạo bảng `Asset` gốc & enum `AssetStatus` | `a8efefde5c3d8679c45cbd8994a9f4a077b8da40f1b9555572107b00a31b339e` |
| 2 | `20261119060000_add_asset_profile_fr01` | Chuẩn hóa 10 bảng FR-01 (`departments`, `locations`, `users`, `asset_categories`, `manufacturers`, `asset_models`, `assets`, `asset_spec_definitions`, `asset_specifications`, `asset_histories`) | `cd820dacfac0cb988969a45655e8c55473a9419c43ab17ab4519602571d4624c` |
| 3 | `20261120000000_refine_asset_profile_constraints` | Tinh chỉnh & validate CHECKs FR-01, đổi tên `uq_users_email_lower` | `064402ab11997cc8d406a7117bfd86b6deb9d50848176276c5f28f6921641dae` |
| 4 | `20261120010000_link_users_supabase_auth` | Liên kết `users.auth_user_id` (UUID) tới `auth.users(id)`, `password_hash` nullable | `4e84001852c915b1b33238945fa6670ef23a3a889245945787ece26e785dae63` |
| 5 | `20261202000000_add_asset_allocation_handover` | Bổ sung `asset_transactions`, `asset_transaction_items` & CHECKs FR-02 | `9656863363559cda4955d76fa25ff470d79c33851d3482cafebbf9833d73dbed` |
| 6 | `20261204000000_add_rbac` | Bổ sung 5 bảng RBAC + `permission_scope_grants` (`NULLS NOT DISTINCT`, composite role FKs, RLS) | `9c0053e39d88645fa6adcd99e2a7824aceaf2f23aaa19987d4e063ee647f94c4` |
| 7 | `20261208000000_add_asset_movement_sprint4` | Mở rộng Sprint 4: `expected_receiver_id`, `LOCATION_CHANGE`, `LOCATION_CHANGED`, triggers khóa `PENDING` toàn cục | `32bb73e2e7782b2ced61a75cccb5c33bccafb5740f6ce31c7c181bb008c539e5` |
| 8 | `20261212000000_extend_movement_audit_and_location_scope` | Bổ sung kiểm tra thực tế cấp item, đối chiếu (`RECONCILED`), hủy/hủy ngoại lệ, `locations.department_id`/`location_type` CHECK, và `LOCATION`/`LOCATION_TREE` Data Scope | `f9928bff55df5c2118ea53e4ff7abd580880b29b8959637da6420146e47cc9a6` |

---

Migration #9: `20261216000000_add_asset_qr_codes`, bổ sung QR PA1 và SQL helper SECURITY INVOKER; không tự backfill hoặc cấp quyền. SHA-256 được tính và xác minh bởi `prisma/qr-deployment-safety.mjs` trong mỗi lần preflight.

## 3. Từ điển 18 Bảng Chính

### 3.1. Nhóm Tổ chức & Định danh (3 bảng)
1. **`departments`**: `id` (BIGINT IDENTITY PK), `parent_id` (self-FK), `department_code` (UNIQUE), `department_name`, `is_active`, timestamps.
2. **`locations`** *(cập nhật Migration #8)*: `id` (BIGINT IDENTITY PK), `parent_id` (self-FK, CHECK `parent_id <> id`), **`department_id`** (BIGINT NULL, FK → `departments.id`, index `locations_department_id_idx`), `location_code` (UNIQUE), `location_name`, `location_type` (`NULL` hoặc `WAREHOUSE`/`ROOM`/`AREA`), `address`, `is_active`, timestamps.
3. **`users`**: `id` (BIGINT IDENTITY PK), `auth_user_id` (UUID UNIQUE, SQL-only FK → `auth.users.id`), `department_id` (FK), `employee_code` (UNIQUE), `full_name`, `email` (case-insensitive unique `uq_users_email_lower`), `phone` (UNIQUE), `username` (UNIQUE), `password_hash` *(deprecated, nullable)*, `is_active`, timestamps.

### 3.2. Nhóm Phân quyền RBAC & Data Scope (5 bảng — Bắt buộc bật RLS)
4. **`roles`**: `id`, `role_code` (UNIQUE, `^[A-Z][A-Z0-9_]{0,49}$`), `role_name`, `description`, `is_active`, timestamps.
5. **`permissions`**: `id`, `permission_code` (UNIQUE, dotted lowercase), `permission_name`, `description`, `is_active`, timestamps.
6. **`user_roles`**: `id`, `user_id` (FK), `role_id` (FK), `UNIQUE(id, role_id)`, `is_active`, `revoked_at`, `expires_at`, partial unique `(user_id, role_id) WHERE revoked_at IS NULL`.
7. **`role_permissions`**: `id`, `role_id` (FK), `permission_id` (FK), `UNIQUE(id, role_id)`, `is_active`, `revoked_at`, `expires_at`, partial unique `(role_id, permission_id) WHERE revoked_at IS NULL`.
8. **`permission_scope_grants`** *(cập nhật Migration #8)*: `id`, `user_role_id`, `role_permission_id`, `role_id` (composite FKs tới `user_roles(id, role_id)` & `role_permissions(id, role_id)`), `scope_type` (`ALL`, `DEPARTMENT_TREE`, `DEPARTMENT`, `LOCATION_TREE`, `LOCATION`, `SELF`), `department_id` (FK, NULL cho non-department scopes), **`location_id`** (FK → `locations.id`, NULL cho non-location scopes; cấm đồng thời `department_id` & `location_id`), `is_active`, `revoked_at`, `expires_at`, unique `psg_unrevoked_scope_key(user_role_id, role_permission_id, scope_type, department_id, location_id) NULLS NOT DISTINCT WHERE revoked_at IS NULL`, `psg_active_membership_idx` (`INCLUDE scope_type, department_id, location_id, expires_at`).

### 3.3. Nhóm Danh mục & Hồ sơ Tài sản FR-01 (6 bảng)
9. **`asset_categories`**: Cây danh mục (`parent_id <> id`), `category_code` (UNIQUE), `category_name`, `is_active`.
10. **`manufacturers`**: `manufacturer_name` (UNIQUE), `is_active`.
11. **`asset_models`**: `category_id` (FK), `manufacturer_id` (FK), `model_code` (partial unique với `manufacturer_id`), `model_name`, `is_active`.
12. **`assets`**: `model_id`, `department_id`, `location_id`, `custodian_id`, `created_by`, `asset_code` (UNIQUE), `asset_name`, `serial_number` (UNIQUE), `lifecycle_status` (`IN_STOCK`, `IN_USE`, `RETIRED`, `LOST`; `IN_USE` bắt buộc `location_id IS NOT NULL`), `condition_status` (`GOOD`, `DEGRADED`, `BROKEN`, `UNKNOWN`), `deleted_at`, cùng các cột `legacy_*` bảo toàn từ Migration #1.
13. **`asset_spec_definitions`**: `category_id`, `key`, `label`, `data_type` (`STRING`, `NUMBER`, `BOOLEAN`, `DATE`), `unit`, `is_required`, `UNIQUE(category_id, key)`.
14. **`asset_specifications`**: `asset_id`, `definition_id`, `value_text`, `UNIQUE(asset_id, definition_id)`.

### 3.4. Nhóm Giao dịch, Biến động & Lịch sử FR-02 / FR-03 (3 bảng)
15. **`asset_histories`** *(cập nhật Migration #8)*: `asset_id`, `changed_by`, `event_type` (`CREATED`, `ALLOCATED`, `TRANSFERRED`, `RECOVERED`, `LOCATION_CHANGED`, **`RECONCILED`**, `MAINTENANCE`, `REPAIRED`, `INVENTORIED`, `RETIRED`, `UPDATED`), `field_name`, `old_value`, `new_value`, `reference_type`, `reference_id`, `created_at`. Bất biến theo nghiệp vụ (không xóa/sửa lịch sử).
16. **`asset_transactions`** *(cập nhật Migration #8)*:
    - Khóa & loại: `id`, `transaction_code` (UNIQUE), `transaction_type` (`ALLOCATION`, `TRANSFER`, `RECOVERY`, `RETIREMENT`, `LOCATION_CHANGE`), `status` (`DRAFT`, `PENDING`, `COMPLETED`, `CANCELLED`), `allocation_type` (`DEPARTMENT`, `INDIVIDUAL`, `NULL`), `reason`.
    - Bàn giao & tiếp nhận: `created_by`, `handover_by`, `expected_receiver_id`, `expected_handover_at`, `receipt_result` (`RECEIVED`, `NOT_RECEIVED`, `NULL`), `receipt_note`, `responded_by`, `responded_at`, `received_by`, `received_at`, `completed_by`, `completed_at`.
    - **Đối chiếu (Migration #8):** `reconciled_by`, `reconciled_at`, `reconcile_note` — bắt buộc `status = 'CANCELLED'` và `receipt_result = 'NOT_RECEIVED'`.
    - **Hủy / Hủy ngoại lệ (Migration #8):** `cancelled_by`, `cancelled_at`, `cancel_reason`, `exception_category` (`RECEIVER_LOCKED`, `RECEIVER_PERMISSION_REVOKED`, `RECEIVER_INELIGIBLE`, `NULL`) — bắt buộc `status = 'CANCELLED'`, `receipt_result IS NULL`, loại trừ lẫn nhau với `reconciled_*`, và `exception_category` yêu cầu `handover_by IS NOT NULL`.
17. **`asset_transaction_items`** *(cập nhật Migration #8)*: `id`, `transaction_id`, `asset_id` (`UNIQUE(transaction_id, asset_id)`), 6 cột snapshot `from_*/to_*` (`department_id`, `location_id`, `custodian_id`), `note`, `condition_after` (`GOOD`, `DEGRADED`, `BROKEN`, `UNKNOWN`, `NULL` — quan sát lúc bàn giao, không tự ghi đè `assets.condition_status`), và **4 cột kiểm tra thực tế cấp item (Migration #8):** `inspected_by`, `inspected_at`, `inspection_result` (`ELIGIBLE_FOR_TRANSFER`, `NOT_ELIGIBLE`, `NULL`), `inspection_note`.

---

### 3.5. QR PA1 (1 bảng)

18. **`asset_qr_codes`**: `id` BIGINT GENERATED BY DEFAULT AS IDENTITY PK; `asset_id` BIGINT NOT NULL UNIQUE FK → assets.id (DELETE/UPDATE RESTRICT); `token` UUID NOT NULL UNIQUE, CHECK UUID v4; `created_at` TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(). Không có trạng thái hoặc ảnh lưu trữ. Quan hệ assets 1 → QR 0..1; transaction tạo hồ sơ và backfill bảo đảm cấp đủ cho tài sản sử dụng.

RLS được bật, thu hồi PUBLIC/anon/authenticated privileges. Không tự tạo runtime policy/grant. Trigger `asset_qr_codes_immutable` chặn UPDATE/DELETE, gồm đổi token hoặc asset_id. Helper `insert_asset_qr_code(bigint,uuid)` là SECURITY INVOKER, khóa asset để phối hợp với xóa mềm, `ON CONFLICT (asset_id) DO NOTHING`, phân biệt token collision bằng SQLSTATE `PQR01`; không vượt quyền/RLS và không tự sinh UUID. Backend/script sinh UUID qua `crypto.randomUUID()`.

Runtime được triển khai riêng với SELECT/INSERT, sequence USAGE, EXECUTE helper và policy chỉ dành backend; không UPDATE/DELETE. Data Scope người dùng tiếp tục do authorization engine kiểm tra tại từng truy vấn. Xem [báo cáo Sprint 5](../api/ASSET-QR-DEPLOYMENT.md) về deployment và backfill.

Final review bổ sung guard INSERT vào trigger: khóa asset, từ chối asset không tồn tại/xóa mềm ngay cả khi runtime INSERT trực tiếp. Helper/trigger đều SECURITY INVOKER, search_path cố định. `prisma/qr-catalog.mjs` và manifest kiểm tra fingerprint thực tế của tables, columns, constraints, indexes, triggers, function source/security/config cho baseline #8/#9; không suy ra không drift chỉ từ history. Supabase hiện bật RLS thêm trên 12 bảng ngoài baseline migration; chưa tự thay đổi hoặc phê duyệt khác biệt đó. Xem [final review](../reports/SPRINT-5-FINAL-READINESS-REVIEW.md).

## 4. State Machine & Cơ chế Khóa Tranh chấp (Triggers)

| Trạng thái nghiệp vụ | `status` | `receipt_result` | Audit kết thúc | Khóa tài sản (`PENDING` trigger) |
| --- | :---: | :---: | --- | :---: |
| Chờ bàn giao | `DRAFT` | `NULL` | `NULL` | Không khóa |
| Chờ tiếp nhận | `PENDING` | `NULL` | `NULL` | **ĐANG KHÓA** (mọi loại biến động) |
| Chờ đối chiếu | `PENDING` | `NOT_RECEIVED` | `responded_*` + `receipt_note` | **TIẾP TỤC KHÓA** |
| Hoàn tất | `COMPLETED` | `RECEIVED` | `received_*` + `completed_*` | Đã mở khóa (bất biến) |
| Đã hủy (DRAFT thường) | `CANCELLED` | `NULL` | `cancelled_by/at/cancel_reason`, `exception_category = NULL` | Đã mở khóa (bất biến) |
| Đã hủy (Ngoại lệ PENDING) | `CANCELLED` | `NULL` | `cancelled_by/at/cancel_reason` + `exception_category` (`handover_by != NULL`) | Đã mở khóa (bất biến) |
| Đã hủy (Sau đối chiếu) | `CANCELLED` | `NOT_RECEIVED` | `reconciled_by/at/reconcile_note` (+ bảo toàn `responded_*`, `receipt_note`) | Đã mở khóa (bất biến) |
| Đã hủy (Lịch sử Sprint 2–3) | `CANCELLED` | `NULL` / `NOT_RECEIVED` | Tất cả 7 cột audit mới = `NULL` (không backfill) | Đã mở khóa |

**Triggers khóa chống xung đột (`20261208000000_add_asset_movement_sprint4`):**
- `asset_movement_pending_header` (`AFTER UPDATE OF status ON asset_transactions`) và `asset_movement_pending_item` (`BEFORE INSERT OR UPDATE OR DELETE ON asset_transaction_items`) tuần tự hóa theo thứ tự khóa `header -> asset (ORDER BY id) FOR UPDATE` và chặn mọi giao dịch `PENDING` trùng tài sản qua cả 5 loại với `SQLSTATE 23505` (`CONSTRAINT = 'asset_movement_pending_asset_key'`). Yêu cầu `READ COMMITTED` (từ chối `REPEATABLE READ` bằng `SQLSTATE 0A000`).
