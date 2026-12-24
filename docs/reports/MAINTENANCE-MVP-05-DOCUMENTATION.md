# FR-06 Maintenance — MVP05: API Documentation & Postman

**MAINTENANCE_MVP_05_DOCUMENTATION_READY_FOR_REVIEW** — documentation/contract local, không production readiness. Người dùng nghiệm thu MVP04 trong phạm vi local và cho phép MVP05; dừng trước MVP06.

## 1. Tài liệu đã hoàn thành

- [OpenAPI chung](../api/openapi.yaml): thêm đúng 11 Maintenance operations, 26 component schemas, permissions/scopes, strict request/response contracts, errors, protected headers và examples. API Docs hiện hữu tự đọc file này; không sửa UI/registry production hoặc tạo specification thứ hai.
- [Hướng dẫn tích hợp FE](../api/MAINTENANCE-API-INTEGRATION.md): tiếng Việt, từng chức năng/request/response, DTO/history, version/revision, projected IDs, windows, loading/empty/error/permission UX, checklist FE; có Postman và Scheduler operation guide cùng tài liệu.
- [Maintenance Postman](../../postman/Maintenance-API.postman_collection.json): v2.1, 24 requests, saved examples, 11 positive và 13 negative; dùng [shared template](../../postman/IPS-Shared.template.json) và shared auth/cache/write guards hiện hữu.
- [API Guide](../api/API-GUIDE.md) và [Postman README](../../postman/README.md) đồng bộ navigation/inventory/hướng dẫn chạy. Không có credentials, server provisioning hoặc scheduled job mới.

## 2. Files tạo/chỉnh sửa

Baseline thực đo: `feat/maintenance-plan-cycle`, HEAD `ed0400fb92e92ca460a70434d23a97a78e181c08`, 1182 paths, index rỗng; exact migrations #1–#12, Contract1.4.0. Không fetch/switch hoặc Git mutation. [Exact manifest](evidence/MAINTENANCE-MVP-05/exact-manifest.json) gồm **7 existing edits +9 additions =16 files**, final inventory **1191**.

| Nhóm | Files |
| --- | --- |
| Existing documentation | `docs/api/openapi.yaml`, `docs/api/API-GUIDE.md`, `postman/README.md`, `postman/IPS-Shared.template.json` |
| Existing tooling/test inventories | `scripts/sync-postman.mjs`: đăng ký đúng một collection; `tests/postman/shared-environment.test.mjs`: giữ inventories bảy collection cũ, thêm24 requests; `tests/allocation/api-docs.test.mjs`: vẫn kiểm tra58 operations cũ, thêm11 và nhóm Maintenance cuối navigation |
| New developer/FE artifacts | Hướng dẫn FE, collection Maintenance và báo cáo này |
| New focused tests | [documentation-mvp.test.mjs](../../tests/maintenance/documentation-mvp.test.mjs), [runner](../../tests/maintenance/documentation-mvp-runner.mjs) |
| New evidence | [manifest](evidence/MAINTENANCE-MVP-05/exact-manifest.json), [preservation](evidence/MAINTENANCE-MVP-05/preservation.json), [verification](evidence/MAINTENANCE-MVP-05/verification.json), [TAP](evidence/MAINTENANCE-MVP-05/tests.tap) |

Không production business source, Frontend, schema/migrations, security profiles/contracts, dependency/package/lockfile hoặc `.env` thay đổi. Không sửa Decision Log/historical evidence. Các assertions nghiệp vụ cũ giữ nguyên; hai test inventory được mở rộng có kiểm tra phần cũ, không bỏ assertions hoặc chấp nhận tùy ý số lượng.

## 3. API coverage

