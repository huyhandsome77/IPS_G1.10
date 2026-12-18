# Evidence Sprint 5

Kết quả hiện tại: [readiness](../SPRINT-5-FINAL-READINESS-REVIEW.md). Ngày 18/12/2026 người dùng yêu cầu tóm gọn tài liệu/evidence trước khi lưu code lên branch. Giữ summary, TAP cuối, bằng chứng DDL/backup/security và snapshot contract cần cho test. Log lặp, output generate/typegen, build lỗi trung gian, manifest trùng và browser attempts lỗi đã chuyển sang ignored archive cục bộ; không suy ra các lượt đó PASS.

| Nhóm | Bằng chứng chính |
| --- | --- |
| Checkpoint branch | [Scope](SPRINT-5-BRANCH-CHECKPOINT-2026-12-18T16-39-49-952Z/scope.json), [summary](SPRINT-5-BRANCH-CHECKPOINT-2026-12-18T16-39-49-952Z/summary.json) |
| 94 QR + 10 profile regression | [Summary](SPRINT-5-APPROVED-PROFILE-2026-12-18T16-40-14-944Z/summary.json), TAP trong cùng thư mục |
| Quản trị quyền | [21 tests](LOGIN-PERMISSION-UI-2026-12-18T16-41-20-561Z/summary.json), [11 browser checks](LOGIN-PERMISSION-BROWSER-2026-12-18T14-43-28-627Z/summary.json) |
| Migration #9 shared | [Apply/verify](SPRINT-5-MIGRATION9-SUPABASE-APPLY-2026-12-18T14-05-44-251Z/README.md) |
| Backfill chưa apply | [Preflight 16:00](QR-BACKFILL-PREFLIGHT-2026-12-18T16-00-02-015Z/README.md); trạng thái mới hơn: QR_SECURITY_PROFILE_DRIFT trong readiness |
| Newman HTML | [Báo cáo](SPRINT-5-QR-NEWMAN-2026-12-18T11-36-17-107Z/report.html), [summary](SPRINT-5-QR-NEWMAN-2026-12-18T11-36-17-107Z/summary.json) |

Hai browser attempts ban đầu thất bại vì readiness/selector của harness; bản chấp nhận 11 checks PASS được giữ ở trên. Trong checkpoint mới: npm run build dừng ở Prisma generate EPERM/DLL đang dùng, client đã đối chiếu khớp và Next build riêng PASS; legacy HTTP runner 20 FAIL vì không có fixture server, các bộ offline đã chạy riêng 37 PASS. Không chạy lại HTTP legacy vào Supabase hoặc thay assertions để xanh.

Summaries lịch sử giữ nguyên số FAIL/SKIP và có thể nhắc đường dẫn log đã archive; đó là provenance tại thời điểm chạy, không phải tất cả raw files còn được phân phối trong Git. [Danh sách dọn](cleanup.json) lưu path/size/SHA-256 để đối chiếu; bản gốc chỉ còn tại archive cục bộ, không nằm trên remote. Các evidence được giữ không chứng minh deployment sẵn sàng hoặc đóng SEC-03/DEP-01/DB-03.
