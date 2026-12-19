# Sprint 5 — Lịch sử QR tài sản

Bản rút gọn ngày 18/12/2026. Trạng thái hiện tại nằm ở [readiness review](SPRINT-5-FINAL-READINESS-REVIEW.md); hợp đồng sử dụng ở [API và phân quyền QR](../api/ASSET-QR-API.md). Tài liệu lịch sử không phải phê duyệt deployment.

## Các mốc kiểm chứng

| Mốc | QR PASS / FAIL / SKIP | Evidence |
| --- | --- | --- |
| Implementation 16/12 | 45 / 0 / 0 | [Summary](evidence/SPRINT-5/summary.json) |
| Final review 16/12 | 51 / 0 / 0 | [Summary](evidence/SPRINT-5-FINAL/summary.json) |
| Authorization 17/12 | 85 / 0 / 0 | [Summary](evidence/SPRINT-5-QR-AUTHORIZATION/summary.json) |
| Security readiness 17/12 | 85 / 0 / 0 | [Summary](evidence/SPRINT-5-READINESS/summary.json) |
| BA update 18/12 | 94 / 0 / 0 | [Summary](evidence/SPRINT-5-BA-DECISIONS/summary.json) |
| Final readiness 18/12 | 94 / 0 / 0 | [Summary](evidence/SPRINT-5-FINAL-READINESS/summary.json) |
| Checkpoint branch 18/12 | 94 / 0 / 0 | [Summary](evidence/SPRINT-5-APPROVED-PROFILE-2026-12-18T16-40-14-944Z/summary.json) |

TAP có cả nhóm cha; không cộng assertions hoặc SKIP thành PASS. Offline 369 PASS/44 SKIP, PostgreSQL 56 PASS/1 SKIP, historical migrations 7/11 PASS ghi riêng. Kết quả cũ được giữ đúng thời điểm; log trung gian đã được dọn theo yêu cầu mới và có bản sao cục bộ, xem [mục lục evidence](evidence/README.md).

<a id="implementation-pa1"></a>
<a id="final-review"></a>

## Implementation và review 16/12

Branch từ origin/main, baseline `400fc7e61f66743c7f1d99ac05d915872b16e32f`. Migration #9 thêm QR UUID v4 bất biến, UNIQUE asset/token, FK RESTRICT, RLS và insert/immutable guards. POST ghi asset/QR/specs/history nguyên tử. Helper SECURITY INVOKER khóa asset, ON CONFLICT không đổi QR cũ; retry tối đa 3 lần chỉ khi token collision PQR01. Backfill mặc định dry-run, dedicated URL/tuple/apply guards, keyset/max-ID watermark; không ghi trạng thái hoặc lịch sử tài sản.

Review sửa cross-spawn/effect bằng patch tương thích, race xóa mềm, catalog fingerprints, lỗi mapping sau commit và header POST. SEC-03/deepmerge, runtime owner/BYPASSRLS và recovery/catalog drift chưa đóng. Metadata/image chỉ dùng asset.read trong bản đầu đã được thay thế bằng hai quyền ngày 17/12.

<a id="authorization"></a>

## Authorization 17/12

Contract 1.2.0 → **1.3.0**, chỉ thêm asset.qr.read/ceiling NVQLTS (alias ASSET_MANAGER), không asset.qr.print hoặc ADMIN bypass. [Snapshot contract cũ](evidence/SPRINT-5-QR-AUTHORIZATION/permission-contract-before.json) được giữ vì test dùng trực tiếp; FR-01/02/03 được bảo toàn. Metadata/image dùng giao hai scope hiện tại; resolve chỉ asset.read; POST luôn tạo QR nhưng chỉ trả data.qr khi đủ quyền/scope, mapping trước commit.

Thêm 34 authorization tests vào 51 QR tests, tổng 85. Bao phủ ADMIN/dual-role, grant revoke/expiry, giao scope/LOCATION, chuyển phạm vi, UUID bất biến, provisioning idempotent và conditional POST. Kiểm thử ghi chỉ trên PostgreSQL cô lập; kết quả đầy đủ trong summary theo mốc. Chi tiết contract/cấp quyền/FE đã gộp vào API QR, không duy trì báo cáo authorization riêng.

