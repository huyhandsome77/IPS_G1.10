# FR-06 Maintenance — STEP 01: Baseline & Technical Review

Ngày review: **22/12/2026**, múi giờ nghiệp vụ UTC+7. Phạm vi: Backend kế hoạch, revision, kỳ hạn và scheduler sinh việc định kỳ; **chỉ phân tích, không triển khai**.

**MAINTENANCE_STEP_01_BLOCKED_REVIEW_REQUIRED**

Bốn tài liệu FR-06 đã được người dùng bổ sung và đọc đầy đủ trong bước này; blocker thiếu bốn tài liệu ban đầu đã được gỡ. Thiết kế nền phù hợp kiến trúc Backend, nhưng chưa thể chuyển sang triển khai: cần chốt mở rộng Permission Contract, định danh kỳ sau đổi lịch, xử lý kỳ đã hủy do pause khi resume sớm, phạm vi database foundation và baseline branch. Các mục này được liệt kê cụ thể tại mục 13. Không có schema/migration/ACL/RLS/source/Frontend được sửa hoặc ghi Supabase.

Quy ước: **CONFIRMED** = đã đối chiếu source, dữ liệu catalog hoặc tài liệu chỉ định; không tự đồng nghĩa BA/phê duyệt triển khai. **PROPOSED** = phương án cần review. **NEED_CLARIFICATION** = thiếu quy tắc quyết định. **BLOCKED** = chưa đủ điều kiện triển khai phần liên quan. **OUT_OF_SCOPE** = giữ ranh giới task, không triển khai trong kế hoạch/chu kỳ.

## 1. Git baseline

| Kiểm tra | Kết quả | Phân loại |
| --- | --- | --- |
| Git root | `C:/Users/ADMIN/OneDrive - ut.edu.vn/Backup/Desktop/IPS_G1.10` | CONFIRMED |
| Branch / HEAD | `feat/notification-module` / `14a19a7c0d37e9a96c02bb914652e9c9695860b9` | CONFIRMED |
| Upstream | `origin/feat/notification-module`, cùng HEAD tại thời điểm review | CONFIRMED |
| Cached `origin/main` | `b17a194e13e3b19657e124aa4110eb6814e797ee`; so HEAD với cached ref: ahead 7 / behind 0 | CONFIRMED; ref cũ |
| Remote `main` thực tế | `ed0400fb92e92ca460a70434d23a97a78e181c08`, xác minh bằng `git ls-remote` | CONFIRMED |
| Notification PR #19 | `merged=true`, merge commit `b4c4c6260affdb9a3562e66a7487601e8c146d1a`, merged `2026-12-19T18:40:43Z`; head đúng HEAD local | CONFIRMED qua GitHub API có xác thực |
| HEAD so với remote main mới | GitHub compare: main ahead 3 / behind 0, 20 changed paths; object remote main chưa có local | CONFIRMED; chưa fetch |
| Staged / modified tracked | Rỗng trước review và trước tạo báo cáo | CONFIRMED |
| Untracked đầu bước | 429 files lịch sử/local | CONFIRMED; giữ nguyên |
| Tài liệu người dùng bổ sung | 4 files FR-06 mới; untracked thành 433 trước khi tạo báo cáo | CONFIRMED; thay đổi do người dùng |
| Thay đổi Maintenance đã tồn tại | Chỉ bốn tài liệu mới; không module/route/model/migration Maintenance | CONFIRMED |

Ba commit mới trên remote main gồm merge #19, commit tích hợp QR/Notification FE–BE `d86eb4b7241970caaf86cfac3bfea65203c4ed6b`, và merge #20 `ed0400f`. Remote tree không có tài liệu/source Maintenance; migration và Permission Contract không nằm trong 20 paths thay đổi. Đã đọc patch Backend `src/modules/assets/asset.repository.ts`: ba transaction đổi `timeout:10000` thành `maxWait:15000, timeout:30000`. Đã đọc client Notification mới `src/lib/api/notifications.ts`: dùng bốn inbox APIs, allowlist chín events và ba reference types. Vì vậy nhận định lịch sử “FE chỉ dùng mock” không được dùng để mô tả main mới; chưa kiểm thử UI tích hợp.

**PROPOSED branch strategy:** sau khi người dùng duyệt, fetch remote, xác minh lại main/working tree rồi tạo `feat/maintenance-plan-cycle` trực tiếp từ main mới. Bảo toàn bốn tài liệu cùng toàn bộ untracked hiện có; kiểm tra file collision trước switch. Không xếp branch Maintenance trên branch Notification cũ. Bước này **không fetch, checkout/switch, tạo branch, stash, reset, rebase, merge hoặc commit**.

## 2. Tài liệu và source đã đọc

| Nguồn | Nội dung đã đối chiếu / giới hạn |
| --- | --- |
| [AGENTS.md](../../AGENTS.md), [package.json](../../package.json), [README](../../README.md) | Conventions, App Router, scripts/dependencies. README có thông tin cũ về `x-user-id`, API public và PATCH/DELETE; source/contract hiện hành là căn cứ thực thi |
| [FR-06](YeuCauChucNang_QuanLyBaoTri.md) | Đọc toàn bộ mục 1–16, FR06-01–14, BR06-01–18, TC06-01–26, P01–P05/N01–N10; ưu tiên mục 16 theo 16.8(d) |
| [Thiết kế Database](Thiet_ke_Database_Quan_ly_bao_tri.docx) | Đọc toàn bộ phần chữ/bảng mục 1–6 và xem ERD nhúng `word/media/image1.png`; không thay Word hoặc coi ERD là schema đã triển khai |
| [Thiết kế API](Thiet_ke_API_Quan_ly_bao_tri.docx) | Đọc toàn bộ mục 1–6: 24 operations toàn FR-06, DTO, validation, 10 permission codes dự kiến, Notification/FR-07 boundaries |
| [DBML](Quan_ly_bao_tri.dbml) | Đọc đủ 9 bảng, FK và notes về SQL-only constraints; `assets/users` trong sơ đồ chỉ là khóa tham chiếu |
| [Permission Contract](../../src/lib/security/permission-contract.json), [ma trận FR01–03](PERMISSION-MATRIX-FR01-FR03.md), [authorization guide](../api/BACKEND-AUTHORIZATION.md) | Contract **1.3.0**, 34 permission entries; grant chain, role ceiling, deny by default, SELF và scope theo permission |
| [Prisma schema](../../prisma/schema.prisma), SQL #1–#10, [migration guide](../../prisma/README.md) | Chuỗi migration, SQL-only constraints/triggers, BIGINT/UUID mapping, lifecycle/condition; plan loader đã đọc và đối chiếu checksums toàn chuỗi |
| [Database ERD hiện có](../database/DATABASE-ERD-AND-SCHEMA.md) | Tài liệu baseline #9/18 bảng, đã cũ so với #10/19 bảng; không sửa tài liệu lịch sử trong bước này |
| [API Guide](../api/API-GUIDE.md), [Asset API](../api/ASSET-API.md), [OpenAPI](../api/openapi.yaml), [FR-03 handoff](../api/SPRINT-4-FRONTEND-HANDOVER.md) | Route/envelope/errors/IDs, permission trên hồ sơ và nghiệp vụ, thu hồi khác RETIRED. Inventory OpenAPI không có Maintenance |
| [Notification database](../api/NOTIFICATION-DATABASE.md), [event/authorization matrix](../api/NOTIFICATION-EVENT-AUTHORIZATION-MATRIX.md), [deployment](../api/NOTIFICATION-DEPLOYMENT.md), [final review](SPRINT-5-NOTIFICATION-FINAL-REVIEW.md), DOCX Notification v0.2 local | Catalog hiện tại chỉ chín events, transaction/eligibility/idempotency, giới hạn local profile và blockers; đọc cả nội dung DOCX, không dùng ví dụ cũ thay Decision Log/source |
| Backend source | Auth resolver; `grants.ts`, `database-grants.ts`; Allocation service; Movement service/repository/rules; Asset repository; Notification core/schema/events/repository; response helper và route inventory |
| Safety tooling/profile | `notification-deployment-safety.mjs`, `qr-catalog.mjs`, `inspect-database-security-profile.mjs`, manifests và Notification runtime profile; exact stages và fail-closed checks |

**NEED_CLARIFICATION:** chưa tìm thấy tài liệu FR-07 độc lập hoặc module/schema sửa chữa. FR-06/API Word đã nêu rõ giới hạn FR-07, đủ để phân tích kế hoạch/chu kỳ; không đủ để triển khai kiểm tra repair-open/start/result sau này. Tài liệu kiến trúc riêng không được tìm thấy; kiến trúc dưới đây được xác nhận từ source và API Guide, không gán cho tài liệu không tồn tại. Hai Word được đọc qua OOXML không tạo bản trích xuất trên đĩa; ảnh ERD được xem từ bộ nhớ.

## 3. Database và migration baseline

