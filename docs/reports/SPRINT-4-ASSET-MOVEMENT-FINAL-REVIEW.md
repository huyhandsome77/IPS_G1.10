# Sprint 4 — Final Code Review, Regression & Delivery

Ngày review: **12/12/2026 (Asia/Bangkok)**. Branch: `feat/asset-movement-api`. Baseline sau `git fetch --prune origin`: `origin/main` = `139dbc15722e322ee1a27acccb84554425c7cb41` (đã chứa PR #13 Migration #7 và PR #14 Backend Authorization). Thiết kế đối chiếu: `Thiet_ke_API_Quan_ly_bien_dong_thiet_bi_Sprint4_v1.1.docx`.

Trạng thái database dùng chung và hướng dẫn migration mới nhất: [Supabase Deployment Readiness](SPRINT-4-SUPABASE-DEPLOYMENT-READINESS.md). Tài liệu tích hợp: [Frontend Handover](../api/SPRINT-4-FRONTEND-HANDOVER.md). Báo cáo code review này ghi kết quả kiểm thử cô lập của đợt giao mã nguồn `adf167d`, không phải xác nhận database chung đã ở Migration #8.

## 1. Kết luận review

Review trực tiếp diff và source của migration, schema, authorization, module movement, FR-02 compatibility, route handlers, test runners, OpenAPI và Postman. Đã đọc hướng dẫn Route Handlers của Next.js 16.4.6 cài trong `node_modules/next/dist/docs/` trước khi sửa code. Không đưa implementation Authentication chưa merge vào nhánh này.

Không phát hiện CRITICAL/HIGH còn tồn tại trong phạm vi source đã review. Các lỗi kỹ thuật bên dưới đã được sửa theo contract v1.1; không đổi State Machine, vai trò nghiệp vụ hay yêu cầu xác nhận tiếp nhận. Không có blocker kỹ thuật còn mở sau final regression. Điều kiện merge/bàn giao vẫn gồm BA/FE sign-off và phê duyệt triển khai DB riêng; USER_APPROVED không được đổi thành BA_APPROVED/FE_APPROVED.

| ID | Severity | Finding trước sửa | Sửa và bằng chứng |
| --- | --- | --- | --- |
| FR-01 | MEDIUM | API-22 trả thêm `departmentId` của location và `parentId` ngoài phạm vi; kho trả trường vượt DTO tối giản v1.1 | Giảm projection, che parent ngoài scope; truy vấn parent theo batch, không N+1. MOV-PG-07 kiểm tra chính xác danh sách trường và parent ẩn. |
| FR-02 | MEDIUM | Options người giao so sánh root ID thay cho cây quyền, bỏ sót manager hợp lệ và không theo reparenting của descendant | Batch recursive query cho từng hierarchy, bỏ cây inactive/cycle/quá 10.000 node. Với asset nguồn đã được authorize, kiểm tra scope người giao trên chính nguồn đó. MOV-PG-13 chứng minh include, 404 cho nguồn ngoài scope và loại manager sau reparenting. |
| FR-03 | MEDIUM | Điều kiện receiver locked/ineligible đọc không khóa dòng receiver, có thể đổi account/department trong transaction hủy | `FOR SHARE` trên receiver trước xác minh DB. MOV-PG-12 chứng minh concurrent reactivation bị chặn bằng lock timeout thật. |
| FR-04 | LOW | Service cancel/reconcile dựa vào việc controller đã parse, direct service caller có thể truyền xác minh vật lý sai | Parse lại schema tại service boundary. MOV-PG-02/03 xác minh `verifiedAtSource:false` bị từ chối và phiếu vẫn PENDING. HTTP contract giữ nguyên. |
| FR-05 | LOW | `P2002 target:null` có model movement bị hiểu là pending ngay cả khi message nêu rõ unique constraint khác | Ưu tiên bằng chứng constraint cụ thể. MOV-UNIT-04 bổ sung trường hợp null/array/named target; MOV-PG-11 tạo lỗi DB thật trên header, code và item. |
| FR-06 | LOW | Negative HTTP chỉ gọi một số route đại diện; schema options trong OpenAPI chỉ là object không mô tả trường | MOV-HTTP-01 gọi đủ 22 operations với 401/403 và security headers. Runner xác nhận đủ 22 positive + negative thật. Thêm 4 schema options strict trong OpenAPI. |
| FR-07 | LOW | Báo cáo giai đoạn trước có branch, số test và nhận định schema drift đã cũ | Đánh dấu là bằng chứng lịch sử, liên kết báo cáo này và coverage matrix; không tái sử dụng kết quả cũ làm final regression. |

### Kết quả các hạng mục trọng yếu

- **Authorization:** 15 FR-03 permission có implementation/guard tương ứng; quản lý ghi yêu cầu FULL source và destination theo đúng permission. Không ADMIN bypass, không auto-grant. `asset.retirement.create` vẫn RESERVED_NOT_ENABLED; 5 quyền BLOCKED giữ nguyên. `/api/allocations/options` vẫn 403 fail-closed. `expectedReceiverId` chỉ thêm quan hệ PERSONAL của phiếu, không cấp `asset.read`; nested asset được batch-check riêng.
- **Visibility/anti-inference:** bộ lọc và scope nằm trong WHERE trước pagination/count. PERSONAL che department, reason, inspection, cancellation/reconciliation, item note và events theo bảng v1.1. Kiểm tra riêng quyền allocation history; không dùng movement history để cấp quyền ALLOCATION.
- **Transaction/concurrency:** READ COMMITTED, maxWait 15s/timeout 60s. Header rồi asset trên workflow phiếu; asset trước trên create/location-change. Re-read authorization và source sau khóa; overlap trigger bảo vệ PENDING trên tất cả loại giao dịch; receipt race/deliver race và rollback đã chạy trên PostgreSQL thật. Lock/serialization conflict trả 409, không lộ SQL/credentials.
- **Exceptional cancellation:** server xác minh receiver locked, permission revoked hoặc ineligible trong DB. Không tin exceptionCategory do client gửi. PENDING+NOT_RECEIVED bắt buộc reconcile. Xác minh vật lý tại nguồn được schema yêu cầu, kiểm tra source snapshot dưới khóa và ghi audit cùng transaction trước khi mở khóa.
- **Reconciliation:** chỉ PENDING+NOT_RECEIVED; source snapshot phải khớp và phải xác nhận tại nguồn. Đóng CANCELLED, giữ nguyên receipt/responded metadata, ghi reconciled_* và RECONCILED. Không thay assets hoặc tạo thay đổi trách nhiệm giả; không reopen phiếu, không xác nhận thay.
- **Location scope:** LOCATION/LOCATION_TREE độc lập theo permission; inactive root bị chặn, inactive subtree không được mở rộng, cycle fail-closed, reparenting hiệu lực request kế tiếp. Location-only không tự suy ra department; kho không department cần location scope hoặc grant ALL được cấp rõ ràng. Không dùng NULL/ALL làm fallback.
- **Assignment history:** batch snapshot ALLOCATION/TRANSFER hiệu lực; LOCATION_CHANGE không reset thời gian trách nhiệm. MOV-PG-05/09 kiểm tra nhiều relocation/transfer liên tiếp, recovery, re-allocation và vị trí trùng lịch sử cũ. RECOVERY trả timestamp null khi không còn custodian.
- **Input/security headers:** strict Zod, bounded JSON 32 KiB, ID bigint an toàn, duplicate query bị chặn, actor từ Bearer, SQL tham số hóa. Response không trả exception text. no-store/Pragma/Vary và WWW-Authenticate được assert trên HTTP thực tế.
- **Query performance:** page limit <=100, options <=50; batch asset.read, assignment history và history events. Options tree giải theo batch (tối đa hai query hierarchy), không query từng user/item. User options vẫn deduplicate/filter candidate grants trong bộ nhớ trước phân trang; chưa có benchmark tải lớn, không tuyên bố SLA.

### Prisma error mapping đã kiểm chứng

P2002 trên movement model với target null/undefined là dạng trigger đã quan sát; named pending constraint cũng được nhận diện. Unique transaction_code, transaction_id+asset_id, ID và unique ngoài movement trả TRANSACTION_CONFLICT. Message chỉ rõ unique khác không bị biến thành pending conflict.

Với P2010 SQLSTATE 23505: chỉ map ASSET_PENDING_TRANSACTION khi còn constraint/message xác định pending trigger. PostgreSQL/Prisma 6.19.3 thực tế có thể trả chỉ `{code:'23505', message:'Unique constraint failed: '}` cho executeRaw. Không đủ thông tin phân biệt thì trả TRANSACTION_CONFLICT; không suy đoán mọi 23505 là pending. Production movement writes dùng Prisma model APIs và kiểm tra pending sau asset lock; raw writes chỉ dùng trong regression.

## 2. Final regression trên source sau sửa lỗi

Môi trường cô lập: PostgreSQL **17.6** Windows x64, Node **22.23.4**, Prisma **6.19.3**, Next.js **16.4.6**. PostgreSQL bind loopback riêng; auth/JWKS HTTP stub chạy local. Không kết nối hoặc ghi Supabase dùng chung. Role non-owner là NOSUPERUSER/NOINHERIT/NOBYPASSRLS; DB owner phục vụ setup/migration riêng.

| Lệnh / script body tương ứng | PASS | FAIL | SKIP |
| --- | ---: | ---: | ---: |
| prisma validate | exit 0 | 0 | 0 |
| prisma generate | exit 0 | 0 | 0 |
| typecheck | exit 0 | 0 | 0 |
| lint | 0 errors / 0 warnings | 0 | 0 |
| build | production build thành công | 0 | 0 |
| test:offline | 369 | 0 | 44 |
| test:postgres | 29 | 0 | 1 |
| test:movement:migration | 18 | 0 | 0 |
| test:movement | 20 | 0 | 0 |
| test:movement:http | 6 suites, 22/22 operations | 0 | 0 |
| test:movement:nonowner | 7 suites, 22/22 operations | 0 | 0 |
| test:authorization | 39 | 0 | 0 |
| test:authorization:http | 26 | 0 | 0 |
| test:authorization:nonowner | 27 | 0 | 0 |

Không cộng các test chạy lặp thành số test độc lập. Kết quả giai đoạn đầu không thay cho các lượt cuối trên source đã sửa. Log thô và helper tạm giữ tại thư mục ignored `archive/sprint4-final/`, không đưa credentials/log môi trường vào PR.

**44 offline SKIP:** 2 auth-rbac-postgres + 9 backend-authorization-postgres + 5 location-scope-postgres + 28 allocation-postgres. Trong 28 ca allocation có 27 ca cần DB và một placeholder đã tồn tại trên main: `PostgreSQL concurrency: CANCEL vs RECEIVED`. Như vậy là **43 ca DB cố ý tắt ở offline + 1 placeholder FR-02**. Tất cả 43 ca DB đã chạy khi bật suite PostgreSQL/authorization. Placeholder FR-02 vẫn SKIP vì `asset.allocation.cancel` còn BLOCKED, khác với cancel TRANSFER/RECOVERY đã enable. Không chuyển assertion lỗi thành SKIP; final run không có cancelled/todo hay SKIP ngoài chủ đích này. Postman được validate cấu trúc/script; HTTP runner thực thi API, không tuyên bố đã chạy Newman.

## 3. Độ phủ 22 API

Xem [ma trận chi tiết](../api/SPRINT-4-TEST-COVERAGE.md): từng method/path, Route Handler, Zod schema, controller/service, guard, response OpenAPI, Postman và suite HTTP positive. MOV-HTTP-01 assert negative 401 và ADMIN 403 cho **từng operation**. Cuối runner assert đã thực sự gọi đủ 22 operations thành công và có cả hai negative; cùng kiểm tra ở non-owner.

## 4. Database verification và checksum

18 test migration PASS gồm fresh 8 migrations, upgrade 6→8/7→8, idempotent deploy lần hai, dữ liệu lịch sử giữ nguyên, không backfill audit giả, CHECK/FK/index, NULLS NOT DISTINCT, RLS, non-owner privileges và overlap contention thật. So sánh **catalog fresh với upgraded** trong `migration-extension.test.mjs` bao gồm table/RLS flags, column type/default/nullability, constraint definition/validation (kể cả FK `auth.users`), indexes, trigger definitions/enabled state và function definitions. Runtime policies/ACL được provision riêng và assert riêng bằng non-owner tests; không đánh đồng với schema do migrations tạo. Không dùng migrate status làm bằng chứng duy nhất cho schema drift. Kết luận này chỉ áp dụng database cô lập đã kiểm thử, không tuyên bố trạng thái schema Supabase.

SHA-256 byte-for-byte của 7 historical migrations khớp `git show origin/main:<path>`:

| Migration | SHA-256 |
| --- | --- |
| 20261119050000_init_assets | a8efefde5c3d8679c45cbd8994a9f4a077b8da40f1b9555572107b00a31b339e |
| 20261119060000_add_asset_profile_fr01 | cd820dacfac0cb988969a45655e8c55473a9419c43ab17ab4519602571d4624c |
| 20261120000000_refine_asset_profile_constraints | 064402ab11997cc8d406a7117bfd86b6deb9d50848176276c5f28f6921641dae |
| 20261120010000_link_users_supabase_auth | 4e84001852c915b1b33238945fa6670ef23a3a889245945787ece26e785dae63 |
| 20261202000000_add_asset_allocation_handover | 9656863363559cda4955d76fa25ff470d79c33851d3482cafebbf9833d73dbed |
| 20261204000000_add_rbac | 9c0053e39d88645fa6adcd99e2a7824aceaf2f23aaa19987d4e063ee647f94c4 |
| 20261208000000_add_asset_movement_sprint4 | 32bb73e2e7782b2ced61a75cccb5c33bccafb5740f6ce31c7c181bb008c539e5 |

## 5. Git, commit và Pull Request

Một branch và một PR. Không merge main, không reset hard hoặc force push. Baseline không có MERGE_HEAD; không có commit auth-account-management trong dải mới; không sửa Frontend, `.env` hay 7 migration lịch sử. Diff formatting và kiểm tra secret được thực hiện trước commit. Chỉ stage danh sách file đã review; không dùng `git add .`.

Các nhóm permission activation, authorization và workflow được gộp cùng implementation backend để không tạo commit trung gian bật quyền khi chưa có route/service tương ứng. Tổ chức cuối:

| Commit | Message | Phạm vi |
| --- | --- | --- |
| `1decc8d` | feat(db): extend asset movement audit and location scopes | 5 file database/migration verification |
| `b4fc8e5` | feat(api): implement asset movement workflows and scoped authorization | 48 file backend/security/tests |
| `adf167d` | docs(api): document sprint 4 asset movement APIs | 13 file tài liệu/API contract của đợt giao mã nguồn ban đầu |

Đợt giao mã nguồn tại `adf167d`: **66 file, 14.121 insertions, 821 deletions** so với baseline origin/main nêu trên: 53 file implementation/database/test và 13 file docs/Postman (gồm 1 DOCX v1.1). Các cập nhật readiness/handover và dọn tài liệu sau đó là commit tài liệu riêng, không làm thay đổi kết quả kiểm thử source của đợt này.

Remote branch: `origin/feat/asset-movement-api` ([GitHub branch](https://github.com/huyhandsome77/IPS_G1.10/tree/feat/asset-movement-api)). Lệnh push được phê duyệt: `git push -u origin feat/asset-movement-api`; không force push.

Các DOCX v0.2, v0.3, v1.0 và 6 review trung gian chưa tracked đã chuyển khỏi `docs/` sang `archive/sprint4-docs-history/` local ignored, giữ nguyên SHA-256; không đưa vào PR. Không xóa tài liệu đã có trên main. Giữ v1.1, hai implementation reports, database schema/ERD, location scope, OpenAPI/API guide, Postman và coverage matrix.

PR title: `feat(api): implement asset movement management`; base `main`; compare `feat/asset-movement-api`. Nội dung và trạng thái PR được duy trì tại [Draft PR #15](https://github.com/huyhandsome77/IPS_G1.10/pull/15); bản Markdown PR description trùng lặp đã được bỏ khỏi docs, bản sao giữ trong archive local. Trạng thái yêu cầu: **Draft / DO NOT MERGE trước sign-off**.

## 6. Hướng dẫn triển khai Migration #8

1. Chỉ triển khai trên target đã được phê duyệt riêng; công việc này chưa migrate Supabase dùng chung. Backup và kiểm tra khả năng phục hồi, PostgreSQL >=15 (đã kiểm thử 17.6), Prisma CLI/client 6.19.3, đủ 7 migration baseline và checksum khớp. Role migration cần quyền ALTER các bảng bị thay đổi và quyền lịch sử migrations; runtime phải non-owner, không có quyền sửa RBAC.
2. Dùng `resolveDeploymentTarget`, `loadSprint4MigrationPlan`, `readOnlySprint4ExtensionPreflight` trong `prisma/deployment-safety.mjs` với metadata target được duyệt; dừng nếu preflight không trả đúng một migration #8 pending. Kiểm tra `location_type` chỉ NULL/WAREHOUSE/ROOM/AREA, không self-parent/cycle và dữ liệu lịch sử hợp lệ. Không tự chuyển đổi/xóa dữ liệu xung đột.
3. Chạy `assertSprint4PlanUnchanged(plan)` ngay trước deploy. Chạy Prisma `migrate deploy --schema prisma/schema.prisma` với cả `DATABASE_URL` và `DIRECT_URL` trỏ **cùng target đã qua preflight**. Không dùng `npm run db:migrate` như runner Sprint 4: runner đó còn cố ý fail-closed cho chain cũ. Migration #8 là transactional, lock_timeout 10s/statement_timeout 60s; failed migration cần review, không resolve applied giả.
4. Đối chiếu `_prisma_migrations` đủ 8 checksum/finished_at, kiểm tra catalog SQL-only constraints/indexes/triggers/FK auth.users và RLS/non-owner privileges. Chạy deploy lại phải no-op. Chạy smoke workflows với role được cấp rõ permission/scope; không tự cấp ALL. Sau đó generate client/build backend và mới cho phép FE dùng endpoints.
5. DDL additive không tạo grant hay backfill quan hệ địa điểm/đơn vị. Cấu hình `locations.department_id`, loại vị trí và grant LOCATION/LOCATION_TREE phải được quản trị phê duyệt. Migration không tự động làm dữ liệu kho công khai.

## 7. Điều kiện bàn giao Frontend và giới hạn

- BA xác nhận độc lập DEC-BA-01..08; FE xác nhận DEC-FE-01..05, DTO/redaction, bigint string, assetCode trong dynamic `[id]`, lỗi 409/422 và State Machine 5 trạng thái. Hiện chỉ USER_APPROVED theo đầu vào, chưa BA_APPROVED/FE_APPROVED.
- FE chỉ dùng operation options với token/grant đúng quyền; không xem parentId null là root công khai, không dựa vào field departmentId đã bị loại khỏi location DTO. Không gọi allocations/options cũ như danh bạ mở.
- `verifiedAtSource:true` là xác nhận thực tế của người quản lý có quyền theo contract v1.1, được audit với actor/time/note; hệ thống không có cảm biến hoặc nguồn DB độc lập chứng minh hiện diện vật lý. Người vận hành chỉ xác nhận sau khi tài sản đã được tiếp nhận lại tại nguồn; không dùng thao tác này để giải phóng tài sản còn ngoài nơi quản lý.
- Không tự merge PR, không migrate môi trường chung; cần sign-off và phê duyệt deployment riêng trước merge/deploy. Chưa có benchmark tải lớn hoặc chứng nhận bảo mật ngoài phạm vi test đã mô tả.
