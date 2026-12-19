# Notification Sprint 5 — Final review và bàn giao Backend

> **Acceptance/packaging addendum 19/12/2026:** người dùng đã nghiệm thu STEP 01–08 với trạng thái local chính thức **NOTIFICATION_BACKEND_COMPLETE_READY_FOR_HANDOVER** (N-16). Final pre-commit cleanup giữ tài liệu bàn giao gọn; links hồ sơ lịch sử/raw logs dẫn đến [nơi lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md), không giả định chúng có trong clone mới. [Verification summary](../api/NOTIFICATION-VERIFICATION-SUMMARY.json) ghi kết quả/provenance và GP-01 focused checks hiện hành. Các số liệu/đề xuất bên dưới giữ theo thời điểm final review, không là production approval.

Ngày **19/12/2026**, theo yêu cầu **NOTIFICATION SPRINT 5 — SCOPE REALIGNMENT & FINAL HANDOVER** do người dùng cung cấp. Kết luận đề xuất: **NOTIFICATION_BACKEND_COMPLETE_READY_FOR_HANDOVER** trong phạm vi **local implementation** và acceptance được mô tả dưới đây.

Không tìm thấy blocker trực tiếp còn mở đối với tính đúng đắn, recipient isolation hoặc khả năng bàn giao contract của Notification Backend trong source/evidence đã review. Core, migration #10, bốn REST APIs, chín events và integrations đã được kiểm chứng local. Đây không phải bảo đảm không còn lỗi ngoài coverage, nghiệm thu FE, toàn hệ thống vượt Final Verification hoặc production deployment approval. **SEC-03 / DEP-01 / DB-03 vẫn BLOCKED.**

## 1. Quyết định phạm vi và baseline

Người dùng **nghiệm thu STEP 07.2 validation fix**, **hủy STEP 07.2.1 live grant/revoke**, giữ Dedicated Permission Admin Client **DEFERRED TO DEP-01**, và cho hoàn thiện STEP 08 documentation/handover nếu không còn direct local Notification blocker. [N-15 trong Decision Log](SPRINT-5-NOTIFICATION-DECISION-LOG.md) append quyết định này, không sửa N-01–N-14 hoặc historical reports/evidence.

Không tiếp tục điều tra/sửa Permission Admin, thử shared mutation hoặc thiết kế identity/profile mới. Proposal user 13/membership 5/LOCATION 2 trong STEP 07.2 trở thành **CANCELLED / HISTORICAL, NOT EXECUTED**, không còn yêu cầu approval/thực thi trong Notification.

| Baseline | Kết quả |
| --- | --- |
| Branch / HEAD | `feat/notification-module` / `b17a194e13e3b19657e124aa4110eb6814e797ee`, không đổi |
| Working tree | Có source/docs/tests/evidence STEP 01–07.2 chưa commit; giữ nguyên, không reset/stash/discard |
| Migration chain | Đúng #1–#10; cuối `20261219080000_add_notifications`; không sửa SQL/checksum/profile hoặc tạo #11 |
| Permission Contract | **1.3.0**, không permission Notification mới hoặc thay Role Ceiling/Data Scope |
| Final handover delta | Chỉ tài liệu, OpenAPI tag description, Notification collection description và evidence/checks của bàn giao |
| Git / shared environment | Index trống, không commit/push/PR/merge; không mở database connection hoặc ghi Supabase trong bước này |

## 2. Source và evidence được đối chiếu

Đã đối chiếu kết quả [STEP 01 — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md), [baseline — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md), [STEP 02 — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md), [STEP 03 — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md), [03.1 — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md), [04 — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md), [05 — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md), [06 — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md), [07 — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md), [07.1 — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md), [07.2 — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md) và [current-config verification — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md).

Source review gồm schema/migration #10, exact migration plan/catalog/profile, Notification types/schema/events/templates/policy/repository/service/mapper/controller/routes, Allocation/Movement hook call sites, Auth/current-user predicates, OpenAPI và shared Postman contract. DOCX thiết kế gốc giữ nguyên; không sửa để thay thế quyết định đã duyệt sau v0.2.

