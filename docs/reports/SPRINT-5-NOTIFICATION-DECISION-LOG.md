# Sprint 5 — Notification: Decision Log N-01–N-09

Ngày ghi nhận: **19/12/2026, Asia/Bangkok**. Nguồn: người dùng xác nhận trực tiếp trong hội thoại, gồm lựa chọn N-08 và văn bản “XÁC NHẬN QUYẾT ĐỊNH KỸ THUẬT — NOTIFICATION SPRINT 5”. Đây là technical approval cho phạm vi nêu dưới, không tự ghi BA/FE/deployment approval mới.

| ID | Quyết định đã chốt | Trạng thái/phạm vi |
| --- | --- | --- |
| N-01 | QR PR #18 đã merge. Tạo `feat/notification-module` trực tiếp từ main mới nhất, không stacked branch | **APPROVED / EXECUTED**: `origin/main` và HEAD khi tạo branch là `b17a194e13e3b19657e124aa4110eb6814e797ee`; migration cuối #9, chín SQL nguyên bản |
| N-02 | Key `{referenceType}:{headerId}:{eventType}:V1`, headerId là PK asset_transactions, sinh từ dữ liệu đã lưu; UNIQUE(recipient_id,event_key), INSERT ON CONFLICT đúng cặp DO NOTHING, không nuốt lỗi khác hoặc đổi bản ghi cũ | **APPROVED** cho một chu kỳ hiện tại. Không ledger/version column/history giả, không timestamp/random UUID. Reopen/redelivery nhiều chu kỳ phải review occurrence mới; không đổi state machine hoặc idempotency business API |
| N-03 | Bật ALLOCATION_HANDOVER_PENDING → item.toCustodianId khi create SUBMIT hoặc submit DRAFT; ALLOCATION_RECEIVED/NOT_RECEIVED → createdBy; không thông báo create/patch DRAFT | **PARTIALLY APPROVED**: ba event FR-02 được duyệt. Schema có thể định nghĩa sáu TRANSFER/RECOVERY event nhưng emission vẫn **PENDING_BUSINESS_CONFIRMATION**; không cản STEP 02. Không thêm cancel/reconcile/location-change/reopen/redelivery event |
| N-04 | Pending yêu cầu read + receive của đúng nghiệp vụ; result yêu cầu read. Dùng grant chain/ceiling/Data Scope FULL/PERSONAL hiện hành. Creator đổi role nhưng còn quyền đọc hợp lệ vẫn nhận | **APPROVED**. Đúng designated receiver/createdBy; không asset.read bắt buộc chung, fanout, ADMIN bypass, cấp quyền hoặc thay recipient. Ineligible dự kiến → skip/reason an toàn; lỗi kỹ thuật → rollback toàn transaction. Bốn inbox API authenticated self-access, không permission mới; mở phiếu kiểm tra lại quyền |
| N-05 | Recipient tồn tại, isActive=true, authUserId khác null và đủ quyền/scope; trạng thái nội bộ là nguồn eligibility V1 | **APPROVED WITH KNOWN LIMITATION**: không chứng minh recipient không bị Supabase ban. Không network/Auth Admin/service-role secret/cột mới trong transaction; inbox caller vẫn qua resolver/provider checks hiện hữu. Lifecycle sync là scope riêng |
| N-06 | Versioned chain/catalog/profile cho stage #8/#9/#10; giữ nguyên SQL/checksums/historical manifests/evidence, exact checks, drift fail closed. #10 add_notifications sau #9 | **APPROVED FOR LOCAL IMPLEMENTATION AND TESTING**. Fresh #1–#10 và upgrade #9→#10 trên PostgreSQL cô lập. Legacy QR runner chưa hỗ trợ #10 phải dừng an toàn; không chạy lại #9/backfill, không mở rộng QR approval hoặc migrate shared |
| N-07 | Server-only dedicated non-owner/NOSUPERUSER/NOBYPASSRLS runtime, không membership đến owner; ENABLE RLS, runtime policies true phù hợp trust boundary | **APPROVED FOR LOCAL IMPLEMENTATION AND TESTING**. Runtime chỉ SELECT/INSERT, UPDATE(read_at), sequence USAGE. Không UPDATE cột khác, DELETE/TRUNCATE/DDL/GRANT OPTION, PUBLIC/anon/authenticated access, provisioner/backfill access, SECURITY DEFINER hoặc per-user SQL context. Kiểm tra inherited/default/service_role ACL; không đổi managed privileges ngoài scope. Backend thực thi recipient isolation, SQL RLS này không tự cách ly end-user |
| N-08 | Giữ Backend contract v0.2 với hiệu chỉnh STEP 01: BIGINT strings, eventType/readAt/referenceType/referenceId, helpers/envelopes hiện hành | **APPROVED — technical contract**. UI main đang mock; FE chuyển sang API ở bước riêng, không sửa FE STEP 02; không coi là FE_APPROVED |
| N-09 | Generic templates, giữ event/reference IDs, không redaction referenceId V1; không suppress self-notification, giữ thông báo cũ sau revoke nhưng API đích kiểm tra quyền lại | **APPROVED**. Không asset name/value/location/refusal reason/PII/token/notes/arbitrary URL trong content. Không DELETE API/retention/cron/soft-delete/backfill Notification. Phân loại bảo mật khác cho referenceId cần review trước release |

