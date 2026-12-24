# FR-06 Maintenance — STEP 01.2: Technical Approval & Business Decision Gate

Ngày ghi nhận: **23/12/2026**, UTC+7. Nguồn phê duyệt: chỉ thị STEP 01.2 do người dùng cung cấp, xác nhận người phụ trách Backend đã review STEP 01/01.1 và phê duyệt tám định hướng kỹ thuật. Không bổ sung tên người phê duyệt hoặc thời điểm ký duyệt chưa được cung cấp.

**MAINTENANCE_TECHNICAL_APPROVED_WAITING_BA_CONFIRMATION**

```text
TECHNICAL_DESIGN_APPROVED = true
BUSINESS_DECISIONS_APPROVED = false
IMPLEMENTATION_APPROVED = false
SHARED_DEPLOYMENT_APPROVED = false
```

**Technical: 8/8 APPROVED. Business: Q1–Q7 đều PENDING_BA_CONFIRMATION.** Technical approval không phải BA approval, FE approval, authorization sửa source/tạo branch hoặc quyền chạy migration/profile. FE chưa có xác nhận về contract optimistic concurrency. Chỉ tạo báo cáo này, không thay lịch sử quyết định trong hai báo cáo trước.

Nguồn đối chiếu: [AGENTS.md](../../AGENTS.md), [FR-06 v0.4, nhất là mục 16](YeuCauChucNang_QuanLyBaoTri.md), [Database Word](Thiet_ke_Database_Quan_ly_bao_tri.docx), [API Word](Thiet_ke_API_Quan_ly_bao_tri.docx), [DBML](Quan_ly_bao_tri.dbml), [STEP 01](MAINTENANCE-STEP-01-BASELINE-REVIEW.md), [STEP 01.1](MAINTENANCE-STEP-01.1-TECHNICAL-DECISIONS.md). Đã đối chiếu các phần liên quan đến revision, pause/end, kỳ hạn, work history, scheduler và API; không thực hiện lại toàn bộ Baseline Review. Bốn tài liệu nguồn giữ nguyên nội dung/hash so với bước trước.

## 1. Technical Approval Register — 8/8 APPROVED

Approval bên dưới giới hạn ở **thiết kế kỹ thuật đúng nội dung được người dùng xác nhận**. Các quy tắc Q1–Q7, test evidence chưa chạy, cấu hình production và thao tác implementation không được nâng trạng thái theo bảng này.

| ID | Trạng thái | Nội dung kỹ thuật được duyệt | Giới hạn / gate còn lại |
| --- | --- | --- | --- |
| TD-A01 — Permission Contract | **APPROVED** | Thiết kế nâng 1.3.0→1.4.0; giữ 34 entries cũ; chỉ thêm `maintenance.read`, `maintenance.plan.manage`, `maintenance.progress.read`; candidate 37 entries = 32 ENABLED + 5 BLOCKED | Giữ ceilings trên quyền cũ; ceilings ba quyền mới theo hướng đã review. Không grant/seed/provision. File contract thực tế vẫn 1.3.0, chưa sửa |
| TD-A02 — Database Foundation | **APPROVED** | Đúng 7 bảng: maintenance_plans, maintenance_plan_revisions, maintenance_periods, maintenance_pauses, maintenance_works, maintenance_audit_logs, maintenance_inspections | Inspections chỉ structural dependency; hoãn results/referrals. #11 chỉ khi baseline mới vẫn kết thúc #10; chưa có migration thực thi |
| TD-A03 — Revision Mapping | **APPROVED** | Tách global sequence_no/local occurrence_index; giữ period ID/global sequence đã materialize; revision boundaries/inherited tombstones; không reuse định danh đã loại và không hồi tố due/overdue/started/completed | Chỉ duyệt cấu trúc định danh/mapping kỹ thuật. Chính sách chọn occurrence đầu/rebase **Q1 vẫn PENDING**; không ghi ví dụ phương án A thành expected BA đã chốt |
| TD-A04 — Optimistic Concurrency | **APPROVED** | lock_version độc lập revision_no; API mutation dùng expectedVersion + expectedRevisionNo; so version sau transaction lock; stale mutation bị chặn; scheduler không tăng client lock_version | Phải thông báo và thống nhất contract với FE trước tích hợp. Không đổi Word/API/source trong STEP 01.2 |
| TD-A05 — Scheduler | **APPROVED** | Server-only CLI/external scheduler, UTC+7, durable per-plan cursor, bounded catch-up, transaction theo plan, idempotency/history guard; không Redis/BullMQ/web timer | Không duyệt blanket mọi catch-up semantics, checkpoint carrier hay cấu hình production. 00:05 UTC+7 và các budget số ở STEP 01.1 không tự trở thành cron đã triển khai |
| TD-A06 — API Contract | **APPROVED** | Giữ đúng 11 operations dưới đây; strict validation, canonical BIGINT, pagination, Data Scope và minimal asset projection | Không mở assignment/start/result/replacement/notification API. Quy tắc nghiệp vụ còn pending và FE integration cần gates riêng |
| TD-A07 — Security | **APPROVED** | Local non-owner runtime, RLS/column ACL, revision/audit append-only, không UPDATE identity fields/owner fallback; exact stage-aware verifier, giữ migration và historical security manifests | Cần native validation/deny tests thực tế. Không apply profile, hợp thức hóa shared drift hoặc đóng SEC-03/DEP-01/DB-03 |
| TD-A08 — Git | **APPROVED** | Hướng branch `feat/maintenance-plan-cycle` trực tiếp từ origin/main mới nhất, sau kiểm tra baseline/preservation | Chỉ duyệt phương án branch; **chưa fetch/switch/checkout/tạo branch** trong STEP 01.2 |

