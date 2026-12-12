# BÁO CÁO TRIỂN KHAI — MỞ RỘNG CSDL SPRINT 4 (MIGRATION #8) & PHÂN QUYỀN THEO VỊ TRÍ (`LOCATION` / `LOCATION_TREE`)

> Báo cáo cấu trúc Migration #8 và location scope trên source. Kết quả source regression nằm trong [Final Review](SPRINT-4-ASSET-MOVEMENT-FINAL-REVIEW.md); trạng thái Supabase thực tế và hướng dẫn triển khai nằm trong [Deployment Readiness](SPRINT-4-SUPABASE-DEPLOYMENT-READINESS.md). Không dùng trạng thái source để suy ra migration đã được triển khai lên database chung.

- **Ngày hoàn tất:** `2026-12-12`
- **Nhánh bàn giao:** `feat/asset-movement-api`, cùng [Draft PR #15](https://github.com/huyhandsome77/IPS_G1.10/pull/15); không merge hoặc deploy database chung trong đợt tài liệu.
- **Phạm vi:** Migration #8 (`DEC-DB-01`, `DEC-DB-02`), Authorization Engine (`LOCATION`, `LOCATION_TREE`, `expectedReceiverId` trong `PERSONAL`), deployment safety và kiểm chứng database cô lập. 22 API và activation 15 quyền đã bàn giao cùng branch, mô tả ở báo cáo implementation riêng.
- **Giới hạn:** Không mở lại `GET /api/allocations/options`, không sửa Frontend/`.env`, không migrate hoặc ghi dữ liệu Supabase chung. Kiểm tra READ ONLY database chung được báo cáo riêng trong Deployment Readiness.

---

## 1. Hiện trạng Git và Cơ sở tích hợp (Baseline)

Baseline giao source là `origin/main` `139dbc1`, đã gồm PR #13 (Migration #7) và PR #14 (G1GO-72). Migration #8 và location scope được tích hợp cùng implementation/tests trên `feat/asset-movement-api`, [Draft PR #15](https://github.com/huyhandsome77/IPS_G1.10/pull/15). Không phụ thuộc việc merge `feat/auth-account-management`, không tách branch/PR database extension riêng và không tự merge main.

---

## 2. Danh sách tệp thay đổi & xác minh giới hạn phạm vi

### 2.1. Tệp cơ sở dữ liệu & Deployment Safety
- **Mới:** `prisma/migrations/20261212000000_extend_movement_audit_and_location_scope/migration.sql` — Migration #8 additive.
- **Cập nhật:** `prisma/schema.prisma` — Bổ sung các cột/quan hệ/index cho `Department`, `Location`, `User`, `PermissionScopeGrant`, `AssetTransaction`, `AssetTransactionItem`.
- **Cập nhật:** `prisma/deployment-safety.mjs` — Bổ sung hằng số chuỗi 8 migrations (`MOVEMENT_MIGRATION`, `MOVEMENT_EXTENSION_MIGRATION`, `SPRINT4_BASELINE_MIGRATIONS`, `SPRINT4_MIGRATIONS`), `loadSprint4MigrationPlan`, `assertSprint4PlanUnchanged`, `SPRINT4_EXTENSION_SQL`, `inspectReadOnlySprint4Extension`, `readOnlySprint4ExtensionPreflight` *(giữ nguyên 100% các export `MIGRATIONS` (5) và `CURRENT_MIGRATIONS` (6) cho tương thích ngược với bộ test cũ)*.

### 2.2. Tệp Authorization Engine, Provisioning & Inventory
- **Cập nhật:** `src/lib/security/permission-contract.json` (`v1.1.0`) — Trần scope `LOCATION_TREE`/`LOCATION` cho vai trò/permission hợp lệ; `NPT` chỉ SELF, ADMIN không có quyền nghiệp vụ mặc định. 15 quyền FR-03 đã ENABLED cùng implementation; chỉ asset.retirement.create còn RESERVED_NOT_ENABLED, 5 quyền BLOCKED giữ nguyên. Không tự cấp grant khi migrate.
- **Cập nhật:** `src/lib/security/movement-contract.ts` — Hỗ trợ location scope và mô tả trạng thái PARTIALLY_ENABLED/15 quyền implemented; giữ NPT SELF theo role ceiling.
- **Cập nhật:** `src/lib/security/database-grants.ts` — Đọc thêm `g.location_id AS "locationId"` trong `load()` (với `FOR SHARE OF g, ur, rp, r, p, u`) và `loadAll()`; lược bỏ khóa `locationId` khi `NULL` để giữ tương thích 100% với contract cũ.
- **Cập nhật:** `src/lib/security/grants.ts` — Mở rộng `ScopeType`, `ScopeGrant`, `ResolvedScope`, `validateGrantStructure` (chặn kết hợp `departmentId` + `locationId`), `expandActiveLocationTree` (kiểm tra `isActive`, chống vòng lặp & giới hạn 10.000 nút), `loadScopes`, `loadEffectivePermissionCatalog`, `buildPersonalTransactionWhere` (bổ sung `expectedReceiverId` — không mở rộng `asset.read`), `isTransactionCoveredByFullScope`, `compileScopes` (guard `{ not: null }` đầy đủ chống SQL 3-valued logic).
- **Cập nhật:** `src/modules/asset-allocation/allocation.policy.ts` — Hỗ trợ `scope.locations` trong `authority()`, `validateDestination()` (chỉ cho `asset.handover.receive`, không áp sang `asset.allocation.represent`), và `validateHandover()` (kiểm tra cả `asset.locationId` và `context.locationId`).
- **Cập nhật:** `src/modules/asset-allocation/allocation.mapper.ts` — Bổ sung `expectedReceiver` vào `transactionInclude` và nhận diện `t.expectedReceiverId === actorId` trong chế độ `PERSONAL` (vẫn giữ `asset: null`, redact toàn bộ nguồn/đơn vị/lý do/ghi chú).
- **Cập nhật:** `scripts/security-provision.mjs` — Hỗ trợ cấp `LOCATION` / `LOCATION_TREE` kèm `locationId`, chặn kết hợp `departmentId` + `locationId`, kiểm tra `location.isActive = true`.
- **Cập nhật:** `scripts/authorization-inventory.mjs` — Kiểm kê read-only thêm `location_id`, `location.is_active` (`inactive_scope_location`) và phát hiện grant sai cấu trúc (`MALFORMED_SCOPE_GRANT`).

### 2.3. Tệp Kiểm thử & Tài liệu
- **Mới:** `tests/movement/migration-extension.test.mjs` — Kiểm thử Deployment Safety 8-migration (offline) + nâng cấp 7→8, DB trống 8 migrations, abort trên `location_type` lạ, kiểm chứng toàn bộ FK/CHECK/unique/index/RLS/trigger trên PG17.
- **Mới:** `tests/allocation/location-scope.test.mjs` — Kiểm thử offline toàn bộ 21 kịch bản phân quyền `LOCATION`/`LOCATION_TREE` & `expectedReceiverId`.
- **Mới:** `tests/allocation/location-scope-postgres.test.mjs` — Kiểm thử thực tế trên PostgreSQL 17 cho toàn bộ kịch bản `LOCATION`/`LOCATION_TREE`, SQL `every()` nhiều item, `departmentId = NULL`, `IN_STOCK`, multi-role, expired/revoked, `expectedReceiverId`, provisioning và inventory.
- **Cập nhật:** `tests/movement/migration.test.mjs` — Đồng bộ với chuỗi 8 migrations và Prisma Client mới (dùng raw SQL seed cho bảng có cột mới ở baseline 6-migration; giữ nguyên 100% các assertion catalog, roundtrip, overlap và PG contention).
- **Cập nhật:** `tests/allocation/fixture.cjs` — Bổ sung `location.findMany` và `expectedReceiver` cho unit test offline.
- **Cập nhật:** `package.json` — Bổ sung `location-scope*.test.mjs` vào `test:authorization` và thêm script `test:movement:migration`.
- **Tài liệu hiện hành:** báo cáo này, `docs/security/LOCATION-DATA-SCOPE.md`, `docs/database/DATABASE-ERD-AND-SCHEMA.md`, thiết kế v1.1, Final Review, Supabase Deployment Readiness và Frontend Handover. Review trung gian được giữ ở archive local ignored.

### 2.4. Xác minh giới hạn phạm vi (Guardrails)
- **7 historical migrations:** 100% nguyên vẹn (xác minh SHA-256 checksum khớp tuyệt đối ở Mục 3.1).
- **Frontend (`src/app/(pages)/*`, `src/components/*`):** 0 thay đổi.
- **`.env` & Supabase dùng chung:** 0 thay đổi, 0 kết nối ghi.
- **22 API Sprint 4 & 16 quyền FR-03:** Chưa triển khai route, giữ nguyên `RESERVED_NOT_ENABLED`.

---

## 3. Thiết kế Migration #8 & Từ điển dữ liệu

### 3.1. Chuỗi 8 Migrations & Checksum SHA-256 (Bảo toàn tuyệt đối 7 migration lịch sử)

| # | Tên Migration | SHA-256 Checksum (`migration.sql`) | Trạng thái |
| :-: | --- | --- | :---: |
| 1 | `20261119050000_init_assets` | `a8efefde5c3d8679c45cbd8994a9f4a077b8da40f1b9555572107b00a31b339e` | Nguyên vẹn |
| 2 | `20261119060000_add_asset_profile_fr01` | `cd820dacfac0cb988969a45655e8c55473a9419c43ab17ab4519602571d4624c` | Nguyên vẹn |
| 3 | `20261120000000_refine_asset_profile_constraints` | `064402ab11997cc8d406a7117bfd86b6deb9d50848176276c5f28f6921641dae` | Nguyên vẹn |
| 4 | `20261120010000_link_users_supabase_auth` | `4e84001852c915b1b33238945fa6670ef23a3a889245945787ece26e785dae63` | Nguyên vẹn |
| 5 | `20261202000000_add_asset_allocation_handover` | `9656863363559cda4955d76fa25ff470d79c33851d3482cafebbf9833d73dbed` | Nguyên vẹn |
| 6 | `20261204000000_add_rbac` | `9c0053e39d88645fa6adcd99e2a7824aceaf2f23aaa19987d4e063ee647f94c4` | Nguyên vẹn |
| 7 | `20261208000000_add_asset_movement_sprint4` | `32bb73e2e7782b2ced61a75cccb5c33bccafb5740f6ce31c7c181bb008c539e5` | Nguyên vẹn |
| **8** | **`20261212000000_extend_movement_audit_and_location_scope`** | `f9928bff55df5c2118ea53e4ff7abd580880b29b8959637da6420146e47cc9a6` | **Mới (Additive)** |

### 3.2. Preflight Fail-Closed trong SQL Migration #8
Trước khi thay đổi bất kỳ bảng nào, Migration #8 chạy trong transaction duy nhất (`lock_timeout = 10s`, `statement_timeout = 60s`), khóa theo thứ tự xác định (`locations`, `permission_scope_grants`, `asset_transactions`, `asset_transaction_items`, `asset_histories` ở chế độ `SHARE ROW EXCLUSIVE`) và kiểm tra:
1. PostgreSQL `>= 15` (`NULLS NOT DISTINCT`).
2. Migration #6 (`20261204000000_add_rbac`) và Migration #7 (`20261208000000_add_asset_movement_sprint4`) đã hoàn tất (`finished_at IS NOT NULL AND rolled_back_at IS NULL`).
3. Không có bản ghi `locations.location_type` lạ ngoài `('WAREHOUSE', 'ROOM', 'AREA')` — nếu có sẽ **abort** mà không tự chuyển đổi hay xóa dữ liệu.
4. Không có bản ghi `locations.parent_id = id` (tự tham chiếu).
5. Sau DDL, kiểm tra lại 5 bảng RBAC vẫn bật `relrowsecurity = true`.

### 3.3. Từ điển dữ liệu các cột, ràng buộc và chỉ mục mới

| Bảng | Cột mới | Kiểu / Nullable | FK / Ràng buộc CHECK | Chỉ mục |
| --- | --- | --- | --- | --- |
| `asset_transaction_items` | `inspected_by` | `BIGINT NULL` | FK → `users(id)` `ON DELETE RESTRICT ON UPDATE CASCADE` | `asset_transaction_items_inspected_by_idx` |
| `asset_transaction_items` | `inspected_at` | `TIMESTAMPTZ(6) NULL` | `isfinite(inspected_at)` khi có kiểm tra | — |
| `asset_transaction_items` | `inspection_result` | `VARCHAR(30) NULL` | `IN ('ELIGIBLE_FOR_TRANSFER', 'NOT_ELIGIBLE')` | — |
| `asset_transaction_items` | `inspection_note` | `TEXT NULL` | Đồng bộ toàn bộ 4 cột qua `asset_transaction_items_inspection_metadata_check` (all NULL hoặc có đủ `by/at/result`, note NULL hoặc không toàn khoảng trắng) | — |
| `asset_transactions` | `reconciled_by` | `BIGINT NULL` | FK → `users(id)` `ON DELETE RESTRICT ON UPDATE CASCADE` | `asset_transactions_reconciled_by_idx` |
| `asset_transactions` | `reconciled_at` | `TIMESTAMPTZ(6) NULL` | `isfinite(reconciled_at)` | — |
| `asset_transactions` | `reconcile_note` | `TEXT NULL` | `asset_transactions_reconcile_metadata_check`: all NULL hoặc đủ 3 trường + note không rỗng + `status = 'CANCELLED'` + `receipt_result = 'NOT_RECEIVED'` | — |
| `asset_transactions` | `cancelled_by` | `BIGINT NULL` | FK → `users(id)` `ON DELETE RESTRICT ON UPDATE CASCADE` | `asset_transactions_cancelled_by_idx` |
| `asset_transactions` | `cancelled_at` | `TIMESTAMPTZ(6) NULL` | `isfinite(cancelled_at)` | — |
| `asset_transactions` | `cancel_reason` | `TEXT NULL` | `asset_transactions_cancel_metadata_check`: all NULL hoặc đủ `by/at/reason` không rỗng + `status = 'CANCELLED'` + `receipt_result IS NULL` | — |
| `asset_transactions` | `exception_category` | `VARCHAR(40) NULL` | `IN ('RECEIVER_LOCKED', 'RECEIVER_PERMISSION_REVOKED', 'RECEIVER_INELIGIBLE')`; `exception_cancel_handover_check` yêu cầu `cancelled_by IS NOT NULL AND handover_by IS NOT NULL`; `cancel_reconcile_exclusive_check` cấm đồng thời `cancelled_by` & `reconciled_by` | `asset_transactions_exception_category_idx` *(partial `WHERE exception_category IS NOT NULL`)* |
| `asset_histories` | *(cập nhật CHECK)* | `event_type VARCHAR(30)` | Mở rộng `asset_histories_event_type_check` thêm **`'RECONCILED'`** (giữ đủ 10 giá trị cũ) | *(giữ nguyên 3 index cũ)* |
| `locations` | `department_id` | `BIGINT NULL` | FK → `departments(id)` `ON DELETE RESTRICT ON UPDATE CASCADE`; `locations_department_id_positive_check`; `locations_parent_not_self_check`; `locations_location_type_check` (`NULL` hoặc `WAREHOUSE`/`ROOM`/`AREA`) | `locations_department_id_idx` |
| `permission_scope_grants` | `location_id` | `BIGINT NULL` | FK `psg_location_id_fkey` → `locations(id)` `ON DELETE RESTRICT ON UPDATE CASCADE`; mở rộng `psg_scope_type_check` (+`LOCATION`, `LOCATION_TREE`); giữ tên `psg_scope_department_check` (cho `allocation-test-readiness.mjs`) + thêm `psg_scope_location_check` + `psg_scope_target_exclusive_check` | Cập nhật `psg_unrevoked_scope_key` (`NULLS NOT DISTINCT` 5 cột), `psg_active_membership_idx` (`INCLUDE location_id`), thêm `psg_location_id_idx` *(partial)* |

**Tương thích ngược với phiếu `CANCELLED` lịch sử (Sprint 2–3):** Mọi phiếu `CANCELLED` lịch sử đều có 7 cột `reconciled_*`/`cancelled_*`/`exception_category` bằng `NULL` → vượt qua 100% CHECK constraints mà **không cần backfill** và **không tạo dữ liệu audit giả**.

---

## 4. Quyết định schema đã đồng bộ vào thiết kế API v1.1

Quá trình chuẩn hóa Migration #8 theo đúng yêu cầu hỗ trợ nhiều thiết bị và tách biệt semantics hủy/đối chiếu tạo ra **3 điểm cập nhật nhỏ cho API Contract v1.0** (cần đồng bộ khi viết code & OpenAPI Sprint 4):

1. **Kiểm tra thực tế chuyển xuống cấp item (`asset_transaction_items`):**
   - Trong đề xuất sơ bộ v1.0, các cột `inspected_*` dự kiến nằm trên `asset_transactions`. Nay được đặt đúng tại **`asset_transaction_items`** (`inspected_by`, `inspected_at`, `inspection_result`, `inspection_note`) để hỗ trợ phiếu nhiều thiết bị mà không làm sai `condition_after` hay `assets.condition_status`.
   - **Tác động DTO:** Mỗi phần tử trong `items[]` sẽ mang object `inspection: { inspectedBy, inspector, inspectedAt, result, note } | null` (và phiếu 1 tài sản có thể phản chiếu trường tiện ích `inspection` ở top-level từ `items[0].inspection`).
2. **Chuẩn hóa tên cột đối chiếu (`reconcile_note`):**
   - Cột ghi chú đối chiếu trong CSDL là **`reconcile_note`** (không tạo thêm cột boolean `reconciliation_verified_at_source` dư thừa; yêu cầu xác minh tại nguồn được enforce ở tầng ứng dụng trước khi ghi `reconciled_by/at/reconcile_note` và `asset_histories(RECONCILED)`).
3. **Chuẩn hóa cột hủy phiếu & hủy ngoại lệ (`cancelled_by`, `cancelled_at`, `cancel_reason`, `exception_category`):**
   - Phân biệt 3 đường kết thúc `CANCELLED` bằng cấu trúc tối giản không thừa cột:
     - **Hủy DRAFT thường:** `receipt_result = NULL`, `cancelled_*` có giá trị, `exception_category = NULL`.
     - **Hủy ngoại lệ PENDING:** `receipt_result = NULL`, `handover_by IS NOT NULL`, `cancelled_*` có giá trị, `exception_category IN ('RECEIVER_LOCKED', 'RECEIVER_PERMISSION_REVOKED', 'RECEIVER_INELIGIBLE')`.
     - **Kết thúc sau đối chiếu (`PENDING + NOT_RECEIVED`):** `receipt_result = 'NOT_RECEIVED'`, `reconciled_*` có giá trị, `cancelled_* = NULL`, `exception_category = NULL`.

---

## 5. Kiểm chứng hiện hành

- Source regression và so sánh catalog fresh/upgrade trên PostgreSQL 17 cô lập: xem [Final Review](SPRINT-4-ASSET-MOVEMENT-FINAL-REVIEW.md), 18 test migration PASS. Giữ nguyên 7 historical checksums; không backfill audit giả.
- Trạng thái database Supabase dùng chung được kiểm tra READ ONLY riêng: xem [Deployment Readiness](SPRINT-4-SUPABASE-DEPLOYMENT-READINESS.md). Database đang ở #7; chỉ #8 pending và preflight #8 PASS. Không dùng kết quả PostgreSQL cô lập để tuyên bố Supabase đã migrate.
- Không giữ bảng test Authentication của giai đoạn nhánh cũ trong tài liệu bàn giao Sprint 4; không yêu cầu merge implementation auth-account-management vào nhánh này.

## 6. Điều kiện triển khai và bàn giao

Chỉ triển khai #8 sau khi có target-specific approval, backup/recovery đã xác nhận và runner giữ đầy đủ deployment safety. Runtime non-owner/RLS/policies cần được duyệt và kiểm chứng riêng; không cấp ALL hoặc bỏ FK để vượt guard. BA/FE giữ USER_APPROVED cho tới khi có sign-off độc lập. Xem [Frontend Handover](../api/SPRINT-4-FRONTEND-HANDOVER.md) cho checklist DEC-BA-01..08 và DEC-FE-01..05. Không tự merge PR #15 hoặc migrate Supabase.
