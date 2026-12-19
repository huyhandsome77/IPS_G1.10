# Notification — nơi lưu evidence và hồ sơ lịch sử

Backend Notification STEP 01–08 đã được người dùng nghiệm thu local với trạng thái **NOTIFICATION_BACKEND_COMPLETE_READY_FOR_HANDOVER**. Xem [final review](../reports/SPRINT-5-NOTIFICATION-FINAL-REVIEW.md), [Decision Log](../reports/SPRINT-5-NOTIFICATION-DECISION-LOG.md), [test coverage](NOTIFICATION-TEST-COVERAGE.md) và [verification summary gọn](NOTIFICATION-VERIFICATION-SUMMARY.json).

## Những gì có trong repository sau commit dự kiến

Source, migration #10, canonical catalog/profile local-only, fixtures/tests và sáu guides API/database/event-quyền/FE/deployment/coverage được giữ. Final review, Decision Log, trang chỉ dẫn này và verification summary là bộ tài liệu C7. Summary ghi commands, kết quả, phạm vi, nguồn và checksum của registries lịch sử; **không** thay raw logs thành một lần chạy mới hoặc chứng nhận toàn repository.

GP-01 chỉ sửa ownership probe trong CLI dùng constant `APPLICATION_TABLES`; parameterized helper vẫn hỗ trợ stage #10. Focused regression chạy bằng:

```text
node --test tests/notifications/security-inspection-cli.test.mjs
```

Test này mock database/imports trong memory, không mở connection và không cần raw evidence/DOCX. Schema/security PostgreSQL tests và cấu hình exact isolated target được mô tả tại [database guide](NOTIFICATION-DATABASE.md); không trỏ runner vào Supabase.

## Những gì giữ ngoài Git

Theo final pre-commit cleanup do người dùng duyệt, **428 paths của manifest 531 cũ** không còn là commit candidates: 413 raw evidence files, 12 báo cáo khảo sát/trung gian, hai Git-preparation reports/manifest và DOCX gốc. Chúng **không bị xóa, di chuyển hoặc sửa**; riêng exact commit manifest được cập nhật tại chỗ, bản 531-path cũ được giữ trong Git-preparation review JSON và private archive snapshot. Báo cáo cleanup mới cũng giữ local, không là dependency của source/tests.

Các links trong guides/final review/Decision Log trước đây trỏ tới những hồ sơ đó nay dẫn về trang này. Đây là **archive references**, không phải file bị thiếu cần tạo lại để chạy ứng dụng. Khi clone repository mới, raw logs/historical reports/DOCX sẽ không có sẵn và không có shared download URL được công bố trong PR.

### Vị trí lưu và cách lấy bản gốc

Maintainer hiện giữ bản gốc dưới workspace nằm trong thư mục OneDrive tổ chức:

```text
OneDrive - ut.edu.vn/
  Backup/Desktop/IPS_G1.10/docs/reports/
    evidence/...
    SPRINT-5-NOTIFICATION-STEP-*.md
    SPRINT-5-NOTIFICATION-BASELINE-REVIEW.md
    SPRINT-5-PERMISSION-ADMIN-CURRENT-CONFIG-VERIFICATION.md
    Thiet_ke_Notification_Sprint5_v0.2.docx
```

Trên máy đang review, các file vẫn ở `<workspace>/docs/reports/`. Raw output mới của GP-01/final cleanup nằm ở private `<workspace>/archive/notification-precommit-*/`, được Git ignore. Không đưa đường dẫn local này thành URL giả hoặc deployment dependency. **Chưa kiểm chứng trạng thái đồng bộ cloud/khả năng khôi phục OneDrive**; đây không phải backup/PITR signoff hoặc điều kiện đóng DB-03.

Reviewer cần raw evidence liên hệ maintainer để nhận bản read-only qua kênh chia sẻ được thống nhất; đối chiếu relative path/checksum trong verification summary. Không cần credentials, connection strings hoặc export environment local. Không tự tải/chạy historical SQL experiments.

### Hồ sơ và registries để tra cứu