Phạm vi TD-A06, không thêm operation thứ 12:

| Method | Path |
| --- | --- |
| GET | `/api/maintenance/plans` |
| POST | `/api/maintenance/plans` |
| GET | `/api/maintenance/plans/{id}` |
| PATCH | `/api/maintenance/plans/{id}` |
| POST | `/api/maintenance/plans/{id}/pause` |
| POST | `/api/maintenance/plans/{id}/resume` |
| POST | `/api/maintenance/plans/{id}/end` |
| GET | `/api/maintenance/periods` |
| GET | `/api/maintenance/periods/{id}` |
| GET | `/api/maintenance/assets` |
| GET | `/api/maintenance/progress` |

Ba quyền mới không bao gồm quyền thực hiện/hoàn thành work hoặc tạo replacement. Các workflow đó vẫn ngoài scope dù database foundation có bảng works. Chưa có quyền nghiệp vụ mặc định cho ADMIN hoặc cơ chế tự cấp ALL.

## 2. Business Decision Register — Q1–Q7 PENDING

Khuyến nghị dưới đây là nội dung đang trình BA, **không phải quy tắc đã được phép triển khai**. Việc Backend chọn hướng kỹ thuật không thay thế xác nhận nghiệp vụ. Riêng Q3/Q5/Q6 đọc theo bản cập nhật STEP 01.2 này, không dùng khuyến nghị cũ trong STEP 01.1 làm quyết định cuối.

| ID | Trạng thái | Khuyến nghị hiện hành để BA xác nhận | Tác động cần xác nhận |
| --- | --- | --- | --- |
| Q1 — Schedule Revision | **PENDING_BA_CONFIRMATION** | Tính lịch tương lai từ anchor/interval mới; chọn occurrence đầu hợp lệ sau lower bound; giữ ID/global sequence materialized; không đổi kỳ đã đến hạn/bắt đầu | Duyệt chính sách rebase A tại STEP 01.1, không chỉ duyệt cách lưu boundaries. Cùng input có thể ra due kế tiếp khác phương án giữ k cũ |
| Q2 — Early Resume | **PENDING_BA_CONFIRMATION** | Cho resume trước due của kỳ đã bị hủy; giữ NA/CANCELLED, không revive/tự sinh work; chọn occurrence còn áp dụng tiếp theo | Có thể mất một lượt future đã bị loại do pause nhưng giữ đúng lịch sử; không dùng resume để thay thế việc đã hủy |
| Q3 — Overdue Work During Pause | **PENDING_BA_CONFIRMATION** | Giữ kỳ đã đến hạn/quá hạn chưa hoàn thành **và giữ work chưa bắt đầu tương ứng**; chỉ hủy work chưa bắt đầu thuộc kỳ tương lai theo pause rule; đề xuất chặn execution PERIODIC khi plan PAUSED | Thu hẹp cách hiểu §16.3(b); không xóa nghĩa vụ tồn đọng. Sau resume work tồn đọng được xử lý tiếp theo workflow hợp lệ; cancelled history thủ công phải xử lý riêng |
| Q4 — Pause/Resume Date Boundary | **PENDING_BA_CONFIRMATION** | Dùng business date UTC+7, hai đầu pause/resume inclusive đối với occurrence bị bỏ qua; next future due>resume date; **không loại nghĩa vụ được bảo lưu theo Q3** | BA xác nhận ưu tiên Q3 trên biên ngày và same-day pause/resume; không áp interval ngày một cách mù quáng lên kỳ đã đến hạn |
| Q5 — End Plan | **PENDING_BA_CONFIRMATION** | Chặn end khi có IN_PROGRESS **hoặc kỳ đã đến hạn/quá hạn chưa giải quyết**; chỉ hủy work chưa bắt đầu/future periods thành NA theo end rule; giữ lịch sử, không reopen | Không cho end để bỏ nghĩa vụ cũ; có thể cần workflow work/result tương lai để đủ điều kiện end |
| Q6 — Backdated Plan | **PENDING_BA_CONFIRMATION** | Khuyến nghị **phương án B**: anchor quá khứ được phép nếu kỳ đầu k=1 không trước business today; kỳ đầu đã quá hạn thì từ chối create | Không sinh hàng loạt nghĩa vụ hồi tố cho plan mới. Catch-up chỉ phục hồi occurrence hợp lệ của plan đã tồn tại, không dùng để lách create validation |
| Q7 — Immediate Generation | **PENDING_BA_CONFIRMATION** | Create/resume có occurrence hợp lệ trong generation window thì sinh ngay bằng cùng private generation primitive; transaction/idempotency/audit; tách initiating human và system generation actor | Side effect API cần BA xác nhận; không generation logic thứ hai, public job endpoint, actor override hoặc Notification event mới |