**228 production/schema/security/dependency files khớp hashes STEP 07**, ngoại trừ schema Permission Admin được loại khỏi phép đối chiếu lịch sử này vì có approved fix ở STEP 07.2. Đối chiếu snapshot đầu bước hiện tại bao gồm cả fix đó xác nhận không có production delta mới. Do không có source/runtime dependency change, tái sử dụng evidence local đã có; không chạy lại PostgreSQL, full QR, build, audit hoặc toàn bộ legacy suites. [Audit hiện hành — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md) ghi exact migration names/checksums, inherited evidence paths/hashes, operation/event inventory và gaps.

## 3. Acceptance Notification local

| Phạm vi | Kết quả/căn cứ | Đánh giá local |
| --- | --- | --- |
| Schema/migration #10 | 11 cột, BIGINT identity/FKs, unique recipient/event_key, positive IDs/event-reference/read-at CHECKs, hai indexes; fresh #1–#10 và upgrade #9→#10; SQL lịch sử nguyên trạng | PASS |
| Migration/security compatibility | Exact stages #8/#9/#10, catalog/RLS/ACL/defaults/membership deny tests; QR legacy runner fail closed khi source #10, không tự rerun #9/backfill | PASS local; shared chưa duyệt |
| Core và chín event definitions | Persisted reference/type/state/actor/recipient validators, generic fixed templates, V1 key, approved-event gate | PASS |
| Bốn REST APIs | Bearer self-access, tám DTO fields, BIGINT strings, no-body, pagination/filter/order, protected envelope/errors/cache | PASS |
| Allocation/Handover | create SUBMIT/default, submit DRAFT, receipt RECEIVED/NOT_RECEIVED; đúng item.toCustodianId/createdBy | PASS |
| Movement TRANSFER/RECOVERY | deliverTransfer/deliverRecovery/confirmReceipt; expectedReceiverId, createdBy; NOT_RECEIVED giữ PENDING chờ đối chiếu | PASS |
| Recipient authorization | Active/mapped internal account, grant chain/Role Ceiling, FULL/PERSONAL authoritative policies; pending read+receive, result read; no ADMIN/fanout/auto-grant | PASS, có N-05 limitation |
| Atomicity và rollback | Hooks await cùng caller transaction, sau writes/post-check trước mapper/commit; technical auth/storage/FK/CHECK/ACL/mapper error rollback cả business/history/notification | PASS |
| Idempotency và concurrency | UNIQUE(recipient,event_key), exact-conflict DO NOTHING giữ readAt/createdAt/content; header lock, duplicate/concurrent delivery/read tests; business retry semantics giữ nguyên | PASS trong single-cycle V1 |
| API contracts và tích hợp FE | OpenAPI examples/DTO/query/body/auth/headers và shared Postman contracts khớp HTTP tests; hướng dẫn bốn calls và target APIs đầy đủ | PASS Backend contract; FE chưa tích hợp |
| QR và business regression liên quan | Full 94 QR PASS stage #10; business/native authorization/Movement regressions có evidence; không mất UUID hoặc business behavior liên quan | PASS các suites đã chạy; gaps kê riêng |

Không phát hiện direct local blocker còn lại trong các phạm vi trên. Permission Admin mutation boundary là **độc lập với Notification execution path**: Notification tái sử dụng read authorization policies, không gọi grant/revoke service; fixtures cấp dữ liệu bằng seed riêng và business dùng runtime non-owner thật. Vì vậy không cần live grant/revoke trên Supabase hoặc triển khai Dedicated Admin Client để nghiệm thu Notification local. Điều này không chữa hoặc đóng native ACL findings của Permission Admin.

## 4. Event/authorization/transaction handover

Nguồn hiện hành: [ma trận đầy đủ chín events và quyền](../api/NOTIFICATION-EVENT-AUTHORIZATION-MATRIX.md).