| Method | Dưới `/api/maintenance` | Permission | Response |
| --- | --- | --- | --- |
| GET | `/plans` | maintenance.read | 200 list+pagination |
| POST | `/plans` | maintenance.plan.manage | 201 Plan mutation DTO |
| GET | `/plans/{id}` | maintenance.read | 200 detail, histories có pagination riêng |
| PATCH | `/plans/{id}` | maintenance.plan.manage | 200 Plan mutation DTO |
| POST | `/plans/{id}/pause` | maintenance.plan.manage | 200 PAUSED |
| POST | `/plans/{id}/resume` | maintenance.plan.manage | 200 ACTIVE, đồng bộ |
| POST | `/plans/{id}/end` | maintenance.plan.manage | 200 ENDED khi đủ điều kiện |
| GET | `/periods` | maintenance.read | 200 list+pagination+root queryWindow |
| GET | `/periods/{id}` | maintenance.read | 200 persisted detail/work history |
| GET | `/assets` | maintenance.read | 200 list+pagination/open-plan summary |
| GET | `/progress` | maintenance.progress.read | 200 aggregate, data.queryWindow |

Route exports/permissions/query allowlists và body fields đối chiếu actual source. Không Scheduler HTTP, Durable Resume pending/status/cancel hoặc execution/results APIs. Không business mismatch cần thay BA/source được phát hiện.

## 4. OpenAPI verification

Giữ version **3.1.0**, một shared specification; tổng69 operations/17 nhóm. `js-yaml` và Ajv hiện hữu kiểm tra parse, references toàn spec, operationId duy nhất, compile Maintenance schemas và existing shared schemas/examples qua relevant regressions. Đây là kiểm tra vocabulary subset tương thích Ajv hiện có và cấu trúc source contracts, **không tuyên bố đã chạy validator toàn bộ OpenAPI3.1 meta-model bên ngoài**; không cài dependency.

Mọi request example được kiểm tra với actual Zod schema; success/error examples kiểm tra JSON Schema. Kiểm tra canonical BIGINT vượt2^53/overflow/newline, integer coordinates, Gregorian date, post-trim length, unique checklist keys, unknown properties, nested pagination, nullable projected identity, work/audit histories. Actual HTTP responses sau Resume có cả PAUSE audit, include asset và projected periods cũng validate đúng schema. Non-Maintenance OpenAPI semantics được đối chiếu riêng khi kiểm tra preservation.

Không thêm constraints từ draft: PATCH không nhận assetId; reason/version/revision bắt buộc và có ít nhất một editable field. JSON Schema diễn đạt độ dài sau trim bằng pattern và `x-trimmed-*`, không áp maxLength lên untrimmed wire value. Date thực hợp lệ được source/format validator kiểm tra, không chỉ regex. Ba permissions độc lập, asset.read giao scope, no ADMIN bypass. Unknown/duplicate query, body256KiB, page/limit/windows và error mapping đều theo implementation.

## 5. Postman coverage và execution status

**Collection structure VALIDATED; requests VERIFIED THROUGH ACTUAL HTTP; collection EXECUTED E2E bằng Newman6.2.3.** Không chỉ validate JSON hoặc mô phỏng pm scripts. Newman cài sẵn toàn cục được nạp bởi runner; không thêm dependency/lockfile và không yêu cầu Postman trả phí.

Lượt cuối: **24/24 requests, 87/87 Newman assertions PASS**, requests failed0, assertions failed0/pending0; không skipped requests. Positive11/negative13 giữ exact expected status/error, không accepted-status list rộng hoặc skip failed assertions. Ngoài collection, thêm ba HTTP responses để xác minh plan detail sau lifecycle, asset include, projected rows và NO_PLAN sau End.

Shared environment giữ baseUrl localhost và write guards false/unverified;13 key Maintenance mới trống. Shared authEmail/authPassword chỉ điền local, tự lấy/cached token theo source chung. Không đọc/sửa file environment dùng thực bị Git ignore. Có thể dùng token local với autoLogin=false; E2E sử dụng JWT fixture **chỉ trong bộ nhớ**, local signed-token provider + production Bearer resolver, không tài khoản/Supabase thật. Không ghi raw headers/environment/summary/token ra evidence.