### 3.1. Nền tảng xác nhận

Source/installed packages: Node **22.23.4**, Next **16.4.6**, Prisma/Client **6.19.3**, TypeScript, Zod 4 và Supabase Auth. Không có dependency scheduler/date library chuyên dụng. Kiến trúc hiện hành: Route Handler → controller/strict validation/auth → domain service → repository/Prisma transaction → mapper/envelope.

| # | Migration hiện có |
| --- | --- |
| 1 | `20261119050000_init_assets` |
| 2 | `20261119060000_add_asset_profile_fr01` |
| 3 | `20261120000000_refine_asset_profile_constraints` |
| 4 | `20261120010000_link_users_supabase_auth` |
| 5 | `20261202000000_add_asset_allocation_handover` |
| 6 | `20261204000000_add_rbac` |
| 7 | `20261208000000_add_asset_movement_sprint4` |
| 8 | `20261212000000_extend_movement_audit_and_location_scope` |
| 9 | `20261216000000_add_asset_qr_codes` |
| 10 | `20261219080000_add_notifications` |

**CONFIRMED:** `loadNotificationMigrationPlan(process.cwd())` kiểm tra exact names, provider và checksums với manifest stage #10, thành công. Không có #11. `users.id`, `assets.id`, transaction IDs là BIGINT; `users.auth_user_id` UUID nullable là identity mapping, không dùng thay internal PK/FK. API ID phải là canonical decimal string, tối đa `9223372036854775807`.

### 3.2. Catalog database thực tế — chỉ đọc

Đã kết nối database cấu hình ứng dụng sau kiểm tra pooled username khớp Supabase project, không in URL/password/project key. Snapshot **2026-12-22T15:50:19.747Z**, PostgreSQL **17.11**, transaction **REPEATABLE READ / READ ONLY=on**, statement timeout 10 giây. Chỉ SELECT metadata/catalog và history; SET chỉ thiết lập transaction. Không đăng nhập tài khoản demo, không đọc hồ sơ cá nhân hoặc tạo dữ liệu nghiệp vụ.

- **CONFIRMED:** 19 application tables + `_prisma_migrations`; history đủ #1–#10, đều completed, không rolled back, mọi checksum khớp SQL local.
- **CONFIRMED:** toàn bộ chín bảng Maintenance dưới đây **không tồn tại** trên database cấu hình, đồng thời không có trong Prisma/migration local. Không thể báo có PK/FK/index/RLS/ACL Maintenance đã triển khai.
- **CONFIRMED:** 19/19 application tables bật RLS; session role `postgres` là table owner, `rolbypassrls=true`, không phải bằng chứng runtime least privilege. Không thấy role `ips_app_runtime_v1` trong inventory được đọc. Tổng 4 policy rows trên 19 bảng; `notifications` chưa có policy.
- Inventory ACL có 499 table-grant rows, 1 column-grant row, 187 sequence-grant rows và 96 default-privilege rows. Đây là số hàng kiểm kê, **không phải số quyền được duyệt**. `notifications` có quyền rộng cho owner và `service_role`; không tự revoke/chấp nhận các managed grants.

| Catalog fingerprint theo helper hiện có | Count | SHA-256 |
| --- | ---: | --- |
| tables | 19 | `97251cb62e10da0c0ca7172c971019926a24fd8ce52f6f1a59de667d20f19ab4` |
| columns | 196 | `78a04d29cc17404f0191de39e5e777fe4e8d2c1e498c5b61bde9dc43ba710181` |
| constraints | 122 | `562841582168ceafbc6dcee600c2e9eba927257c2b51b66742f79d57cacc1935` |
| indexes | 85 | `7bd13ba87c7c67a805390dbc9a1c7c420fb321797988f04b20b4904891a04c79` |
| triggers | 3 | `0b64ee83c4e5b43180bebf4aa57b7e6664afcaa406129c7398e144f1517b990a` |
| functions | 4 | `6be06723b9196819cbda9dcf53e7acd293776a5600c7b3c78fd1a982fa2f26f6` |

So với structural manifest #10, columns/constraints/indexes/triggers/functions khớp; **tables fingerprint khác** (RLS flags nằm trong fingerprint). Không suy ra full preflight/security PASS từ history/checksums khớp. Không thay manifest để hợp thức hóa shared catalog. Full security profile, recovery và dependency audit không được tái kiểm chứng/đóng blocker trong bước này.

### 3.3. Đối chiếu thiết kế chín bảng

| Bảng thiết kế — đều chưa triển khai | PK/FK và dữ liệu chính theo Word/DBML | Vai trò trong task hiện tại |
| --- | --- | --- |
| `maintenance_plans` | BIGINT identity; asset/user FKs; code/name/status; actor/timestamps; ended_at/reason | Core |
| `maintenance_plan_revisions` | plan FK; revision_no; DATE anchor/effective_from; interval_value/unit; checklist JSONB; reason/actor | Core |
| `maintenance_periods` | plan FK; composite `(revision_id,plan_id)` → revision `(id,plan_id)`; stable sequence/code; DATE due; status/checklist/completed_at | Core |
| `maintenance_pauses` | plan/user FKs; paused_at/resumed_at; reason | Core |
| `maintenance_works` | asset FK; period/inspection sources; DATE due; checklist snapshot; status/assignment/execution/cancellation metadata; created_by nullable cho scheduler | Core phần PERIODIC/UNASSIGNED và xử lý việc chưa bắt đầu |
| `maintenance_audit_logs` | logical entity_type/id; actor nullable; action, before/after JSONB, reason/time | Core audit append-only |
| `maintenance_inspections` | asset/user FKs; observation, measurements, finding | Nghiệp vụ OUT_OF_SCOPE; là structural dependency của `works.inspection_id` nếu giữ nguyên FK thiết kế |
| `maintenance_results` | work/user FKs; items/outcome/condition; request_key/hash | OUT_OF_SCOPE; chỉ phân tích compatibility |
| `maintenance_repair_referrals` | đúng một result/inspection source, optional repair_id chưa có FR-07 contract | OUT_OF_SCOPE; không dựng bảng repairs/FK giả |

**CONFIRMED theo thiết kế, chưa có SQL thực thi:**

- Plan: partial unique `asset_id WHERE status IN ('ACTIVE','PAUSED')`; PAUSED vẫn chiếm suất kế hoạch đang mở. Unique plan_code, index `(asset_id,status)`.
- Revision: unique `(plan_id,revision_no)` và `(id,plan_id)`; interval nguyên dương; units DAY/WEEK/MONTH/YEAR. Revision là lịch sử bất biến, điều chỉnh tạo row mới.
- Period: unique `(plan_id,sequence_no)`; partial unique `(plan_id,due_date) WHERE status <> 'NOT_APPLICABLE'`; composite FK bảo đảm revision cùng plan; index `(status,due_date)`.
- Pause: partial unique `plan_id WHERE resumed_at IS NULL`; resumed_at không trước paused_at, actor/time phải nhất quán.
- Work: đúng nguồn PERIODIC/period_id hoặc CONDITION/inspection_id; partial unique `period_id WHERE period_id IS NOT NULL AND status <> 'CANCELLED'`; indexes `(assigned_to,status,due_date)`, `(asset_id,status)`.
- Result tương lai: unique `(work_id,request_key)` và partial unique `work_id WHERE outcome='PASSED'`; index `(work_id,performed_at,id)`; append, không ghi đè. Referral XOR nguồn, unique từng source, chưa có FK repair_id.
- FK lịch sử DELETE RESTRICT. `DATE` cho ngày lịch, TIMESTAMPTZ(6) cho timestamp. Checklist JSONB array với key/label/required/measurementRequired; snapshot ở revision/kỳ/việc, không dùng dữ liệu checklist hiện tại để diễn giải lại quá khứ.

**PROPOSED bổ sung SQL tối thiểu khi được duyệt:** CHECK enum string, positive IDs/sequence/revision/interval, nonblank codes/reason theo action, JSONB array, completed/status và cancellation/status metadata, pause timestamp/actor pairing. `CHECK` không truy vấn bảng khác. Work.asset_id phải khớp asset của period.plan/inspection; cần transaction recheck hoặc FK ghép được review, không coi FK riêng lẻ đã bảo đảm. Việc cập nhật checklist việc chưa bắt đầu phải lưu before/after; snapshot đã bắt đầu/hoàn thành không bị thay đổi.

**NEED_CLARIFICATION foundation:** core cần sáu bảng (plan/revision/period/pause/work/audit), nhưng work theo thiết kế tham chiếu inspections. Đề xuất tạo thêm **cấu trúc inspections** như dependency (7 bảng, chưa có inspection API/service), hoãn results/referrals; cần duyệt trước #11. Phương án tạo cả 9 bảng để dùng sau cũng cần duyệt phạm vi; không tự tạo đủ 9 hoặc bỏ FK nguồn để làm migration chạy được.

### 3.4. Stage, RLS và ACL compatibility

