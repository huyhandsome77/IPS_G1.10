# Bàn giao CSDL quản lý biến động thiết bị Sprint 4

Ngày kiểm thử: 08/12/2026. Đã cập nhật schema và tạo migration `20261208000000_add_asset_movement_sprint4`, kiểm thử bằng PostgreSQL 17 độc lập. Không áp dụng migration lên Supabase dùng chung. Phạm vi gồm CSDL và kiểm thử; không sửa source API, Frontend hoặc Auth/RBAC.

## Căn cứ và đối chiếu

Thiết kế CSDL và DBML Sprint 4 chưa có trong repository, theo xác nhận của người giao task. Quy tắc Sprint 4 được cung cấp trực tiếp trong phiên làm việc là căn cứ triển khai. Đã đọc schema, toàn bộ chuỗi sáu migrations, DBML RBAC hiện có và source Sprint 3. DBML RBAC không được dùng để suy diễn thiết kế biến động.

| Thành phần | Hiện trạng Sprint 3 | Thay đổi Sprint 4 |
| --- | --- | --- |
| `assets` | Đã có đơn vị, vị trí, người phụ trách, lifecycle và condition | Giữ nguyên cấu trúc |
| `asset_transactions` | Đã có ALLOCATION, TRANSFER, RECOVERY, RETIREMENT; DRAFT/PENDING/COMPLETED/CANCELLED; handover/actual receiver/response metadata | Thêm LOCATION_CHANGE và `expected_receiver_id` |
| `asset_transaction_items` | Đã có đủ sáu trường nguồn/đích đơn vị, vị trí, người phụ trách và `condition_after` | Tái sử dụng toàn bộ |
| `asset_histories` | Đã có TRANSFERRED, RECOVERED, actor, thời điểm, old/new values, reference type/id | Thêm LOCATION_CHANGED vào CHECK |
| `users`, `departments`, `locations` | PK/FK BIGINT, quan hệ và dữ liệu quản lý đã có | Chỉ thêm quan hệ ngược expected receiver trong Prisma User |

`received_by` lưu người nhận thực tế; `expected_receiver_id` lưu người dự kiến. Hai người có thể khác nhau khi có tiếp nhận thay, quyền thay mặt do nghiệp vụ kiểm tra sau này. Không lấy `to_custodian_id` làm người nhận dự kiến: thu hồi về kho có thể không còn người phụ trách tài sản nhưng vẫn có người tiếp nhận.

## Thay đổi schema và SQL

- Thêm duy nhất một cột `asset_transactions.expected_receiver_id BIGINT NULL`, không default/backfill. FK tới `users.id`, `ON DELETE RESTRICT ON UPDATE CASCADE`; thêm index `asset_transactions_expected_receiver_id_idx` và named Prisma relation `AssetTransactionExpectedReceiver`.
- Mở rộng CHECK loại giao dịch và CHECK lịch sử, giữ toàn bộ giá trị cũ. Giữ nguyên và validate CHECK trạng thái, kết quả tiếp nhận, response metadata, received response, lý do từ chối và condition quan sát; không thêm trạng thái/kết quả mới khi thiết kế không yêu cầu.
- `asset_transactions_movement_handover_check`: TRANSFER/RECOVERY ở PENDING hoặc COMPLETED phải có người bàn giao, người nhận dự kiến và thời điểm bàn giao dự kiến. DRAFT/CANCELLED được phép chưa đủ thông tin; ALLOCATION vẫn dùng CHECK Sprint 3, không bị bắt buộc cột mới.
- `asset_transactions_movement_completed_check`: TRANSFER/RECOVERY hoàn tất phải có kết quả RECEIVED, người nhận và thời điểm nhận, người hoàn tất và thời điểm hoàn tất. CHECK response cũ tiếp tục yêu cầu người/thời điểm phản hồi trùng người/thời điểm nhận. LOCATION_CHANGE hoàn tất trực tiếp cần người/thời điểm hoàn tất, không bắt buộc bàn giao hoặc tiếp nhận.
- Không tạo bảng, enum PostgreSQL, cột snapshot, reservation status hay unique trên riêng `asset_id`. Giữ unique `(transaction_id, asset_id)`, cho phép nhiều giao dịch/lịch sử trên cùng tài sản.
- Migration nằm trong `BEGIN/COMMIT`, đặt search path, lock timeout 10 giây và statement timeout 60 giây. Chỉ thay thế hai CHECK cần mở rộng; không sửa historical migrations, không xóa bảng/cột/dữ liệu.