Chưa có câu trả lời BA cho bất kỳ Q nào. Không suy “đồng ý khuyến nghị” từ technical approval; không ghi BA_APPROVED/FE_APPROVED. Tin nhắn ở mục 8 là bản nháp, chưa được gửi.

## 3. Điều chỉnh khuyến nghị Q3, Q5, Q6 và các trường hợp biên

### 3.1. Before/after so với STEP 01.1

| Quyết định | Khuyến nghị trước tại STEP 01.1 | Khuyến nghị cập nhật STEP 01.2 | Hệ quả thiết kế / acceptance |
| --- | --- | --- | --- |
| Q3 | Giữ period OPEN/OVERDUE, nhưng còn cho xử lý cancel work quá hạn theo pause và không auto replacement | **Giữ cả period lẫn work chưa bắt đầu đã đến hạn/quá hạn**; chỉ future work thuộc pause rule mới bị hủy | Không vô tình biến work tồn đọng thành CANCELLED do pause; status/assignment hiện có được giữ. Chặn execution khi PAUSED là dependency của task quản lý work sau này |
| Q5 | Đề xuất chặn IN_PROGRESS; có thể end, hủy việc future và giữ overdue/history | **Thêm gate chặn end nếu còn nghĩa vụ due/overdue chưa được giải quyết** | Giữ overdue không đủ: nếu còn tồn đọng thì plan chưa ENDED, không ghi ended_at, không hủy một phần future jobs để rồi trả conflict |
| Q6 | Khuyến nghị A catch-up từ k1 cho plan mới có anchor cũ | Chuyển sang khuyến nghị **B**, reject create nếu first due<today | Phân biệt ngày anchor với ngày kỳ đầu; không tự chọn k>1 để bỏ kỳ quá khứ khi create. Operational catch-up của plan cũ vẫn cần đúng cursor/history guards |

Hai báo cáo STEP 01/01.1 được giữ nguyên. Bảng này ghi nhận **khuyến nghị mới**, không sửa FR-06/Word/DBML và không mặc nhiên giải quyết mâu thuẫn nghiệp vụ cho BA.

### 3.2. Q3 — bảo lưu nghĩa vụ và work, không nhầm với lịch tương lai

Ký hiệu phân tích đề xuất để BA xác nhận: P là business date tại lúc pause được xét sau lock. “Đã đến hạn/quá hạn” là occurrence còn áp dụng, chưa hoàn thành, có dueDate≤P. “Tương lai” có dueDate>P. Không lấy ngày chạy scheduler sau đó làm lại mốc P để phân loại lại lịch đã pause.

| Trạng thái trước pause | Kết quả theo khuyến nghị Q3 mới — vẫn chờ BA |
| --- | --- |
| Period OPEN, dueDate<P, work UNASSIGNED/ASSIGNED | Giữ period OPEN, due và work/status/assignment; không hủy, không NA/COMPLETED. Execution bị chặn trong PAUSED theo policy work cần xác nhận |
| Period OPEN, dueDate=P, work chưa bắt đầu | Cũng bảo lưu vì DUE có hiệu lực suốt ngày. Không loại chỉ vì P là đầu khoảng pause inclusive |
| Period future, work UNASSIGNED/ASSIGNED | Chỉ nhóm future này được xem xét cancel do pause, lưu actor/reason/audit; period tương ứng xử lý NA theo pause rule được BA xác nhận. Resume không tự phục hồi |
| Có work IN_PROGRESS | Pause chưa có hiệu lực; từ chối theo §16.3(c), không cancel/xóa result và không xử lý một phần các work khác |
| Period OPEN đã due/overdue, **mọi work đều CANCELLED do hủy thủ công trước đó** | Period vẫn là nghĩa vụ OPEN chưa hoàn thành. Giữ nguyên toàn bộ cancellation history; không un-cancel, auto replacement, COMPLETED hoặc NA để bỏ tồn đọng |
| Period OPEN future, mọi work đã CANCELLED thủ công | Hủy thủ công tự nó không hủy kỳ. Không generation replacement; chỉ xử lý kỳ theo future pause/end rule nếu BA đã xác nhận và đúng điều kiện, không suy NA chỉ từ cancelled history |
| Work CONDITION cùng asset nhưng không thuộc kỳ của plan | Không đưa vào lệnh hủy/giữ PERIODIC hàng loạt của plan; workflow CONDITION không thuộc 11 operations hiện tại |

