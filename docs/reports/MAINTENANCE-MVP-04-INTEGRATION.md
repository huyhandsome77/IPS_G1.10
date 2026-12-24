# FR-06 Maintenance — MVP04: Integration Testing & Final Regression

Trạng thái đề xuất: **MAINTENANCE_MVP_04_INTEGRATION_READY_FOR_REVIEW** trong phạm vi local integration. **Workspace production build FAIL** do lỗi typing ở các routes hiện hữu ngoài Maintenance; không production/deployment ready.

## 1. Executive summary

Baseline: branch `feat/maintenance-plan-cycle`, HEAD `ed0400fb92e92ca460a70434d23a97a78e181c08`, 1175 paths, index rỗng; exact migration #1–#12, Permission Contract 1.4.0. Các hashes source MVP03 được đối chiếu trước khi chạy. Không fetch/switch hoặc ghi Git.

Tái sử dụng fixtures, runtime verifier và tests hiện có. Hai file mới chỉ bổ sung các luồng tích hợp còn thiếu và runner cụ thể cho MVP04; không thêm testing framework hoặc business implementation. Owner chỉ seed/inspect dữ liệu tổng hợp và tạo fault trên cluster disposable. HTTP sử dụng actual Next Route Handlers, production Bearer resolver, local signed-token provider và actual non-owner runtime.

Lượt cuối: **417 leaf PASS, 7 parent PASS, 0 FAIL, 0 SKIP, 0 cancelled**. Không có production bug được chứng minh trong phạm vi Maintenance, không production source fix. Build là gate riêng đã thực chạy và FAIL, không nằm trong số leaf tests PASS.

Evidence: [commands, exits, stdout và các lần chạy](evidence/MAINTENANCE-MVP-04/verification.json), [TAP lượt cuối](evidence/MAINTENANCE-MVP-04/tests.tap), [exact manifest](evidence/MAINTENANCE-MVP-04/exact-manifest.json), [preservation](evidence/MAINTENANCE-MVP-04/preservation.json). Không cộng historical PASS hoặc các lượt retry vào unique coverage.

## 2. End-to-end scenarios

| Luồng | Kiểm chứng tích hợp |
| --- | --- |
| A — Create | HTTP create, Q6/Q7, 8 period/work trong cửa sổ D..D+7; plan/revision/version, sáu API đọc và database facts; Scheduler rerun không duplicate; duplicate open plan 409, backdated create không hợp lệ 400 và không lưu partial rows. |
| B — Adjustment | HTTP đổi tên rồi calendar/checklist; no-op không thêm audit/revision; stale version/revision 409; giữ COMPLETED/NA và CANCELLED history, frozen identities; Scheduler không tạo lại work; projection dùng revision mới. |
| C1 — Same-day Pause/Resume | Giữ due work, future cancellation/NA; Scheduler bỏ PAUSED; Resume đóng pause, tăng version đúng, không phục hồi cancelled work hoặc tombstone; refetch next due/future và progress. |
| C2 — Long Pause/Resume | 150 retained obligations và pause 365 ngày; Resume đồng bộ tạo đủ 157 work, không mất retained debt; cửa sổ lịch sử có 150 OVERDUE, cửa sổ hiện tại phản ánh đúng 7 UPCOMING; Scheduler rerun không duplicate. |
| D — Scheduler | Plan lỗi metadata không ngăn healthy plans commit; hai invocation dùng hết 100 slots mỗi lượt, carry PARTIAL_FAILURE qua continuation; PAUSED/ENDED/RETIRED/deleted skip; reads phân biệt 216 logical periods với 100 persisted periods; không tăng business version/revision hoặc báo hoàn tất giả. |
| E — End | Chặn virtual due, CANCELLED-only debt, IN_PROGRESS và UNKNOWN; successful End chỉ hủy 7 future work/periods, giữ completed history; Scheduler skip, không Resume ENDED; asset không còn open plan trả NO_PLAN. |

