# Sprint 5 — Đánh giá sẵn sàng QR tài sản

Cập nhật **18/12/2026**, branch `feat/asset-qr-management`. Người dùng cho phép commit/push để lưu tiến độ và xử lý backfill sau; không tạo PR/merge hoặc triển khai database trong lượt này.

## Trạng thái hiện tại

| Phạm vi | Kết luận |
| --- | --- |
| Implementation QR PA1 | Sẵn sàng review; 94 QR tests PASS, 0 FAIL, 0 SKIP |
| Lưu code lên branch | Người dùng đã cho phép; không đồng nghĩa phê duyệt phát hành |
| Migration #9 | **APPLIED_VERIFIED** trên Supabase, chỉ schema; không cần chạy lại |
| Backfill | **BLOCKED_BEFORE_APPLY** tại `QR_SECURITY_PROFILE_DRIFT`; chưa tạo QR bằng backfill |
| Deployment | **BLOCKED** bởi SEC-03, DEP-01, DB-03 |
| BA | BA-01..05 đã xác nhận nghiệp vụ theo thông tin người dùng; technical AND/giao scope chưa có xác nhận BA riêng |
| FE/ops | Chưa FE_APPROVED; domain production, 05.4/camera/printer và kích thước tem còn cần kiểm chứng |

Hợp đồng hiện hành: [API và phân quyền QR](../api/ASSET-QR-API.md), [quyết định BA](SPRINT-5-G1GO-90-BA-DECISION-LOG.md). Giữ UUID bất biến, atomic POST, minimal resolve bằng assetId, không ADMIN bypass/auto ALL; không mở PA2 hoặc Notification Module. [Lịch sử](SPRINT-5-IMPLEMENTATION-HISTORY.md) phân biệt các mốc đã được thay thế.

## Kiểm thử và giới hạn

| Lượt kiểm chứng | Kết quả thực chạy | Evidence |
| --- | --- | --- |
| QR hiện tại | 94 PASS / 0 FAIL / 0 SKIP | [Tổng hợp](evidence/SPRINT-5-APPROVED-PROFILE-2026-12-18T16-40-14-944Z/summary.json) |
| Hồi quy profile hiện có | 10 PASS / 0 FAIL / 0 SKIP | Cùng tổng hợp QR, ghi riêng ngoài 94 |
| Quản trị quyền/authorization | 21 PASS / 0 FAIL / 0 SKIP | [Tổng hợp](evidence/LOGIN-PERMISSION-UI-2026-12-18T16-41-20-561Z/summary.json) |
| API/Postman offline | 37 PASS / 0 FAIL / 0 SKIP | [TAP](evidence/SPRINT-5-BRANCH-CHECKPOINT-2026-12-18T16-39-49-952Z/api-postman-offline-tests.txt) |
| Lint | Exit 0, 0 errors, 7 warnings thuộc ignored archive | [Log](evidence/SPRINT-5-BRANCH-CHECKPOINT-2026-12-18T16-39-49-952Z/lint.txt) |
| Next production build | PASS, gồm TypeScript; client hiện có khớp schema khi bỏ qua căn chỉnh khoảng trắng | [Log](evidence/SPRINT-5-BRANCH-CHECKPOINT-2026-12-18T16-39-49-952Z/next-build.txt), [kiểm tra client](evidence/SPRINT-5-BRANCH-CHECKPOINT-2026-12-18T16-39-49-952Z/prisma-client-check.json) |
| Profile mới / schema-only trước DDL #9 | 22 / 10 PASS, 0 FAIL, 0 SKIP | [Migration apply](evidence/SPRINT-5-MIGRATION9-SUPABASE-APPLY-2026-12-18T14-05-44-251Z/README.md) |
| Hồi quy FR-01/02/03/Auth lịch sử | Offline 369 PASS/44 SKIP; PostgreSQL 56 PASS/1 SKIP; HTTP authorization 27 PASS, movement 7 PASS; historical migrations 7/11 PASS | [Summary final readiness](evidence/SPRINT-5-FINAL-READINESS/summary.json) |

TAP tính cả nhóm cha; không cộng assertions/requests hoặc SKIP thành PASS. Hồi quy lịch sử không được trình bày thành lần chạy mới. Browser login/quản trị quyền đã kiểm tra 11 tình huống trên Auth/JWKS và PostgreSQL cô lập; không chứng nhận FE QR/camera/printer hoặc Auth Supabase dùng chung.