Các CHECK mới là lựa chọn triển khai tối thiểu cho metadata của giao dịch đã gửi/hoàn tất. `expected_receiver_id` vẫn nullable về cấu trúc và tương thích mọi dòng ALLOCATION cũ. Nếu CSDL đã có TRANSFER/RECOVERY PENDING/COMPLETED từ nhập tay/thử nghiệm, migration sẽ dừng để rà soát; không tự suy đoán/backfill người nhận. Cần quyết định xử lý dữ liệu nghiệp vụ trước triển khai, vì các dòng đó chưa có cột người dự kiến ở baseline.

## Chống giao dịch chồng lấn

Source Sprint 3 khóa `assets` bằng `SELECT ... FOR UPDATE` trong transaction READ COMMITTED, rồi tìm giao dịch PENDING thuộc ALLOCATION/TRANSFER/RECOVERY. Điều kiện cũ chưa bao phủ LOCATION_CHANGE. Giữ nguyên API Sprint 3; bổ sung hai trigger SQL làm hàng rào chung cho **mọi loại giao dịch PENDING**, kể cả RETIREMENT:

1. `asset_movement_pending_item`: trước INSERT/UPDATE/DELETE item, khóa header liên quan rồi khóa asset; với item đích thuộc header PENDING, từ chối nếu đã có item của header PENDING khác.
2. `asset_movement_pending_header`: sau UPDATE status, nếu trạng thái mới PENDING, khóa các asset của header theo id và kiểm tra header khác.

Hai function tương ứng `check_asset_movement_pending_item()` và `check_asset_movement_pending_header()` chạy với quyền caller, không dùng SECURITY DEFINER. Xung đột phát SQLSTATE `23505`, constraint diagnostic `asset_movement_pending_asset_key`; đây là lỗi do trigger, không phải một index thật. Prisma có thể không trả tên constraint tổng hợp này trong lỗi unique, nên integration test kiểm tra SQLSTATE và dữ liệu thực tế.

Không dùng partial unique index vì điều kiện PENDING nằm ở bảng cha, PostgreSQL không cho predicate index tra cứu bảng khác. Không sao chép status xuống item hoặc thêm bảng reservation. Trigger dùng cùng khóa hàng `assets` với Sprint 3. Các statement PL/pgSQL ở READ COMMITTED đọc dữ liệu mới sau khi chờ khóa, đã kiểm chứng bằng hai kết nối và `pg_blocking_pids`.

Writer tương lai dùng READ COMMITTED như Sprint 3, hoặc SERIALIZABLE và retry toàn transaction khi serialization failure. REPEATABLE READ bị từ chối với `0A000` khi kiểm tra reservation PENDING, vì snapshot cũ có thể bỏ sót một reservation vừa commit. Các writer nhiều tài sản phải thống nhất thứ tự khóa header rồi asset tăng dần, và retry deadlock; không khóa thêm header đối thủ sau khi đã giữ asset. Luồng direct-create hiện có khóa asset trước khi tạo header mới vẫn chạy qua regression.

Migration từ chối dữ liệu PENDING chồng lấn có sẵn thay vì tự hủy giao dịch. Nhiều DRAFT không giữ chỗ; COMPLETED/CANCELLED giải phóng reservation. Trigger không cập nhật tài sản hay sinh lịch sử.

## Ranh giới CSDL và nghiệp vụ

Giữ `asset_histories.reference_type/reference_id` là tham chiếu đa hình như Sprint 3, không biến thành FK chỉ tới giao dịch. Tái sử dụng `old_value/new_value` để lưu dữ liệu trước/sau và `from_*`/`to_*` để lưu snapshot; không sửa hay ghi đè lịch sử cũ.

Khi triển khai API Sprint 4, nghiệp vụ cần thực hiện trong cùng database transaction: khóa và đọc lại tài sản, kiểm tra reservation/snapshot, kiểm tra nguồn/đích và quyền tiếp nhận, cập nhật tài sản + giao dịch + lịch sử. RECOVERY thành công đặt IN_STOCK, bỏ custodian, cập nhật đơn vị/vị trí nơi nhận. LOCATION_CHANGE giữ đơn vị, custodian và lifecycle, chỉ đổi vị trí. `condition_after` chỉ là quan sát; không tự ghi đè `condition_status`. Không thêm trigger tự thực hiện các cập nhật nghiệp vụ này.

## Kết quả kiểm thử

| Kiểm tra | Kết quả |
| --- | --- |
| `npx prisma format` | PASS, có căn chỉnh lại whitespace model Department |
| `npx prisma validate` | PASS, Prisma 6.19.3 |
| `npx prisma generate` | PASS, Client 6.19.3 |
| `npx tsc --noEmit` | PASS |
| `npm run lint` | PASS |
| `node --test tests/movement/migration.test.mjs` với cấu hình isolated | 7/7 PASS: một suite cha và sáu subtests |
| `node scripts/test-allocation-offline.mjs` | 337 PASS, 0 FAIL, 30 SKIP trên 367 tests |
| `node --test tests/allocation/postgres.test.mjs tests/allocation/auth-rbac-postgres.test.mjs` với cấu hình isolated | 29 PASS, 0 FAIL, 1 SKIP trên 30 tests |
| `npx prisma migrate status` trên test DB | Bảy migrations, up to date |
| `git diff --check` | PASS |