Stage #8/#9/#10 phải giữ nguyên SQL/names/checksums/manifests. `notification-deployment-safety.mjs` ghim đúng 10 migration, 19 tables/sequences và functions đã review; thêm #11 sẽ làm loader cũ từ chối `LOCAL_CHAIN_MISMATCH`. QR tooling có guard stage riêng; không coi runner cũ tự hỗ trợ Maintenance.

**PROPOSED:** nếu baseline main sau fetch vẫn kết thúc ở #10, thiết kế #11 additive với manifest/profile version mới và exact stage support; verifier mới biết chuyển #10→#11, runner chưa hỗ trợ phải dừng rõ ràng. Không sửa expectations #8–#10 hoặc auto-accept unknown tables. Kiểm thử fresh #1–#11 và upgrade #10→#11 trên PostgreSQL cô lập trước đề xuất deployment.

Các bảng mới cần ENABLE RLS, client revokes cho table/sequence và review inherited/default/service_role ACL. Profile server-only non-owner/NOSUPERUSER/NOBYPASSRLS, không membership tới owner; Backend thực thi end-user scope. Chỉ đề xuất SELECT/INSERT và UPDATE các cột domain cần thiết, sequence USAGE; audit/revision append-only; không DELETE/TRUNCATE/DDL/GRANT OPTION. Grants chính xác chưa thể chốt trước schema/phương án scheduler. Phải thử native row locks và grant-chain `FOR SHARE`, không dùng owner để chứng minh runtime ACL. Không tái sử dụng quyền QR backfill/provisioner cho scheduler. **Không profile nào được apply trong STEP 01.**

## 4. Gap Analysis giữa thiết kế và source

| Nội dung | Thiết kế / yêu cầu | Hiện trạng xác nhận | Kết luận |
| --- | --- | --- | --- |
| Database foundation | 9 bảng tổng FR-06 | Không có cả local và live catalog | BLOCKED triển khai; cần duyệt subset/phụ thuộc |
| Schedule engine | Fixed-anchor, k≥1, clamp, UTC+7 | Không có module/pure function Maintenance | PROPOSED mục 6 |
| Plan lifecycle | ACTIVE/PAUSED/ENDED | Không model/state machine tương ứng | PROPOSED dựa FR-06 §16 |
| Job generation | Daily D−7, UNASSIGNED, snapshots | Không thấy runner/scheduler/backend cron; package không có queue/cron dependency | PROPOSED mục 8 |
| Permissions | 10 code trong API Word | Không code nào thuộc Contract 1.3.0/PERMISSIONS/role ceilings | BLOCKED; không mượn asset.update/handover quyền khác |
| Concurrency | Asset→plan→period→work, unique guard | Allocation/Movement có locking READ COMMITTED; chưa biết Maintenance | Có convention để tái sử dụng, chưa có integration |
| Revision identity | sequence_no ổn định, effective_from DATE | Thiết kế chưa quy định mapping global sequence ↔ k của revision mới | NEED_CLARIFICATION |
| Pause/resume | Hủy việc chưa bắt đầu, không sinh bù | Trường hợp kỳ future đã NOT_APPLICABLE nhưng resume trước due chưa rõ | NEED_CLARIFICATION |
| Catch-up | DB Word §4 đề xuất bù lỗi vận hành | FR-06 xác định không bù pause, chưa chốt đầy đủ cửa sổ/giới hạn catch-up | PROPOSED; cần xác nhận |
| FR-01 | Lifecycle và condition riêng | lifecycle IN_STOCK/IN_USE/RETIRED/LOST; legacy enum AssetStatus có MAINTENANCE không phải lifecycle mới | CONFIRMED; không đặt lifecycle=MAINTENANCE |
| FR-03 | Thu hồi giữ plan; retirement kết thúc/hủy việc | Recovery hiện đưa asset về IN_STOCK, giữ condition; retirement permission mới reserved, chưa có lifecycle retirement service hoàn chỉnh | Boundary cần task/approval riêng |
| FR-07 | Open repair chặn start/continue, vẫn được lập plan | Không nguồn repair-open đáng tin cậy trong source/schema khảo sát | BLOCKED phần execution sau này; không giả repairOpen=false |
| Notification | 8 NT-BT trong FR-06 | Core/types/Zod/SQL #10 chỉ 9 events, 3 references, reference loader từ asset_transactions | OUT_OF_SCOPE emission; extension cần duyệt riêng |
| API/FE | Word có 24 operations toàn module | Không Maintenance API/OpenAPI operations; main mới đã có client Notification thật | Chọn subset mục 10; không sửa FE |
| Shared runtime | Dedicated non-owner | Live configured role owner/BYPASSRLS; manifest tables drift | Deployment BLOCKED, không mở rộng remediation |

## 5. Requirement Traceability Matrix

Đây là truy vết theo mã thật của FR-06 vừa bổ sung; không gán mã TC tự đặt thành mã tài liệu gốc. “CONFIRMED” xác nhận yêu cầu, không phải feature đã implement/PASS.

| FR / BR / TC nguồn | Quy tắc ưu tiên | Phần thiết kế / kiểm thử | Trạng thái trong task |
| --- | --- | --- | --- |
| FR06-01; BR06-01/03; TC06-01/02 | §5.1, 16.1, 16.7(c): asset hợp lệ, không RETIRED, một open plan, checklist/chu kỳ | Foundation, create transaction, calendar | CONFIRMED yêu cầu; chưa triển khai |
| FR06-02; BR06-07/15; TC06-07/08 | §16.2: chỉ future chưa bắt đầu, revision + before/after/reason | Điều chỉnh kỳ/việc, collision, optimistic concurrency | NEED_CLARIFICATION mapping revision |
| FR06-02; TC06-26 | §16.3: pause có lý do, chặn IN_PROGRESS, resume giữ lịch và due>resume date | Pause intervals, lifecycle, anti-backfill | NEED_CLARIFICATION future kỳ bị hủy |
| FR06-03; BR06-05/06; TC06-03–06/21 | §16.1: NO_PLAN riêng, >7/1–7/0/<0, fixed anchor | Pure engine, DTO và timezone | CONFIRMED |
| FR06-04; A-03/06; TC06-22 | §5.2/16.1: D−7, UNASSIGNED, snapshot, không trùng | Scheduler, SQL unique, rollback | CONFIRMED yêu cầu; catch-up PROPOSED |
| FR06-04/05; TC06-25 | §16.4: hủy giữ kỳ; chỉ NVQLTS chủ động thay thế | Guard không tự tạo lại; replacement API tương lai | Guard trong task; thao tác phân công/hủy/thay thế OUT_OF_SCOPE |
| FR06-05/06/07/08; BR06-08/09/13; TC06-11–13/24 | §16.5: kết quả append, PASSED đủ điều kiện, một hoàn thành | Phụ thuộc trạng thái work/result, không scheduler tự complete | Execution/results OUT_OF_SCOPE |
| FR06-09; BR06-02/12; TC06-09/10/23 | §16.7: repair-open block execution, không block create plan | FR-07 boundary | OUT_OF_SCOPE implementation; integration contract còn thiếu |
| FR06-10/11; TC06-16/19/21 | Kỳ projected và materialized, không đếm nhiều kết quả thành nhiều kỳ | Period/assets/progress queries cùng snapshot | PROPOSED read subset |
| FR06-12; BR06-16; TC06-20/N01–N10 | §13/16.6: 8 events, once per milestone/recipient | Notification extension inventory | OUT_OF_SCOPE; không emit qua catalog cũ |
| FR06-13; BR06-14; TC06-14/17/P01–P05 | §12: NVKT manage, NVQLTS điều phối, NQL/NPT chỉ xem theo scope | Permission/role matrix và IDOR | BLOCKED contract mapping approval |
| FR06-14; BR06-15/18; TC06-18 | §16.8: audit/atomicity/timezone | Single transaction, append audit, rollback, clock | CONFIRMED yêu cầu; thiết kế PROPOSED |
| BR06-10/11; TC06-05/06 | Quá hạn không đổi condition/lifecycle | No-side-effect assertions | CONFIRMED |
| BR06-17; A-12; TC06-15 | §16.7: recovery giữ plan, RETIRED không tạo mới; retirement xử lý IN_PROGRESS trước | FR-03 boundary, scheduler recheck | CONFIRMED rule; retirement hook chưa có |

## 6. Maintenance Schedule Engine

### 6.1. Contract độc lập HTTP/Prisma — PROPOSED

Module pure `maintenance.schedule.ts`; input calendar date canonical `YYYY-MM-DD`, `intervalValue` nguyên dương, `intervalUnit` DAY/WEEK/MONTH/YEAR và `k≥1`. Clock inject trả UTC instant; chuyển sang business date bằng UTC+7 tường minh/`Asia/Ho_Chi_Minh`. Không lấy timezone mặc định server, không parse ngày lịch thành local midnight rồi serialize gây lệch ngày. Timestamp và DATE có mapper riêng.