Tất cả A–E PASS trong lượt cuối. COMPLETED/IN_PROGRESS/history ở đây là synthetic owner fixtures trên database cô lập; không phải kiểm thử workflow phân công, thực hiện hoặc ghi kết quả bảo trì.

## 3. Cross-endpoint consistency

Đối chiếu `GET /plans`, plan detail, `/periods`, persisted period detail, `/assets`, `/progress` trên controlled stable fixture và cùng window. Không đòi hỏi các HTTP requests độc lập có cùng snapshot khi có mutation xen giữa.

- Status, next due/next future, retained obligations, NO_PLAN và PAUSED nhất quán; không coi CANCELLED hoặc NOT_APPLICABLE là COMPLETED.
- Progress tính toàn bộ scoped population/window; `planned = total − notApplicable`, không lấy page count làm tổng. Materialized row thay projected row cùng logical identity, không đếm trùng.
- Projected ID/code/workId nullable; detail chỉ nhận persisted ID. Inclusive windows, deterministic ordering, page totals và nested history pagination được đối chiếu.
- Native RR snapshot kiểm tra count/items khi có concurrent insert; snapshots trước/sau GET không có business writes.
- Metadata 5000, matching plans 1000, occurrences 50000 giữ nguyên; limit+1/overflow trả 400 và không trả partial totals. Đây là technical guards, không phải BA lifetime caps.

Các assertions chi tiết được tái chạy trong API native/HTTP suite hiện có; không đổi expectations hoặc guards.

## 4. Authorization và Data Scope

Actual stage12 runtime `ips_app_runtime_v1`: non-owner, NOSUPERUSER, NOBYPASSRLS, NOINHERIT, không membership dẫn tới owner; exact catalog/ACL/RLS và migration checksums được verifier kiểm tra trước business operations. Không dùng owner credential chứng minh runtime security.

Profile PASS: 27 tables, 304 columns, 204 constraints, 122 indexes, 3 triggers, 4 functions, 27 sequences, 74 policies. PostgreSQL 17.12, Node 22.23.4, Prisma 6.19.3, Next 16.4.6; loopback port 54329 với database/data-directory/system-identifier guards. Fixture thực hiện fresh #1–#12 và upgrade #9→#10→#11→#12, sau đó kiểm chứng against pinned manifest, không chấp nhận catalog tùy ý.

Ba permission `maintenance.read`, `maintenance.plan.manage`, `maintenance.progress.read` độc lập; kiểm tra manage-only/read-only/progress-only, ADMIN không bypass, role ceiling, missing/expired/revoked/inactive grant, token không hợp lệ/hết hạn và internal user inactive/unmapped.

Đủ ALL, DEPARTMENT_TREE, DEPARTMENT, LOCATION_TREE, LOCATION, SELF trước lookup/count/page/aggregate và related history. Direct-ID ngoài scope trả cùng 404; `include=asset` và `q` dùng giao `asset.read`/scope, không lộ metadata. Technical errors khi lấy asset projection phải fail request, không chuyển thành redaction thành công.

Case MVP04 mới quan sát native lock wait thật, để grant hết hạn rồi nhả asset lock: HTTP lifecycle phải trả 403 và toàn bộ business snapshots giữ nguyên. Không đổi grants của database chung.

## 5. Transaction và concurrency

Reuse native Core/Lifecycle/Scheduler races và fault tests: concurrent create/update, Pause/Resume/End, Scheduler versus Scheduler/Pause/End/adjustment theo cả hai hướng thắng; asset → plan lock order, state-before-stale, scope move sau lock wait, date rollover, grant expiry.

Fault sau period/work mutation, sau audit, trước final commit và crash sau commit/trước checkpoint được kiểm tra riêng. Assertions giữ no duplicate work/audit, no partial Resume/End, cursor rollback, version/revision và retained debt. Các fault doubles chỉ chặn tại điểm lỗi trong native transaction; không thay business Service bằng mock để chứng minh E2E.

MVP04 bổ sung actual HTTP storage lock timeout: 500 INTERNAL_SERVER_ERROR đã sanitize, private/no-store, không business writes. Provider outage được kiểm tra qua actual production authentication resolver. Chi tiết database-outage experiments và giới hạn phân loại lỗi ở mục 7.

