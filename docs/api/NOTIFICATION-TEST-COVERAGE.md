# Notification — test coverage và giới hạn bàn giao

Raw TAP/intermediate attempts và báo cáo STEP lịch sử được giữ **ngoài Git** theo final cleanup, không xóa hoặc sửa. Các archive links trong trang này dẫn đến [evidence index/local-OneDrive](NOTIFICATION-EVIDENCE-INDEX.md); [verification summary](NOTIFICATION-VERIFICATION-SUMMARY.json) là bản gọn được version trong repository. Sau GP-01, focused mock regression và schema/security compatibility được chạy lại riêng, không ghi lại runtime counts lịch sử thành một lượt mới.

Hiện hành ngày 19/12/2026. [Final review](../reports/SPRINT-5-NOTIFICATION-FINAL-REVIEW.md), [API](NOTIFICATION-API.md), [event/quyền](NOTIFICATION-EVENT-AUTHORIZATION-MATRIX.md), [runbook](NOTIFICATION-DEPLOYMENT.md). Kết quả dưới phân biệt **evidence đã có** và **checks mới của STEP 08**; không cộng reruns hoặc historical counts thành một lượt chạy mới.

## Evidence Notification local

Latest runtime verification ở **STEP 07.2**, ngày 19/12, trên Node 22.23.4 / Prisma 6.19.3 / Next 16.4.6 / PostgreSQL 17.12, signed-token local provider và native non-owner runtime. [Registry exact commands/timestamps/exits — lưu local/OneDrive](NOTIFICATION-EVIDENCE-INDEX.md).

| Nhóm | PASS / FAIL / SKIP | Acceptance được phủ |
| --- | --- | --- |
| Core unit + Movement compatibility | 45 / 0 / 0 | Chín definitions/templates; post-state/actor/recipient; invalid/unknown/mismatch rejection |
| Core PostgreSQL | 47 / 0 / 0 | Persisted reference/eligibility, duplicate invariants, concurrent insertion, errors propagate, native privileges |
| Allocation Notification hooks/integration/concurrency/HTTP | 47 / 0 / 0 | Create SUBMIT/default/submit/receipt; no drafts/cancel emissions; same transaction, mapper/storage rollback, retry/concurrency |
| Movement Notification hooks/integration/parity/concurrency/HTTP | 63 / 0 / 0 | Deliver/receipt của TRANSFER/RECOVERY, expectedReceiverId, NOT_RECEIVED PENDING, no reconcile emission, authoritative policy parity, rollback |
| Bốn API unit + HTTP | 37 / 0 / 0 | Bearer/current-user isolation/IDOR, validation/no-body, DTO/envelopes/errors/cache, stable first-read/read-all |
| Schema/migration/security PostgreSQL | 43 / 0 / 0 | Fresh #1–#10, upgrade #9→#10, stage #8/#9, exact chain/catalog/RLS/ACL và drift fail-closed |
| **Notification mandatory** | **282 / 0 / 0** | Gồm parent TAP entries; không bằng 282 API requests |
| Backend Authorization regression | **56 / 0 / 0** | 40 offline + 9 backend-auth PG + 2 auth-rbac PG + 5 location-scope PG |
| Permission Admin validation-only | **19 / 0 / 0** | 10 unit + 9 isolated HTTP; fix STEP 07.2 đã được người dùng nghiệm thu, không nghiệm thu ACL suite |

Tổng required gates STEP 07.2 **357 PASS / 0 FAIL / 0 SKIP**, không phải toàn repository. Existing Permission Admin suite chạy thêm **5 PASS / 9 FAIL / 0 SKIP**, nên toàn bộ latest groups của bước đó là **362 PASS / 9 FAIL / 0 SKIP**. Chín failures gồm tám leaf + một parent; không bị đổi thành PASS hoặc xóa khi realign scope. [Tổng hợp gốc — lưu local/OneDrive](NOTIFICATION-EVIDENCE-INDEX.md).