| Chức năng dự kiến | Input → output | Quy tắc |
| --- | --- | --- |
| `dueDateForSequence` | anchor, interval, k → DATE | Tính trực tiếp từ anchor+k×interval; WEEK=7 ngày; MONTH/YEAR clamp ngày trong tháng đích |
| `firstDueDate` | revision → DATE | k=1, **không** dùng anchor làm kỳ đầu |
| `nextDueAfter` | revision mapping, afterDate → occurrence | Lấy ngày due **strictly greater** sau resume; tránh lặp tuyến tính từ đầu khi interval DAY và anchor rất cũ |
| `dueStatus` | period.status, dueDate, today → enum hạn | COMPLETED/NOT_APPLICABLE ưu tiên; OPEN dùng chênh ngày. NO_PLAN là tổng hợp tài sản |
| `generationDate` | dueDate → DATE | dueDate−7 calendar days |
| `canAdjustFuturePeriod` | today, due, period/work state → boolean | due>today, chưa started/IN_PROGRESS/COMPLETED, kỳ còn áp dụng; kiểm tra lại trong transaction |
| `isPausedOccurrence` | dueDate, pause ranges → boolean | Loại ngày thuộc khoảng pause; không tạo missing rows cho cả khoảng bị bỏ qua |
| `enumerateRange` | revision boundaries, from/to, pauses → occurrences | Stable ordering và dedup; phục vụ projection và scheduler; enforce query/generation budget |

`dueStatus`: NOT_DUE nếu còn >7 ngày; UPCOMING nếu còn 1–7; DUE trong toàn bộ due date; OVERDUE từ 00:00 UTC+7 ngày sau đến khi complete hợp lệ. Không đồng nhất với plan.status hoặc work.status. Không cần thêm thư viện ngày giờ; dùng calendar arithmetic có validation/round-trip và clock inject. Cần giới hạn interval, year và số occurrences để tránh overflow/DoS; API Word chưa chốt upper bound interval.

### 6.2. Bảng expected input/output

Các ví dụ dưới đây là **test design/oracle**, không phải calendar tests đã chạy. Date hiển thị theo ISO; áp dụng FR06-03, BR06-06/18, TC06-21 và §16.1.

| Input | Expected |
| --- | --- |
| anchor 2026-12-30, DAY/1, k=1/2 | 2026-12-31 / 2027-01-01 |
| anchor 2026-12-20, WEEK/2, k=1 | 2027-01-03 |
| anchor 2027-01-31, MONTH/1, k=1/2/3 | 2027-02-28 / 2027-03-31 / 2027-04-30 |
| anchor 2027-01-30, MONTH/1, k=1/2 | 2027-02-28 / 2027-03-30 |
| anchor 2028-01-31, MONTH/1, k=1/2 | 2028-02-29 / 2028-03-31 |
| anchor 2028-02-29, YEAR/1, k=1/4 | 2029-02-28 / 2032-02-29 |
| anchor 2096-02-29, YEAR/1, k=4 | 2100-02-28 (2100 không nhuận) |
| anchor 2027-01-31, MONTH/2, k=1/4 | 2027-03-31 / 2027-09-30 |
| anchor 2026-11-30, MONTH/2, k=1 | 2027-01-30 |
| due 2027-03-31 → generationDate | 2027-03-24 |
| due 2027-03-31; today 03-23/24/30/31/04-01 | NOT_DUE / UPCOMING / UPCOMING / DUE / OVERDUE |
| due 2027-01-01; clock 2026-12-31T16:59:59.999Z / 17:00:00Z | Today 12-31 / 01-01; UPCOMING / DUE |
| due 2027-03-31; clock 2027-03-31T16:59:59.999Z / 17:00:00Z | DUE / OVERDUE |
| anchor 2027-01-31, MONTH/1; kỳ 1 hoàn thành muộn 2027-03-05 | Kỳ 2 vẫn due 2027-03-31, không thành 2027-04-05 |
| Monthly Jan31, resume 2027-03-31 | Chọn lịch 2027-04-30, không chọn due cùng ngày resume |
| Không plan / kỳ COMPLETED hoặc NOT_APPLICABLE | NO_PLAN ở asset / trạng thái ưu tiên tương ứng, không OVERDUE |
| Date 2027-02-29, 2027-02-30 hoặc timestamp thay DATE | Reject, không tự normalize thành tháng sau |
| interval 0/−1/1.5, unit lạ, k=0 | Reject; external validation 400 |

**NEED_CLARIFICATION revision mapping:** k được reset theo ngày gốc revision mới, trong khi `sequence_no` là định danh ổn định toàn plan. Không dùng trực tiếp sequence_no toàn plan làm k mới và không reset UNIQUE(plan_id,sequence_no). Đề xuất giữ period ID/sequence đã materialize, tính local k cho revision theo boundary được duyệt; nếu dữ liệu hiện có trong thiết kế không đủ tái dựng projection sau nhiều revision/pause, bổ sung explicit effective sequence/offset tại revision bằng thay đổi schema được review. Chưa chốt cột mới hoặc thuật toán mapping trước approval.

## 7. Plan Lifecycle

Các enum **CONFIRMED trong thiết kế**, chưa tồn tại trên DB: plan ACTIVE/PAUSED/ENDED; period OPEN/COMPLETED/NOT_APPLICABLE; work UNASSIGNED/ASSIGNED/IN_PROGRESS/COMPLETED/CANCELLED. Dùng VARCHAR+CHECK đồng bộ convention hiện tại là **PROPOSED**, không tạo enum PostgreSQL mới mặc định.

| Thao tác | Precondition / transaction effects | Nguồn và quyết định |
| --- | --- | --- |
| Create → ACTIVE | NVKT manage+scope; asset tồn tại/chưa soft-delete/không RETIRED; validate checklist, interval/date; lock asset; unique open plan; plan+revision 1+audit; tính first due k=1 | CONFIRMED FR06-01/§16.1. Kỳ xa >D−7 có thể chỉ projected theo DB Word §4, không cần tạo mọi kỳ tương lai |
| ACTIVE điều chỉnh | reason + expectedRevisionNo; lock/re-authorize; due>today và chưa bắt đầu mới sửa; lưu revision/before-after; đồng bộ due/checklist việc UNASSIGNED/ASSIGNED; không sửa COMPLETED/IN_PROGRESS/kỳ đến hạn-quá hạn | CONFIRMED §16.2; mapping/collision cần chốt |
| ACTIVE → PAUSED | reason/time/actor; từ chối nếu có IN_PROGRESS chưa được xử lý; hủy việc chưa bắt đầu, giữ bản ghi hủy/audit, đánh dấu kỳ liên quan NOT_APPLICABLE; pause interval mở | CONFIRMED §16.3; không tự complete hay xóa result |
| PAUSED → ACTIVE | đóng pause interval; giữ revision anchor/interval đang áp dụng; bỏ lịch trong khoảng pause, next due>business resume date; không catch-up pause | CONFIRMED §16.3(d); tình huống future đã NA cần chốt bên dưới |
| ACTIVE/PAUSED → ENDED | Không sinh thêm kỳ/việc; ended_at/reason/audit; không reopen | CONFIRMED trạng thái; xử lý open jobs của explicit end chưa đủ chi tiết, NEED_CLARIFICATION |
| Asset → RETIRED | Không plan mới/scheduler generation; retirement phải xử lý IN_PROGRESS trước, kết thúc plan, hủy việc chưa bắt đầu trong transaction FR-03 | CONFIRMED §16.7; hook FR-03 OUT_OF_SCOPE nếu chưa được duyệt riêng |

Điều chỉnh giữ ID kỳ đã có và audit đủ old/new revision/date/checklist; không xóa rồi insert lại để né unique. Nếu lịch mới trùng kỳ còn áp dụng, rơi vào due≤today, đảo thứ tự/bị ảnh hưởng IN_PROGRESS hoặc không thể đồng bộ work an toàn, đề xuất 409 và rollback thay vì sửa kỳ khác. Trình tự update tránh vi phạm unique trung gian phải được chứng minh bằng native tests, không mặc định row-by-row đã an toàn. `expectedRevisionNo` cần quy định với PATCH chỉ đổi tên và pause/resume/end: schedule revision không tự là version cho toàn plan state; row locks/state checks luôn bắt buộc.

**Tình huống cần chốt §16.3:** kỳ due 31/03, việc đã sinh ngày 24/03; pause ngày 24/03 hủy việc và đánh dấu kỳ NA; resume 25/03. Quy tắc chọn due>resume trỏ lại 31/03, nhưng kỳ đã NA và scheduler không được tự tạo lại việc đã hủy. Cần quyết định kỳ đó giữ NA và chọn kỳ kế tiếp, hay khôi phục có audit/quy trình thay thế được duyệt. Không tự hồi sinh, tái cấp ID hoặc tạo công việc thay thế. Cũng cần chốt kỳ quá hạn chưa bắt đầu có bị loại khỏi tồn đọng khi pause hay không, và biên ngày pause/resume; không diễn giải timestamp thành ngày theo timezone server.