## 6. Release regression results

| Bộ kiểm thử trong lượt cuối | Leaf PASS | Parent PASS | FAIL / SKIP |
| --- | ---: | ---: | ---: |
| MVP04 E2E HTTP/Core/Lifecycle/Scheduler và fault boundaries | 11 | 1 | 0 / 0 |
| Calendar/revision/range/checkpoint/metadata/Core/Lifecycle/Scheduler/API units | 91 | 0 | 0 / 0 |
| Stage12 source/chain/profile safety và permission ceiling | 18 | 0 | 0 / 0 |
| Stage12 bounded metadata / Global End native | 30 | 1 | 0 / 0 |
| Stage12 Lifecycle native | 34 | 1 | 0 / 0 |
| Stage12 Scheduler native/CLI | 23 | 1 | 0 / 0 |
| Stage12 actual REST API/query/scope/budget HTTP | 23 | 1 | 0 / 0 |
| Selected Auth/RBAC/Asset/QR/Notification units | 132 | 0 | 0 / 0 |
| Exact historical stage11 database foundation | 22 | 1 | 0 / 0 |
| Stage11 deployment safety + Core native | 33 | 1 | 0 / 0 |
| **Unique final coverage** | **417** | **7** | **0 / 0** |

Tổng TAP entries 424 = 417 leaf + 7 parent; không dùng 424 làm số leaf. Tất cả test commands exit 0, không cancelled. Historical suites trong bảng là các lần **thực chạy mới** trên snapshot được hỗ trợ, không phải cộng kết quả báo cáo cũ. Full native metadata suite có các stress cases hiện hữu; không thêm extreme benchmarks hoặc chạy toàn bộ generated-context suites khi arithmetic không đổi.

Lệnh tái lập: `node tests/maintenance/maintenance-mvp.integration-runner.mjs`. Có thể chạy riêng `--integration-only` hoặc `--release-only`; mỗi lượt lưu nguyên commands/exits/output, lần trước giữ ở `previousAttempts`.

Related Backend regression được chọn theo dependency thực tế: Auth/RBAC/Asset policy/controller, QR contracts/authorization và Notification Core/API/business hooks/shared Prisma mapper. Không gọi đó là full-system regression.

NOT RUN: live Supabase, Permission Admin isolated ACL remediation, legacy Asset/QR/Notification HTTP/native runners ghim target/credential/profile riêng, execution/results, arbitrary-scale generated/extreme benchmarks ngoài các cases đã nằm trong selected suite. Các module liên quan không thay đổi; actual Maintenance HTTP đã sử dụng shared auth/resolver/grant chain và runtime thật, còn related regression chọn các units/contracts/hooks trực tiếp. Không coi coverage này thay thế toàn bộ cross-module HTTP regression hoặc full-system acceptance.

`resume-foundation.postgres.test.mjs` NOT RUN: có bước ghi lại stage12 approved manifest vô điều kiện; thay bằng pinned stage12 verifier/fresh+upgrade fixtures, safety tests và native metadata/Lifecycle/Scheduler/API trong bảng. Không sửa suite hoặc dùng captured manifest mới để hợp thức hóa drift. Historical stage11 database/Core chạy nguyên assertions trên exact schema #11 bytes đã xác minh; manifest sau suite không đổi (`historicalManifestCaptureChanged:false`).

## 7. Bugs, test-development failures và minimal fixes

Chưa có bằng chứng lỗi nghiệp vụ cần sửa production source trong các luồng A–E. Không sửa historical assertions.

Hai lượt phát triển test mới được giữ nguyên trong `verification.json.previousAttempts`:

