# Hướng dẫn triển khai mã QR tài sản — PA1

**Hiện tại:** Migration #9 và backfill 11 tài sản đã hoàn tất trên Supabase. Người dùng chạy dry-run → apply (`inserted=11`) → rerun (`inserted=0`), errors/missingAfter=0. Kiểm tra READ ONLY độc lập xác nhận 11/11 có QR, UUID/asset_id không trùng; metadata/PNG/SVG/resolve và hồ sơ tài sản 93 trả 200 qua HTTP local. [Kết quả xác minh](../reports/evidence/QR-BACKFILL-SCOPED-2026-12-18T17-04-16-693Z/post-apply-verification.json). Full runtime profile chưa triển khai; không chạy lại migration hoặc dùng schema-only để vượt gate backfill.

Người dùng cho phép commit/push lưu tiến độ và xử lý backfill sau. SEC-03, DEP-01, DB-03 vẫn BLOCKED; xem [readiness và quyết định cần duyệt](../reports/SPRINT-5-FINAL-READINESS-REVIEW.md), [evidence](../reports/evidence/README.md). Quyết định BA không tự là FE/deployment approval.

**Local HTTPS:** đã chọn `https://localhost:3000` chỉ cho máy hiện tại. Kiểm tra trước commit xác nhận HTTPS `/login` trả 200 với certificate development; trang FE `/qr/[token]` chưa triển khai nên link QR trả 404. Khi cần khởi động HTTPS dùng `npm run dev:https`; không tự cài CA hoặc phê duyệt certificate production. Domain production/tem 50 × 40 mm/camera/printer chưa được duyệt.

## 1. Điều kiện trước triển khai