30 skip trong runner offline gồm 29 ca PostgreSQL sau đó đã chạy trực tiếp và một ca CANCEL vs RECEIVED vốn tắt vì API-11 chưa được triển khai. Không bật API-11 trong task CSDL. Bộ legacy `tests/api/*.test.mjs` cần live HTTP server và fixture/auth riêng, không nằm trong runner regression trên và không được chạy vào runtime database.

Acceptance dùng PostgreSQL 17 qua Docker, bind duy nhất `127.0.0.1:54324`, database `ips_sprint3_test`. Migration chạy bằng `ips_migrator`; DML và contention chạy bằng `ips_runtime` không superuser, không BYPASSRLS. Có `auth.users` stub tối thiểu và policy test cục bộ cho các bảng RBAC, không thay đổi Auth/RBAC source hay xác minh Supabase Auth live.

Acceptance triển khai sáu migrations cũ trước, tạo dữ liệu ALLOCATION và history Sprint 3, chụp snapshot của bảy bảng liên quan rồi triển khai migration thứ bảy bằng `prisma migrate deploy`. Snapshot trước/sau bằng nhau trừ cột mới nullable. Chạy deploy lần nữa xác nhận no-op theo migration history. Kiểm tra catalog cột/FK/index/CHECK/triggers; lưu và đọc TRANSFER, RECOVERY, LOCATION_CHANGE, thực hiện nhiều lần trên một tài sản với lịch sử trước/sau; người nhận dự kiến khác người nhận thực tế; condition quan sát không đổi stored condition. Kiểm tra lỗi vocabulary, thiếu metadata, FK sai, từ chối nhận thiếu lý do, lịch sử sai; chống chồng lấn qua status transition, INSERT/UPDATE item; DRAFT nhiều bản và cancellation giải phóng reservation. Contention test quan sát PostgreSQL thực sự chờ khóa và chỉ một writer thành công, không dựa vào việc hẹn giờ hai promise.

Regression PostgreSQL còn bao phủ cấp phát/tiếp nhận Sprint 3, source snapshot, phân quyền/phạm vi dữ liệu, receipt trùng, race, rollback khi history CHECK lỗi và RBAC locking. Đã sửa hai fixture TRANSFER/RECOVERY để có metadata mới. Đã sửa kỳ vọng test DELETE: source Sprint 3 đã chặn xóa khi có PENDING bằng ASSET_IN_USE, nên việc lấy khóa trước không có nghĩa được phép xóa; receipt tiếp tục thành công. Không sửa repository/service.

Các test deployment safety lịch sử vẫn kiểm tra chuỗi RBAC sáu migrations độc lập; với workspace bảy migrations, test xác nhận wrapper cũ dừng `LOCAL_CHAIN_MISMATCH` trước preflight/spawn. Không nới lỏng allowlist deploy.

Phép kiểm tra phụ `prisma migrate diff --from-url ...` bị P4002 vì FK SQL-only `public.users -> auth.users` từ migration cũ không khai báo multi-schema trong Prisma. Không thay đổi mapping Auth để làm lệnh diff chạy; kiểm chứng phần thay đổi bằng catalog và acceptance nêu trên. Không coi lệnh diff là PASS.

Lần bootstrap test đầu thiếu quyền CREATE trên database cho init migration; đã kiểm tra không có bảng nghiệp vụ và dùng `migrate resolve --rolled-back` riêng trên test DB, không xóa/reset dữ liệu. Sau khi cấp quyền, dùng một container mới để chạy acceptance sạch. Các lần thử đầu cũng phát hiện assertion catalog/diagnostic cần chỉnh trong test harness; lần acceptance cuối có 7 PASS, không có migration thất bại. Container cuối `ips-sprint4-postgres-verified` giữ dữ liệu để kiểm tra; container thử đầu `ips-sprint4-postgres-test` đã dừng, không xóa volume/dữ liệu. Log regression cục bộ ở `archive/sprint4-offline.tap` và `archive/sprint4-postgres-regression.tap` (gitignored).

## Chạy lại acceptance trên môi trường test

`tests/movement/migration.test.mjs` yêu cầu database test mới, không có bảng nghiệp vụ, trên đúng loopback/port/database nêu trên. Test không đọc `.env`, không fallback DATABASE_URL, không tự tạo container, không reset/xóa database. Chuẩn bị `auth.users` stub, `ips_migrator` sở hữu public và có CREATE trên database, USAGE auth và REFERENCES auth.users, cùng login role `ips_runtime`. Migration runner cấp grant/policy test riêng trong database này. Không chạy lại suite bootstrap trên database đã có fixture; dùng instance mới và giữ instance cũ nếu cần bằng chứng.