Phân biệt quyền: NVKT pause theo plan.manage có side effect hủy việc do kế hoạch, khác thao tác NVQLTS hủy một work theo §16.4. Cần ghi rõ authority/audit cho side effect này, không tự cấp work.cancel cho NVKT hoặc cấm pause chỉ vì thiếu quyền hủy thủ công.

## 8. Maintenance Scheduler Design

**CONFIRMED khảo sát:** chưa có production backend scheduler/cron runner, durable queue hoặc nền tảng hosting được chốt trong repository. Các chuỗi “maintenance-8” ở tooling QR là maintenance window stage #8, không phải FR-06 scheduler. Mock Notification/nhãn menu cũng không chứng minh có scheduler.

**PROPOSED:** một runner server-only gọi cùng domain generation service, được external scheduler của môi trường triển khai kích hoạt hằng ngày theo UTC+7. Ưu tiên CLI/job process trong bước local; chỉ thiết kế internal HTTP trigger nếu môi trường hosting yêu cầu và cơ chế xác thực service được duyệt. API Word đã quy định không công khai endpoint sinh kỳ. Chưa chọn provider, giờ chạy, identity hoặc dependency; không `setInterval` trong Route Handler và không giả định web process luôn sống.

Một lượt chạy:

1. Chốt `now` UTC inject một lần, tính today UTC+7 và cửa sổ due≤today+7; liệt kê plan ACTIVE theo batch/keyset, không giữ transaction toàn hệ thống.
2. Với từng plan/asset, mở READ COMMITTED transaction, khóa asset→plan rồi đọc lại asset/status/revision/pauses. Asset soft-deleted/RETIRED hoặc plan PAUSED/ENDED phải bỏ qua generation.
3. Liệt kê occurrences theo revision mapping được duyệt, loại khoảng pause/NA/completed và kiểm tra period identity đã tồn tại. Kỳ xa hơn cửa sổ chỉ projected khi query.
4. Tạo period nếu chưa có; tạo đúng một work PERIODIC/UNASSIGNED, period/due/checklist snapshot khớp trong cùng transaction; system created_by/actor nullable theo thiết kế. Audit cùng transaction.
5. Nếu kỳ từng có work bị hủy: **không tự tạo lại**, dù partial unique cho phép. Kiểm tra lịch sử work dưới period lock; replacement do NVQLTS là task sau. Unique active-work đơn lẻ không bảo đảm quy tắc này.
6. Commit theo unit/batch được giới hạn. Lỗi kỹ thuật rollback unit; chỉ retry hữu hạn với classification rõ ràng. Ghi counts/reason codes an toàn, không log tokens/connection string/checklist nhạy cảm. Retry job không tự đổi status tài sản hoặc hoàn thành kỳ.

**Catch-up — PROPOSED cần duyệt:** DB Word §4 mô tả bù các kỳ bỏ sót do scheduler lỗi. Đề xuất liệt kê đủ kỳ đủ điều kiện trong khoảng outage đến today+7, theo thứ tự, có giới hạn batch và khả năng tiếp tục; bỏ mọi ngày trong pause và kỳ có lịch sử hủy, không chỉ tạo kỳ gần nhất rồi làm mất các kỳ tồn đọng. Phải chốt lower bound, giới hạn backlog, timeout và cách báo phần chưa xử lý. Không đánh dấu “processed” vượt qua kỳ transaction thất bại. FR-06 chưa quy định hết vận hành outage dài; không biến đề xuất DB thành BA approval mới.

Thông báo D−7/D/D+1 được phân tích ở mục 11 nhưng **không phát trong task này**. Scheduler chỉ sinh việc; scope acceptance phải ghi rõ chưa có Maintenance alerts, thay vì gọi thành công toàn FR06-12.

## 9. Transaction và Concurrency Design

**CONFIRMED convention:** Allocation/Movement ghi bằng READ COMMITTED, re-authorize trong transaction; Movement có `lockAsset`, `lockAssetsAsc`, `lockHeader`; các thao tác phiếu hiện hữu thường header→asset. Notification emit dùng caller TransactionClient, lỗi kỹ thuật rollback. Không dùng nguyên Notification transaction/reference adapter cho Maintenance vì nó đọc asset_transactions.

**PROPOSED lock order Maintenance:** asset IDs tăng dần → plan → period theo sequence/id tăng dần → work IDs tăng dần; append revision/audit sau khi trạng thái được kiểm tra. Khi nhận planId/periodId, lookup tối thiểu có scope để biết asset, sau lock phải load/re-authorize lại. Không lấy plan lock rồi chờ asset, không gọi ngược khóa asset_transaction header từ Maintenance. Hook retirement tương lai phải tuân thủ thứ tự chung với service FR-03, không refactor service hiện tại trong STEP 01.

| Race | Bảo vệ đề xuất / expected outcome |
| --- | --- |
| Hai create plan cùng asset | Asset lock + partial unique open plan; một thành công, một ACTIVE_PLAN_EXISTS; không hai ACTIVE/PAUSED |
| Hai scheduler cùng plan | Asset/plan/period lock + period sequence/due unique + live work unique; tối đa một work và audit tạo thành công |
| Scheduler vs PATCH | Cùng lock order; đọc lại revision sau lock; không generation theo revision stale; expectedRevisionNo bảo vệ cập nhật người dùng |
| Scheduler vs pause/end | Cùng plan serialization; nếu pause/end commit trước thì không create; nếu job trước thì transition xử lý việc mới sinh trong cùng rule |
| Scheduler vs RETIRED/soft-delete | Cùng asset lock; recheck lifecycle/deleted_at. Cần retirement hook xử lý plan/work atomically để bảo đảm sau retirement không còn active work/plan |
| PATCH vs work.start | Cùng asset/plan/period/work order; sau lock thấy started/IN_PROGRESS thì không hồi tố checklist/due; work.start thuộc task execution sau |
| Cancel vs scheduler | Mọi lịch sử work được xét, không chỉ status<>CANCELLED; không scheduler replacement |
| Retry network sau create | Không mặc định create API idempotent. Reload open plan; unique chống hai open plan nhưng không thay contract retry. Request key cho create/lifecycle chưa có trong API Word |
| Retry/duplicate PATCH hoặc transition | expectedRevisionNo + actual state checks; không lặp audit như thay đổi mới nếu không có transition; cần chốt replay trả 200 hay 409 |
| Lỗi insert work/revision/audit sau write đầu | Rollback toàn unit: không plan/revision/period/work/audit dở dang; không bắt rồi nuốt FK/CHECK/ACL errors |

Period idempotency dùng `(plan_id,sequence_no)` ổn định, không dueDate đơn lẻ (due đổi theo revision), không timestamp/UUID ngẫu nhiên mỗi retry. Nhận diện collision theo **constraint đúng tên**; không biến mọi P2002/23505 thành thành công. Deadlock/serialization conflict 40P01/40001 hoặc Prisma P2034 có thể map 409 và retry nội bộ hữu hạn khi an toàn; FK/CHECK/ACL/config/database-unavailable là technical error, không SKIP giả. Semantics error code cụ thể phải khớp API Word; lỗi DB không trả SQL/stack/credentials.

## 10. API và Authorization Matrix

### 10.1. Contract chung

**CONFIRMED thiết kế:** base `/api/maintenance`, canonical BIGINT string, strict JSON, dates `YYYY-MM-DD`, UTC timestamp; page 1–100000 default 1, limit 1–100 default 20. Envelope hiện có `success/message/data`; list `data:[]` và `pagination` ở root; errors `message` ở root và `error:{code,field,details}`. Protected headers `private, no-store`, Vary Authorization và Bearer challenge khi 401; mapper không Number(BIGINT). Auth resolver yêu cầu provider JWT/user và active internal mapping, không dùng x-user-id/client actor.

Checklist theo API Word: 1–100 mục, key unique, label 1–500, required/measurementRequired boolean; name 1–200. PATCH bắt buộc reason + expectedRevisionNo; unknown/actor/status/audit fields bị từ chối. Strict query/filter allowlist theo endpoint và chống duplicate params là đề xuất đồng bộ Notification convention. Query kỳ/progress tối đa 366 ngày; giới hạn số projected occurrences riêng cần chốt vì DAY/1 qua nhiều plans vẫn có thể lớn.

### 10.2. Endpoint subset cho kế hoạch/chu kỳ

Các path/DTO sau đến từ API Word, **chưa triển khai hoặc sửa OpenAPI**. Read assets/progress là subset dự kiến phục vụ kỳ hạn; cần duyệt ở STEP 02, không tự triển khai full 24 operations.