**Trường hợp OPEN + cancelled work history:** cancellation work không phải completion period. Scheduler history guard phải nhìn cả các work đã CANCELLED; partial unique “một work chưa hủy” không phải lệnh cho phép chèn work thay thế. Đường tạo replacement/assignment/execution/results thuộc task quản lý công việc sau này và yêu cầu quyền tương ứng; không mở thêm 7 permission hoặc tạo endpoint thứ 12 để xử lý trong foundation. Nếu không có workflow được duyệt để giải quyết tồn đọng, ghi nhận dependency chứ không dùng owner SQL hay plan.manage để vượt qua.

Với occurrence hợp lệ của plan cũ chưa materialize do outage trước P, không được kết luận “không có period row nên không có nghĩa vụ”. Logic mapping/cursor phải bảo lưu phần lịch thuộc Q3, không gộp vào skipped pause range. Không sinh rows/work trên PAUSED chỉ để che lỗi; cách materialize/catch-up khi resume phải theo Q7 và bounded scheduler đã duyệt kỹ thuật.

### 3.3. Q5 — end preconditions và trạng thái không được thay thế

Trước end, cần xét cả IN_PROGRESS và mọi nghĩa vụ đến hạn/quá hạn **còn áp dụng** chưa được giải quyết, bao gồm OPEN với cancelled history và logical occurrence bị bỏ sót do lỗi scheduler. Kỳ đã hợp lệ NA/skipped do pause không bị tính lại thành nợ chỉ vì ngày lịch đã trôi qua; việc phân loại phải nhất quán Q3/Q4. Không chỉ kiểm tra “còn active work hay không”.

Nếu có blocker, đề xuất từ chối toàn transaction: không ENDED, không ended_at, không version/audit thành công và không hủy một phần future work. Không sửa period thành COMPLETED/NA hoặc thay due để cho qua end. Nếu không còn blockers và BA chốt Q5, mới cancel work chưa bắt đầu thuộc future periods, đánh dấu future periods tương ứng NA, ghi reason/audit/end atomically. Không reopen.

End từ PAUSED không được giả có resume để giải quyết nợ. Representation pause history khi end (resumedAt giữ NULL, effective end suy từ endedAt theo STEP 01.1) là mô tả kỹ thuật, không miễn các business preconditions mới. Hook retirement FR-03 cần thống nhất riêng với end policy; task này không triển khai hook hoặc dùng retirement làm đường bypass.

### 3.4. Q6 — anchor trong quá khứ khác kỳ đầu đã quá hạn

Ví dụ giả định **business today=25/03/2027**, không phải dữ liệu thực đã tạo:

| Anchor / chu kỳ | First due cố định k=1 | Kết quả khuyến nghị B, chờ BA |
| --- | --- | --- |
| 31/01/2027, 2 MONTH | 31/03/2027 | Cho phép qua date gate dù anchor ở quá khứ |
| 31/01/2027, 1 MONTH | 28/02/2027 | Từ chối create; không nhảy sang k2=31/03 để làm hợp lệ |
| 25/02/2027, 1 MONTH | 25/03/2027 | Cho phép qua date gate vì DUE hôm nay chưa OVERDUE; immediate generation theo Q7 |
| 24/03/2027, 1 DAY | 25/03/2027 | Cho phép qua date gate |
| 23/03/2027, 1 DAY | 24/03/2027 | Từ chối create, không tạo backlog hồi tố |

Các gate asset/permission/checklist/duplicate plan vẫn áp dụng độc lập. Q1 chọn local K sau lower bound **khi sửa revision** không được dùng thay first k=1 của **create**. Nếu plan đã tồn tại hợp lệ và scheduler nghỉ nhiều ngày, catch-up từ durable cursor vẫn phục hồi các occurrence hợp lệ; không reject chúng như một request tạo plan mới. Không tự sửa/xóa lịch sử của dữ liệu cũ để áp ngược policy mới.

Date gate cần clock UTC+7 tường minh trong domain transaction; không thêm CHECK phụ thuộc CURRENT_DATE/timezone máy chủ khiến một row hôm nay hợp lệ tự thành bất hợp lệ vào ngày mai. Chưa thêm validation/error code hoặc test source trong bước này.

## 4. Requirement conflicts và dependency cần BA xác nhận