## QR và business regression liên quan

Evidence STEP 07 giữ nguyên: [báo cáo — lưu local/OneDrive](NOTIFICATION-EVIDENCE-INDEX.md), [runtime registry — lưu local/OneDrive](NOTIFICATION-EVIDENCE-INDEX.md), [QR registry — lưu local/OneDrive](NOTIFICATION-EVIDENCE-INDEX.md).

- **Full QR 94 PASS / 0 FAIL / 0 SKIP** trên fixture stage #10, có production-build HTTP server; metadata/PNG/SVG/resolve, scopes, RETIRED/soft delete và UUID preservation qua business workflows. Không nhầm với 94 deployment/packaging offline entries riêng.
- Allocation business/API/auth/security/location offline **251 PASS**; legacy Allocation PG/concurrency **27 PASS / 1 SKIP**; native legacy auth/backend/location PG **16 PASS**; Movement unit **7 PASS**, Movement PG **13 PASS**. Một phần auth cases được STEP 07.2 chạy lại trong nhóm 56; **không cộng hai lần**.
- Production build STEP 07 **exit 0**, common Prisma mapper **2 PASS**, inbox performance một case **PASS** trên 50.000 rows. Không coi build PASS là full lint PASS hoặc production artifact approved.
- Full STEP 07 vẫn **839 PASS / 9 FAIL / 1 SKIP**, 14 legacy files và hai HTTP scripts NOT RUN. Đây là lịch sử toàn bộ phạm vi thử lúc đó, không được ghi lại thành “all green” sau realignment.

Bàn giao STEP 08 kiểm tra **228 production/schema/security/dependency files** khớp hashes STEP 07 (trừ schema Permission Admin đã sửa/được nghiệm thu STEP 07.2). Không thay Notification source hoặc integration points nên không chạy lại PostgreSQL/business/QR suites. [Source/evidence audit hiện hành — lưu local/OneDrive](NOTIFICATION-EVIDENCE-INDEX.md). Test evidence có giá trị trong phạm vi source/runtime fixture được mô tả, không chứng minh Supabase E2E hoặc workload production.

## Checks mới khi hoàn thiện tài liệu STEP 08

| Check | Kết quả thực chạy |
| --- | --- |
| Notification API + shared OpenAPI/API/Postman contracts | **47 PASS / 0 FAIL / 0 SKIP**, exit 0 |
| Postman sync `--check` | Exit 0, không ghi collection khác |
| Local OpenAPI references / operation inventory | **786 refs** resolve; **58 unique operationIds**, đúng bốn Notification operations và chín events |
| Exact migration plan load | Đúng mười names/checksums, không kết nối DB |

[Raw TAP — lưu local/OneDrive](NOTIFICATION-EVIDENCE-INDEX.md), [exact commands và exits — lưu local/OneDrive](NOTIFICATION-EVIDENCE-INDEX.md). Đây là **contract tests và script simulation**, không là 47 Newman requests lên Backend. Chỉ thay mô tả tag OpenAPI/collection; schema, paths, auth, request bodies và request/assertion scripts giữ nguyên. Git diff/preservation/link/secret-pattern checks ghi riêng trong evidence cuối.

## Coverage gaps tách khỏi Notification local acceptance