```powershell
$env:SPRINT4_TEST_DATABASE_URL = '<URL ips_migrator của PostgreSQL test độc lập trên 127.0.0.1:54324/ips_sprint3_test?schema=public>'
$env:SPRINT4_RUNTIME_DATABASE_URL = '<URL ips_runtime cùng database test>'
$env:SPRINT4_ALLOW_DB_WRITES = 'isolated-local-test'
node --test tests/movement/migration.test.mjs
```

## Triển khai Supabase sau khi được phê duyệt

Không dùng `npm run db:migrate` hoặc `prisma/migrate-security.mjs` để triển khai Sprint 4: các wrapper đó cố ý chỉ chấp nhận chuỗi lịch sử đã duyệt. Không sửa allowlist trong task này. Lệnh dưới là bàn giao cho operator sau phê duyệt, chưa chạy lên Supabase.

Trước triển khai, xác nhận endpoint trực tiếp hoặc Session pooler cổng 5432 đúng project/database/user được phê duyệt; không dùng Transaction pooler 6543. Đối chiếu sáu migration đã hoàn tất và SHA-256 SQL với `_prisma_migrations`, bảo đảm chỉ migration Sprint 4 còn pending. Kiểm tra không có PENDING chồng lấn:

```sql
SELECT i.asset_id, count(*)
FROM public.asset_transaction_items i
JOIN public.asset_transactions t ON t.id = i.transaction_id
WHERE t.status = 'PENDING'
GROUP BY i.asset_id HAVING count(*) > 1;

-- Những dòng này cần rà soát trước vì metadata expected receiver chưa có ở baseline.
SELECT id, transaction_type, status
FROM public.asset_transactions
WHERE transaction_type IN ('TRANSFER', 'RECOVERY') AND status IN ('PENDING', 'COMPLETED');
```

Không tự động hủy/sửa/backfill các dòng tìm thấy. Nếu có drift, migration lỗi cũ, giao dịch thiếu metadata hoặc chưa đủ phê duyệt, dừng triển khai để giải quyết dữ liệu/target cụ thể. Sau khi preflight đạt:

```powershell
# URL được operator đưa vào biến process, không ghi credential vào repo/.env.
if ([string]::IsNullOrWhiteSpace($env:APPROVED_SPRINT4_DIRECT_URL)) { throw 'Missing approved direct URL' }
$env:DATABASE_URL = $env:APPROVED_SPRINT4_DIRECT_URL
$env:DIRECT_URL = $env:APPROVED_SPRINT4_DIRECT_URL
npx prisma migrate status --schema prisma/schema.prisma
```

Operator đọc kết quả status và chỉ tiếp tục khi đúng một migration Sprint 4 pending, không có failed/divergent history. `migrate status` có thể trả exit code 1 khi còn migration pending, nên không coi riêng exit code đó là lỗi migration hay tự động bỏ qua nó.

```powershell
npx prisma migrate deploy --schema prisma/schema.prisma
if ($LASTEXITCODE -ne 0) { throw 'Inspect migration history; do not reset or auto-resolve' }
npx prisma migrate status --schema prisma/schema.prisma
npx prisma generate
```

`migrate deploy` áp dụng mọi migration pending: operator phải xác nhận đúng một migration Sprint 4 trước lệnh deploy. `migrate status` không thay thế phê duyệt target hay kiểm tra checksum. Khi migration dừng do timeout/CHECK/overlap, không chạy reset/db push và không auto-resolve; rà soát nguyên nhân, history và trạng thái transaction trước khi thử lại.

## File của Pull Request

1. `prisma/schema.prisma` — cột, relations, index và ghi chú SQL-only.
2. `prisma/migrations/20261208000000_add_asset_movement_sprint4/migration.sql` — SQL đầy đủ.
3. `tests/movement/migration.test.mjs` — acceptance trên PostgreSQL độc lập.
4. `tests/allocation/postgres.test.mjs` — fixture Sprint 4 và kỳ vọng guard DELETE hiện hữu.
5. `tests/allocation/auth-rbac.test.mjs` — giữ kiểm thử baseline và xác nhận deploy wrapper cũ từ chối chuỗi mới.
6. `docs/reports/SPRINT-4-DATABASE-IMPLEMENTATION.md` — báo cáo, kết quả và lệnh bàn giao.

Những file untracked đã có trước phiên làm việc không thuộc thay đổi Sprint 4 này. Generated Prisma Client nằm trong `node_modules`, không đưa vào PR. Không sửa `.env`, package dependencies hay historical migrations.