| ID | Nguồn / điểm chưa thống nhất | Nội dung cần BA xác nhận / dependency |
| --- | --- | --- |
| C-01 | FR-06 §16.3(b) và DB Word diễn đạt hủy mọi work chưa bắt đầu, period thành NA; Q3 mới bảo lưu due/overdue | Xác nhận ngoại lệ bảo lưu cả period/work với dueDate≤pauseDate. Technical approval không tự sửa nghĩa mục16; cần quyết định BA làm căn cứ cập nhật tài liệu sau này |
| C-02 | Q4 khoảng ngày inclusive chồng với dueDate=pauseDate được Q3 giữ | Khuyến nghị ưu tiên **nghĩa vụ được bảo lưu Q3 trước**, sau đó mới áp skipped-date range lên eligible future occurrences. Không xóa nghĩa vụ DUE đầu ngày chỉ vì pause giữa ngày |
| C-03 | Same-day pause/resume và future work đã bị cancel/NA trước resume | Nếu cùng ngày, không có ngày future nằm giữa hai ngày bằng nhau; due hôm đó thuộc Q3 vẫn giữ. Tuy vậy future row đã bị loại theo pause action không được revive; chọn next applicable theo Q2. BA cần xác nhận kết hợp này, không hiểu “cùng ngày” là hoàn tác pause |
| C-04 | §16.3(d) next due>resumeDate nhưng vẫn có old debt | Phân biệt **next future scheduled occurrence** với **nghĩa vụ cũ chưa hoàn thành**. Không dùng quy tắc resume để nhảy qua overdue được giữ. `nextDueDate`/progress semantics cần thống nhất với FE sau BA; không tự thêm field/operation vào source |
| C-05 | §16.4 hủy work giữ kỳ, trong khi Q5 chặn end khi còn kỳ chưa giải quyết | OPEN với mọi work CANCELLED vẫn chặn end nếu đã due/overdue; không auto replacement/NA. Resolution cần task work/replacement/result sau này, chưa được cấp quyền ở foundation |
| C-06 | §16.7(b) mô tả retirement kết thúc plan; Q5 thêm debt gate cho explicit end | Q5 đang trình cho explicit end. Không suy full retirement đã được giải quyết hoặc tự mở FR-03 hook. Nghiệp vụ retirement và xử lý nợ phải thống nhất trong task tích hợp riêng |
| C-07 | DB Word §4 catch-up lỗi scheduler; khuyến nghị cũ Q6-A cho backdated create | Chốt Q6-B: không tạo nghĩa vụ hồi tố cho plan mới; catch-up chỉ plan đã tồn tại. Không trộn hai tình huống để bỏ valid backlog hoặc tạo hàng loạt kỳ quá khứ |
| C-08 | Q7 immediate generation tạo side effect chưa diễn giải đủ trong API Word | Chốt cùng private primitive, transaction/cursor/history guard và audit; failed generation rollback cả create/resume. Phân biệt initiating human actor và system generation actor, không impersonation/null actor client |
| C-09 | Immediate resume gặp operational backlog vượt một slice/budget | Không bỏ nghĩa vụ cũ để nhảy tới future work hoặc báo complete giả. Contract về backlog/continuation phải rõ khi implementation; bounded slice không được biến thành bỏ sót occurrence hợp lệ |
| C-10 | Foundation chưa có execution/results/FR-07 nhưng Q3 yêu cầu chặn thực hiện trong PAUSED | Đây là dependency/acceptance của task quản lý work sau này. Không claim 11 operations hiện tại đã triển khai execution guard; không tạo adapter repairOpen=false hoặc bổ sung work permission ngoài scope |
| C-11 | API Word chỉ expectedRevisionNo, TD-A04 yêu cầu expectedVersion độc lập | Backend technical approval đã có, FE agreement chưa có; phải cung cấp request/response/version/error semantics trước FE integration. Không tự ghi FE_APPROVED |
| C-12 | Blueprint FK ghép dùng overlapping relation fields, chưa qua Prisma/native tests | TD-A02/A03/A07 không thay bằng chứng validator. Nếu native Prisma validation lỗi, dừng review representation; không bỏ FK/asset consistency hoặc thêm owner fallback để làm test xanh |

Không đổi enum period/work để xử lý các điểm pending: period OPEN vẫn có dueStatus tính theo ngày; PAUSED là plan state, không tự tạo work status mới. Tiến độ phải giữ nghĩa vụ Q3 trong planned/outstanding nếu BA chốt; future NA được loại đúng rule, không dùng số work chưa hủy thay số kỳ cần hoàn thành. Notification khi plan PAUSED/giữ debt là dependency của task Notification Maintenance, không tự phát/tắt event trong báo cáo này.

Các khuyến nghị mới phải được BA xác nhận và lưu nguồn xác nhận trước khi dùng làm acceptance implementation. Sau đó chủ tài liệu đồng bộ FR-06/Word/API/DBML ở bước được giao; **không sửa tài liệu gốc hoặc hai báo cáo lịch sử trong STEP 01.2**.