End success dùng plan riêng đủ điều kiện; End debt dùng fixture còn obligations. Không gọi execution/results; owner chỉ seed/inspect synthetic data trên cluster disposable, business requests dùng non-owner runtime. Mutation folders chỉ được gửi khi đủ shared write guard và target loopback đã xác nhận dùng DB cô lập; localhost đơn thuần không chứng minh isolation. Thiếu fixture SKIP phải được ghi riêng, không PASS.

## 6. Frontend integration readiness

Backend **DOCUMENTED / READY_FOR_FE_REVIEW**. Guide đủ cho Đạt/Trí dùng API mà không đọc internal design reports: list/create/detail/update/Pause/Resume/End, period/work history, NO_PLAN/PAUSED/debt, progress toàn population/window; request/response examples đầy đủ ở các mục mở rộng.

Đã ghi rõ version string/revision integer lấy từ response mới nhất, không tự tăng ở FE; refetch metrics/histories sau mutation và khi Scheduler refresh (Scheduler không tăng business version/revision). Projected id/code/workId null, chỉ persisted ID mới mở detail. Không coi CANCELLED/NA là completed; không tự tính lịch/progress từ page. 409 INVALID_STATE có thể debt/incomplete/UNKNOWN và không retry vô hạn; không đồng nhất network timeout với kết quả mutation.

**D-A03/E-I01 vẫn FE_ACK_PENDING**, có checklist ngắn để FE xác nhận request/response/version/lifecycle/projected identity/pagination/window/permission/summary/progress. Không FE_APPROVED, không sửa giao diện.

## 7. Actual verification results

| Kiểm tra mới trong MVP05, lượt cuối | Kết quả |
| --- | --- |
| Focused documentation contracts + actual Newman HTTP E2E | **6 leaf PASS**, 0 FAIL/SKIP |
| Relevant API/schema/OpenAPI/API Docs/shared Postman/QR/Notification contracts | **48 leaf PASS**, 0 FAIL/SKIP |
| Tổng Node tests duy nhất lượt cuối | **54 leaf PASS, 0 parent groups**, 0 FAIL/SKIP/cancelled |
| Newman bên trong một Node test nêu trên | **24 requests /87 assertions PASS**; không cộng87 vào54 leaf |
| JS syntax hai test scripts + sync script | PASS, exit0 |
| Shared Postman sync `--check` | PASS, 8 collections/210 requests/20 profiles |
| ESLint affected JS/test tooling | PASS, exit0; kết quả cuối trong verification |
| Manifest/preservation/links/UTF-8/whitespace/changed-file secret patterns | Kết quả cuối trong preservation/verification |

Tái lập: `node tests/maintenance/documentation-mvp-runner.mjs`. Commands/exits/stdout/runtime và cleanup được lưu trong [verification](evidence/MAINTENANCE-MVP-05/verification.json); TAP lượt cuối riêng. Không chạy lại417 tests hoặc production build vì không đổi production source/registry; số417 ở MVP04 là kết quả lịch sử đã được người dùng chấp nhận, **không cộng vào lượt này**. Không chạy live Supabase, scheduler job, Permission Admin hoặc unrelated suites.

Các lỗi development đã được giữ trong `previousAttempts`, không chuyển thành PASS:

1. Lượt đầu Node focused5PASS/1FAIL: token literal một phần được resolver phân loại AUTH_REQUIRED; sửa **input ví dụ** thành token ba phần sai chữ ký, giữ assertion AUTH_INVALID_TOKEN. Related39PASS/1FAIL do owned snapshot thiếu `public/api-docs.js`; sửa copy allowlist của runner, không sửa production source.
2. Lượt hai Newman87 assertions đã PASS nhưng Node HTTP schema check sau Resume FAIL do OpenAPI thiếu entityType PAUSE; đối chiếu actual Audit Repository và bổ sung schema. Related46PASS/2FAIL do inventories API Docs còn58/16 và tag mới đặt đầu; append tag cuối giữ thứ tự cũ, mở rộng inventory tests với58 existing +11 Maintenance và17 nhóm.