Lượt checkpoint có hai hạn chế được giữ trong [summary](evidence/SPRINT-5-BRANCH-CHECKPOINT-2026-12-18T16-39-49-952Z/summary.json): `npm run build` thất bại ở Prisma generate do Windows khóa DLL (EPERM), sau đó Next build riêng PASS với client khớp schema; legacy HTTP runner 20 FAIL do không có fixture server tại địa chỉ mặc định. Không tính các lượt này thành PASS. Không dừng process người dùng hoặc dùng Supabase để chạy tests ghi.

## SEC-03 — BLOCKED

- **Nguyên nhân:** Prisma 6.19.3 → @prisma/config → deepmerge-ts 7.1.5; audit production ghi nhận 3 HIGH, 0 CRITICAL. Build/migration tooling vẫn chứa nhánh này.
- **Phương án và kết quả:** sửa kiểm kê nested dependencies; candidate runtime đã được kiểm kê vật lý và 7 smoke tests PASS ngoài repo. Bản cuối 3.948 files/30 package metadata entries, không resolve được Prisma CLI/config/deepmerge/effect/cross-spawn. Đây là prototype export dùng Next internal API, không phải pipeline phát hành đã duyệt.
- **Evidence:** [audit](evidence/SPRINT-5-FINAL-READINESS/audit-production.json), [artifact analysis](evidence/SPRINT-5-FINAL-READINESS/runtime-artifact-analysis.json), [runtime smoke](evidence/SPRINT-5-FINAL-READINESS/runtime-final-smoke.json).
- **Rủi ro còn lại:** chỉ Windows x64/Node 22.23.4 được thử; cold standalone build từng lỗi tải font. Exclusion runtime không vá công cụ build/migration; trace vắng package không đủ chứng minh an toàn.
- **Điều kiện đóng:** duyệt pipeline artifact đúng platform/config, build/hash/SCA/smoke lại và xử lý hoặc chấp nhận có kiểm soát rủi ro tooling. Không tự nâng Prisma major, ép deepmerge major hoặc audit fix --force.

## DEP-01 — BLOCKED