## 5. Implementation acceptance gates

Đây là gates cho các bước được phê duyệt sau, **chưa thực thi trong STEP 01.2**. Toàn bộ tests dưới đây là NOT RUN; technical approval hoặc 13 design-oracle assertions của STEP 01.1 không được dùng thay test implementation.

| Gate | Điều kiện nghiệm thu / evidence phải có | Khi phải dừng |
| --- | --- | --- |
| G-01 — Decision/authorization | Q1–Q7 được xác nhận từng mục, có nguồn; xử lý conflicts trên; có lệnh implementation STEP02 riêng và exact allowlist | Chưa BA hoặc chưa lệnh triển khai: giữ IMPLEMENTATION_APPROVED=false, không tạo source/migration |
| G-02 — Native Prisma validation | Native Prisma validate/generate trên full schema additive với reverse Asset/User relations; xác minh overlapping FK scalar fields, nullable composite references và đúng 7 models | Validation lỗi: review representation, không bỏ composite FK/đổi integrity assumptions hoặc dùng fake validator |
| G-03 — Generated/property-based mapping | Generated cases có seed tái hiện được: DAY/WEEK/MONTH/YEAR, cuối tháng/năm nhuận, K>1, same-S revisions, nhiều cutovers, inherited NA, virtual pause và projected→materialized. Chứng minh inverse mapping/unique coordinate, không reuse ID và không hồi tố frozen periods | Counterexample phải giữ để sửa/review; không bỏ case, đổi expected theo bug hoặc gọi examples là proof tổng quát. Không cài dependency trong bước này |
| G-04 — Permission compatibility | Candidate37/32/5, đúng3 additions; old34/ceilings/semantics nguyên; role/scope/alias/admin/NPT/expired/revoked cases; provisioning/effective catalog cùng nguồn | Grant tự sinh, quyền cũ thay đổi, mở7 code deferred hoặc ADMIN bypass đều fail |
| G-05 — Native DB constraints | Fresh/upgrade isolated thật; positive/negative tests composite FK period.plan.asset/work.asset/inspection.asset, cross-plan revision, CHECKs, partial uniques và metadata | Không coi separate FK hoặc mock Prisma là chứng minh cross-asset consistency; lỗi không được chuyển thành skip |
| G-06 — Runtime security negative | Kết nối non-owner/NOBYPASSRLS thật; deny UPDATE identity fields/revision/audit, DELETE/TRUNCATE/DDL, inspection access ngoài profile; verify column ACL/sequence/RLS/defaults/membership | Owner fallback/broad grants/extra policy hoặc sửa historical manifest để xanh đều fail. Owner seed phải tách khỏi runtime-security proof |
| G-07 — Transaction/concurrency | Version check sau lock; same-version race chỉ một mutation; plan→period/work changes và audit/cursor atomic; inject failure bảo đảm rollback | Stale mutation thành công hoặc state/audit/cursor dở dang đều fail; transition duplicate không audit trùng |
| G-08 — Scheduler resilience | Crash trước/sau DB commit/checkpoint; bounded retries; poison-plan fairness/starvation; backlog budget/continuation; revision reset cursor; no lost valid occurrence/no false COMPLETE | Không persist cursor trước commit, không xóa pending IDs để vượt budget; checkpoint/target drift dừng review |
| G-09 — OPEN + cancelled history | Test cả manual-cancel history và pause-cancel history; period OPEN due/overdue còn nghĩa vụ, job không tạo replacement; Q5 chặn end đúng, progress không che debt | Không auto COMPLETE/NA/uncancel hoặc chèn work chỉ vì live-work unique đang trống |
| G-10 — Pause/resume calendar | Same-day, hai đầu inclusive, 23:59:59.999→00:00 UTC+7, server TZ khác, due=pauseDate, overdue trước pause và future NA sau early resume | Q4 không được xóa nghĩa vụ Q3; không date drift, backfill pause hoặc revive NA/CANCELLED |
| G-11 — Create/resume generation | Q6-B first k1<today reject; first due=today allowed date gate; Q7 chỉ eligible occurrences, same private primitive với CLI; duplicate/concurrent không trùng, generation lỗi rollback cả create/resume và human/system audits | Không lấy K>1 để hợp thức hóa backdated create; không generation logic thứ hai/Notification ngoài scope |
| G-12 — FE/API agreement | FE nhận và thống nhất expectedVersion/expectedRevisionNo, version string, stale response, histories/window/minimal projection semantics liên quan trước tích hợp; lưu acknowledgement thực tế | Chưa agreement thì FE integration chưa ready; không ghi FE_APPROVED chỉ vì API design được Backend duyệt |
| G-13 — Historical/regression preservation | Migration#1–#10/checksums/manifests/QR UUID/dữ liệu cũ giữ nguyên; fresh#1–#11 + upgrade#10→#11; chạy regression có dependency trực tiếp | SKIP không tính PASS; Permission Admin5/9, FE/legacy gaps và3 deployment blockers không đổi thành PASS bởi Maintenance tests |