## Mapping kỹ thuật N-04

| Event group | Pending | Result |
| --- | --- | --- |
| ALLOCATION | asset.handover.read + asset.handover.receive | asset.allocation.read |
| TRANSFER | asset.transfer.read + asset.transfer.receive | asset.transfer.read |
| RECOVERY | asset.recovery.read + asset.recovery.receive | asset.recovery.read |

Mapping FR-03 được duyệt kỹ thuật; không bật emission cho sáu event chưa được xác nhận nghiệp vụ. Backend phải đánh giá quyền xem đúng phiếu gồm FULL/PERSONAL, không suy từ role/department hoặc grant đọc asset chung.

## Nội dung được duyệt N-09

| Title | Message |
| --- | --- |
| Phiếu chờ tiếp nhận | Bạn có phiếu bàn giao chờ tiếp nhận. |
| Đã tiếp nhận tài sản | Phiếu bàn giao đã được xác nhận tiếp nhận. |
| Chưa tiếp nhận tài sản | Phiếu bàn giao được xác nhận chưa tiếp nhận. |

## Phạm vi STEP 02 và blockers

Chỉ schema/migration/profile/safety tooling và tests database local cần thiết, cùng báo cáo review. **Không Notification Service/API/business hooks**, không Frontend/env/Supabase, không sửa SQL lịch sử, không commit/push/PR; hoàn tất và dừng, không STEP 03.

SEC-03, DEP-01, DB-03 **vẫn BLOCKED** theo [readiness QR](SPRINT-5-FINAL-READINESS-REVIEW.md). Approval local không đóng rủi ro dependency/runtime owner/recovery, không phê duyệt SQL/profile trên Supabase. [STEP 01 — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md) và [baseline review — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md) giữ nguyên kết quả khảo sát lịch sử; Decision Log này ghi nhận xác nhận mới thay cho trạng thái pending kỹ thuật tại các mốc đó. DOCX gốc giữ nguyên.

## Addendum STEP 06 — cập nhật nghiệp vụ N-03

Nguồn: người dùng cung cấp văn bản **“STEP 06 — NOTIFICATION TRANSFER & RECOVERY INTEGRATION”** ngày 19/12/2026 và xác nhận BA đã duyệt trigger/recipient của sáu events dưới đây. Không có bằng chứng cuộc họp/chữ ký mới được tạo. Bảng N-03 và mapping ở trên được giữ như lịch sử quyết định ban đầu; addendum này thay thế trạng thái **PENDING_BUSINESS_CONFIRMATION** của sáu events về mặt nghiệp vụ hiện tại.