- ALLOCATION pending → persisted `item.toCustodianId`, cần `asset.handover.read` + `asset.handover.receive`; result → `createdBy`, cần `asset.allocation.read`.
- TRANSFER/RECOVERY pending → persisted `header.expectedReceiverId`, cần read + receive đúng nghiệp vụ; result → `createdBy`, cần read đúng nghiệp vụ. TRANSFER receiver khớp item.toCustodianId; RECOVERY không dùng item.toCustodianId null.
- ALLOCATION NOT_RECEIVED → **CANCELLED/NOT_RECEIVED**; Movement NOT_RECEIVED → **PENDING/NOT_RECEIVED**, AWAITING_RECONCILIATION. Reconcile/cancel/location-change/draft/failed request không có emission riêng.
- Actor từ authenticated internal caller; reference là `asset_transactions.id`. Core key `{referenceType}:{headerId}:{eventType}:V1`; không timestamp/random/history giả và không notification backfill.
- Expected ineligible recipient → safe skip nếu nghiệp vụ vốn hợp lệ; technical error → throw/rollback. Nội dung generic, không notes/refusal reason/PII/token. Notification không cấp quyền mở/thực hiện phiếu.

## 5. Bộ tài liệu bàn giao STEP 08

| Tài liệu/artifact | Nội dung hoàn thiện |
| --- | --- |
| [Notification API](../api/NOTIFICATION-API.md) | Bốn endpoints, input/envelope/errors/cache/BIGINT/read semantics; bỏ câu cũ mâu thuẫn với Movement đã tích hợp |
| [Event/authorization matrix](../api/NOTIFICATION-EVENT-AUTHORIZATION-MATRIX.md) | Chín rows, source function, pre/post-state, actor/recipient, permissions, target API, transaction/occurrence rules |
| [OpenAPI](../api/openapi.yaml) | Đối chiếu bốn operations/chín events; chỉ cập nhật mô tả Notifications tag/link bàn giao, không thay schema/contract |
| [Postman collection](../../postman/Notification-API.postman_collection.json) + [README](../../postman/README.md) | Giữ 35 requests/assertions/auth/shared scripts/write guards; cập nhật description và kịch bản chạy trên DB cô lập, thiếu fixture là SKIP |
| [Frontend integration guide](../api/NOTIFICATION-FRONTEND-HANDOFF.md) | List/count/mark-one/read-all, Bearer/no-body examples, IDs string, loading/empty/errors/session/races/permission denied và navigation allowlist |
| [Database guide](../api/NOTIFICATION-DATABASE.md) | Đồng bộ STEP 08, migration #10/constraints/indexes/runtime boundary, current events; giữ local guards |
| [Migration/deployment runbook](../api/NOTIFICATION-DEPLOYMENT.md) | Local evidence, target/profile prerequisites, rollout order, stop conditions, rollback/recovery proposal và shared blockers |
| [Test coverage](../api/NOTIFICATION-TEST-COVERAGE.md) | Provenance từng nhóm, attempts/counting, exact legacy gaps, known limitations và phạm vi không chạy lại |
| [API guide](../api/API-GUIDE.md) + [Decision Log N-15](SPRINT-5-NOTIFICATION-DECISION-LOG.md) | Entry point handover, acceptance STEP 07.2/cancelled live plan và phân biệt local/deployment |

FE guide đã hướng dẫn đầy đủ bốn API; target API re-authorize khi mở phiếu. UI hiện vẫn mock; các page `/handovers/[id]`, `/allocations/[id]`, `/movements/transfers/[id]` chỉ là ứng viên để FE chốt mapping, chưa là integration approval. **Chưa tìm thấy page detail RECOVERY**; FE cần thống nhất route trong task riêng, không thiếu Backend `GET /api/recoveries/{id}`. Không ghép route UI chưa tồn tại hoặc mở URL tùy ý từ Notification.

Profile security giữ metadata `businessEmissionImplemented:false` từ STEP 02 theo yêu cầu không thay profile. Source search không thấy runtime reader của field này; runbook giải thích đây không là feature flag và không phủ nhận chín hooks đã verified. `sharedDeploymentApproved:false` vẫn đúng và không được nâng thành true.

## 6. Test evidence và checks thực chạy

