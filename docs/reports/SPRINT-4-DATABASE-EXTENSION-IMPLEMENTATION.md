# BÁO CÁO TRIỂN KHAI — MỞ RỘNG CSDL SPRINT 4 (MIGRATION #8) & PHÂN QUYỀN THEO VỊ TRÍ (`LOCATION` / `LOCATION_TREE`)

> Báo cáo giai đoạn trước, giữ lại để truy vết thiết kế. Phạm vi bàn giao hiện tại là một branch `feat/asset-movement-api` từ `origin/main` `139dbc1` (đã merge PR #13/#14). Không yêu cầu tích hợp `feat/auth-account-management` vào Sprint 4. Các số liệu Auth và các branch đề cập bên dưới là lịch sử, không phải bằng chứng cho source cuối cùng. Kết quả regression và so sánh catalog PostgreSQL 17 hiện hành nằm trong [báo cáo final review](./SPRINT-4-ASSET-MOVEMENT-FINAL-REVIEW.md).

- **Ngày hoàn tất:** `2026-12-12`
- **Nhánh làm việc:** `feat/asset-movement-db-extension` *(chưa commit, chưa push, chưa merge — dừng lại để review theo yêu cầu)*
- **Phạm vi thực hiện:** Hoàn thiện nền tảng CSDL (Migration #8 giải quyết `DEC-DB-01` & `DEC-DB-02`), mở rộng Authorization Engine (`LOCATION`, `LOCATION_TREE`, `expectedReceiverId` trong `PERSONAL`), cập nhật Deployment Safety cho chuỗi 8 migrations, xây dựng bộ kiểm thử tự động và chạy toàn bộ 15 bước kiểm thử trên PostgreSQL 17 cô lập.
- **Ngoài phạm vi (chưa triển khai trong bước này):** Chưa triển khai 22 API nghiệp vụ Sprint 4, chưa kích hoạt 16 quyền FR-03 (`RESERVED_NOT_ENABLED`), chưa mở lại `GET /api/allocations/options`, chưa chỉnh sửa Frontend, chưa chỉnh sửa `.env`, chưa chạm Supabase dùng chung.

---

## 1. Hiện trạng Git và Cơ sở tích hợp (Baseline)

Kiểm tra trực tiếp sau `git fetch --prune origin` cho thấy hiện trạng mới nhất của các nhánh đã thay đổi so với báo cáo Readiness trước đó (`PR #13` đã merge Migration #7 vào `origin/main`):

| Nhánh | Commit HEAD | Thành phần chính | Số migration | Ghi chú |
| --- | :---: | --- | :---: | --- |
| `origin/main` | `ada7e5b` | Merge PR #13 (`feat/asset-movement-db`) trên nền `d89f96c` (FR-01, FR-02, FE Sprint 3, `timeout: 60000`, Migration #7) | **7** | Đã có Migration #7, **chưa** có G1GO-72 và Auth |
| `main` (local) | `d89f96c` | Chưa pull `ada7e5b` | **6** | Giữ nguyên không đụng vào |
| `feat/backend-authorization` | `c420df2` | G1GO-72 (Shared RBAC, Permission Contract, Data Scope, Non-owner RLS) | **6** | Chưa merge lên `origin/main` |
| `feat/auth-account-management` | `4029ea4` | Authentication & Account Management (8 `/api/auth/*` endpoints) trên nền `c420df2` | **6** | Chưa merge lên `origin/main` |
| **`feat/asset-movement-db-extension`** *(nhánh mới)* | Base `4029ea4` + merge `--no-commit --no-ff origin/main` (`ada7e5b`) | **Đầy đủ 7 migrations + G1GO-72 + Auth + FE Sprint 3 + Migration #8 + Location Data Scope** | **8** | Merge nền tự động **0 conflict**; chưa commit/push |

**Thứ tự merge PR đề xuất sau khi review:**
1. Merge `feat/backend-authorization` (`c420df2`) vào `main` *(sau khi rebase/sync với `origin/main` `ada7e5b`)*.
2. Merge `feat/auth-account-management` (`4029ea4`) vào `main`.
3. Merge `feat/asset-movement-db-extension` vào `main`.
*(Lưu ý: không tự merge, không đẩy lên Supabase dùng chung.)*

---

## 2. Danh sách tệp thay đổi & xác minh giới hạn phạm vi

### 2.1. Tệp cơ sở dữ liệu & Deployment Safety
- **Mới:** `prisma/migrations/20261212000000_extend_movement_audit_and_location_scope/migration.sql` — Migration #8 additive.
- **Cập nhật:** `prisma/schema.prisma` — Bổ sung các cột/quan hệ/index cho `Department`, `Location`, `User`, `PermissionScopeGrant`, `AssetTransaction`, `AssetTransactionItem`.
- **Cập nhật:** `prisma/deployment-safety.mjs` — Bổ sung hằng số chuỗi 8 migrations (`MOVEMENT_MIGRATION`, `MOVEMENT_EXTENSION_MIGRATION`, `SPRINT4_BASELINE_MIGRATIONS`, `SPRINT4_MIGRATIONS`), `loadSprint4MigrationPlan`, `assertSprint4PlanUnchanged`, `SPRINT4_EXTENSION_SQL`, `inspectReadOnlySprint4Extension`, `readOnlySprint4ExtensionPreflight` *(giữ nguyên 100% các export `MIGRATIONS` (5) và `CURRENT_MIGRATIONS` (6) cho tương thích ngược với bộ test cũ)*.

### 2.2. Tệp Authorization Engine, Provisioning & Inventory
- **Cập nhật:** `src/lib/security/permission-contract.json` (`v1.1.0`) — Bổ sung trần scope `"LOCATION_TREE"`, `"LOCATION"` cho `NVQLTS` (và alias `ASSET_MANAGER`), `NVKT`, `NQL` trên các quyền đọc/quản lý/tiếp nhận phù hợp. **Giữ nguyên:** `NPT` chỉ `SELF`, `ADMIN` rỗng `{}`, `asset.create`/`category.read`/`model.read` chỉ `ALL`, `asset.allocation.represent` chỉ theo đơn vị, toàn bộ 5 quyền `BLOCKED` và 16 quyền FR-03 `RESERVED_NOT_ENABLED`.
- **Cập nhật:** `src/lib/security/movement-contract.ts` — Bổ sung `"LOCATION_TREE" | "LOCATION"` vào `MovementScope` & `FULL_SCOPES` (giữ `MOVEMENT_PERMISSION_STATUS = "RESERVED_NOT_ENABLED"` và `NPT` = `SELF_ONLY`).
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
- **Tài liệu mới & cập nhật:** `docs/reports/SPRINT-4-DATABASE-EXTENSION-IMPLEMENTATION.md`, `docs/security/LOCATION-DATA-SCOPE.md`, `docs/database/DATABASE-ERD-AND-SCHEMA.md`, và 4 tệp trong `docs/reviews/`.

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

## 4. Ảnh hưởng đến Hợp đồng API v1.0 (`Thiet_ke_API_..._v1.0.docx`) cần đồng bộ khi triển khai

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

## 5. Kết quả Kiểm thử trên PostgreSQL 17 Cô lập & Regression (15/15 PASS — 0 FAIL)

Toàn bộ kiểm thử được thực thi trên container **PostgreSQL 17 (`postgres:17`, `127.0.0.1:54324`)** tách biệt hoàn toàn với `.env` và Supabase dùng chung, với 3 role riêng biệt: `ips_migrator` (`NOSUPERUSER`), `ips_runtime` (`NOSUPERUSER NOINHERIT NOBYPASSRLS`, non-owner RLS chặt chẽ), và `ips_no_policy` (RLS deny-by-default trả `0` dòng). Container tạm và daemon Docker đã được dọn sạch sau khi hoàn tất.

| STT | Bộ kiểm thử / Lệnh | Kết quả | PASS / FAIL / SKIP | Bằng chứng & Giải thích trung thực cho SKIP |
| :-: | --- | :---: | --- | --- |
| 1 | `npx prisma validate` | **PASS** | Exit `0` | Schema 8 migrations hợp lệ 100%. |
| 2 | `npx prisma generate` | **PASS** | Exit `0` | Sinh `@prisma/client` `6.19.3` sạch. |
| 3 | `npm run typecheck` | **PASS** | Exit `0` | `next typegen && tsc --noEmit` — 0 lỗi. |
| 4 | `npm run lint` | **PASS** | Exit `0` | `eslint` — 0 errors, 0 warnings. |
| 5 | `npm run build` | **PASS** | Exit `0` | Next.js `16.4.6` (Turbopack) build production thành công 31/31 routes. |
| 6 | `node --test tests/movement/migration.test.mjs` | **PASS** | **7 PASS, 0 FAIL, 0 SKIP** | Nâng cấp 6→8 từ DB trống, bảo toàn dữ liệu Sprint 3, catalog Migration #7, roundtrip 4 lượt, CHECKs, overlap & PG lock contention thật. |
| 7 | `node --test tests/movement/migration-extension.test.mjs` | **PASS** | **10 PASS, 0 FAIL, 0 SKIP** | Offline deployment-safety 8-chain + PG17 thực tế: nâng cấp 7→8 bảo toàn 7 checksum & dữ liệu cũ (`CANCELLED` không backfill), idempotency, non-owner RLS (`FOR SHARE` OK, `UPDATE`/`DELETE` `42501`), item inspection, `(PENDING, NOT_RECEIVED)` giữ khóa + reconcile mở khóa + `RECONCILED`, hủy thường/ngoại lệ & loại trừ lẫn nhau, `locations.department_id`/`location_type` CHECK, `LOCATION`/`LOCATION_TREE` unique `NULLS NOT DISTINCT` & composite FK, DB trống 8 migrations, và abort trên `location_type = 'EXTERNAL_SITE'` mà không sửa dữ liệu cũ. |
| 8 | `npm run test:offline` | **PASS** | **374 PASS, 0 FAIL, 47 SKIP** | `47 SKIP` là các ca cần PostgreSQL trong `postgres.test.mjs`, `auth-rbac-postgres.test.mjs`, `backend-authorization-postgres.test.mjs`, `auth-account-postgres.test.mjs`, `location-scope-postgres.test.mjs` (runner offline cố ý xóa env DB). Tăng +7 PASS mới từ `location-scope.test.mjs`. |
| 9 | `npm run test:postgres` | **PASS** | **29 PASS, 0 FAIL, 1 SKIP** | `1 SKIP` là ca giữ chỗ có sẵn từ Sprint 3: `PostgreSQL concurrency: CANCEL vs RECEIVED` (`tests/allocation/postgres.test.mjs:376`, đánh dấu `BLOCKED: API-11 disabled until cancellation permission and audit exist`). |
| 10 | `npm run test:authorization` | **PASS** | **39 PASS, 0 FAIL, 0 SKIP** | Gồm 27/27 G1GO-72 gốc + 7/7 `location-scope.test.mjs` + 5/5 `location-scope-postgres.test.mjs` trên PG17 (phủ đủ 21 kịch bản Mục 13). |
| 11 | `npm run test:authorization:http` | **PASS** | **26 PASS, 0 FAIL** | 100% HTTP thật qua Next.js production server. |
| 12 | `npm run test:authorization:nonowner` | **PASS** | **27 PASS, 0 FAIL** | 100% HTTP thật qua non-owner `ips_runtime` + `ips_no_policy` RLS (`NONOWNER-RLS-01` + 26 HTTP cases). |
| 13 | `npm run test:auth` | **PASS** | **15 PASS, 0 FAIL, 0 SKIP** | 100% Auth offline + PG17 tests PASS. |
| 14 | `npm run test:auth:http` | **PASS** | **10 PASS, 0 FAIL** | 100% Auth HTTP thật qua Next.js production server. |
| 15 | `npx prisma migrate status` *(trên PG17 8-migration)* | **PASS** | Exit `0` | `8 migrations found in prisma/migrations — Database schema is up to date!` (0 schema drift). |

---

## 6. Blocker còn lại & Bước tiếp theo

1. **Blocker kỹ thuật CSDL & Data Scope (`DEC-DB-01`, `DEC-DB-02`, B04 kho/vị trí):** **ĐÃ GIẢI QUYẾT** trên nhánh `feat/asset-movement-db-extension` và đã kiểm chứng 100% trên PostgreSQL 17 cô lập.
2. **Các điều kiện còn lại trước khi triển khai 22 API Sprint 4:**
   - Review và phê duyệt commit/PR của nhánh `feat/asset-movement-db-extension` (và merge chuỗi PR nền `feat/backend-authorization` → `feat/auth-account-management` → `feat/asset-movement-db-extension` vào `main`).
   - Ghi nhận xác nhận độc lập từ **Linh (BA)** cho `DEC-BA-01..08` và **Đạt, Trí (FE)** cho `DEC-FE-01..05` (bao gồm 3 điểm cập nhật nhỏ cho API v1.0 ở Mục 4).
   - Triển khai Migration #8 lên môi trường phát triển chỉ sau khi có phê duyệt triển khai DB riêng qua read-only preflight (`readOnlySprint4ExtensionPreflight`).
   - Không mở khóa quyền `asset.create` scoped (vẫn giữ `ALL` theo B04 phần tạo hồ sơ) và giữ nguyên 5 quyền `BLOCKED` (`B02`, `B03`, `B06`) cho tới khi có quyết định BA riêng.