Trạng thái nghiệp vụ: **BUSINESS_APPROVED**. STEP 01–05 được người dùng phê duyệt local; STEP 06 được giao triển khai local, không phải deployment approval.

| Event | Trigger / post-state đã duyệt | Recipient persisted |
| --- | --- | --- |
| TRANSFER_HANDOVER_PENDING | Deliver DRAFT → PENDING, receipt null | header.expectedReceiverId; phải khớp item.toCustodianId theo invariant điều chuyển |
| TRANSFER_RECEIVED | Receipt PENDING → COMPLETED / RECEIVED | header.createdBy |
| TRANSFER_NOT_RECEIVED | Receipt PENDING/null → PENDING/NOT_RECEIVED, chờ đối chiếu | header.createdBy |
| RECOVERY_HANDOVER_PENDING | Deliver DRAFT → PENDING, receipt null | header.expectedReceiverId; không lấy item.toCustodianId khi null |
| RECOVERY_RECEIVED | Receipt PENDING → COMPLETED / RECEIVED | header.createdBy |
| RECOVERY_NOT_RECEIVED | Receipt PENDING/null → PENDING/NOT_RECEIVED, chờ đối chiếu | header.createdBy |

Actor là authenticated internal user thực hiện deliver/receipt. Reference là PK `asset_transactions.id`; Event Key V1, N-04/N-05/N-07/N-09 và Permission Contract 1.3.0 giữ nguyên. Không emit create/edit DRAFT, cancel, location-change, reconcile, failed request hoặc retry bị state machine từ chối. NOT_RECEIVED không tự chuyển CANCELLED, không giải phóng responsibility lock; reconcile giữ nghiệp vụ hiện hành và không phát thêm event.

**Phân biệt approval và implementation:** source Core tại baseline thực tế chỉ cho phép ba ALLOCATION events; chưa có recipient/state adapter và sáu template mappings cho Movement. Sáu events mới **chưa IMPLEMENTED / chưa VERIFIED_LOCALLY**. [Báo cáo STEP 06 — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md) ghi nhận chênh lệch và đề xuất mở rộng Core tối thiểu để review theo mục 10/17 của yêu cầu. Chưa tự mở rộng Core hoặc gắn Movement hooks khi phạm vi sửa Core đang chờ duyệt.

SEC-03, DEP-01 và DB-03 tiếp tục **BLOCKED**. Không FE_APPROVED, không Supabase/profile/migration/backfill/provisioning, không commit/push/PR/merge; không tự chuyển STEP 07.

## N-10 — MOVEMENT_NOTIFICATION_CORE_EXTENSION

**APPROVED_LOCAL_IMPLEMENTATION**, nguồn: văn bản “STEP 06 — CORE EXTENSION REVIEW APPROVAL” do người dùng cung cấp ngày 19/12/2026. Core ALLOCATION-only là baseline chủ đích; sáu compatibility FAIL được bảo toàn tại `evidence/NOTIFICATION-STEP-06/pre-core-review/`, không đổi lịch sử thành PASS.

Được mở rộng đúng sáu file `notification.types.ts`, `notification.events.ts`, `notification.repository.ts`, `notification.policy.ts`, `notification.service.ts`, `notification.templates.ts`: approved subset chín events, expectedReceiverId trong persisted projection/type, explicit Movement state/recipient validator, MovementPolicy dispatch và sáu generic mappings. Giữ approved-event gate, ALLOCATION validators/templates/permissions/skip/rollback/idempotency và API/DTO/schema/Event Key V1.

Sáu mappings được duyệt: TRANSFER/RECOVERY HANDOVER_PENDING dùng “Phiếu chờ tiếp nhận” / “Bạn có phiếu bàn giao chờ tiếp nhận.”; RECEIVED dùng “Đã tiếp nhận tài sản” / “Phiếu bàn giao đã được xác nhận tiếp nhận.”; NOT_RECEIVED dùng “Chưa tiếp nhận tài sản” / “Phiếu bàn giao được xác nhận chưa tiếp nhận.”. Không interpolation dữ liệu nghiệp vụ.