| Nguồn | Kết quả | Cách sử dụng ở final handover |
| --- | --- | --- |
| STEP 07.2 Notification mandatory | **282 PASS / 0 FAIL / 0 SKIP** | Evidence runtime mới nhất đã có, source khớp; không chạy lại |
| STEP 07.2 Backend Authorization | **56 PASS / 0 FAIL / 0 SKIP** | Policy/scope regression đã có |
| STEP 07.2 validation-only | **19 PASS / 0 FAIL / 0 SKIP** | Được người dùng nghiệm thu, không sửa thêm |
| STEP 07.2 required / mọi latest groups | **357/0/0** required; **362/9/0** gồm known admin suite | Không gọi toàn bộ PASS |
| STEP 07 full QR | **94 PASS / 0 FAIL / 0 SKIP** | Production-build HTTP + native stage #10 adapter; không rerun |
| STEP 07 build / full lint | Build **exit 0**; lint **exit 1, 3 errors / 1 warning** | Giữ riêng build success và FE lint failures |
| STEP 07 toàn phạm vi | **839 PASS / 9 FAIL / 1 SKIP** | Lịch sử giữ nguyên, không viết lại sau scope realignment |
| **STEP 08 contracts thực chạy mới** | **47 PASS / 0 FAIL / 0 SKIP**, exit 0 | Notification/API/OpenAPI/Postman/shared contracts và examples |
| **STEP 08 Postman sync check mới** | **exit 0** | `--check` read-only, không generate lại collection khác |
| STEP 08 structural audit mới | **786 local refs**, **58 unique operationIds**, đúng 4 Notification methods/paths, 9 events, exact 10 migrations | Không phải full OpenAPI 3.1 meta-schema certification |

Counts là TAP entries có parent; không cộng số requests hoặc các lượt chạy lại vào test totals. [Coverage đầy đủ và gaps](../api/NOTIFICATION-TEST-COVERAGE.md), [checks mới/exact commands — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md), [raw TAP — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md), [source/evidence audit — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md). Không Newman E2E hoặc Supabase verification mới, không clone/copy credentials vào evidence.

## 7. Findings còn lại và lý do tách phạm vi

| Finding / task riêng đề xuất | Trạng thái giữ nguyên | Ảnh hưởng và quyết định phạm vi |
| --- | --- | --- |
| Permission Admin isolated native ACL / owner Backend boundary | **5 PASS / 9 FAIL**, UNRESOLVED | Admin provisioning không hoạt động đầy đủ dưới target profile; không gọi từ Notification. Không sửa ACL/source, không tính FAIL thành PASS |
| Dedicated Permission Admin Client/identity/composite profile | **DEFERRED TO DEP-01** | Task hardening riêng, không triển khai như fix validation hoặc prerequisite local handover |
| FE lint | **3 errors / 1 warning** trong STEP 07 | Full repository quality chưa PASS; NotificationBell/ManualLookupModal và QR img warning thuộc FE; không tắt lint |
| FE revoke dialog dev Strict Mode | **OPEN / FE-owned follow-up** | Không nằm Backend Notification; cần dev + production lifecycle regression, không tắt Strict Mode |
| Legacy regression coverage | **14 files + 2 runners NOT RUN; 1 legacy SKIP** | Không khẳng định full hệ thống regression. Exact names/reasons ở coverage và inventory, không mở rộng adapters ngoài task |
| Full OpenAPI 3.1 meta-schema validator | **NOT RUN / tooling gap** | Không dependency mới; semantic/response/ref/HTTP contract đã phủ Notification, nhưng chưa chứng nhận mọi code generator/importer |
| Newman/FE integration | **NOT RUN / PENDING_SEPARATE_TASK** | Shared collection scripts verified, không claim collection đã chạy thật; UI navigation/RECOVERY route/cross-origin còn cần tích hợp |
| SEC-03 | **BLOCKED** | Existing audit/physical Prisma/config/deepmerge chain cần reviewed remediation/artifact boundary; không audit hoặc sửa deps trong STEP 08 |
| DEP-01 | **BLOCKED** | Shared non-owner cutover/managed ACL/defaults và admin boundary chưa nghiệm thu. Local Notification profile PASS không thay shared approval |
| DB-03 | **BLOCKED** | Chưa có approved managed recovery/fingerprint/RPO/RTO đầy đủ; không restore/mutate shared |