| Method / path sau `/api/maintenance` | Request / validation | Response chính | Permission thiết kế / scope | Precondition / HTTP và lỗi |
| --- | --- | --- | --- | --- |
| GET `/plans` | page/limit; assetId,q,departmentId,locationId,categoryId và status theo allowlist | Plan DTO[] + root pagination | maintenance.read, filter scope trước count | 200/400/401/403/500/503 |
| POST `/plans` | assetId,name,intervalValue,intervalUnit,anchorDate,checklist | Plan DTO: id/code/asset/status, revisionNo, anchor/interval, nextDueDate, checklist, creator/time | maintenance.plan.manage; NVKT; current asset scope | 201; 400 VALIDATION_ERROR, 404 MAINTENANCE_NOT_FOUND theo anti-inference cần thống nhất asset-missing, 409 ACTIVE_PLAN_EXISTS/ASSET_RETIRED |
| GET `/plans/{id}` | canonical path ID | Plan DTO + updatedBy/At, revision/pause history | maintenance.read; plan.asset current scope | 200; ngoài scope/không có 404 MAINTENANCE_NOT_FOUND |
| PATCH `/plans/{id}` | name/intervalValue/unit/anchorDate/checklist thay đổi + reason,expectedRevisionNo; cấm đổi assetId | Plan DTO sau revision | maintenance.plan.manage; NVKT; recheck asset+plan | ACTIVE/PAUSED edit policy cần chốt; 200/400/404/409 REVISION_CONFLICT/INVALID_STATE |
| POST `/plans/{id}/pause` | reason,expectedRevisionNo | Plan DTO status PAUSED | maintenance.plan.manage; NVKT; scoped | ACTIVE, không unresolved IN_PROGRESS; 200/409 WORK_IN_PROGRESS/INVALID_STATE/REVISION_CONFLICT |
| POST `/plans/{id}/resume` | reason,expectedRevisionNo | Plan DTO ACTIVE + nextDueDate>resume date | maintenance.plan.manage; NVKT; scoped | PAUSED, asset chưa RETIRED/deleted; 200/409 INVALID_STATE/ASSET_RETIRED/REVISION_CONFLICT |
| POST `/plans/{id}/end` | reason,expectedRevisionNo | Plan DTO ENDED | maintenance.plan.manage; NVKT; scoped | ACTIVE/PAUSED; open-work policy cần chốt; 200/409 INVALID_STATE/WORK_IN_PROGRESS/REVISION_CONFLICT |
| GET `/periods` | page/limit, asset/plan filters cần final allowlist, dueStatus, from/to DATE tối đa 366 ngày | Period DTO: id/plan/asset/code/sequence/due/status/dueStatus/workId/projected/completedAt | maintenance.read; asset scope | 200/400/401/403/503; projected id/workId/code null |
| GET `/periods/{id}` | canonical ID, không dùng id=null của projection | Period DTO + checklist/current work/cancelled work history | maintenance.read; scoped plan.asset | 200/400/401/403/404/503 |
| GET `/assets` | filter/pagination allowlist | asset reference fields + planId,nextDueDate,dueStatus; NO_PLAN riêng | maintenance.read; current asset scope; FR-01 enrichment policy cần chốt | 200, empty hợp lệ; không bịa plan cho tài sản chưa có |
| GET `/progress` | from/to DATE, range≤366, scoped filters | planned,completed,notDue,upcoming,due,overdue,outstanding | maintenance.progress.read; NVKT/NVQLTS/NQL, không NPT | 200/400/401/403/503; cùng snapshot, projected + materialized không đếm trùng |

Mọi protected endpoint vẫn có 401 AUTH_REQUIRED/AUTH_INVALID_TOKEN, 403 FORBIDDEN, 500 INTERNAL_SERVER_ERROR, 503 DATABASE_UNAVAILABLE theo mapper được review. Không tự áp status 422 của module khác thay lỗi 400/409 trong API Word. Chưa chốt `planId` filter và from/to required/default ở một số list: API Word §3.2/3.6 cần final allowlist trước triển khai, đặc biệt projected periods cần cửa sổ hữu hạn.

Ngoài subset: inspection/condition work APIs, assignment/start/cancel/replacement/results/history execution đầy đủ, và Notification emission. Không DELETE plan/reopen ENDED hoặc public scheduler endpoint. GET detail trả mọi revision/pause/work-cancel history có nguy cơ không giới hạn; cần chốt cap/pagination, không tự mở rộng response.

### 10.3. Permission mapping gap

| Code từ API Word — đều chưa có trong Contract 1.3.0 | Role ceiling nghiệp vụ theo FR-06 | Phạm vi task |
| --- | --- | --- |
| maintenance.read | NVKT, NVQLTS, NQL theo scope; NPT SELF hiện tại | Cần cho read subset |
| maintenance.plan.manage | NVKT; không mặc định NVQLTS/NQL/NPT/ADMIN | Cần cho create/edit/pause/resume/end |
| maintenance.progress.read | NVKT/NVQLTS/NQL; không NPT/ADMIN | Cần nếu duyệt progress subset |
| maintenance.inspection.create, maintenance.work.create | NVKT | OUT_OF_SCOPE nghiệp vụ kiểm tra/phát sinh |
| maintenance.work.assign, maintenance.work.cancel, maintenance.work.replace | NVQLTS | OUT_OF_SCOPE thao tác điều phối thủ công |
| maintenance.work.execute, maintenance.result.create | NVKT đúng assignedTo + scope | OUT_OF_SCOPE execution/results |

**BLOCKED:** không có ánh xạ tương đương an toàn trong 34 permissions hiện tại; `asset.read` không cấp quyền manage plan và `asset.update` đang BLOCKED. Cần người dùng/BA duyệt contract extension/version và role/scope ceiling trước thay đổi `permission-contract.json`, `PERMISSIONS`, provisioning/catalog/inventory, OpenAPI và tests; không tự thêm code hoặc grant.

**PROPOSED enforcement:** `loadScopes`/`compileScopes(...).assets` tái sử dụng semantics ALL/DEPARTMENT_TREE/DEPARTMENT/LOCATION_TREE/LOCATION/SELF, loại soft-delete bằng predicate riêng. Query Maintenance qua relation plan.asset/work.asset; không dùng `compileScopes().transactions` nguyên trạng vì đó là AssetTransactionWhereInput. Không lấy createdBy/assignedTo làm quyền sở hữu plan thay asset scope. NPT SELF = current assets.custodian_id, mất current visibility khi chuyển người; không tự cho historical PERSONAL như phiếu bàn giao. Có role đúng vẫn cần grant chain còn hiệu lực, active scope targets và recheck trong transaction; ADMIN kiêm nhiệm chỉ có quyền từ role nghiệp vụ, không tự ALL.

**NEED_CLARIFICATION FR-01 projection:** API `/maintenance/assets` muốn tên/model/department/location/custodian. Source business modules không suy `asset.read` từ quyền đọc phiếu. Cần chốt Maintenance DTO được phép có field nào chỉ từ maintenance.read, field hồ sơ nào cần asset.read riêng/giao scope hoặc redaction. Không tự yêu cầu asset.read cho mọi action hoặc tự trả full hồ sơ ngoài quyền. Thuộc task kết quả sau này, `updateAssetCondition=true` cũng chưa có quyền FR-01 hợp lệ khi asset.update còn BLOCKED.

## 11. Integration Boundaries

| Module | Contract xác nhận và giới hạn |
| --- | --- |
| FR-01 | FK assets.id BIGINT, current lifecycle/condition/deleted_at, scope theo asset. Không copy hồ sơ nhận diện vào bảng plan. Scheduler/calendar chỉ đọc, không đổi condition/lifecycle/department/location/custodian |
| FR-03 Recovery | Thu hồi về IN_STOCK, không RETIRED, không kết thúc plan. Không mở rộng pending-movement overlap trigger thành chặn bảo trì nếu FR-06 chưa quy định |
| FR-03 Retirement | §16.7 yêu cầu chặn IN_PROGRESS, end plan/cancel unstarted atomically. `asset.retirement.create` mới reserved; không có endpoint/service retirement đủ contract. Asset soft-delete ghi history RETIRED không phải chuyển lifecycle RETIRED, lại đang bị contract chặn; không dùng nó như hook nghỉ sử dụng. Extension cần approval riêng |
| FR-07 | Cho lập/xem plan dù repair-open; chỉ start/continue/result sau này phải xác minh trạng thái sửa chữa và recheck. Không tạo bảng repairs hoặc mặc định không có phiếu. Khi triển khai FR-07 cần cùng asset lock để tránh race open-repair/start-work |
| Notification | Chỉ tích hợp sau duyệt mở rộng schema CHECK/type/catalog/service/reference/policy/template/FE navigation; không phát Maintenance qua ALLOCATION giả hoặc insert trực tiếp repository để vượt gate |

**Inventory thông báo theo tài liệu, OUT_OF_SCOPE implementation:**