**Core gate phải đạt trước Movement hooks**: sáu compatibility tests giữ nguyên phải PASS; positive/negative Core và real MovementPolicy parity; đầy đủ ALLOCATION/Core/API/schema regression được yêu cầu; Prisma validate/generate, typecheck/lint và scope preservation. Khi đạt, tự tiếp tục STEP 06 tại deliverTransfer/deliverRecovery/confirmReceipt, không hook wrappers; nếu phát hiện lỗi ngoài phạm vi thì dừng phần liên quan để review.

Được sửa MovementService tại integration points sau gate, tests/fixtures/docs/evidence tương ứng. Không sửa AllocationService, MovementPolicy/Authorization Engine, Notification schema/mapper/REST API, common Prisma mapper, migrations #1–#10, dependencies, Frontend hoặc .env. Không shared writes, không Git mutations, không STEP 07. Đây **không phải deployment approval**; SEC-03/DEP-01/DB-03 giữ BLOCKED.

## Addendum STEP 07.1 — ghi nhận các approval test-only đã thực hiện ở STEP 07

Ngày ghi nhận **19/12/2026**. Nguồn là ba câu trả lời phê duyệt trực tiếp của người dùng trong hội thoại STEP 07; addendum bổ sung phần còn thiếu của log, không tạo approval mới hoặc thay đổi N-01–N-10/historical evidence.

| ID | Nội dung người dùng đã duyệt | Giới hạn và kết quả đã ghi nhận |
| --- | --- | --- |
| N-11 | “Duyệt patch fixture test-only theo phạm vi nêu trên”: isolated opt-in cho `tests/permission-admin/permission-admin.test.mjs`, exact host/port/data_directory, stage #10, owner seed tách business credential theo profile, không owner fallback | **APPROVED_LOCAL_TEST_ONLY / EXECUTED_STEP_07**. Giữ assertions, production ACL/authorization nguyên. Suite thực chạy 5 PASS / 9 FAIL, không được suy ra Permission Admin đã PASS hoặc profile mới được duyệt |
| N-12 | “Duyệt sửa riêng timestamp cleanup của test”: cleanup PG-AUTHZ-05 tại `tests/allocation/backend-authorization-postgres.test.mjs` dùng parameterized `GREATEST(created_at, statement_timestamp())` | **APPROVED_LOCAL_TEST_ONLY / EXECUTED_STEP_07**. Giữ assertions/source/migration; lượt cuối backend-auth PG 9 PASS. Không mở rộng thành thay timestamp logic production |
| N-13 | “Duyệt adapter test-only QR cho fixture stage #10”: explicit opt-in trong `tests/asset-qr/fixture.mjs`, exact loopback host/port/database và cluster fingerprint, runtime non-owner | **APPROVED_LOCAL_TEST_ONLY / EXECUTED_STEP_07**. Tests/assertions/profile renderer/production source nguyên; full 94 QR entries PASS. Không bỏ deployment target guard hoặc cho phép shared writes |

STEP 07.1 được giao **security architecture review và disposable local experiments**, không phải approval triển khai remediation. Candidate identity/ACL/RLS ở STEP 07.1 là **NOT_APPROVED**. Người dùng chấp nhận bàn giao báo cáo STEP 07 nhưng **không nghiệm thu Final Verification**: `FINAL_VERIFICATION_BLOCKED_REVIEW_REQUIRED`; SEC-03/DEP-01/DB-03 vẫn BLOCKED. Không FE/deployment approval, không STEP 07.2 hoặc STEP 08.

## N-14 — PERMISSION_ADMIN_REMEDIATION_SCOPE_REVISION

**APPROVED_LOCAL_IMPLEMENTATION_ONLY**, nguồn: văn bản **“STEP 07.2 — PERMISSION ADMIN VALIDATION REMEDIATION”** do người dùng cung cấp ngày 19/12/2026, sau báo cáo xác minh Backend hiện hành.