- Chọn hình thức đóng gói đúng hệ điều hành/cấu hình đích; kiểm kê, quét và kiểm tra hoạt động trên đúng gói phát hành. Dependency HIGH trong công cụ dựng/migration cần quyết định riêng; không tự nâng Prisma major hoặc ép dependency major.
- Profile mục tiêu đã được người dùng duyệt: ứng dụng không sở hữu bảng, NOSUPERUSER/NOBYPASSRLS; tách migration, cấp quyền và bổ sung QR. Kết nối shared hiện vẫn sở hữu bảng/BYPASSRLS, chưa đạt cấu hình mục tiêu; chưa kích hoạt hoặc chuyển credentials.
- Đặc tả #8/#9 và SQL được sinh từ cùng profile: 17/18 bảng, 48/52 policies. Cần review ảnh hưởng trên môi trường đích trước khi áp dụng: shared hiện còn quyền của service_role trên bảng/sequence/hàm; SQL chuẩn bị không tự xóa các quyền managed-service chưa được review. Bộ kiểm tra từ chối principal ngoài đặc tả. SQL .local.sql cũ vẫn chỉ dành localhost.
- **CLI mặc định vẫn kiểm tra baseline gốc.** Chọn `ASSET_QR_SECURITY_PROFILE=ips-qr-runtime/1.0.0` để kiểm tra đúng profile đã được duyệt, gồm cấu trúc, RLS/owner, memberships, grants bảng/cột/sequence/hàm, policies và quyền schema/database/default ACL của identities. Shared đang bị chặn bởi `QR_SECURITY_PROFILE_DRIFT`; không tắt RLS, sửa checksum hoặc lấy catalog đang chạy làm chuẩn mới.
- Xác nhận bản sao lưu, đích khôi phục riêng, thời gian/mức mất dữ liệu chấp nhận được, vai trò và dữ liệu Auth. Khôi phục vật lý cục bộ không thay thế kiểm chứng Supabase/PITR. Khôi phục logic còn lệch CHECK/sequence ACL, chưa đạt.
- Chốt `ASSET_QR_BASE_URL` là gốc URL HTTPS ổn định và giao diện `/qr/{token}`. Xem/in cần `asset.read` và `asset.qr.read` với giao phạm vi; quét chỉ cần `asset.read`. Cấp quyền thực tế theo [hướng dẫn phân quyền](./ASSET-QR-API.md#phan-quyen), không tự cấp ALL.

## 2. Kiểm tra trước migration #9

### Trạng thái Supabase hiện tại: #9 đã hoàn tất

Kiểm tra lại chỉ đọc, không sửa .env:

```powershell
$env:ASSET_QR_SECURITY_PROFILE = ''
$env:ASSET_QR_MIGRATION_SCOPE = 'schema-only'
node --env-file=.env prisma/migrate-qr.mjs
```

Kết quả mong đợi: `QR migration already applied.` Chế độ schema-only kiểm tra toàn bộ cấu trúc/history/checksum và RLS 17/18 bảng, đồng thời đối chiếu dữ liệu/sequence/bảo mật cũ trước–sau khi apply. Nó không phải profile runtime/cờ bỏ kiểm tra và không áp dụng cho backfill. Lỗi baseline gốc khi chạy thiếu selector không có nghĩa migration chưa áp dụng. Tài sản 93 chưa có QR tại lần kiểm tra; người dùng đã cho phép backfill có điều kiện, nhưng profile gate chưa PASS.

### Quy trình cho đích còn ở baseline #8 / rollout profile đầy đủ

Xác nhận #1–#8 hoàn tất, checksum khớp, không có bản ghi lỗi/dở dang/hoàn tác. Dùng `DIRECT_URL` direct/session pooler và bộ `DB_MIGRATION_*` được duyệt, không transaction pooler 6543. Không giả đích production thành development để vượt điều kiện chặn.

```text
node prisma/migrate-qr.mjs
```

Lệnh trên kiểm tra baseline gốc. Mặc định chỉ đọc trong READ ONLY, REPEATABLE READ; kiểm tra lịch sử/checksum và dấu vân tay catalog #8/#9 gồm bảng, cột, ràng buộc, chỉ mục, trigger, hàm. Có khác biệt phải dừng; không reset, resolve hoặc sửa lịch sử.

Để kiểm tra profile mục tiêu đã được duyệt, chạy PowerShell, không sửa .env:

```powershell
Remove-Item Env:ASSET_QR_MIGRATION_SCOPE -ErrorAction SilentlyContinue
$env:ASSET_QR_SECURITY_PROFILE = 'ips-qr-runtime/1.0.0'
node --env-file=.env prisma/migrate-qr.mjs
```

Biến này chọn đặc tả runtime đầy đủ, không áp dụng SQL hoặc bỏ qua bảo mật. Shared hiện phải dừng vì chưa cutover profile, dù schema #9 đã tồn tại. Không tự đổi DIRECT_URL về role khác khi tuple được duyệt còn trỏ admin; migration identity cần endpoint/credentials và tuple tương ứng được chuẩn bị tường minh. Không chạy maintenance-8.sql trên shared đã ở #9; profile cutover tiếp theo dùng quy trình post-#9.

Sinh SQL để review cho đích được cấu hình, không kết nối database:

```powershell
node --env-file=.env scripts/prepare-qr-runtime-profile.mjs --out archive/qr-profile-sql-review --admin-role postgres
```

Thay `postgres` bằng session role thực tế đã được đối chiếu nếu đích khác. Công cụ không ghi đè file cũ. Output gồm maintenance-8.sql, post-migration-9.sql và expectations tương ứng; SQL kiểm tra stage/history/checksum, session role/database và binding. File review không tự chạy; guard yêu cầu kết nối ngoài được xác minh và session setting tương ứng. Không dán SQL vào kết nối khác chỉ vì database cùng tên postgres. Chưa có script tự áp dụng security profile lên shared. Các file không chứa mật khẩu, không kích hoạt LOGIN, không backfill hoặc cấp asset.qr.read.

Người dùng đã yêu cầu áp dụng migration #9; không cần xin lại quyền cho cùng thao tác đó. Tuy nhiên chỉ chạy sau khi profile/backup/recovery/tooling risk/maintenance window trên đích đã đạt và preflight PASS. Đặt `ASSET_QR_MIGRATION_APPROVAL=approved-migration-9` cho tiến trình rồi mới chạy:

```text
node prisma/migrate-qr.mjs --apply
```

Migration #9 không tự bổ sung QR cho dữ liệu cũ, không cấp quyền ứng dụng hoặc sửa lịch sử #1–#8. Trước cutover phải dừng nguồn ghi cũ và chờ giao dịch kết thúc theo thứ tự trong báo cáo cuối. Vai trò NOLOGIN/chuyển chủ sở hữu có thể chuẩn bị theo kế hoạch được duyệt; quyền bảng/sequence/helper QR chỉ cấp sau khi #9 tồn tại.

## 3. Vai trò ứng dụng và cấp quyền

Tái sử dụng [đặc tả v1 đã được chọn](../security/qr-runtime-profile-v1.json) cùng [bản ghi phê duyệt](../security/qr-runtime-profile-v1.approval.json), không tự thiết kế/cấp quyền khác. Cần SELECT/INSERT QR, quyền sequence và EXECUTE helper chính xác theo manifest, cùng policies chỉ dành vai trò máy chủ. Không cấp PUBLIC/anon/authenticated, QR UPDATE/DELETE, ownership hoặc BYPASSRLS cho runtime. Chính sách kích hoạt LOGIN/credentials và quyền managed-service trên đích vẫn cần được review; phê duyệt mục tiêu không chứng minh cutover đã sẵn sàng.

### Xác minh backup cho rollout đầy đủ

Mở đúng dự án Supabase → **Database → Backups**, ghi lại loại backup, mốc thời gian có thể khôi phục và trạng thái thành công. Nếu có PITR, ghi khoảng thời gian khôi phục thực tế. Chỉ quan sát, không chọn Restore trên dự án đang chạy. Cần kế hoạch và kiểm chứng khôi phục sang đích riêng, bao gồm schema/dữ liệu/ACL/UUID/Auth và thông tin đăng nhập roles riêng; chốt RTO/RPO, người thực hiện và maintenance window.

Theo [tài liệu backup chính thức của Supabase](https://supabase.com/docs/guides/platform/backups), daily backups không lưu mật khẩu custom roles và cần đặt lại sau restore; dữ liệu file Storage không nằm trong database backup. Không suy ra gói dịch vụ hoặc tình trạng backup chỉ từ quyền PostgreSQL. Backup/recovery chưa được kiểm chứng; người dùng đã miễn yêu cầu backup cho riêng migration #9 chỉ schema, đã áp dụng thành công. Phần này còn là việc riêng của full rollout, không yêu cầu người dùng cung cấp backup để hoàn tất lại DDL đã chạy.

Helper SECURITY INVOKER cần quyền INSERT bảng bên dưới; thông tin đăng nhập SQL ứng dụng là ranh giới tin cậy của máy chủ. INSERT guard khóa tài sản/chặn xóa mềm; FK/UUID/unique/immutable trigger giữ toàn vẹn. Phạm vi theo người dùng vẫn do Backend kiểm tra; không cung cấp credentials hoặc policies máy chủ cho client.

Kiểm kê quyền trước/sau; cấp `asset.qr.read` theo từng tài khoản NVQLTS, phạm vi và thời hạn được duyệt. `asset.read` độc lập; khai báo hợp đồng/trần vai trò không tự tạo quyền thực tế.

## 4. Chuyển phiên bản và ngăn nguồn ghi cũ

1. Tạm ngừng Backend/worker/import/job cũ, chờ yêu cầu và giao dịch kết thúc trước thay danh tính bảo mật/hợp đồng truy cập. Không vận hành đồng thời bản cũ chỉ kiểm tra asset.read với bản mới kiểm tra quyền tem.
2. Kiểm tra migration, chủ sở hữu và cấu hình bảo mật đã duyệt; chỉ triển khai gói Backend/cấu hình HTTPS/quyền đã kiểm chứng. Giữ chặn lưu lượng ghi cho tới khi các bước kiểm tra đạt.
3. Kiểm tra tạo hồ sơ được cấp QR nguyên tử; người chỉ có quyền tạo không nhận thông tin QR trái quyền. Kiểm tra GET thông tin/PNG/SVG/tra cứu, mã lỗi và phạm vi trước mở lưu lượng.
4. Bổ sung QR cho dữ liệu cũ, kiểm tra đủ và chạy lại không tạo thêm. Chỉ bật lại worker/import đã tích hợp tự động tạo QR. Tài sản tạo sau mốc ID đầu lượt có thể làm `missingAfter>0`; phải loại nguồn gây thiếu rồi chạy lại, không lặp vô hạn để che lỗi triển khai.

## 5. Bổ sung mã QR có kiểm soát

<a id="profile-backfill-rieng"></a>

### Profile riêng cho tác vụ backfill — đã hoàn tất 11 tài sản

Đã hiện thực `ips-qr-backfill/1.0.0` cho riêng script backfill, không thay profile runtime. Người dùng đã duyệt SQL và ngoại lệ cho đúng 11 tài sản; [quyết định đã duyệt](../security/qr-backfill-profile-v1-review/approval.json) ghim hash [đặc tả](../security/qr-backfill-profile-v1.json), [SQL](../security/qr-backfill-profile-v1-review/backfill-role.sql) và đích. SQL quyền/RLS áp dụng/kiểm chứng lúc 17:13 UTC 18/12 (00:13 ngày 19/12 địa phương), giữ dữ liệu/sequence/quyền khác của 17 bảng cũ; [kết quả trước backfill](../reports/evidence/QR-BACKFILL-SCOPED-2026-12-18T17-04-16-693Z/role-apply.json) khi đó QR còn 0 dòng. Sau đó người dùng tự chạy và cung cấp [kết quả 11 inserts, rerun 0 inserts](../reports/evidence/QR-BACKFILL-SCOPED-2026-12-18T17-04-16-693Z/user-execution.json); agent chỉ xác minh dữ liệu/API, không chạy backfill thay người dùng.

Mẫu [approval.pending.json](../security/qr-backfill-profile-v1-review/approval.pending.json), status PENDING trong đặc tả gốc và header SQL review giữ nguyên để đối chiếu; không dùng chúng làm phê duyệt thực thi. File quyết định riêng ở trên mới ghi nhận phê duyệt thực tế, không phải deployment approval.

SQL chỉ cấp quyền cho `ips_qr_backfill_v1`: CONNECT/USAGE, SELECT tài sản/QR/lịch sử migration, UPDATE(id) để khóa tài sản, INSERT QR, USAGE sequence và EXECUTE helper INVOKER; thêm/kiểm tra 5 policies của role (policy đọc lịch sử đã có sẽ được giữ nguyên nếu khớp). Không đổi owner, schema/migrations, quyền các role khác hoặc dữ liệu nghiệp vụ; policy có sẵn khác nghĩa thì dừng, không ghi đè.

Các ngoại lệ **đã được người dùng duyệt riêng cho tác vụ này**: giữ TEMPORARY thừa hưởng PUBLIC; SELECT sẵn có trên hai view của extension pg_stat_statements; PUBLIC EXECUTE trên trigger/event_trigger functions; membership một chiều cho administrator đã nêu tên. Không cấp mới các quyền PUBLIC này, không thu hồi PUBLIC/global ACL để làm xanh. Profile kiểm tra extension membership của view và chặn các grant khác; đây không phải chứng nhận SQL sandbox. [PostgreSQL mô tả PUBLIC và TEMPORARY](https://www.postgresql.org/docs/17/ddl-priv.html).

Quyết định ghi nhận chấp nhận trạng thái runtime/tooling hiện hữu **chỉ cho backfill**, không đóng SEC-03/DEP-01/DB-03 hoặc cho phép release. Thiếu quyết định hợp lệ thì CLI trả `BACKFILL_PROFILE_NOT_APPROVED`, kể cả có approval apply cũ. Không tự đổi status/các cờ trong mẫu thành đã duyệt.

Không cần áp dụng lại SQL hoặc backfill. Các lệnh dưới giữ để đối chiếu/chạy thử trong terminal có `ASSET_QR_BACKFILL_DATABASE_URL` của role chuyên dụng; trạng thái hiện tại mong đợi `alreadyHasQr=11`, `missing=0`. Scope chỉ 11 IDs đã duyệt, không tự mở rộng cho tài sản thiếu QR mới ngoài danh sách.

```powershell
$env:DB_MIGRATION_ALLOWED_DB_USER = 'ips_qr_backfill_v1.xabzqahpuaocmeudmegw'
$env:ASSET_QR_SECURITY_PROFILE = 'ips-qr-backfill/1.0.0'
$env:ASSET_QR_BACKFILL_PROFILE_APPROVAL = 'docs/security/qr-backfill-profile-v1-review/approval.json'
$env:ASSET_QR_BASE_URL = 'https://localhost:3000'
Remove-Item Env:ASSET_QR_MIGRATION_SCOPE -ErrorAction SilentlyContinue
node --env-file=.env scripts/backfill-asset-qr.mjs --dry-run
```

Vẫn cần URL/tuple riêng bên dưới. Approval ghim profile hash, endpoint/user, origin HTTPS và đúng 11 IDs `64–69, 90–94`. CLI kiểm tra canonical catalog/history #9 và capability/RLS của role thật, chặn tài sản thiếu QR ngoài danh sách; apply chỉ truy vấn các ID được duyệt. Tài sản mới được tạo QR qua POST hiện hữu; không thêm cron/startup/GET tự backfill.

[24 tests profile mới](../reports/evidence/QR-BACKFILL-SCOPED-2026-12-18T17-04-16-693Z/summary.json), 94 QR tests, 22 runtime-profile và 10 hồi quy đều PASS/0 FAIL/0 SKIP trên PostgreSQL cô lập; lint thay đổi 0 errors/warnings. Dry-run/apply/rerun shared được ghi nhận từ output người dùng; kiểm tra READ ONLY/API độc lập xác nhận đủ QR, không trùng, PNG 512 × 512, SVG hợp lệ, resolve minimal đúng assetId 93 và GET không đổi UUID/dữ liệu. Tại lần xác minh API, server còn HTTP (HTTPS EPROTO); trước commit, HTTPS `/login` đã trả 200 nhưng thiếu trang FE `/qr/[token]` nên link QR còn 404. Cần trang xử lý đăng nhập/quay lại → resolve bằng asset.read → hồ sơ assetId → màn hình 05.4 → Xem chi tiết. Không biến Backend PASS thành FE/máy in hoặc deployment readiness.

Dùng URL riêng `ASSET_QR_BACKFILL_DATABASE_URL` và bộ đích được duyệt; không tự dùng `DATABASE_URL` hoặc nạp `.env`.

```text
node scripts/backfill-asset-qr.mjs --dry-run
```

Rà `total` (tài sản chưa xóa mềm), `alreadyHasQr`, `missing`, thời gian dự kiến và giới hạn chờ khóa/giao dịch. Chạy thử chỉ SELECT trong READ ONLY, không cấp UUID/sequence hoặc sửa dữ liệu nghiệp vụ.

Người dùng đã cho phép backfill 11 tài sản khi mọi gate PASS; không cần xin lại cùng quyền này. Chỉ sau dry-run PASS, đặt `ASSET_QR_BACKFILL_APPROVAL=approved-backfill` và `ASSET_QR_BACKFILL_CONFIRM_DB` khớp tên database:

```text
node scripts/backfill-asset-qr.mjs --apply
```

Yêu cầu `errors=0`, `missingAfter=0`, chạy lại `inserted=0`. ON CONFLICT(asset_id) DO NOTHING giữ UUID cũ; chỉ thử lại tối đa 3 lần khi trùng token, lỗi khác phải báo. Khóa dòng tài sản phối hợp xóa mềm. Cấu hình RLS chưa được duyệt vẫn phải bị CLI chặn, không gọi helper trực tiếp để né kiểm tra.

## 6. Kiểm tra hoạt động và khôi phục

- Kiểm tra POST/thông tin mã QR/PNG/SVG/tra cứu, header và lỗi 400/401/403/404; thiếu quyền, ADMIN thuần túy và ngoài phạm vi bằng dữ liệu được duyệt. Không ghi log Bearer token.
- Xác minh UUID không đổi sau in lại, phân bổ, bàn giao, điều chuyển, thu hồi, đổi vị trí hoặc RETIRED; quyền/phạm vi vẫn đánh giá lại, xóa mềm trả 404.
- Lỗi migration hoặc dấu vân tay không khớp: giữ chặn lưu lượng, giữ log đã che bí mật, DBA kiểm tra giao dịch/lịch sử theo kế hoạch khôi phục; không tự sửa checksum/history.
- Thu hồi truy cập theo SQL được duyệt gồm NOLOGIN/phiên kết nối, quyền bảng **và cột**, sequence/helper/policies; giữ RLS, dữ liệu và UUID. Không khôi phục quyền owner/BYPASS cũ để chạy tạm.
- Chỉ quay về phiên bản Backend vẫn hỗ trợ `asset.qr.read` và tự cấp QR; không dùng phiên bản cũ làm mất kiểm tra quyền tem/tạo tài sản thiếu QR. Bổ sung QR dở dang giữ token đã cấp, sửa nguyên nhân rồi chạy lại được duyệt.
- Khôi phục vào instance riêng, đối chiếu catalog, ACL, dữ liệu, UUID và Auth trước chuyển lưu lượng. Không xóa/đổi UUID hoặc bỏ guard để làm kết quả kiểm tra đạt.

## 7. Bàn giao giao diện

Giữ luồng tra cứu → `GET /api/assets/{assetId}` → 05.4 → **Xem chi tiết**. Tem gồm hình QR, mã và tên; **50 × 40 mm còn chờ đánh giá giao diện**. Tên miền thật, đăng nhập/quay lại, camera và máy in cần kiểm chứng riêng. Thông báo phân bổ thuộc tác vụ riêng; không thêm module thông báo hoặc sửa luồng trạng thái trong QR. Phê duyệt BA không đóng các blocker bảo mật/triển khai.