Scope theo giai đoạn: Database Foundation thực hiện các gate schema/contract/constraints/local security phù hợp sau khi được giao; scheduler/API/workflow gates được giữ cho bước implementation tương ứng. Không yêu cầu triển khai work execution/FR-07/retirement/Notification ngoài scope chỉ để “đóng gate” trong STEP02.

## 6. STEP 02 readiness checklist — chỉ chuẩn bị, chưa thực hiện

Các ô dưới là checklist **tại thời điểm triển khai tương lai**, không phải ghi rằng đã chạy ở STEP 01.2:

- [ ] Có BA confirmation Q1–Q7, xử lý conflicts và lệnh STEP02/exact allowlist; phân biệt implementation approval với technical approval.
- [ ] Recheck Git status/HEAD/upstream; bảo toàn toàn bộ tracked/untracked, bốn tài liệu FR-06, các báo cáo/evidence và local configs.
- [ ] Kiểm tra remote main/PR baseline/migration chain mới nhất và path collisions; chỉ fetch/tạo `feat/maintenance-plan-cycle` khi lệnh kế tiếp cho phép, branch trực tiếp origin/main mới.
- [ ] Xác nhận baseline vẫn kết thúc #10 trước khi đặt ordinal #11; nếu có migration mới, dừng chốt lại chain, không ghi đè hoặc sửa lịch sử.
- [ ] Chốt additive Prisma schema đúng7 bảng/relations và mapping metadata; inspections structural-only; hoãn results/referrals; native Prisma validation trước migration review.
- [ ] Chuẩn bị SQL #11 có FK ghép, identity/CHECK/partial indexes/state metadata; giữ nguyên #1–#10/checksums. Không migrate Supabase.
- [ ] Chuẩn bị exact catalog manifest/stage-aware verifier mới từ môi trường cô lập; không chụp shared drift làm expected baseline.
- [ ] Chuẩn bị local non-owner runtime profile, RLS/column ACL/sequence rights và deny tests; revision/audit append-only, không owner fallback/default grants không review.
- [ ] Thiết kế/triển khai Contract1.4.0 trong allowlist được duyệt: giữ34, thêm3, kiểm thử37/32/5; không seed/provision grant dùng chung.
- [ ] Chạy fresh migration và upgrade regression cô lập; native constraint/security negative/atomicity tests, lưu evidence an toàn và bảo toàn dữ liệu/QR/Auth/history cũ.
- [ ] Bổ sung generated/property-based cases và tests G-09/G-10 liên quan thiết kế đã BA chốt; không thay assertions cũ để che FAIL.
- [ ] Lập báo cáo STEP02 có kết quả thực chạy/NOT RUN/SKIP chính xác; giữ SEC-03/DEP-01/DB-03 BLOCKED, dừng đúng điểm review được giao.

Tham chiếu file allowlist dự kiến ở STEP01.1 mục10.2 chỉ để chuẩn bị; chưa biến toàn bộ danh sách đó thành authorization STEP02. Không tạo schema/profile/SQL/test/checkpoint hoặc branch trong bước đăng ký quyết định này.

## 7. Scope exclusions, blockers và preservation

| Nội dung | Trạng thái giữ nguyên |
| --- | --- |
| Q1–Q7 business | Chưa BA confirmation; chưa acceptance nghiệp vụ để triển khai |
| Implementation | Chưa được phép sửa source/schema/Permission Contract, viết production tests, tạo/chạy migration hoặc áp profile |
| Shared deployment | Chưa được duyệt; không ghi Supabase, grant/RLS/ACL, migrate/backfill/provision/recovery |
| SEC-03 | **BLOCKED**; không dependency/runtime artifact remediation hoặc audit mới trong scope này |
| DEP-01 | **BLOCKED**; không đổi database identity/profile hoặc triển khai Dedicated Permission Admin Client |
| DB-03 | **BLOCKED**; không tự chấp nhận recovery/backup gap hoặc thực hiện restore |
| Permission Admin isolated | Giữ **5 PASS / 9 FAIL**; Dedicated Client **DEFERRED TO DEP-01**; không live grant/revoke |
| FE | Không sửa trang/components; expectedVersion và các semantics liên quan chưa được FE xác nhận; historical FE/legacy gaps không bị đóng |
| Integrations ngoài scope | FR-07 execution, FR-03 retirement hook, 8 Maintenance Notification events; không adapter giả/repairOpen=false/mở event catalog |
| Dependencies/docs/history/Git | Không cài package; không sửa Word/DBML/STEP01/STEP01.1 hoặc xóa evidence; không Git mutation/commit/push/PR/merge |