Coverage gaps không bị “chấp nhận thành PASS”: năm legacy FR-01 files vẫn thiếu authenticated fixture, hai historical Movement migration suites và sáu QR profile/recovery suites cần đúng target adapter, QR standalone cần approved release artifact; hai nonowner scripts ghim DB khác stage #10. Notification-specific fresh/upgrade/native security, Core/API, nine-event/business concurrency và full QR paths đã được test độc lập. Vì không có source change hoặc dependency trực tiếp mới, không rerun các legacy suites đó để bàn giao docs. Những gaps này tiếp tục giới hạn **toàn hệ thống/deployment readiness**.

## 8. Known limitations V1 và deployment conditions

Giữ các quyết định đã duyệt: server-only RLS và Backend recipient isolation; internal account eligibility không kiểm tra recipient provider-ban trực tiếp; single-cycle V1 key; generic content/reference ID không là capability; giữ lịch sử sau revoke; không retention/delete/backfill/search/realtime/email/push/queue. Offset pagination, deep pages, read-all lớn và synchronous transaction latency cần workload review nếu mở rộng.

Muốn triển khai shared cần review target/history/catalog/profile/ACL/defaults/membership, migration credential/runtime boundary, physical artifact/dependency remediation, recovery rehearsal và maintenance/cutover/rollback plan; xem [runbook](../api/NOTIFICATION-DEPLOYMENT.md). Không đưa Backend có Notification hooks lên DB #9 hoặc thiếu privileges rồi coi Notification tùy chọn: technical failure rollback business theo thiết kế. Không tự apply local SQL/profile hoặc rerun QR backfill để xử lý thiếu bảng.

## 9. Commit structure đề xuất — chưa thực hiện

Commit plan cập nhật theo approval **FINAL PRE-COMMIT CLEANUP / N-17**, chưa stage/commit hoặc tự tách/cherry-pick history. Exact allowlist local hiện có **106 files**, C7 chỉ 10 files; bản manifest/Git preparation và raw evidence không đưa vào commit. Giữ dependencies giữa schema/Core/API/hooks và test adapters khi chia; [evidence index](../api/NOTIFICATION-EVIDENCE-INDEX.md) giải thích nơi lưu hồ sơ ngoài Git.

| Commit đề xuất | Phạm vi |
| --- | --- |
| `feat(notifications): add schema and stage-aware migration tooling` | 20 files: model/migration #10, catalog/local-only tooling, GP-01 one-reference fix và focused mock regression; historical SQL/profiles giữ nguyên trong cleanup |
| `feat(notifications): implement transactional core and recipient authorization` | 15 files: Core validators/templates/repository/service/policy và tests chín approved events |
| `feat(notifications): expose inbox APIs and synchronize API contracts` | 27 files: bốn routes/controller, approved narrow Prisma mapper/tests, OpenAPI/Postman/shared auth-script support |
| `feat(notifications): integrate allocation and movement business events` | 21 files: hai business services và workflow/atomicity/concurrency/parity tests; không state-machine expansion |
| `fix(permission-admin): reject noncanonical bigint identifiers safely` | 5 files: **Accepted STEP 07.2 patch riêng**, chỉ schema và validation tests; không Dedicated Client hoặc ACL remediation |
| `test(notifications): verify stage10 authorization and business regressions` | 8 files: adapters/cleanup đã được duyệt, giữ assertions và known failures |
| `docs(notifications): finalize backend handover` | 10 files: sáu Notification guides, evidence index, compact verification summary, final review và Decision Log; raw evidence/reports trung gian/DOCX giữ local/OneDrive |

Không commit/đẩy credentials hoặc ignored archive. Các migration/catalog/profile dù là artifact cần thiết vẫn local-only approval; inclusion trong Git không là shared execution approval. Không xóa known failures/evidence để làm PR xanh. Việc chọn/squash các commits thực tế cần người dùng duyệt sau review; bước này không tạo commit/PR.

## 10. Pull Request description đề xuất

**Title:** `feat: hoàn thiện Backend Notification Sprint 5 và tài liệu tích hợp`