<a id="security-readiness"></a>

## Security readiness 17–18/12

Thêm opt-in standalone, packaging inventory vật lý, security inspector/verifier và profile local tách owner/migration/runtime/provisioner/backfill. 18 bảng/52 policies; role không owner/NOBYPASSRLS, row lock được phép nhưng UPDATE nghiệp vụ ngoài scope bị chặn. Logical restore giữ data/UUID nhưng lệch CHECK/sequence ACL; physical recovery local bổ sung sau đó không chứng minh Supabase/PITR.

Ngày 18/12 người dùng duyệt v1 làm cấu hình mục tiêu; CLI profile-aware #8/#9 và SQL generator được kiểm thử, không tự triển khai shared. Sau khi người dùng thu hẹp sang DDL và miễn backup riêng, #9 **APPLIED_VERIFIED** lúc 14:06 UTC; 17 bảng cũ/11 tài sản giữ nguyên, chưa backfill/runtime cutover. SQL local giữ localhost guards; không dùng maintenance-8 trên shared đã ở #9. SEC-03, DEP-01, DB-03 vẫn BLOCKED.

<a id="ba-update"></a>

## Quyết định BA 18/12

Người dùng cung cấp xác nhận của BA Nguyễn Thùy Linh cho BA-01..05; [Decision Log](SPRINT-5-G1GO-90-BA-DECISION-LOG.md) là bản tóm tắt có thẩm quyền ghi nhận phạm vi. Thêm 8 tình huống RETIRED/05.4 và 1 nhóm cha, tổng **94**. UUID giữ nguyên, đủ quyền mới tra cứu/in, ngoài scope/xóa mềm 404; QR không cấp quyền FR-02/03. Không suy ra retirement workflow, Notification Module, FE/camera/printer đã được triển khai/kiểm thử.

<a id="document-cleanup"></a>

## Tài liệu nguồn và dọn gọn

Giữ hai DOCX nguồn vì còn dùng đối chiếu quyết định nghiệp vụ, không chỉnh nội dung hoặc nhân bản thêm:

| Nguồn | Bản đọc thường ngày / nội dung tóm tắt |
| --- | --- |
| [G1GO-90 FE–BE](G1GO-90_TongHop_ChotGiaiPhapKyThuat_QRCode_FE_BE.docx) | PA1/UUID bất biến, API/ảnh/resolve, đăng nhập-quay lại/in-quét và 5 điểm BA cần chốt; dùng [Decision Log](SPRINT-5-G1GO-90-BA-DECISION-LOG.md) và API QR cho kết luận hiện hành |
| [Thiết kế Sprint 4 v1.1](Thiet_ke_API_Quan_ly_bien_dong_thiet_bi_Sprint4_v1.1.docx) | Thiết kế điều chuyển/thu hồi/state machine/phạm vi; dùng [bàn giao FE](../api/SPRINT-4-FRONTEND-HANDOVER.md) và OpenAPI cho API hiện tại |

Tên migration/biến/script và FK trong DOCX QR có đề xuất khác source: giữ `20261216000000`, `ASSET_QR_BASE_URL`, `backfill-asset-qr.mjs`, FK UPDATE RESTRICT. BA nghiệp vụ không tự thay quyết định kỹ thuật.

Đã gộp các báo cáo QR implementation/final review/security readiness/BA update/authorization implementation vào bản này và readiness review; phân quyền API gộp vào API QR. Xóa nháp QRCode_PA1_API.docx trước đó vì route assetCode/quyền tem đã bị thay thế (SHA-256 `08ced61ec10fe750c8dadea40fb9b50ea40aab9c5bfd366917e1821f7a891e8d`). Giữ báo cáo Sprint 4 ngoài phạm vi QR vì còn ghi migration/authorization/deployment riêng.

Bản trước dọn nằm trong ignored `archive/document-cleanup-20261218/` và `archive/pre-push-doc-cleanup-20261218/`. Người dùng sau đó yêu cầu dọn cả evidence: chỉ giữ kết quả cuối/summary/bằng chứng cần review trong Git, archive log trung gian cục bộ; không biến FAIL/SKIP thành PASS.