- **Nguyên nhân:** shared runtime còn owner/BYPASSRLS; identities, ACL, policies và managed-service privileges chưa khớp profile mục tiêu.
- **Phương án và kết quả:** người dùng đã duyệt [profile v1 làm mục tiêu](../security/qr-runtime-profile-v1.approval.json), ghim hash [đặc tả gốc](../security/qr-runtime-profile-v1.json). Verifier #8/#9 kiểm tra 17/18 bảng, 48/52 policies, owner/role/membership, ACL bảng/cột/sequence/function, schema/database/defaults; CLI local PASS. Không suy ra target đã được triển khai.
- **Evidence:** [22 profile tests](evidence/SPRINT-5-APPROVED-PROFILE-2026-12-18T14-05-32-873Z/summary.json), [snapshot shared trước #9](evidence/SPRINT-5-APPROVED-PROFILE-2026-12-18T13-24-02-078Z/shared-approved-target-inspection-final.json), [post-#9 SQL để review](evidence/SPRINT-5-APPROVED-PROFILE-2026-12-18T13-24-02-078Z/supabase-review/post-migration-9.sql).
- **Rủi ro còn lại:** thay PUBLIC/default/service_role ACL ảnh hưởng managed services. API quản trị quyền mới dùng Prisma Backend nhưng profile runtime cũ không cấp quyền RBAC mutation; cần review identity riêng/điều chỉnh profile trước cutover. Scope theo người dùng vẫn do Backend kiểm tra.
- **Điều kiện đóng:** review exact SQL/managed-service impact và khả năng admin, chuẩn bị credentials/maintenance/cutover, kiểm chứng non-owner/NOBYPASSRLS trên đúng đích. Không chạy SQL .local.sql trên Supabase hoặc dùng owner làm runtime fallback.

## DB-03 — BLOCKED

- **Nguyên nhân:** trạng thái RLS/ACL shared khác baseline lịch sử; logical restore còn lệch 18 CHECK representations và 14 owner sequence ACL entries trên 7 sequences. Recovery Supabase chưa được xác minh.
- **Phương án và kết quả:** giữ exact fingerprints, không lấy live catalog làm baseline. Physical recovery local bằng pg_basebackup/pg_verifybackup khớp catalog/data/UUID/ACL/sequence và cloned runtime; không chứng minh PITR/provider recovery.
- **Evidence:** [logical recovery](evidence/SPRINT-5-FINAL-READINESS/local-recovery.json), [physical recovery](evidence/SPRINT-5-FINAL-READINESS/physical-recovery.json), [local profile](evidence/SPRINT-5-FINAL-READINESS/local-profile-verification.json).
- **Rủi ro còn lại:** RTO/RPO, managed restore, custom-role credentials và Auth chưa được diễn tập trên đích riêng.
- **Điều kiện đóng:** phương án khôi phục được duyệt và kiểm chứng catalog/data/UUID/ACL/sequence/Auth trên môi trường riêng. Người dùng miễn backup **chỉ cho DDL #9 đã hoàn tất**; không đánh dấu recovery PASS hoặc dùng việc này chặn lại thao tác DDL đã chạy.

## Migration #9 và việc tiếp tục backfill

Migration `20261216000000_add_asset_qr_codes` đã áp dụng nguyên bản **14:05:44–14:06:38 UTC 18/12** bằng guarded schema-only runner. Cả 9 migration hoàn tất/checksum khớp, không rollback; #1–#8 không khác origin/main. [Evidence apply](evidence/SPRINT-5-MIGRATION9-SUPABASE-APPLY-2026-12-18T14-05-44-251Z/README.md) đối chiếu dữ liệu/sequence/security của 17 bảng cũ không đổi, 11 tài sản giữ nguyên và bảng QR mới 0 dòng tại thời điểm đó. service_role kế thừa defaults đã được ghi nhận, không gọi là hardened. Schema-only chỉ dành DDL, không áp dụng cho backfill.

Người dùng đã cho phép backfill 11 tài sản chưa xóa mềm/thiếu QR nếu mọi gate PASS, giữ UUID và dữ liệu nghiệp vụ. [Preflight 16:00](evidence/QR-BACKFILL-PREFLIGHT-2026-12-18T16-00-02-015Z/README.md) ban đầu thiếu dedicated URL/role; sau đó người dùng cấu hình role và chạy tới `QR_SECURITY_PROFILE_DRIFT`. Đối chiếu READ ONLY xác nhận history/checksums đúng. Không tự chạy apply khi profile còn FAIL.

Hướng tiếp tục: triển khai full profile sau review ảnh hưởng toàn hệ thống, hoặc xây dựng profile hẹp riêng cho backfill với verifier/SQL/tests và phê duyệt tương ứng. **Profile hẹp chưa được hiện thực hoặc phê duyệt.** Không bỏ selector/preflight, tự sửa manifest, dùng owner URL hoặc gọi SQL/helper trực tiếp để né gate.

Người dùng chọn [HTTPS localhost chỉ để kiểm thử](evidence/QR-LOCAL-HTTPS-CONFIG-2026-12-18T16-15-29-961Z/decision.json); không phải domain production. Sau khi gates PASS: dry-run → apply → đủ 11 tài sản có QR/không trùng → rerun inserted=0 → kiểm tra metadata/PNG/SVG/resolve tài sản 93. Các kiểm tra sau apply trên shared chưa chạy.

## Quyết định còn cần duyệt

1. Packaging/platform và tooling risk cho SEC-03.
2. Exact runtime/profile SQL, managed-service ACL, identity quản trị và maintenance/cutover cho DEP-01; hoặc phạm vi profile backfill riêng.
3. Recovery managed target, RTO/RPO/Auth/roles cho DB-03.
4. Domain production, màn hình 05.4/đăng nhập quay lại, tem/camera/printer; kích thước 50 × 40 mm vẫn PENDING_UI_REVIEW.

Chỉ lưu code theo yêu cầu mới; không tự đóng blocker hoặc đánh dấu toàn Sprint 5 hoàn thành. [Runbook](../api/ASSET-QR-DEPLOYMENT.md) hướng dẫn vận hành; [mục lục evidence](evidence/README.md) giải thích các kết quả được giữ và việc dọn log trung gian.