```markdown
## Nội dung thay đổi

- Bổ sung bảng notifications và migration #10, Core ghi cùng transaction nghiệp vụ, chống trùng theo recipient/event key.
- Bổ sung bốn API inbox cá nhân: danh sách, đếm chưa đọc, đánh dấu một và tất cả đã đọc; Bearer self-access, không ADMIN override.
- Tích hợp chín events phân bổ/bàn giao, điều chuyển và thu hồi với đúng recipient, permission và Data Scope; bảo toàn rollback và state machine.
- Đồng bộ OpenAPI, Postman dùng shared environment và tài liệu FE, event/authorization matrix, migration/deployment runbook, coverage và known limitations.
- Giữ riêng bản sửa validation Permission Admin đã được nghiệm thu; không triển khai Dedicated Client hoặc thay ACL.
- Sửa GP-01 tại CLI ownership probe và bổ sung regression mock; tinh gọn tài liệu commit, giữ raw evidence ngoài Git có chỉ dẫn tra cứu.

## Phạm vi bàn giao

Backend Notification STEP 01–08 đã được nghiệm thu local: NOTIFICATION_BACKEND_COMPLETE_READY_FOR_HANDOVER. Frontend hiện dùng mock, tích hợp API và route thu hồi ở task riêng. Không Notification backfill, retention, realtime hoặc API tạo/xóa thông báo.

Permission Admin isolated ACL vẫn 5 PASS / 9 FAIL; FE lint/dialog và legacy coverage gaps giữ nguyên, không tính thành PASS. SEC-03 / DEP-01 / DB-03 vẫn BLOCKED. PR không là approval migrate/cutover Supabase hoặc production deployment.

Chi tiết: docs/reports/SPRINT-5-NOTIFICATION-FINAL-REVIEW.md.
```

Không kèm mật khẩu, token, connection strings hoặc export Postman environment local. Đây chỉ là mô tả đề xuất, chưa đăng lên GitHub.

## 11. Readiness tách biệt

| Loại readiness | Kết luận |
| --- | --- |
| Notification local implementation | **Đề xuất NOTIFICATION_BACKEND_COMPLETE_READY_FOR_HANDOVER**; không direct local blocker trong acceptance/coverage đã review |
| STEP 08 documentation | Hoàn thiện để review; API/event/auth/FE/DB/runbook/coverage/PR proposal đã liên kết |
| STEP 07.2 validation | **ACCEPTED_BY_USER**, không sửa thêm |
| Commit/PR | Có proposal; **NOT EXECUTED / chờ người dùng duyệt** |
| BA/technical decisions | Chín events có xác nhận người dùng và approvals đã log; không tự tạo BA/FE/deployment approval mới |
| FE integration | **PENDING_SEPARATE_TASK**, mock chưa nối API; route RECOVERY/lint/dialog cần FE follow-up |
| Toàn hệ thống Final Verification | **Chưa đạt/chưa nghiệm thu**; failures/gaps lịch sử vẫn tồn tại |
| Production/shared deployment | **BLOCKED** bởi SEC-03/DEP-01/DB-03 và approval target-specific chưa có |

## 12. Preservation và điểm dừng

Snapshot đầu bước gồm **909 files**, cả ignored `.env` và local Postman environment chỉ hash để kiểm tra không đổi. Chỉ tám existing documentation/description files được cập nhật: ba Notification guides, API-GUIDE, OpenAPI tag description, Notification collection description, Postman README và append N-15. Source, tests, Prisma schema/migrations, dependencies, security profiles và historical reports/evidence STEP 01–07.2 giữ nguyên.

Evidence mới: [review/source provenance — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md), [contract/sync checks — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md), [preservation/diff/link checks — lưu local/OneDrive](../api/NOTIFICATION-EVIDENCE-INDEX.md). Không tạo PostgreSQL cluster/client/provider/server cho bước này; không có database connection phải cleanup, không dừng server người dùng. Ignored baseline/check scripts giữ để review, không chứa credentials. Không sửa local configuration.

**Dừng sau bàn giao tài liệu Notification để người dùng review.** Không thực hiện kế hoạch live đã hủy, không chuyển sang Permission Admin/FE/security remediation, không commit/push/PR/merge hoặc triển khai Supabase.