Ngoài các lượt runner trên, bước chuẩn bị saved examples cần chạy sync lại trước khi `--check` đạt; không có business failure hoặc đổi expected HTTP status để làm test PASS. Không sửa migrations/checksums hoặc shared error mapper.

## 8. Known limitations và blockers

- Metadata5000, plans1000, projection50000, window366 ngày; technical guards, không BA lifetime limits. Giảm window/page không giải quyết mọi complete-metadata overflow; không guarantee arbitrary-history scalability hoặc unlimited retry progress.
- Lifecycle synchronous max512steps/200new pairs/1000future effects/8MiB audit/25s operation, statement10s/transaction30s; incomplete rollback, không partial success hoặc durable workflow mới.
- Hot database outage có thể sanitized500 hoặc transport failure; 503 chỉ các mapped availability cases. Không reclassify mọi database error hoặc hứa tự replay mutation.
- **Workspace build FAIL giữ theo MVP04**, không rerun trong MVP05:31 TS2344 diagnostics/25 existing route files ngoài Maintenance, Context typing incompatibility, không Maintenance route trong diagnostics. Đề xuất task kỹ thuật riêng; không sửa legacy handlers hoặc tắt validation. Không production runtime smoke/build PASS claim.
- **SEC-03/DEP-01/DB-03 BLOCKED; shared deployment NOT AUTHORIZED.** Permission Admin historical5PASS/9FAIL, Dedicated Client DEFERRED TO DEP-01. D-B01–D-B04 deferred delivery; E-A01/E-W01/STEP05-GATE-01 OPEN. Không auto-close gates vì tài liệu hoàn tất.

## 9. Preservation và cleanup

Preservation đối chiếu tất cả1182 baseline paths với exact allowlist; branch/HEAD/index, production source/schema/#1–#12/profiles/contracts/package/local configuration và toàn bộ historical evidence giữ nguyên ngoài7 documentation/test-tooling edits được liệt kê. Secret-pattern scan chỉ exact16 changed files, không full-repository security audit. Links nội bộ và JSON/YAML/JS syntax được kiểm tra; template không credentials, JWT, service-role key hoặc database URL.

Runner dùng owned source snapshot để fixtures không ghi đè fixed historical evidence paths. Native profile PASS stage12:27 tables/304 columns/204 constraints/122 indexes/3 triggers/4 functions/27 sequences/74 policies; runtime `ips_app_runtime_v1` non-owner/NOSUPERUSER/NOBYPASSRLS/NOINHERIT/no owner membership. Fresh#1–#12 và upgrade#9→#12 chỉ trong fixture cô lập. Production resolver gọi local provider; không shared database access.

Cleanup PASS: owned Next/provider/clients dừng, disposable databases còn0/test clients0, cluster stopped/files removed; parent đã xóa snapshot/generated clients/junctions sau khi child thoát (child có thể ghi pending generated DLL cleanup trên Windows). Các authoring scripts tạm được xóa riêng; không xóa/move historical evidence hoặc user resources.

## 10. Readiness cho MVP06

Đề xuất **MAINTENANCE_MVP_05_DOCUMENTATION_READY_FOR_REVIEW**: 11 operations có contracts/examples, Postman shared environment và E2E, FE/Scheduler guide, focused verification và known blockers rõ ràng; không unresolved documentation mismatch trong phạm vi đã đối chiếu.

Chưa nghiệm thu toàn hệ thống/production deployment hoặc FE integration. **Dừng chờ review trước MVP06 — Backend Handover & PR.** Không stage, commit, push, PR, merge, deploy, migrate/provision database chung hoặc tạo scheduler job.