| Gap/finding còn giữ | Vì sao không chặn bàn giao local Notification / phần chưa được chứng minh |
| --- | --- |
| Permission Admin PG **5 PASS / 9 FAIL** | Lỗi lock/revoke native privileges của admin provisioning boundary; Notification dùng read authorization policy và credential runtime đã PASS, không gọi grant/revoke service. Không cần mutation Supabase để chứng minh emission. Full hệ thống/DEP-01 vẫn chưa đạt |
| 5 files `tests/api/` NOT RUN: categories-models, create-asset, get-assets, patch-delete-assets, postman-collection-runner | Fixtures dùng pre-RBAC anonymous/global-client assumptions; không sửa assertions/auth để làm xanh. Protected business/QR integration đã phủ paths liên quan Notification, nhưng chưa chứng minh toàn bộ FR-01 CRUD bằng năm legacy files này |
| 2 Movement migration files NOT RUN | Ghim historical port/DB; Notification fresh #1–#10 và #9→#10 đã PASS. Chưa chứng minh mọi historical #6→#8 upgrade scenario bằng hai suites đó |
| 6 QR supplementary profile/recovery files NOT RUN | approved-profile, backfill-profile, physical-recovery, proposed-profile-gate, readiness-profile, schema-only cần historical target/profile adapters. Không là QR lookup/business Notification acceptance; shared profile/recovery vẫn deployment blocker |
| QR standalone-smoke NOT RUN | Chưa có approved standalone release candidate. Build/full QR HTTP đã PASS, nhưng không chứng minh final release packaging hoặc đóng SEC-03 |
| 2 legacy nonowner HTTP scripts NOT RUN | authorization/movement runners ghim database name khác prefix stage #10. Các Notification HTTP/native policy/business tests đã có; không claim hai runners đó PASS |
| 1 legacy CANCEL vs RECEIVED SKIP | Cancellation endpoint scenario chưa được bật/nghiệm thu theo legacy suite. Notification không thêm cancel event; create/submit/deliver/receipt/idempotency/concurrency có dedicated coverage; không tính SKIP thành PASS |
| Full OpenAPI 3.1 meta-schema validation NOT RUN | Không có compatible installed validator; không cài dependency. YAML/ref/response examples/semantic contracts và actual Notification HTTP đã kiểm chứng; vẫn là global tooling/import portability gap, không chứng nhận full spec hợp mọi generator |
| Newman, FE E2E, cross-origin integration NOT RUN | Collection scripts/contracts đã PASS; FE còn mock, detail RECOVERY route cần chốt. Đây là bước tích hợp sau bàn giao, không sửa Backend contract để tương thích mock |
| Frontend lint/revoke dialog | Full lint STEP 07 **3 errors / 1 warning**; dialog dev đã tái hiện ở report riêng. Không nằm trên Backend Notification execution path, không sửa/tắt lint/Strict Mode; giữ task FE riêng |
| SEC-03 / DEP-01 / DB-03 **BLOCKED** | Dependency/artifact, shared runtime/ACL và managed recovery chưa đạt. Không chặn review source local theo N-15, nhưng **chặn tuyên bố production deployment ready** |

Danh sách exact 14 files và hai scripts trong [inventory lịch sử — lưu local/OneDrive](NOTIFICATION-EVIDENCE-INDEX.md), được dẫn lại trong [review hiện hành — lưu local/OneDrive](NOTIFICATION-EVIDENCE-INDEX.md). Chưa chạy không đồng nghĩa không có bug; không bảo đảm full hệ thống chỉ từ Notification suites.

## Known limitations được duyệt cho V1

Server-only RLS dựa Backend recipient predicates; emission eligibility dùng internal account state, không xác minh provider ban từng recipient; Event Key V1 một cycle/header; generic templates và reference ID vẫn hiển thị; offset pagination/deep pages và read-all có giới hạn tải; giữa các requests có thể có thông báo mới. Không queue/realtime/SSE/email/push, retention/delete/backfill/search hoặc event ngoài chín loại đã duyệt. Notification có lỗi kỹ thuật rollback cả business transaction theo thiết kế đồng bộ; không tự nuốt lỗi để duy trì availability.

Kế hoạch **STEP 07.2.1 live grant/revoke CANCELLED**, Dedicated Client **DEFERRED TO DEP-01**. Không còn bước Permission Admin live verification cần làm để nhận bàn giao Notification; không dùng việc hủy kế hoạch để đóng native ACL findings.