Dedicated Permission Admin Identity/Prisma Client và composite security profile **DEFERRED TO DEP-01**, không triển khai phương án B như bản vá HTTP 500 hiện tại. Root cause đã xác minh trên dev là validation `BigInt` ném SyntaxError với invalid ID; isolated PostgreSQL ACL failures P2010/42501 vẫn **UNRESOLVED**, không gộp hai nguyên nhân hoặc nghiệm thu suite PG.

Chỉ duyệt minimal fix `src/modules/permission-admin/permission-admin.schema.ts` và regression tests liên quan: canonical positive BIGINT string trước conversion, giữ max 9223372036854775807, không trim/coerce/normalize, invalid ID trả 400 VALIDATION_ERROR với envelope/field mapping cũ; không global SyntaxError mapping hoặc đổi authorization/Role Ceiling/Data Scope/API contract. Chạy required schema/unit/isolated HTTP/Backend Authorization/Notification mandatory/Prisma/typecheck/changed-lint/diff gates và báo cáo riêng known failures.

Frontend dialog Thu hồi tại PermissionsPanel **assigned separately to FE owner** để kiểm tra dev Strict Mode và production; không sửa Frontend hoặc tắt Strict Mode trong STEP 07.2. **Valid shared grant/revoke mutation NOT APPROVED**: chỉ cho phép safe login/read/invalid-input verification nếu cần và chuẩn bị exact narrow-scope existing NVQLTS test plan để duyệt sau; không ALL, role assignment hoặc user-role mutation.

Không tạo DB identity/client mới, thay ACL/RLS/profile/deployment guard, sửa Permission Contract 1.3.0/Prisma schema/migrations #1–#10, tạo #11, sửa Notification logic/Frontend/dependencies/.env, ghi Supabase business data hoặc Git mutations. Historical evidence STEP 07/07.1 giữ nguyên. SEC-03/DEP-01/DB-03 vẫn **BLOCKED**. Khi required validation gates đạt, chỉ đề xuất **PERMISSION_ADMIN_VALIDATION_FIX_READY_FOR_REVIEW**; không Final Verification COMPLETE, không tự chuyển STEP 07.3 hoặc STEP 08.

## N-15 — NOTIFICATION_SCOPE_REALIGNMENT_AND_FINAL_HANDOVER

Nguồn: văn bản **“NOTIFICATION SPRINT 5 — SCOPE REALIGNMENT & FINAL HANDOVER”** do người dùng cung cấp ngày 19/12/2026. **STEP 07.2 validation fix ACCEPTED**. Kế hoạch **STEP 07.2.1 live grant/revoke CANCELLED**, không còn pending proposal cần thực hiện trong Notification; đề xuất tại báo cáo/evidence STEP 07.2 được giữ nguyên như lịch sử, không là approval mutation.

**APPROVED_DOCUMENTATION_AND_LOCAL_REVIEW_SCOPE**: rà soát Notification schema/migration #10, Core, bốn API, chín events và integrations, recipient authorization, atomicity/rollback/idempotency/concurrency, contracts và QR/business regression liên quan; hoàn thiện STEP 08 docs/handover nếu không còn direct local Notification blocker. Không chạy lại toàn bộ legacy suites không có tác động trực tiếp; coverage gaps phải giải thích riêng, không biến FAIL/SKIP/NOT RUN thành PASS.

Dedicated Permission Admin Identity/Client và composite profile tiếp tục **DEFERRED TO DEP-01**, không triển khai trong task này. Permission Admin isolated suite vẫn **5 PASS / 9 FAIL**; Frontend lint/revoke dialog, legacy regression gaps và SEC-03/DEP-01/DB-03 được ghi riêng thành debt/deployment work, không xóa hoặc tự đóng.

Không sửa Permission Admin thêm, Frontend, migrations, dependencies, security profiles hoặc .env; không mở rộng nghiệp vụ, ghi Supabase hoặc commit/push/PR/merge. Historical reports/evidence và DOCX giữ nguyên. Nếu đủ acceptance local, chỉ **đề xuất** `NOTIFICATION_BACKEND_COMPLETE_READY_FOR_HANDOVER`; không suy thành người dùng đã nghiệm thu Notification cuối, toàn hệ thống vượt Final Verification, FE_APPROVED hoặc production deployment ready. [Final review hiện hành](SPRINT-5-NOTIFICATION-FINAL-REVIEW.md) ghi kết luận và điểm dừng.