| Hồ sơ local/OneDrive, tương đối với `docs/reports/` | Nội dung |
| --- | --- |
| `SPRINT-5-NOTIFICATION-STEP-01-ANALYSIS.md`, `SPRINT-5-NOTIFICATION-BASELINE-REVIEW.md` | Khảo sát thiết kế/baseline trước implementation |
| `SPRINT-5-NOTIFICATION-STEP-02-DATABASE-MIGRATION.md` | Review migration/schema/ACL local ban đầu |
| `SPRINT-5-NOTIFICATION-STEP-03-CORE-MODULE.md`, `SPRINT-5-NOTIFICATION-STEP-03.1-REGRESSION-VERIFICATION.md` | Core và regression fixture remediation |
| `SPRINT-5-NOTIFICATION-STEP-04-REST-API.md` | API contract và mapper approval |
| `SPRINT-5-NOTIFICATION-STEP-05-ALLOCATION-HANDOVER-INTEGRATION.md`, `SPRINT-5-NOTIFICATION-STEP-06-MOVEMENT-INTEGRATION.md` | Workflow/integration/Core extension approval |
| `SPRINT-5-NOTIFICATION-STEP-07-FINAL-TESTING.md` | Toàn phạm vi cũ: 839 PASS / 9 FAIL / 1 SKIP, không sửa lại lịch sử |
| `SPRINT-5-NOTIFICATION-STEP-07.1-PERMISSION-ADMIN-SECURITY-DESIGN.md` | Isolated ACL reproduction/design, không phải deployment approval |
| `SPRINT-5-NOTIFICATION-STEP-07.2-PERMISSION-ADMIN-VALIDATION-FIX.md`, `SPRINT-5-PERMISSION-ADMIN-CURRENT-CONFIG-VERIFICATION.md` | Validation fix đã nghiệm thu, live plan đã hủy và dev findings |
| `evidence/NOTIFICATION-STEP-02/`, `NOTIFICATION-STEP-03/`, `NOTIFICATION-STEP-03.1/`, `NOTIFICATION-STEP-04/`, `NOTIFICATION-STEP-05/`, `NOTIFICATION-STEP-06/` | Raw TAP, intermediate FAILs/attempts, manifests và preservation |
| `evidence/NOTIFICATION-STEP-07/verification/test-runs.json` | Core/API/schema/business/contracts commands và counts |
| `evidence/NOTIFICATION-STEP-07/qr/test-runs.json`, `quality/quality-gates.json` cùng cây STEP-07 | Full 94 QR; build/lint/audit evidence và failures giữ nguyên |
| `evidence/NOTIFICATION-STEP-07.1/` | Native probes/disposable SQL experiments; **không** là approved profile hoặc runtime/test input |
| `evidence/NOTIFICATION-STEP-07.2/regression/test-runs.json`, `test-summary.json` cùng cây STEP-07.2 | Latest 282 Notification mandatory; 357 required PASS; Permission Admin 5 PASS / 9 FAIL vẫn tồn tại |
| `evidence/NOTIFICATION-FINAL-HANDOVER/` | STEP 08 contract/sync/source-preservation checks |
| `evidence/NOTIFICATION-GIT-PREPARATION/`, `SPRINT-5-NOTIFICATION-GIT-PREPARATION.md`, `SPRINT-5-NOTIFICATION-COMMIT-FILES.md` | Inventory/GP-01 trước fix và manifest history; manifest local hiện được tinh gọn |
| `evidence/PERMISSION-ADMIN-CURRENT-CONFIG-VERIFICATION/` | Dev Auth/RBAC/read-only/invalid-input và dialog reproduction |

## Ranh giới dependency và readiness

Historical evidence không được import/read như fixture runtime trong exact proposed commit set. Test fixtures tạo dữ liệu/evidence mới trên môi trường cô lập qua guards hiện hành; không tải SQL/logs cũ để làm xanh test. Canonical `prisma/*manifest*.json`, `docs/security/notification-runtime-profile-v1.json` và local SQL template **vẫn được commit** vì là dependencies thật, không bị nhầm với disposable SQL experiments.

Permission Admin vẫn **5 PASS / 9 FAIL**, Dedicated Client **DEFERRED TO DEP-01**; FE lint/dialog và legacy gaps giữ nguyên. **SEC-03/DEP-01/DB-03 vẫn BLOCKED.** Giảm raw logs trong Git không chuyển FAIL/SKIP/NOT RUN thành PASS hoặc production deployment approval.