| Mã nguồn | Trigger / người nhận theo FR-06 §13/16.6 | Occurrence dự kiến từ thiết kế API |
| --- | --- | --- |
| NT-BT-01 | D−7: NVKT assigned; chưa assigned → NVQLTS phụ trách scope | periodId + UPCOMING |
| NT-BT-02 | D: cùng quy tắc pending assignment | periodId + DUE |
| NT-BT-03 | Từ D+1: assigned NVKT + NVQLTS + NQL hợp quyền/scope | periodId + OVERDUE |
| NT-BT-04/05 | Sau assign/change commit: NVKT mới; change thêm NVKT cũ còn quyền | auditId |
| NT-BT-06 | Kết quả cần bổ sung: NVQLTS | resultId |
| NT-BT-07 | Complete hợp lệ: NVQLTS + current NPT | workId |
| NT-BT-08 | Phát hiện hư hỏng: NVQLTS + receiver FR-07 | referralId |

Mỗi occurrence kèm eventType/recipient, active+mapped+permission/scope; không daily repeat, không deadline alerts cho kỳ COMPLETED/NA hoặc nằm trong pause. Event key V1 của Notification hiện gắn asset_transaction header, không đủ cho periodic milestones hoặc nhiều lần đổi assignment trên một work. Cần reference loader/recipient policy riêng; FR-06 chưa chốt account-selection algorithm cho NVQLTS/NQL theo scope nên không bê rule cấm role fanout của bàn giao hoặc tự gửi toàn bộ role. Tài liệu API Word ghi “sau lưu thành công”; atomicity nên dùng cùng caller transaction để chỉ khả kiến sau commit, không HTTP send sau commit. Đây là đề xuất tích hợp tương lai, không scope approval sửa module.

## 12. Test Matrix và evidence thực chạy

### 12.1. Test design — tất cả NOT RUN

Mã M-* là nhãn phân rã review, không thay mã TC06 gốc. Không tạo test source/fixture/cluster trong STEP 01.

| Nhóm | Cases thiết kế / expected | Traceability |
| --- | --- | --- |
| M-CAL-01 calendar | DAY/WEEK, interval>1, giao năm, first k=1; outputs mục 6.2 | FR06-01/03, BR06-06, TC06-01/21, §16.1(a,b) |
| M-CAL-02 end-month | Jan31/Jan30 → Feb clamp → March phục hồi ngày gốc; nhiều tháng | BR06-06, §16.1(c), §16.8(c) |
| M-CAL-03 leap | 2028 nhuận, 2027 thường; Feb29 yearly tới 2032; 2100 không nhuận | BR06-06, §16.1(c), §16.8(c) |
| M-CAL-04 timezone | D−7/D−1/D/D+1; clock tại 16:59:59.999Z/17:00Z; server TZ khác kết quả không đổi | BR06-18, TC06-04–06, §16.1(d,e) |
| M-CAL-05 invalid/budget | Impossible DATE, 0/negative/fraction interval, k=0, overflow và range/occurrence limits | TC06-02, FR06-13, API §3.1/3.6 |
| M-PLAN-01 create | NVKT scoped, valid checklist → plan/revision/audit; duplicate open plan 409, PAUSED cũng chặn duplicate | FR06-01/14, TC06-01/02 |
| M-PLAN-02 validation | duplicate checklist keys, missing label/booleans, actor/status/unknown field, BIGINT overflow; không partial writes | FR06-01/13/14, TC06-02/17/18 |
| M-PLAN-03 edit | Future OPEN + UNASSIGNED/ASSIGNED đổi lịch/snapshot, giữ ID/sequence, audit old/new | FR06-02, BR06-07/15, TC06-07 |
| M-PLAN-04 immutable | Due today/overdue/IN_PROGRESS/COMPLETED không hồi tố; revision stale, date collision/new past date → rollback | TC06-08, §16.2; mapping quyết định trước |
| M-PLAN-05 pause | reason/time/pause row, work chưa bắt đầu canceled và period NA; IN_PROGRESS chặn, không xóa result | FR06-02/14, TC06-26, §16.3 |
| M-PLAN-06 resume | Same anchor/interval, due strictly>resumeDate; không backfill pause; biên cùng ngày; early resume example mục 7 | TC06-26, §16.3; early-resume expected chờ duyệt |
| M-PLAN-07 end/retired | No reopen; RETIRED/deleted không plan mới/generate; recovery giữ plan | BR06-17, TC06-15, §16.7; explicit end open-work rule chờ duyệt |
| M-SCH-01 D−7 | Work PERIODIC/UNASSIGNED đúng asset/period/due/checklist; xa hơn chỉ projection | FR06-04, A-03/06, TC06-22 |
| M-SCH-02 idempotency | Job chạy lặp/khởi động lại/2 worker → một occurrence/work; giữ row IDs và audit hợp lệ | FR06-04/14, TC06-22, §16.1(e) |
| M-SCH-03 canceled | Kỳ từng canceled không được job tạo work lại; partial unique không thay history guard | TC06-25, §16.4(c) |
| M-SCH-04 outage | Nhiều kỳ missed theo approved catch-up; skip pause, NA, retired, ended; giới hạn batch và retry unit lỗi | TC06-22/26, §16.3; DB Word §4 cần duyệt policy |
| M-SCH-05 no side effects | Quá hạn/job không complete kỳ, không đổi condition/lifecycle; snapshot không trôi theo plan mới | BR06-09–11, TC06-05/06/21 |
| M-CON-01 create | Hai transaction tạo plan cùng asset: một open plan, constraint đúng, không audit mồ côi | FR06-14, TC06-18, §16.8(b) |
| M-CON-02 state races | Job vs edit/pause/end/retire; edit vs start; cancel vs job; barriers sau lock, không sleep-race | FR06-02/04/14, TC06-07/15/22/25/26, §16.8 |
| M-DB-01 constraints | Invalid enums/interval, cross-plan revision FK, duplicate sequence/due/live work, second open pause/plan, status metadata | FR06-01/04/14, BR06-13/15, TC06-17/22 |
| M-DB-02 runtime security | Native non-owner/NOBYPASSRLS thực hiện permitted writes/locks; deny client/direct audit UPDATE/DELETE/DDL; default/sequence ACL inventory | FR06-13/14, TC06-14/P05, API §4, DB Word §5 |
| M-DB-03 migration | Fresh #1–#11, upgrade #10→#11; #1–#10 checksums/data/QR UUID/history giữ nguyên; unknown-stage drift fail closed | FR06-14, TC06-18, STEP01 §5/9 |
| M-AUTH-01 roles | NVKT manage đúng grants; NVQLTS/NQL/NPT không manage; ADMIN/no grant deny; kiêm nhiệm không tự ALL | FR06-13, BR06-14, TC06-P01–P05, §12 |
| M-AUTH-02 scope | DEPARTMENT/TREE/LOCATION/TREE/SELF/NULL, asset chuyển custodian, assetId/planId tamper; scoped list/count/details/history | TC06-14/17/P02/P04, §12.1 |
| M-AUTH-03 revoke | Grant/user/scope inactive/revoked/expired, grant-chain thay đổi trước lock; fail closed và rollback | FR06-13/14, §12.1/16.8 |
| M-API-01 contracts | 11 subset ops, strict query/body/date/IDs, cache/envelope/errors, projected null IDs, pagination/no-data | FR06-03/10/11/13, TC06-03/16, API §1–3 |
| M-API-02 projected/progress | Range≤366; không double count projected/materialized; exclude NA, completed once, outstanding=planned−completed | FR06-11, TC06-19/21, API §3.6 |
| M-TX-01 rollback | Inject technical errors sau plan/revision/period/work/audit; không partial state; đúng 409 vs DB/ACL failures | FR06-14, TC06-18, §16.8(b) |
| M-REG-01 regression | Auth/grant scopes, Asset create QR transaction, Allocation/Movement lock flows, Notification existing 9 events, historical manifests | FR06-14, STEP01 §9/11/12 |
| M-FUTURE-01 execution | Repair-open/recheck, PASSED/FOLLOW_UP/REPAIR_REQUIRED, retry/result immutability/replacement thủ công | TC06-09–13/23–25, §16.4/16.5/16.7; OUT_OF_SCOPE triển khai hiện tại |
| M-FUTURE-02 alerts | 8 events/milestones/recipient eligibility/revoke/link isolation, no events on rollback | TC06-20/N01–N10, §13/16.6; OUT_OF_SCOPE emission |

### 12.2. Checks mới đã thực hiện trong STEP 01