1. Test mới ban đầu bắt buộc hot database outage phải có HTTP 503. Actual hot pool trả sanitized 500; assertion FAIL. Shared mapper hiện hành chỉ map các Prisma initialization/pool-timeout cases cụ thể thành DATABASE_UNAVAILABLE. MVP03 không cam kết mọi mất kết nối đều 503. Không mở rộng shared wire contract để đáp ứng giả định này.
2. Khi bổ sung SDK diagnostics, một lần hot HTTP request bị `fetch failed` trước khi có response; assertion mới vẫn FAIL. Không tính đây là PASS hoặc HTTP 500/503. Fault dừng toàn bộ PostgreSQL có thể kết thúc transport; không có guarantee response/retry của hot client trong contract hiện tại.

Case cuối tách rõ các hợp đồng có thể kiểm chứng: native cold-client SDK availability classification; phục hồi database rồi actual HTTP reads; actual HTTP 500 do storage timeout; actual HTTP 503 do authentication-provider outage. Không có production mapper change. Các experiments hot outage là giới hạn availability quan sát được, chưa được remediation trong task này; không bảo đảm mọi outage luôn trả JSON 503.

SDK diagnostics thực tế: hot client là `PrismaClientKnownRequestError`, code `P1001`, mapper hiện hành trả 500; cold client là `PrismaClientInitializationError` 6.19.3 không có `errorCode`, narrow fallback hiện hành trả 503. Không lưu raw SDK message/connection details. Lượt đầu 9 leaf PASS/1 FAIL; lượt hai 10 leaf PASS/1 FAIL; mỗi lượt có 1 parent FAIL. Giữ nguyên output/hash từng lượt, không cộng lại các ca đã rerun hoặc gọi những FAIL này là PASS.

## 8. Source verification và preservation

Không production source, Frontend, schema, migrations, ACL/RLS profiles, Permission Contract, dependencies, `.env` hoặc `.env.example` thay đổi trong MVP04. Toàn bộ tests chạy trên owned source snapshot để fixtures có fixed evidence paths không ghi đè historical evidence gốc. Snapshot chỉ copy các Postman public contract files cần cho tests, không copy local environment.

| Kiểm tra thực chạy | Kết quả |
| --- | --- |
| Full-src typecheck, generated stage12 client | PASS, exit 0; source/declaration checks, không thay thế Next build-generated route validation |
| ESLint toàn bộ Maintenance source/routes | PASS, exit 0 |
| Syntax hai scripts mới | PASS, exit 0 |
| ESLint hai scripts mới | Exit 0, **0 errors / 1 warning**: unused `Prisma` import trong test; giữ nguyên code đã test |
| Full workspace `next build --webpack` trong bản sao cô lập | **FAIL, exit 1**: compile thành công 74s, route type validation TS2344 thất bại; chi tiết dưới đây |
| Preservation, exact changed-file scan, UTF-8/links, source/doc whitespace và `git diff --check` | PASS; 1175 baseline files giữ nguyên hash, 7 additions đúng manifest |

Build phát sinh **31 TS2344 diagnostics trên 25 route files cũ**, cùng incompatibility `Context | undefined` không thỏa `ParamCheck<RouteContext>` do exported handler có default second argument. Ví dụ `.next/types/app/api/admin/permission-grants/route.ts(57,7)` GET, `(174,7)` POST; Notification `[id]/read/route.ts(291,7)` PATCH; các routes Allocation/Handover/Movement/Asset history/Transfer/Recovery cũng bị. Không có Maintenance route trong diagnostics. Đã so toàn bộ 25 route sources với Git HEAD: identical sau chuẩn hóa checkout CRLF; controllers Permission Admin/Notification cũng thuộc baseline bất biến. Không sửa các wrappers hoặc bỏ Next type validation để làm build PASS. Ngoài ra build có workspace-root warning do bản sao có lockfile riêng; không đổi config. Toàn bộ exact diagnostics giữ trong verification JSON, không chỉ trích ví dụ thành kết quả toàn bộ.

Exact manifest **7 additions, 0 existing edits**, final inventory **1182 paths**:

