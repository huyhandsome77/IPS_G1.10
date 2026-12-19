# ĐẶC TẢ BẢO MẬT DATA SCOPE THEO VỊ TRÍ & KHO (`LOCATION` / `LOCATION_TREE`)

- **Phiên bản Contract hiện tại:** `permission-contract.json` `v1.3.0` (mô hình location scope dưới đây không thay đổi)
- **Migration nền tảng:** `20261212000000_extend_movement_audit_and_location_scope` (Migration #8)
- **Tệp thực thi chính:** `src/lib/security/grants.ts`, `src/lib/security/database-grants.ts`, `src/lib/security/permission-contract.json`, `src/lib/security/movement-contract.ts`, `src/modules/asset-allocation/allocation.policy.ts`, `src/modules/asset-allocation/allocation.mapper.ts`, `scripts/security-provision.mjs`, `scripts/authorization-inventory.mjs`.

---

## 1. Kiến trúc 6 Loại Data Scope & Nguyên tắc Bắt buộc

| `scope_type` | Cột đích bắt buộc | Cột cấm điền | Ngữ nghĩa bảo mật |
| --- | :---: | :---: | --- |
| `ALL` | *(không có)* | `department_id`, `location_id` | Toàn hệ thống cho **duy nhất** permission mang grant này. Không bao giờ tự cấp `ALL` để lách thiếu scope. |
| `DEPARTMENT_TREE` | `department_id` | `location_id` | Đơn vị gốc (đang `is_active = true`) và toàn bộ đơn vị con đang hoạt động (BFS chống vòng lặp, giới hạn `10.000` nút). |
| `DEPARTMENT` | `department_id` | `location_id` | Đúng 1 đơn vị (`is_active = true`). Không khớp tài sản kho có `department_id IS NULL`. |
| `LOCATION_TREE` | `location_id` | `department_id` | Vị trí gốc (đang `is_active = true`) và toàn bộ vị trí con đang hoạt động qua `locations.parent_id` (BFS chống vòng lặp, giới hạn `10.000` nút). Nhánh có nút cha `is_active = false` bị cắt bỏ hoàn toàn. |
| `LOCATION` | `location_id` | `department_id` | Đúng 1 vị trí/kho (`is_active = true`). Cho phép thao tác tài sản kho `IN_STOCK` có `department_id = NULL` mà **không cần `ALL`**. |
| `SELF` | *(không có)* | `department_id`, `location_id` | Chỉ tài sản đang trực tiếp phụ trách (`custodian_id = actorId`) và phiếu liên quan cá nhân (`PERSONAL`). Không bao giờ khớp tài sản chưa phân bổ (`custodian_id IS NULL`). |

### Nguyên tắc bảo mật bất biến
0. **QR tem:** asset.read và asset.qr.read được resolve riêng; asset phải thỏa AND của hai predicate. Đây là giao giữa hai permission, không thay semantics OR các grants trong cùng permission. NVQLTS có thể được provision scope LOCATION/LOCATION_TREE/DEPARTMENT và các scope hiện có theo contract; không copy read scope, không scope mặc định. Resolve QR chỉ dùng asset.read. Xem [QR authorization](../api/ASSET-QR-API.md#phan-quyen).
1. **Permission-specific Data Scope:** Mỗi permission tải và biên dịch `ResolvedScope` riêng biệt; tuyệt đối không gộp scope giữa các permission khác nhau (ví dụ `asset.read` ở Kho 1 không mở rộng `asset.allocation.create` ở Kho 2).
2. **Không tự ánh xạ chéo:** `LOCATION` không tự suy ra `DEPARTMENT` (dù `locations.department_id` có giá trị) và không tự mở rộng `SELF`. `DEPARTMENT` không tự đọc được tài sản có `department_id = NULL` tại kho chung.
3. **`NULL` không bao giờ là công khai hay wildcard:** Tài sản kho (`department_id = NULL`), tài sản chưa gán vị trí (`location_id = NULL`), hoặc dòng phiếu có `from_*/to_* = NULL` bị chặn mặc định trừ khi có grant hợp lệ khớp trường không-NULL (hoặc `ALL`).
4. **Cấm `ADMIN` mặc định có quyền nghiệp vụ:** `permission-contract.json` giữ `ADMIN.allowedPermissions = {}`; mọi stale grant trên role `ADMIN` (kể cả `ALL`, `LOCATION`, `LOCATION_TREE`) bị loại bỏ ngay tại lớp SQL adapter (`databaseGrantSource`) và `loadScopes()`.
5. **Không cache quyền giữa các request:** Mỗi request/transaction đọc trực tiếp từ PostgreSQL với khóa chia sẻ `FOR SHARE OF g, ur, rp, r, p, u` và so sánh hạn dùng bằng `statement_timestamp()`.

---

## 2. Ràng buộc Tính toàn vẹn tại PostgreSQL (`permission_scope_grants` & `locations`)

### 2.1. CHECK & Foreign Key Constraints
- `psg_scope_type_check`: `scope_type IN ('ALL', 'DEPARTMENT_TREE', 'DEPARTMENT', 'LOCATION_TREE', 'LOCATION', 'SELF')`.
- `psg_scope_department_check`: `DEPARTMENT`/`DEPARTMENT_TREE` bắt buộc `department_id IS NOT NULL`; 4 loại còn lại bắt buộc `department_id IS NULL`. *(Giữ nguyên tên constraint để tương thích `scripts/allocation-test-readiness.mjs`.)*
- `psg_scope_location_check`: `LOCATION`/`LOCATION_TREE` bắt buộc `location_id IS NOT NULL`; 4 loại còn lại bắt buộc `location_id IS NULL`.
- `psg_scope_target_exclusive_check`: `NOT (department_id IS NOT NULL AND location_id IS NOT NULL)` — chặn tuyệt đối composite grant chưa được duyệt.
- `psg_location_id_fkey`: `FOREIGN KEY (location_id) REFERENCES public.locations(id) ON DELETE RESTRICT ON UPDATE CASCADE`.
- `psg_user_role_binding_fkey` & `psg_role_permission_binding_fkey`: Composite FK `(user_role_id, role_id)` và `(role_permission_id, role_id)` bảo toàn nguyên vẹn.
- `locations_location_type_check`: `location_type IS NULL OR location_type IN ('WAREHOUSE', 'ROOM', 'AREA')`.
- `locations_parent_not_self_check`: `parent_id IS NULL OR parent_id <> id` (kết hợp chống vòng lặp đa cấp trong `expandActiveLocationTree()`).

### 2.2. Chống Grant trùng (`NULLS NOT DISTINCT`)
```sql
CREATE UNIQUE INDEX psg_unrevoked_scope_key
  ON public.permission_scope_grants(user_role_id, role_permission_id, scope_type, department_id, location_id)
  NULLS NOT DISTINCT WHERE revoked_at IS NULL;
```
- Chặn trùng 2 grant chưa thu hồi cùng `(user_role_id, role_permission_id, scope_type, department_id, location_id)` ngay cả khi `department_id` hoặc `location_id` là `NULL`.
- Cho phép 1 người dùng có nhiều `LOCATION` khác nhau hoặc kết hợp 1 dòng `LOCATION` + 1 dòng `DEPARTMENT` trên cùng một permission.
- Cho phép cấp lại sau khi grant cũ đã đặt `revoked_at IS NOT NULL`.

### 2.3. Bảo toàn RLS & Non-Owner Runtime Role
- Cả 5 bảng RBAC (`roles`, `permissions`, `user_roles`, `role_permissions`, `permission_scope_grants`) giữ `relrowsecurity = true`.
- Role runtime `ips_runtime` (`NOSUPERUSER NOINHERIT NOBYPASSRLS`) chỉ có quyền `SELECT, UPDATE` với policy `FOR SELECT USING (true)` và `FOR UPDATE USING (true) WITH CHECK (false)`: đủ để thực thi `SELECT ... FOR SHARE`, đồng thời **chặn hoàn toàn `INSERT`, `UPDATE`, `DELETE`** (`SQLSTATE 42501`).
- Không tạo policy cho phép mặc định (`USING (true) WITH CHECK (true)`) trong production; không dùng `SECURITY DEFINER` để lách phân quyền.

---

## 3. Ngữ nghĩa Biên dịch Scope & Bảo vệ SQL Three-Valued Logic

Trong `src/lib/security/grants.ts`:

### 3.1. Tài sản (`compileScopes().assets`)
- `DEPARTMENT` / `DEPARTMENT_TREE`: `{ AND: [{ departmentId: { not: null } }, { departmentId: { in: departments } }] }`
- `LOCATION` / `LOCATION_TREE`: `{ AND: [{ locationId: { not: null } }, { locationId: { in: locations } }] }`
- `SELF`: `{ AND: [{ custodianId: { not: null } }, { custodianId: userId }] }`
- Nếu `all = false`, `self = false`, `departments = []`, `locations = []` → trả `{ OR: [] }` (deny all).

### 3.2. Phiếu giao dịch `FULL` (`fullTransactions` & `isTransactionCoveredByFullScope`)
Mọi phiếu ở chế độ `FULL` (và mọi thao tác ghi quản lý `create`/`update`/`submit`/`deliver`/`cancel`/`reconcile`) **bắt buộc đồng thời thỏa cả hai điều kiện cho TẤT CẢ các item** (và phiếu phải có ít nhất 1 item — `items: { some: {}, every: ... }`, chặn vacuous truth trên mảng rỗng):
- **Nguồn (`sourceConds`):** Khớp `fromDepartmentId ∈ departments` HOẶC `fromLocationId ∈ locations` HOẶC (`self` & `fromDepartmentId IS NULL` & `fromCustodianId = userId`).
- **Đích (`destConds`):** Khớp `toDepartmentId ∈ departments` HOẶC `toLocationId ∈ locations` HOẶC (`self` & `toDepartmentId IS NULL` & `toCustodianId = userId`).

Mỗi lá điều kiện đều có `{ <field>: { not: null } }` để biểu thức `NOT EXISTS (... AND NOT (...))` của Prisma `every` luôn 2-giá-trị (strict 2-valued logic) trong PostgreSQL — không bao giờ bị lọt dòng `NULL`.

**Ví dụ kiểm soát nguồn & đích:**
- `NVQLTS` chỉ có `LOCATION(WH1)`: thấy tài sản `IN_STOCK` tại `WH1`, nhưng **bị từ chối** lập/xem `FULL` phiếu phân bổ `WH1 → Room A` vì thiếu quyền đích.
- `NVQLTS` chỉ có `DEPARTMENT(Dept A)` hoặc `LOCATION(Room A)`: **bị từ chối** phiếu `WH1 → Room A` vì thiếu quyền nguồn (`fromDepartmentId = NULL`, `fromLocationId = WH1`).
- `NVQLTS` có `LOCATION(WH1)` + `DEPARTMENT(Dept A)` (hoặc `LOCATION_TREE(Campus)` bao trùm cả hai): **được phép `FULL`** cả chiều cấp phát `WH1 → Room A` lẫn chiều thu hồi `Room A → WH1` mà **không cần `ALL`**.
- Phiếu 2 item (`WH1 → Room A` và `WH2 → Room A`): `NVQLTS` thiếu `WH2` → `items.every(...)` trả `false` → **từ chối `FULL`**.

### 3.3. Chế độ `PERSONAL` và `expectedReceiverId`
`buildPersonalTransactionWhere(userId)` bao gồm:
- `handoverBy = userId`
- **`expectedReceiverId = userId`** *(mới bổ sung cho `TRANSFER` / `RECOVERY`)*
- `receivedBy = userId`
- `respondedBy = userId`
- `items.some({ OR: [{ toCustodianId: userId }, { fromCustodianId: userId }] })`

**Giới hạn bắt buộc của `expectedReceiverId`:**
1. **Không bao giờ cấp quyền `asset.read`:** `compileScopes().assets` hoàn toàn không sử dụng `expectedReceiverId`.
2. **Redaction nghiêm ngặt:** Khi xem phiếu ở chế độ `PERSONAL`, `allocation.mapper.ts` ẩn toàn bộ `asset = null`, `items[].asset = null`, `reason = null`, `items[].note = null`, `from.departmentId = null`, `to.departmentId = null`, và chỉ hiển thị `designatedRecipient` cho chính người nhận hoặc người giao.
3. **Anti-inference:** Bộ lọc `?departmentId` chỉ áp dụng trên nhánh `fullTransactions`; người dùng `PERSONAL` dò `?departmentId` luôn nhận `total = 0`.

---

## 4. Trần Scope theo Vai trò (`permission-contract.json` `v1.1.0`)

| Vai trò (Alias) | Quyền `ENABLED` cho phép `LOCATION` / `LOCATION_TREE` | Quyền giữ nguyên giới hạn cũ |
| --- | --- | --- |
| **`NVQLTS`** (`ASSET_MANAGER`) | `asset.read`, `asset.allocation.read`, `asset.allocation.create`, `asset.allocation.update`, `asset.handover.read`, `asset.handover.create`, `asset.handover.deliver`, `asset.handover.receive`, `asset.allocation.history.read` | `asset.create` (`ALL`), `category.read` (`ALL`), `model.read` (`ALL`), `asset.allocation.represent` (`ALL`/`DEPARTMENT_TREE`/`DEPARTMENT`) |
| **`NVKT`** | `asset.read`, `asset.allocation.read`, `asset.handover.read`, `asset.handover.receive`, `asset.allocation.history.read` | `category.read` (`ALL`), `model.read` (`ALL`), `asset.allocation.represent` (theo đơn vị) |
| **`NQL`** | `asset.read`, `asset.allocation.read`, `asset.handover.read`, `asset.handover.receive`, `asset.allocation.history.read` | `category.read` (`ALL`), `model.read` (`ALL`), `asset.allocation.represent` (theo đơn vị) |
| **`NPT`** | **Không có** | Giữ chặt `SELF` cho hồ sơ/phiếu/tiếp nhận; `ALL` cho danh mục; `DEPARTMENT` cho `represent` |
| **`ADMIN`** | **Không có** | Giữ chặt `{}` (không có quyền nghiệp vụ mặc định) |

*16 quyền FR-03 (`asset.transfer.*`, `asset.recovery.*`, `asset.relocation.create`, `asset.movement.history.read`, `asset.retirement.create`, `asset.movement.reconcile`) đã ghi nhận `LOCATION`/`LOCATION_TREE` trong đặc tả tĩnh `movement-contract.ts` nhưng **vẫn ở trạng thái `RESERVED_NOT_ENABLED`** — bị chặn hoàn toàn tại runtime và provisioning.*

---

## 5. Vận hành Provisioning & Kiểm kê Read-Only

### 5.1. Cấp quyền tường minh (`scripts/security-provision.mjs`)
- Chấp nhận trường `"locationId": "<bigint-string>"` cho `scope: "LOCATION"` hoặc `"LOCATION_TREE"`.
- Từ chối ngay ở bước dry-run nếu: đồng thời có `departmentId` và `locationId`; thiếu `locationId`; `locationId <= 0`; grant trùng; vượt trần role contract (`NPT`, `ADMIN`, `asset.allocation.represent`, quyền `BLOCKED`/`RESERVED`); hoặc vị trí `is_active = false`/không tồn tại trong DB.
- Không tự kích hoạt lại grant đã thu hồi (`revoked_at IS NOT NULL`) hay đã tắt (`is_active = false`).

### 5.2. Kiểm kê Read-Only (`scripts/authorization-inventory.mjs`)
- Chạy trong `SET TRANSACTION READ ONLY` (`statement_timeout = 10000ms`), đọc thêm `g.location_id` và `l.is_active`.
- Phát hiện và gắn nhãn: `MALFORMED_SCOPE_GRANT` (nếu dữ liệu lịch sử hoặc can thiệp trực tiếp vi phạm tính loại trừ `department_id` vs `location_id`), `STALE_GRANT` (`inactive_scope_location`), `ADMIN_BUSINESS_GRANT`, `DISALLOWED_ROLE_SCOPE`, `BLOCKED_PERMISSION_GRANT`, `RESERVED_PERMISSION_GRANT`.
- Kết quả `/api/auth/me` trả dạng `{ type: "LOCATION", departmentId: null, locationId: "<id>" }` riêng cho grant vị trí và giữ nguyên `{ type, departmentId }` cho `ALL`/`SELF`/`DEPARTMENT`/`DEPARTMENT_TREE`.