| Check | Evidence / kết quả thực tế |
| --- | --- |
| Git local read-only | `git status`, branch/log/rev-parse/diff; HEAD/tracked/index không đổi. Không coi remote-tracking ref cũ là main mới |
| Remote baseline | `git ls-remote origin refs/heads/main refs/heads/feat/notification-module`; GitHub read-only PR/compare/tree APIs xác nhận #19 merged, main mới và 20 paths. Unauthenticated API trả 404; authenticated read thành công, không tạo/sửa remote object |
| Tìm/đọc tài liệu | Repository và remote tree search ban đầu không có FR-06; sau người dùng thêm, đọc đủ 4 files, cả ERD nhúng. Không có FR-07 độc lập |
| Static migration plan | Gọi trực tiếp `loadNotificationMigrationPlan(process.cwd())`: **PASS** names/provider/checksums exact #1–#10; không connect/migrate trong check này |
| Live catalog read-only | Prisma `$transaction` READ ONLY/REPEATABLE READ, statement timeout 10s; `readSecurityProfile` + `readQrCatalog` chỉ đọc, capture tại mục 3.2; history khớp, Maintenance absent; structural tables drift và runtime gap được ghi nhận |
| Runtime/route/permission/scheduler inventory | 34 codes không Maintenance; không backend Maintenance route/model/job; chỉ legacy labels/mock/QR tooling mang chữ maintenance |
| Application tests | **NOT RUN**, không có implementation Maintenance để nghiệm thu. Không chạy migration tests/DB write fixtures/build/lint/full legacy suites trong review chỉ tài liệu |
| Historical Notification/QR evidence | Final review cũ ghi Notification mandatory 282 PASS/0 FAIL/0 SKIP, QR 94 PASS; **không phải kết quả chạy mới của STEP 01**. Permission Admin 5 PASS/9 FAIL giữ nguyên |
| Report/preservation verification | Đủ 14 sections; 21 liên kết nội bộ resolve; không trailing whitespace hoặc secret-pattern finding chưa xử lý trong báo cáo; `git diff --check` exit 0 cho tracked diff rỗng. Báo cáo untracked được kiểm tra whitespace riêng, không suy từ git diff. Hash xác nhận 498 tracked, 429 prior-untracked và cả 4 tài liệu mới giữ nguyên; 434 untracked cuối bước gồm 433 files được bảo toàn và báo cáo mới. Đây không phải full-history secret audit |

Evidence được tóm trong chính báo cáo theo giới hạn chỉ tạo một file, không sinh raw logs/scripts/artifacts mới. Fingerprint catalog ở mục 3.2 là kết quả đọc mới; không phải baseline được phê duyệt. Không có DB fixtures/cluster/server mới cần cleanup.

## 13. Blockers và quyết định cần xác nhận

| ID | Mức / trạng thái | Quyết định cần review |
| --- | --- | --- |
| M-01 | BLOCKED contract | Duyệt 10 proposed permission codes trong API Word hoặc subset 3 code cho kế hoạch/read/progress, exact role/scope ceilings và contract version. Không có code tương đương trong v1.3.0 |
| M-02 | NEED_CLARIFICATION quan trọng | Chốt mapping sequence_no toàn plan ↔ local k từng revision, effective_from inclusive boundary; có cần effective sequence/offset field. Giữ ID/số kỳ và không hồi tố lịch sử |
| M-03 | NEED_CLARIFICATION quan trọng | Chốt early-resume kỳ đã NA/canceled nhưng due sau resume; xử lý overdue chưa bắt đầu lúc pause; biên ngày pause/resume. Không tự revive/replacement |
| M-04 | NEED_CLARIFICATION | Explicit end plan xử lý UNASSIGNED/ASSIGNED/IN_PROGRESS thế nào, có cho edit khi PAUSED, và replay/expectedRevisionNo qua name-only/state transitions |
| M-05 | PROPOSED cần duyệt | Chốt operational catch-up theo DB Word, lower bound/batch/backlog/clock/giờ chạy, service identity và môi trường external scheduler; không cài queue/cron |
| M-06 | BLOCKED foundation scope | Duyệt 7-table proposal (core 6 + inspections FK dependency) hoặc phương án khác; không tự dựng đủ 9 bảng hay bỏ inspection FK |
| M-07 | NEED_CLARIFICATION contract | Allowlist/default date window/cap projected rows, detail history pagination, interval/year bounds, full asset enrichment cần asset.read hay redaction; chốt HTTP asset-missing |
| M-08 | BLOCKED baseline triển khai | Main đã mới hơn local; cần duyệt fetch và tạo branch trực tiếp main mới sau preservation check. Không triển khai trên HEAD Notification cũ |
| M-09 | OUT_OF_SCOPE / future blocker | FR-07 chưa có trustworthy open/closed/recheck contract. Không block lý thuyết calendar/create plan chỉ vì repair-open, nhưng block execution integration sau này |
| M-10 | OUT_OF_SCOPE / approval riêng | Retirement hook FR-03 và 8 Notification events cần phê duyệt mở rộng. Current task không hoàn tất toàn FR06-12 hoặc toàn retirement consistency |
| SEC-03 | BLOCKED giữ nguyên | Dependency/runtime artifact remediation thuộc task riêng; không chạy audit/sửa dependency trong STEP 01 |
| DEP-01 | BLOCKED giữ nguyên | Live owner/BYPASSRLS, không dedicated runtime, policies/ACL/default grants chưa được nghiệm thu; Permission Admin native 5 PASS/9 FAIL, Dedicated Client DEFERRED TO DEP-01 |
| DB-03 | BLOCKED giữ nguyên | Managed recovery/fingerprints/RPO/RTO chưa có evidence đóng. Không migrate/backfill/restore dùng chung |

Blocker thiếu bốn tài liệu ban đầu **RESOLVED_INPUT_PROVIDED** sau người dùng bổ sung; không tiếp tục ghi “chưa đọc được FR-06”. `CONFIRMED` các quy tắc §16 không tự tạo BA_APPROVED/FE_APPROVED/security-profile approval. Các câu hỏi trên là phần chưa được mô tả đầy đủ hoặc cần technical scope approval, không yêu cầu người dùng phê duyệt lại những quy tắc §16 đã nêu rõ.

## 14. Files dự kiến STEP 02 và điểm dừng

Danh sách **PROPOSED, chưa tạo/sửa**; cần chốt nội dung STEP 02 và các quyết định mục 13 trước thực hiện. Không mặc định STEP 02 được phép triển khai toàn bộ Backend.

| Nhóm | Files / thay đổi dự kiến có điều kiện |
| --- | --- |
| Database foundation | `prisma/schema.prisma` thêm model/relations đúng subset được duyệt; `prisma/migrations/<timestamp>_add_maintenance_plan_cycle/migration.sql` dự kiến #11 nếu baseline vẫn #10; giữ nguyên #1–#10 |
| Versioned safety | `prisma/maintenance-deployment-safety.mjs`, manifest Maintenance mới; review renderer/verifier/profile local riêng nếu được duyệt. Không sửa historical manifests hoặc nới chain cũ |
| Schedule/domain | `src/modules/maintenance/maintenance.schedule.ts`, clock/types/constants/schema; không HTTP/Prisma dependency trong pure schedule engine |
| Plan/job layer giai đoạn sau | Maintenance repository/plan service/policy/mapper/controller; server-only scheduler service/runner; chỉ tạo khi STEP tương ứng được duyệt |
| Permissions sau approval M-01 | `src/lib/security/permission-contract.json`, `grants.ts` typed PERMISSIONS và provisioning/catalog tests/docs liên quan; không seed/provision Supabase |
| API giai đoạn sau | Routes trong `src/app/api/maintenance/` theo subset; chưa inspection/assignment/result/notification extensions |
| Tests | `tests/maintenance/` calendar/lifecycle/DB/authorization/HTTP/concurrency fixtures isolated, stage #11 fresh/upgrade/native ACL; regression chỉ dependencies trực tiếp |
| Docs/contracts giai đoạn sau | Maintenance API/database/schedule/authorization/runbook, OpenAPI và Postman dùng shared environment; không credentials/local environment export |
| Approval riêng | FR-03 retirement integration; Notification event/reference extension; FR-07 adapter; ngoài task hiện tại |

**Files thực tế thay đổi bởi agent STEP 01:** chỉ `docs/reports/MAINTENANCE-STEP-01-BASELINE-REVIEW.md`. Bốn tài liệu FR-06 do người dùng bổ sung được bảo toàn. 498 tracked files và 429 untracked ban đầu không bị sửa/xóa; source tree không có staged/modified tracked delta. Baseline aggregate SHA-256 dùng path+NUL+file-content-digest cho sorted paths: tracked `b8a37c3061889733176ca0f09f8186f2b2ed1699e2ae73f1b952016242b12af7`; 429 prior-untracked `80764a4f46bb416f4af466caee69306dea70d0ab2a4ad8cf4a50773bfa28b91a`.

Giữ nguyên historical reports/evidence/DOCX, `.env`, local Postman configuration, dependencies, schema/migrations, security profiles và Frontend. Không tạo scripts/logs mới ngoài báo cáo; không commit/push/PR/merge hoặc tự chuyển STEP 02.

**Trạng thái cuối: MAINTENANCE_STEP_01_BLOCKED_REVIEW_REQUIRED. Dừng để review các quyết định mục 13.**