## N-16 — NOTIFICATION_FINAL_ACCEPTANCE_AND_GIT_PREPARATION

Nguồn: văn bản **“NOTIFICATION SPRINT 5 — FINAL ACCEPTANCE & GIT PREPARATION”** do người dùng cung cấp ngày 19/12/2026. Người dùng **nghiệm thu** `SPRINT-5-NOTIFICATION-FINAL-REVIEW.md`, chốt trạng thái local chính thức **NOTIFICATION_BACKEND_COMPLETE_READY_FOR_HANDOVER** và xác nhận STEP 01–08 hoàn thành trong phạm vi Backend Notification. Báo cáo final review và evidence lịch sử giữ nguyên theo thời điểm bàn giao; addendum này ghi nhận acceptance mới, không sửa lại lịch sử từ “đề xuất” thành “đã duyệt”.

Chỉ được kiểm tra working tree/diff/untracked, phân loại exact commit files/exclusions, kiểm tra credentials/artifacts và dependency, đề xuất Conventional Commits cùng PR title/description. **Không stage/commit/push/PR/merge**, không production/FE changes, Dedicated Client, live grant/revoke, profile/migration/dependency changes hoặc Supabase writes. Hoàn thành [Git preparation — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md) rồi dừng để người dùng xác nhận. Acceptance local không là approval thực thi Git hoặc triển khai shared.

SEC-03/DEP-01/DB-03 vẫn **BLOCKED**. Permission Admin isolated **5 PASS / 9 FAIL**, Dedicated Client **DEFERRED TO DEP-01**, FE findings và legacy coverage gaps giữ nguyên. Findings mới nếu có trong diff review phải báo riêng, không tự sửa source hoặc dùng acceptance này để đóng rủi ro toàn hệ thống.

## N-17 — GP01_MINIMAL_FIX_AND_CURATED_COMMIT_MANIFEST

Nguồn: người dùng cung cấp **“NOTIFICATION — FINAL PRE-COMMIT CLEANUP”**, ngày 19/12/2026; nghiệm thu Git preparation và duyệt sửa tối thiểu GP-01. Chỉ đổi reference ngoài scope trong CLI ownership probe sang `APPLICATION_TABLES`, giữ parameterized `readSecurityProfile()`/stage #10/guards/profile/migration/checksum; bổ sung focused mock regression và chạy checks trực tiếp liên quan. Không mở rộng Notification hoặc remediation hệ thống.

C1–C6 giữ nguyên nhóm, thêm focused regression vào C1. C7 được tinh gọn thành API/database/event-quyền/FE/runbook/coverage, final review, Decision Log, [evidence index](../api/NOTIFICATION-EVIDENCE-INDEX.md) và [verification summary gọn](../api/NOTIFICATION-VERIFICATION-SUMMARY.json). Raw evidence/attempts/disposable SQL, báo cáo trung gian/Git preparation và DOCX giữ local/OneDrive, không xóa/di chuyển/chỉnh sửa historical evidence. Cập nhật archive links để clone mới không trỏ vào artifacts không versioned mà không có giải thích nơi lưu.

Giữ **NOTIFICATION_BACKEND_COMPLETE_READY_FOR_HANDOVER** là acceptance local chính thức. Nếu final focused checks đạt, chỉ **đề xuất NOTIFICATION_READY_FOR_GIT_COMMIT**, chưa là approval stage/commit/push/PR/merge. Không Notification business/FE changes, Dedicated Client/live grant-revoke, schema/migration/dependency/profile changes hoặc Supabase writes. SEC-03/DEP-01/DB-03 và known failures giữ nguyên. Hoàn thành báo cáo cleanup local và dừng chờ xác nhận cuối.