Evidence thực tế STEP01.2 chỉ gồm đọc chỉ thị/AGENTS, đối chiếu các đoạn cần thiết trong nguồn đã có, kiểm tra local preservation và validation chính báo cáo. Không test implementation, không Prisma validation/generate, không SQL/database connection, không baseline network scan/fetch mới. SHA remote/PR và live catalog trong các báo cáo trước là snapshot lịch sử, không được gọi là kiểm chứng mới ngày23/12.

Working tree đầu bước: `feat/notification-module`, HEAD `14a19a7c0d37e9a96c02bb914652e9c9695860b9`, 498 tracked, 435 untracked; staged/modified tracked rỗng. Preservation aggregate dùng sorted path+NUL+file-content-digest như các bước trước: tracked SHA-256 `b8a37c3061889733176ca0f09f8186f2b2ed1699e2ae73f1b952016242b12af7`; prior-untracked SHA-256 `845a8f0740579b2f17d36527f02b69a3913b97990dab2b7bf3f0c0d34eb03317`. Bốn tài liệu gốc và hai báo cáo lịch sử nằm trong tập được bảo toàn.

Kiểm tra cuối báo cáo: đủ8 technical approvals,7 pending business decisions,11 method/path duy nhất và8 sections; cả7 liên kết nội bộ resolve. Hash xác nhận498 tracked và435 prior-untracked giữ nguyên; staged/modified tracked rỗng, chỉ thêm register này. `git diff --check` exit0 áp dụng tracked diff rỗng; report untracked được kiểm tra whitespace riêng, không có trailing whitespace hoặc finding chưa xử lý trong secret-pattern scan của báo cáo. Không coi đây là full-history secret audit hoặc application test PASS.

**File duy nhất agent tạo:** `docs/reports/MAINTENANCE-STEP-01.2-DECISION-REGISTER.md`. Không gửi tin nhắn cho BA hoặc bất kỳ người thứ ba nào. Draft bên dưới để người dùng review/copy gửi; không phải bằng chứng đã liên hệ hay có phản hồi BA.

## 8. Tin nhắn ngắn gửi BA — bản nháp, chưa gửi

> Nhờ BA xác nhận từng mục Q1–Q7 cho FR-06. Backend đã duyệt hướng kỹ thuật, chưa triển khai; dưới đây vẫn là khuyến nghị nghiệp vụ:
>
> - **Q1:** Khi sửa lịch, chọn occurrence đầu hợp lệ sau lower bound từ anchor/interval mới; giữ ID/số kỳ đã có, không đổi kỳ đã đến hạn/bắt đầu.
> - **Q2:** Cho resume sớm nhưng giữ kỳ NA/việc CANCELLED; chọn occurrence còn áp dụng tiếp theo, không tự khôi phục/tạo lại việc.
> - **Q3 — cập nhật:** Khi pause, giữ cả kỳ và việc đã đến hạn/quá hạn chưa xử lý; chỉ hủy việc tương lai. Đề xuất chặn thực hiện trong PAUSED, resume thì tiếp tục xử lý tồn đọng. Kỳ OPEN có mọi việc bị hủy thủ công vẫn còn nghĩa vụ, không auto replacement.
> - **Q4:** Khoảng pause tính UTC+7, gồm cả ngày pause/resume; không dùng khoảng này để xóa nghĩa vụ Q3. Pause/resume cùng ngày cũng không hoàn tác NA/CANCELLED đã phát sinh.
> - **Q5 — cập nhật:** Không end khi còn IN_PROGRESS hoặc kỳ đến hạn/quá hạn chưa giải quyết; chỉ hủy việc/kỳ tương lai có audit, giữ lịch sử, không reopen.
> - **Q6 — đề xuất B:** Cho anchor quá khứ nếu kỳ đầu k=1 không trước hôm nay; kỳ đầu đã quá hạn thì từ chối tạo plan, không sinh nợ hồi tố. Catch-up dành cho plan đã tồn tại.
> - **Q7:** Create/resume có occurrence hợp lệ trong ngưỡng sinh việc thì sinh ngay bằng cùng primitive scheduler, cùng transaction/idempotency/audit; không phát thêm Notification event.
>
> Nhờ BA phản hồi **Đồng ý / Điều chỉnh** cho từng Q; đặc biệt Q3 là ngoại lệ cần làm rõ với mục16.3(b). Sau xác nhận nghiệp vụ vẫn cần lệnh triển khai STEP02 riêng.

**Điểm dừng:** `MAINTENANCE_TECHNICAL_APPROVED_WAITING_BA_CONFIRMATION`. Chờ business confirmation và lệnh triển khai STEP02; không tự tạo BA approval hoặc chuyển bước.