1. [maintenance-mvp.integration.test.mjs](../../tests/maintenance/maintenance-mvp.integration.test.mjs).
2. [maintenance-mvp.integration-runner.mjs](../../tests/maintenance/maintenance-mvp.integration-runner.mjs).
3. Báo cáo này.
4. [exact-manifest.json](evidence/MAINTENANCE-MVP-04/exact-manifest.json).
5. [preservation.json](evidence/MAINTENANCE-MVP-04/preservation.json).
6. [tests.tap](evidence/MAINTENANCE-MVP-04/tests.tap).
7. [verification.json](evidence/MAINTENANCE-MVP-04/verification.json).

Baseline 1175 paths so hash từng file; branch/HEAD/index và local configuration giữ nguyên. Sáu tracked dirty files có sẵn và toàn bộ untracked source/docs/evidence cũ được bảo toàn, không nhận là thay đổi của MVP04. Secret-pattern scan chỉ áp dụng exact 7 changed files, không phải full-repository security audit.

Raw TAP giữ nguyên hai dòng có trailing space trong tên một historical test (`tests.tap:713–714`); ghi nhận riêng, không sửa stdout thực chạy để làm sạch formatting. Source/docs không có trailing whitespace; đây không phải test failure hoặc thay đổi historical test.

Private generated stage12 Prisma Client dùng cho full-src typecheck/build trong owned snapshot; không chạy root generate/postinstall hoặc load `.env`. Build dùng dummy loopback target không thể ghi database chung. Cleanup PASS: owned Next/provider/clients đã dừng, test clients/database còn lại 0, clusters đã dừng; toàn bộ source snapshot, generated clients và junctions đã xóa. Các child cleanup có `temporaryArtifactsRemoved:false` do Windows giữ generated DLL đến khi child process thoát; parent xác nhận `snapshotRemoved:true` và `generatedClientsRemovedWithSnapshot:true` sau khi tất cả children kết thúc. Historical database fixture giữ stopped cluster trong snapshot để inspection, parent cũng xóa cùng snapshot. Không dừng user processes.

## 9. Known limitations và blockers

- Synchronous Lifecycle và full metadata/query guards giữ nguyên. 409 INVALID_STATE có thể là conflict hoặc incomplete/UNKNOWN, không bảo đảm retry vô hạn sẽ tiến triển. Thu hẹp window/page không giải quyết plan đã vượt complete-metadata budget.
- Asset summary là open-plan summary; ENDED-only asset có NO_PLAN. Retained/virtual debt vẫn tồn tại theo policy, không dùng cursor hoặc CANCELLED work làm bằng chứng hoàn tất.
- Chưa bảo đảm hot database transport luôn có JSON response; xem actual failures mục 7. Không thay error mapping/security profile để đạt readiness cục bộ.
- Workspace production build FAIL do existing route-handler signatures, xem mục 8; compile thành công hoặc source typecheck PASS không đồng nghĩa production build PASS. Không chạy production runtime smoke vì chưa có build thành công.
- D-B01–D-B04 deferred delivery; D-A03/E-I01 **FE_ACK_PENDING**; E-A01/E-W01/STEP05-GATE-01 **OPEN**. Không FE_APPROVED hoặc nghiệm thu toàn FR-06.
- **SEC-03 / DEP-01 / DB-03 BLOCKED**. Permission Admin historical **5 PASS / 9 FAIL**, Dedicated Client DEFERRED TO DEP-01, không được rerun/remediate hoặc chuyển thành PASS ở đây. Shared deployment **NOT AUTHORIZED**.

## 10. Readiness cho MVP05 và điểm dừng

Đề xuất **MAINTENANCE_MVP_04_INTEGRATION_READY_FOR_REVIEW**: business E2E, query/scope, transaction/concurrency và selected regression local PASS; không unresolved new Maintenance regression, production source giữ nguyên. Có đủ evidence để người dùng review trước MVP05. Full workspace build chưa đạt vì blocker ngoài Maintenance đã nêu, không tuyên bố full-system PASS hoặc production readiness.

Không triển khai MVP05, final OpenAPI/Postman/handoff docs, Scheduler provisioning hoặc deployment trong lượt này. Không ghi Supabase, stage, commit, push hoặc tạo PR. **Dừng chờ người dùng review.**
