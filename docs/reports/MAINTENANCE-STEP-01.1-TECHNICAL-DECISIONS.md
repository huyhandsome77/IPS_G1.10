# FR-06 Maintenance — STEP 01.1: Technical Decision Finalization

Ngày: **22/12/2026**, UTC+7. Tiếp nối [STEP 01](MAINTENANCE-STEP-01-BASELINE-REVIEW.md), không ghi đè khảo sát lịch sử.

**MAINTENANCE_STEP_01_1_READY_FOR_DECISION_REVIEW**

Đây là readiness của **bản thiết kế để quyết định**, không phải approval triển khai, nghiệm thu source hoặc deployment. Đã có đủ bốn tài liệu FR-06 để hoàn thiện phương án; các lựa chọn BA còn lại được trình A/B tại mục 11. Chỉ tạo báo cáo này; không sửa Word/DBML/source/Prisma/Permission Contract/migration/profile/Frontend, không kết nối hoặc ghi Supabase trong STEP 01.1 và không thực hiện Git mutation.

Phân loại dùng xuyên suốt:

- **CONFIRMED_REQUIREMENT**: quy tắc đã nêu trong FR-06 hoặc giới hạn/hướng thiết kế do người dùng chọn cho STEP 01.1. Không tự suy ra đã được BA xác nhận riêng.
- **TECHNICAL_PROPOSAL**: cấu trúc, thuật toán, giới hạn hoặc contract delta được đề xuất để review; chưa được phép áp dụng.
- **NEED_BA_CONFIRMATION**: nhiều cách diễn giải nghiệp vụ có kết quả khác nhau; chưa chọn thay BA. Ví dụ sử dụng phương án khuyến nghị phải được đọc theo nhãn này.

Nguồn: [FR-06, đặc biệt mục 16](YeuCauChucNang_QuanLyBaoTri.md), [Database Word](Thiet_ke_Database_Quan_ly_bao_tri.docx), [API Word](Thiet_ke_API_Quan_ly_bao_tri.docx), [DBML](Quan_ly_bao_tri.dbml), source/manifest hiện hành và quyết định người dùng STEP 01.1. Không tạo BA_APPROVED hoặc FE_APPROVED mới.

## 1. Decision Matrix M-01 đến M-10

| ID | Hướng được chọn để hoàn thiện | Phần hoàn thiện trong báo cáo | Điều kiện trước triển khai |
| --- | --- | --- | --- |
| M-01 | Contract 1.3.0→1.4.0, đúng 3 permission, giữ 34 permission cũ | Scope ceiling đầy đủ, 37 total/32 enabled/5 blocked; inventory ảnh hưởng tại mục 2 | Review delta/schema tests; chưa cấp grant hoặc sửa contract |
| M-02 | Giữ period ID/global sequence đã materialize; tách local occurrence index | Mapping có revision boundary và NA tombstones; 12 worked examples tại mục 3 | BA xác nhận chính sách rebase A/B, không coi công thức là approval nghiệp vụ |
| M-03 | Không revive NA/CANCELLED; resume giữ lịch, next valid due>resume date | Bảng trạng thái/biên và ví dụ early resume tại mục 4 | Early resume, overdue lúc pause, biên ngày: NEED_BA_CONFIRMATION |
| M-04 | ACTIVE future-only; PAUSED chưa sửa; ENDED không mở lại; replay 409 | lock_version riêng revision, end/cancel proposal, API delta | Review expectedVersion và end side effects; chưa đổi API Word |
| M-05 | Server-only CLI + external scheduler, không queue/web timer | 00:05 UTC+7 đề xuất, durable cursor, budget/continuation/retry tại mục 6 | Chốt catch-up backdated/new plan; external checkpoint/identity phải review trước vận hành |
| M-06 | Đúng 7 bảng, inspections structural-only; hoãn results/referrals | Prisma blueprint, composite FK proof, SQL-only constraints, local ACL tại mục 5 | Review các cột bổ sung và stage #11, chưa có migration thực thi |
| M-07 | Giữ 11 operations | Allowlists, windows/budgets/history pagination, minimal projection và before/after tại mục 7 | Contract delta phải được duyệt trước implementation |
| M-08 | Branch trực tiếp từ main mới; chỉ Git read-only trong bước này | Remote main/PR19/20/collision audit và allowlist tại mục 10 | Chưa fetch/switch/tạo branch; kiểm tra lại ngay trước thao tác sau approval |
| M-09 | FR-07 execution ngoài phạm vi | Không adapter giả, không repairOpen=false; xem mục 8 | Hợp đồng repair-open/recheck cần task riêng trước start/result |
| M-10 | Retirement hook và Maintenance Notification ngoài phạm vi | Không mở event/reference catalog hay sửa FR-03; xem mục 8 | Approval riêng nếu mở rộng; không nghiệm thu toàn FR-06 |

SEC-03, DEP-01, DB-03 giữ **BLOCKED**. Permission Admin isolated **5 PASS / 9 FAIL**, Dedicated Client **DEFERRED TO DEP-01**; FE/legacy gaps của Notification giữ nguyên. Không remediation các findings này trong báo cáo.

## 2. Permission Contract extension design

### 2.1. Chính xác ba additions — CONFIRMED_REQUIREMENT về phạm vi

Runtime hiện có Contract **1.3.0**, 34 entries: 29 ENABLED + 5 BLOCKED. Đề xuất 1.4.0 thêm đúng:

| Code | Status/module dự kiến | Ý nghĩa |
| --- | --- | --- |
| `maintenance.read` | ENABLED / FR-06 | Đọc kế hoạch, kỳ và dữ liệu kỳ hạn trong scope; không mặc nhiên đọc toàn bộ hồ sơ FR-01 |
| `maintenance.plan.manage` | ENABLED / FR-06 | Create/edit/pause/resume/end kế hoạch; không cho các API assignment/result ngoài scope |
| `maintenance.progress.read` | ENABLED / FR-06 | Tổng hợp tiến độ kỳ trong scope, không suy ra quyền đọc mọi phiếu/hồ sơ |

Kết quả thiết kế: **37 entries, 32 ENABLED, 5 BLOCKED**. Giữ nguyên tên/status/description/module/blocker của cả 34 entries, reservedMovementPermissions, role aliases, semantics và ceilings trên quyền cũ. Không thêm 7 permission inspection/work/result còn lại, không wildcard `maintenance.*`, không permission scheduler từ client. Metadata nguồn bổ sung chỉ dẫn đến quyết định đã được duyệt ở bước sau; không sửa nguồn lịch sử để giả approval.

### 2.2. Exact scope ceiling — TECHNICAL_PROPOSAL để triển khai hướng người dùng chọn

`S6 = [ALL, DEPARTMENT_TREE, DEPARTMENT, LOCATION_TREE, LOCATION, SELF]` theo đúng semantics hiện hành. S6 là danh sách trần tối đa, **không phải grant thực tế**.

| Vai trò | maintenance.read | maintenance.plan.manage | maintenance.progress.read |
| --- | --- | --- | --- |
| NVKT | S6 | S6 | S6 |
| NVQLTS và alias ASSET_MANAGER | S6 | Không | S6 |
| NQL | S6 | Không | S6 |
| NPT | Chỉ SELF | Không | Không |
| ADMIN / unknown role | Không | Không | Không |

ALL/SELF không mang departmentId/locationId; DEPARTMENT/TREE bắt buộc departmentId hợp lệ, LOCATION/TREE bắt buộc locationId hợp lệ; không đồng thời hai target. Reuse `loadScopes`, tree guards và `compileScopes(...).assets` qua Maintenance-specific authorization context; không tái dùng `.transactions` của AssetTransaction. SELF trong thiết kế này luôn là **assets.custodian_id hiện tại**, kể cả khi cấp cho NVKT/NVQLTS/NQL; không đổi SELF thành assigned technician hoặc createdBy. Quyền thực hiện công việc sau này cần assignedTo riêng và không thuộc ba additions.

Mỗi API kiểm tra đúng permission của action, không suy manage từ read hoặc read từ progress; response của action manage có thể trả DTO kết quả chính action đó, không cấp GET/list bằng manage. Grant active/unrevoked/unexpired, issuing role ceiling và active scope targets được kiểm tra lại trong transaction. Kiêm nhiệm chỉ hợp scope từ role được phép cấp **cùng permission**; stale ADMIN ALL không mở scope. NPT đổi custodian mất current asset visibility; không tự thêm historical PERSONAL visibility cho Maintenance.

### 2.3. Typed constants, catalog và security-tooling impact

| Source thực tế | Ảnh hưởng khi extension được triển khai sau approval |
| --- | --- |
| [permission-contract.json](../../src/lib/security/permission-contract.json) | Version 1.4.0, đúng 3 entries và ceilings phía trên; giữ nguyên subtree quyền cũ |
| [grants.ts](../../src/lib/security/grants.ts) | Thêm 3 literal vào PERMISSIONS → union Permission; ENABLED_RUNTIME_PERMISSIONS tự derive. Không mở union thành string hoặc thay grant validation |
| [security-provision.mjs](../../scripts/security-provision.mjs) | CODES đọc ENABLED từ JSON, tự thành 32 codes. Logic ceiling/explicit target hiện tại phù hợp; cần tests, không cần hardcode list/auto seed. Không gọi provision/apply |
| [authorization-inventory.mjs](../../scripts/authorization-inventory.mjs) | Analyzer/version đọc JSON; codes mới được classify, stale ADMIN/NPT broad vẫn bị flag. Không tự biến catalog declaration thành DB grant |
| [Auth service](../../src/modules/auth/auth.service.ts) | `/auth/me` dùng dynamic effective catalog; không đổi resolver/JWT/internal mapping. Tài khoản chưa có grant không tự hiện quyền mới |
| [Permission Admin service](../../src/modules/permission-admin/permission-admin.service.ts) | Overview dùng ENABLED_RUNTIME_PERMISSIONS và role ceilings; 3 codes sẽ xuất hiện nếu thích hợp; grant vẫn có khả năng ghi thật khi người dùng chủ động dùng UI/API. Không sửa service, không live grant/revoke |
| [permission-labels.ts](../../src/lib/permission-labels.ts) | Shared registry hiện fallback về code; đề xuất thêm đúng 3 nhãn ở bước contract, không sửa component/trang Frontend |
| QR contract tests | `tests/asset-qr/authorization.unit.test.mjs` ghim version 1.3.0 và so toàn contract với snapshot trước QR; PostgreSQL authorization test cũng assert version. Cần version-aware extension assertions, không sửa historical evidence/snapshot cũ để làm xanh |
| Auth/catalog tests | `tests/allocation/auth-rbac.test.mjs` so CODES với ENABLED_RUNTIME_PERMISSIONS; các fixtures lặp PERMISSIONS cần kiểm tra issuing-role ceiling thực tế, không giả mọi permission thuộc NVQLTS |
| Stage/profile manifests | Profile QR có mô tả lịch sử 1.3.0 và được ghim hash; **không** sửa profile/approval/manifests #8–#10. Profile Maintenance mới ghi 1.4.0 và exact stage #11 sau review |

Regression đề xuất: snapshot 1.3.0 được giữ nguyên như test fixture mới có provenance; bỏ **đúng 3 additions và metadata extension được review** khỏi candidate 1.4.0 phải khôi phục 1.3.0 semantic object. Sau đó assertions QR/FR01–03 cũ còn đúng. Thử 5 roles × 3 codes × 6 scopes, aliases, grant expiry/revoke, NULL targets và kiêm nhiệm. Không bỏ assertion bảo mật/đổi FAIL thành PASS vì version tăng.

## 3. Revision/occurrence mapping và worked examples

### 3.1. Định danh và các cột tối thiểu đề xuất

**CONFIRMED_REQUIREMENT:** calendar due = anchor + k×interval, k≥1, tính trực tiếp từ anchor, clamp tháng/năm; period.id/global sequence_no đã materialize không đổi. Kỳ due≤today/IN_PROGRESS/COMPLETED không hồi tố; NOT_APPLICABLE và work CANCELLED không được tái sử dụng để tạo kỳ/việc mới.

**TECHNICAL_PROPOSAL A — khuyến nghị, phần chọn occurrence đầu cần BA xác nhận:**

| Nơi lưu | Cột thêm / ý nghĩa |
| --- | --- |
| revisions | `effective_sequence_no INT`: global slot đầu tiên của lịch mới; `first_occurrence_index INT`: local k đầu tiên được dùng. `effective_from DATE` hiện có được định nghĩa rõ là lower bound inclusive của due mới |
| periods | `occurrence_index INT`: calendar coordinate k theo revision_id hiện hành; giữ sequence_no/id. Thêm `asset_id BIGINT` để FK ghép work→period→plan bảo đảm asset |
| plans | `lock_version BIGINT DEFAULT 1`: client concurrency; `generation_cursor_sequence_no INT DEFAULT 0`: prefix đã phân loại thành công của scheduler, không phải lịch hay period ID |

Không thêm bảng mapping/ledger hoặc mutable end boundary vào revision. Revision rows append-only. Điều chỉnh row period tương lai được phép đổi revision_id/local k/due/checklist **trong cùng transaction có before/after audit**; không sửa revision cũ. Kỳ NA/đã chốt giữ nguyên toàn bộ calendar coordinate và due cũ.

Phân biệt ba khóa:

1. **Period identity:** `(plan_id,sequence_no)`; khi có row, `period.id`/period_code ổn định. Scheduler/work dùng khóa này, không dùng dueDate làm idempotency key.
2. **Calendar coordinate:** `(revision_id,occurrence_index)`; unique. Chỉ thay coordinate trên kỳ tương lai đủ điều kiện qua explicit revision, có audit.
3. **Projection reference:** `(planId,revisionNo,sequenceNo,occurrenceIndex)` trong response; `id/periodCode/workId=null`. Không phải capability hoặc ID gửi vào detail endpoint; projection từ revision cũ phải refetch, không hứa giữ calendar coordinate sau edit.

### 3.2. Boundary và công thức mapping

Đặt `F(r,k)` là due date theo anchor/interval của revision r. Global s dùng số nguyên dương. Revision 1 có start S=1, K=1. Với thay đổi lịch:

1. Khóa asset→plan; lấy một business today sau lock. Chọn global slot S của occurrence tương lai còn áp dụng/chưa bắt đầu gần nhất trên **lịch hiện hành**, gồm cả projected, không lấy max(materialized)+1. NA được bỏ qua để chọn occurrence hợp lệ.
2. Nếu suffix cần đổi có kỳ due≤today, đã bắt đầu/hoàn thành, hoặc vi phạm monotonicity lịch đã chốt: từ chối toàn PATCH; không nhảy qua kỳ bị khóa để lén điều chỉnh một phần. Các NA rows trong suffix là tombstones, giữ nguyên và không tái sử dụng.
3. Đặt `effective_from = max(today+1, due cuối cùng của applicable prefix đã chốt +1 ngày)`. Chọn K nhỏ nhất ≥1 có `F(newRevision,K) >= effective_from`. Việc chọn K như vậy thay vì giữ k/global s cũ là phương án A cần BA xác nhận ở Q1. Không tạo bù các k mới trước lower bound.
4. Chỉ append revision nếu `S >= effective_sequence_no` của revision mới nhất và việc thay đổi có lịch hợp lệ. Cùng S qua nhiều revision được phép, không UNIQUE(S). Owner của applicable slot s là revision_no lớn nhất có start≤s. Revision sau cùng S làm segment trước rỗng ở lịch hiện tại, không xóa revision/audit lịch sử.
5. Gọi `T_r` là tập **global sequence của NA rows bất biến được kế thừa từ revision cũ hơn r**, trong suffix S trở đi. Chúng là các số đã bị loại khỏi cấp phát lịch mới, không được trở thành row khác. Với slot s không thuộc T_r:

   `k_r(s) = K + (s − S) − count(t thuộc T_r: S ≤ t < s)`

   Inverse: occurrence k được gán số nguyên thứ `(k−K+1)` trong dãy `S,S+1,...` sau khi loại T_r. Như vậy NA cũ chiếm global ID slot nhưng **không nuốt một due mới hợp lệ**. Không dùng công thức đơn giản K+s−S khi có inherited tombstones.
6. Kỳ NA sinh trong chính revision r vẫn tiêu thụ coordinate k/s đã có; pause không làm dời lịch r. Sau revision mới, NA này trở thành inherited tombstone của lịch mới. NA rows không đổi revision nên tập T_r ổn định: khi tạo r, toàn bộ nonterminal materialized suffix phải remap sang r; về sau không phát sinh một NA thuộc revision cũ nằm trong suffix mà không vi phạm invariant đó.
7. Khoảng pause không có row vẫn giữ logical sequence qua k của revision tương ứng, không nén k/s sau resume. Vì PAUSED không edit và edit ACTIVE chỉ từ future, các occurrence đã bỏ qua theo ngày pause nằm trước cutover tương lai tiếp theo; không cấp lại số của chúng. Boundaries và pause intervals bất biến cho phép tái dựng lịch prefix.

`effective_from` không thay global boundary để quyết định revision owner: sau đổi anchor, sort theo effective_from có thể gán nhầm lịch. Áp dụng ownership theo sequence và revision priority; ngày là eligibility boundary. Bất kỳ trường hợp không thể chứng minh mapping duy nhất từ boundaries/tombstones phải fail closed và yêu cầu review, không tự đánh lại số.

**Tại sao đủ dữ liệu:** boundary xác định segment; S/K và rank-excluding-tombstones xác định duy nhất inverse s↔k trên applicable segment; F xác định due/checklist revision; period rows xác định exceptions/terminal state; pause intervals loại skipped dates. Không cần sửa revision để đóng segment; end của segment suy từ start của revision sau (có thể rỗng). Audit lưu old/new coordinate của materialized rows đã điều chỉnh để xem trạng thái lịch trước thay đổi.

### 3.3. Worked examples / expected outputs

Tất cả ID P101/P102/W202 dưới đây là ký hiệu fixture giả định, **không phải ID database đã đọc hoặc sửa**. Các outputs áp dụng phương án A; chưa là acceptance BA cho phần có nhiều cách hiểu.

| Case | Input / trạng thái trước | Expected sau proposal A |
| --- | --- | --- |
| E01 — lịch gốc | R1 anchor 2027-01-31, MONTH/1, S=1,K=1 | s1/k1=02-28, s2/k2=03-31, s3/k3=04-30, s4/k4=05-31 |
| E02 — tháng → nhiều tháng | Today 03-25, P101/s1 due02-28 COMPLETED; R2 giữ anchor01-31, MONTH/2 | Cut S=2,K=1,effective_from03-26; s2/R2k1=03-31, s3/k2=05-31, s4/k3=07-31; P101 không đổi |
| E03 — đổi anchor | Cùng prefix E02; R2 anchor03-10 MONTH/1 | S2,K1; s2=04-10, s3=05-10. Nếu s2 materialized P102, giữ P102/sequence2, chỉ đổi coordinate/due/snapshot có audit |
| E04 — nhiều lần liên tiếp | Sau E03, 03-26 R3 anchor03-10 MONTH/2; 03-27 R4 anchor01-31 MONTH/2, s2 vẫn chưa bắt đầu | P102: R1k2/03-31 → R2k1/04-10 → R3k1/05-10 → R4k1/03-31. Mọi revision/audit được giữ; ID/sequence không đổi; R2/R3 có current segment rỗng khi S2 bị supersede |
| E05 — local k không phải global s | Today03-25, prefix E02; new anchor01-01 MONTH/1 | S2,K3 vì k1=02-01,k2=03-01 trước lower bound; s2/k3=04-01, s3/k4=05-01. Không dùng k=s=2 thành03-01 |
| E06 — kỳ đã có work | P102/s2 due03-31 OPEN, W202 UNASSIGNED đã sinh03-24; edit E03 ngày03-25 | P102/W202 giữ ID; due/checklist hiện hành đổi sang04-10; W202 vẫn UNASSIGNED. Không xóa rồi tạo lại. Canceled work history nếu có không bị cập nhật |
| E07 — inherited NA | Today03-25; s2 còn áp dụng; P103/s3/R1k3 due04-30 NA; R2 anchor03-01 MONTH/1 | S2,K1,T={3}: s2/k1=04-01, **s4/k2=05-01**, s5/k3=06-01. P103/seq3/due04-30/old revision và work CANCELLED giữ nguyên. Không tái cấp seq3, không làm mất kỳ05-01 |
| E08 — pause không materialize | R1 E01; pause02-10, resume04-02, không có row s1/s2 | k1/02-28 và k2/03-31 bị bỏ qua, s1/s2 không tái sử dụng; next valid k3/s3=04-30. Không tạo hai period/work bù; edit sau resume cut từ s3 trở đi |
| E09 — projection→row | R2 E03, projected {s3,k2,due05-10,id:null}; không có edit/pause trước05-03 | Scheduler materialize đúng (plan,s3)/(R2,k2), giữ due05-10 và projection coordinates; nhận ID/code thật, work duy nhất. Nếu revision thay đổi trước đó, projection cũ invalid, không tạo theo snapshot cũ |
| E10 — duplicate/collision | Candidate s2 due04-30 trùng một applicable terminal period chưa được phép đổi, hoặc hai final slots cùng due | 409, rollback. Không bỏ unique, đổi terminal date hay tái sử dụng ID để hòa giải |
| E11 — đảo thứ tự | Candidate s2=05-31, s3=04-30; hoặc suffix có IN_PROGRESS/COMPLETED cần dịch lịch | 409, giữ toàn bộ lịch cũ. Không sort lại ID/sequence để làm candidate trông đúng |
| E12 — kỳ đến hạn/quá hạn | Today03-31; s1/02-28 và s2/03-31 còn tồn đọng; s3/04-30 future | Chỉ có thể cut từ s3, s1/s2 giữ due/checklist/revision. Nếu s3 đã started dù due future, từ chối điều chỉnh suffix cần tác động s3 |

E07 là snapshot tổng hợp có thể xuất hiện sau revision/pause trước đó, không khẳng định scheduler tự materialize một kỳ xa hơn D−7 ở thời điểm nêu. Work/period future xa hiện tại có thể là row đã được sinh trước đó rồi được đổi lịch hợp lệ.

**Transient unique collision:** old s2=03-30,s3=04-30, cả hai future/OPEN; lịch mới anchor01-30 MONTH/3 cho s2=04-30,s3=07-30. Final state hợp lệ nhưng UPDATE s2 trước vi phạm partial unique do s3 chưa dời. Đề xuất lập dependency graph: “final due của X bằng current due của Y” thì Y phải di chuyển trước X; trường hợp này update s3→s2. Positive interval và thứ tự applicable dates cũ/mới tăng nghiêm ngặt loại chu trình hoán đổi không hợp lệ; vẫn detect cycle và từ chối nếu thấy. Không dùng date giả, status NA tạm thời, drop index hoặc kỳ đã chốt làm chỗ trống; partial unique không thể được coi như constraint DEFERRABLE. Native SQL regression vẫn cần ở bước implementation.

### 3.4. Các phương án chưa thể suy ra duy nhất từ BA

- **A (khuyến nghị):** rebase local K nhỏ nhất sau lower bound, preserve global IDs/rank gaps như trên. E02 cho kỳ kế tiếp03-31.
- **B:** giữ số lần chu kỳ tương đương k cũ khi đổi revision. E02 s2 giữ k2 của lịch mới →05-31; không có kỳ03-31 trong lịch mới. Đây là kết quả nghiệp vụ khác dù cùng quy tắc anchor+k×interval.
- Không thể tự kết luận BA muốn A hay B chỉ từ “kỳ tương lai gần nhất” và “tính từ ngày gốc hiệu lực mới”. Cần Q1. Nếu chọn B, phải viết lại K/boundary examples trước implementation; không giữ schema rồi âm thầm đổi thuật toán.

## 4. Pause/resume/end và optimistic concurrency

### 4.1. Decision table

| Từ / thao tác | Điều kiện / effect | Phân loại |
| --- | --- | --- |
| ACTIVE → schedule edit | Future-only; không đụng due≤today/started/completed/NA; append revision và update eligible rows/audit trong một transaction | CONFIRMED_REQUIREMENT; mapping A là proposal |
| ACTIVE → name-only edit | Đổi name, audit; không tạo schedule revision hoặc remap kỳ; version tăng | TECHNICAL_PROPOSAL |
| PAUSED → edit | Từ chối 409 INVALID_STATE, không cập nhật lịch/name | TECHNICAL_PROPOSAL theo hướng người dùng; chính sách lâu dài cần BA |
| ACTIVE → PAUSED | reason; khóa/recheck; IN_PROGRESS làm 409 WORK_IN_PROGRESS. Hủy UNASSIGNED/ASSIGNED theo pause rule và append pause/audit, không xóa rows | CONFIRMED_REQUIREMENT; phạm vi kỳ overdue/biên ngày cần BA |
| PAUSED → ACTIVE | Đóng đúng pause đang mở, giữ revision/anchor/interval, next occurrence còn áp dụng có due>resume business date; không revive NA/CANCELLED, không sinh bù pause | CONFIRMED_REQUIREMENT về hướng giữ lịch; early-resume/date boundary cần BA |
| ACTIVE/PAUSED → ENDED | Chặn IN_PROGRESS; đề xuất hủy UNASSIGNED/ASSIGNED có audit; future OPEN thành NA, overdue đã có không tự đánh hoàn thành; ended_at/reason | TECHNICAL_PROPOSAL; cần Q5 cho open-work effects |
| ENDED → bất kỳ trạng thái khác | Không reopen/edit/generate; histories vẫn đọc theo scope | CONFIRMED_REQUIREMENT |
| Pause khi PAUSED, resume khi ACTIVE, end khi ENDED | 409 INVALID_STATE, không version/audit trùng, không success-on-retry | TECHNICAL_PROPOSAL theo hướng được chọn |

Pause do NVKT plan.manage có authorized side effect hủy việc theo kế hoạch, không tương đương API hủy work thủ công của NVQLTS. Không cấp maintenance.work.cancel cho NVKT. Audit phân biệt CANCEL_FOR_PAUSE/CANCEL_FOR_END và actor initiating transition; không giả NVQLTS thực hiện. Tác vụ sinh việc không thực hiện pause/end thay người dùng.

**End từ PAUSED:** không điền resumed_at/resumed_by để giả có một lần resume. Giữ open pause row lịch sử; endpoint history tính effective end bằng plan.ended_at và chỉ rõ plan đã kết thúc, không coi đây là thời điểm tiếp tục. Không cần thêm cột close_type cho phạm vi hiện tại. Đây là representation proposal đi cùng Q5, không phải thao tác tự sửa pause history.

**Early resume example:** kỳ03-31 đã NA/work CANCELLED do pause03-24; resume03-25. A đề xuất giữ NA, kế hoạch ACTIVE nhưng chọn next applicable04-30; không sinh work03-31. B có thể từ chối resume cho đến khi qua kỳ bị loại, cũng không revive row. Cần Q2, chưa phải BA approval.

**Overdue example:** due03-20 OPEN/unstarted, pause03-24. A giữ nghĩa vụ kỳ OPEN/OVERDUE, có thể hủy work chưa bắt đầu theo pause và ngừng alerts trong pause; sau resume không tự tạo replacement. B chuyển kỳ thành NA và loại khỏi mẫu số tiến độ. Cần Q3; không tự xóa nghĩa vụ quá hạn bằng thao tác pause trước xác nhận.

**Day boundary:** đề xuất dùng ngày UTC+7 của paused_at/resumed_at; khoảng đóng [pauseDate,resumeDate] bao gồm hai đầu, resume không chọn due cùng ngày. Pause/resume cùng ngày bỏ ngày đó nhưng không dời ngày gốc. Phương án chỉ loại ngày từ sau pauseDate cho kết quả khác nếu pause giữa ngày. Cần Q4; timestamp đầy đủ vẫn được lưu UTC để audit.

### 4.2. Schedule revision ≠ plan optimistic version

**TECHNICAL_PROPOSAL:** `lock_version BIGINT` bắt đầu 1; tăng đúng một lần mỗi successful client mutation plan (name/schedule/pause/resume/end), kể cả schedule revisionNo không đổi. Schedule revisionNo chỉ tăng khi anchor/interval/checklist đổi. Generation cursor chỉ là operational metadata: scheduler không tăng version hoặc giả updated_by người dùng; cập nhật cursor bằng statement hẹp, không vô tình áp Prisma @updatedAt như thay đổi lịch.

API delta cần approval: response thêm `version` canonical BIGINT string; PATCH/pause/resume/end giữ `expectedRevisionNo` integer và thêm bắt buộc `expectedVersion` string. Hai giá trị đều phải khớp **sau lock**; mismatch trả 409 REVISION_CONFLICT với field tương ứng. Không mặc định missing expectedVersion bằng current server value. Không tự triển khai breaking change này trước approval mục 7.

PATCH chỉ truyền lại đúng giá trị hiện tại: đề xuất kiểm tra quyền/state/version đầy đủ rồi trả200 DTO hiện hành, không revision/version/audit mới. Quy tắc no-op PATCH này khác transition lặp trả409; request stale vẫn409 dù payload trùng giá trị.

Ví dụ: plan revisionNo=2/version="7". Pause thành version"8"/rev2; resume thành"9"/rev2. Client còn rev2/version7 không được PATCH thành công chỉ vì rev2 vẫn trùng — chặn ABA. Hai PATCH cùng version9: chỉ một thành công; client còn lại409. Nếu state sai ngay từ đầu, ưu tiên INVALID_STATE; nếu state hợp lệ nhưng version stale, REVISION_CONFLICT. Cả hai không tạo audit.

Phương án tương đương không đổi body là ETag/If-Match, nhưng vẫn thêm contract header và FE dependency. Chỉ expectedRevisionNo không bảo vệ name-only/state changes nên không đủ; dùng riêng field này mà gọi là full optimistic concurrency là sai.

## 5. Final Database Foundation design — proposal để review

### 5.1. Scope và structural delta

Đúng 7 tables: plans/revisions/periods/pauses/works/audit_logs/inspections. Không results/referrals/repairs/business_events/job_runs; inspections không API/service/seed/runtime DML. Current baseline 19 application tables, candidate stage #11 sẽ có **26**, không tính `_prisma_migrations`.

| Thiết kế Word/DBML | Candidate trước triển khai | Lý do |
| --- | --- | --- |
| Plan chưa có version/cursor | +lock_version, +generation_cursor_sequence_no | Tách client concurrency và catch-up prefix; không dùng max(period.sequence_no) làm cursor |
| Revision có effective_from nhưng chưa đủ ordinal mapping | +effective_sequence_no, +first_occurrence_index | Mapping local/global có thể tái dựng, append-only boundaries |
| Period chỉ plan/revision/global sequence | +asset_id, +occurrence_index; unique calendar coordinate | DB-level asset consistency và mapping minh bạch |
| Work FK period/inspection riêng không bảo đảm cùng asset | FK ghép (period_id,asset_id), (inspection_id,asset_id); unique referenced pairs | Cấm work gắn tài sản khác source bằng constraint thật |
| Audit logical entity thiếu scope root | +asset_id bắt buộc; plan_id optional và composite FK | Lọc audit qua current asset scope trước count/history; không tìm dữ liệu nhạy cảm trong JSON để xác định quyền |
| Chín tables tổng FR-06 | Chỉ bảy; inspections structural; hoãn hai tables kết quả/chuyển sửa chữa | Không mở rộng workflow execution |

### 5.2. Prisma model blueprint

**Chỉ là nội dung thiết kế trong Markdown, chưa đưa vào schema.prisma, chưa generate/validate ORM hoặc chạy migration.** Các SQL-only CHECK/partial indexes/RLS ở mục 5.3–5.5 không được biểu diễn thay bằng @@unique toàn bảng. Mapping relation names dưới đây cho phép bổ sung vào Asset/User hiện có, không thay model gốc.

```prisma
model MaintenancePlan {
  id                         BigInt   @id @default(autoincrement())
  assetId                    BigInt   @map("asset_id")
  planCode                   String   @unique @map("plan_code") @db.VarChar(50)
  name                       String   @db.VarChar(200)
  status                     String   @default("ACTIVE") @db.VarChar(20)
  lockVersion                BigInt   @default(1) @map("lock_version")
  generationCursorSequenceNo Int      @default(0) @map("generation_cursor_sequence_no")
  createdBy                  BigInt   @map("created_by")
  updatedBy                  BigInt   @map("updated_by")
  createdAt                  DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt                  DateTime @default(now()) @updatedAt @map("updated_at") @db.Timestamptz(6)
  endedAt                    DateTime? @map("ended_at") @db.Timestamptz(6)
  endReason                  String?  @map("end_reason") @db.Text
  asset      Asset @relation("MaintenancePlanAsset", fields: [assetId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  creator    User  @relation("MaintenancePlanCreator", fields: [createdBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
  updater    User  @relation("MaintenancePlanUpdater", fields: [updatedBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
  revisions  MaintenancePlanRevision[]
  periods    MaintenancePeriod[]
  pauses     MaintenancePause[]
  auditLogs  MaintenanceAuditLog[]
  @@unique([id, assetId], map: "maintenance_plans_id_asset_key")
  @@index([assetId, status])
  @@map("maintenance_plans")
}

model MaintenancePlanRevision {
  id                   BigInt   @id @default(autoincrement())
  planId               BigInt   @map("plan_id")
  revisionNo           Int      @map("revision_no")
  effectiveSequenceNo  Int      @map("effective_sequence_no")
  firstOccurrenceIndex Int      @map("first_occurrence_index")
  anchorDate           DateTime @map("anchor_date") @db.Date
  intervalValue        Int      @map("interval_value")
  intervalUnit         String   @map("interval_unit") @db.VarChar(10)
  effectiveFrom        DateTime @map("effective_from") @db.Date
  checklist            Json     @db.JsonB
  reason               String   @db.Text
  createdBy            BigInt   @map("created_by")
  createdAt            DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  plan     MaintenancePlan @relation(fields: [planId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  creator  User @relation("MaintenanceRevisionCreator", fields: [createdBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
  periods  MaintenancePeriod[]
  @@unique([planId, revisionNo])
  @@unique([id, planId], map: "maintenance_revisions_id_plan_key")
  @@index([planId, effectiveSequenceNo, revisionNo])
  @@map("maintenance_plan_revisions")
}

model MaintenancePeriod {
  id              BigInt   @id @default(autoincrement())
  planId          BigInt   @map("plan_id")
  assetId         BigInt   @map("asset_id")
  revisionId      BigInt   @map("revision_id")
  occurrenceIndex Int      @map("occurrence_index")
  periodCode      String   @unique @map("period_code") @db.VarChar(50)
  sequenceNo      Int      @map("sequence_no")
  dueDate         DateTime @map("due_date") @db.Date
  status          String   @default("OPEN") @db.VarChar(20)
  checklist       Json     @db.JsonB
  completedAt     DateTime? @map("completed_at") @db.Timestamptz(6)
  createdAt       DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt       DateTime @default(now()) @updatedAt @map("updated_at") @db.Timestamptz(6)
  plan      MaintenancePlan @relation(fields: [planId, assetId], references: [id, assetId], onDelete: Restrict, onUpdate: Restrict)
  revision  MaintenancePlanRevision @relation(fields: [revisionId, planId], references: [id, planId], onDelete: Restrict, onUpdate: Restrict)
  works     MaintenanceWork[]
  @@unique([planId, sequenceNo])
  @@unique([revisionId, occurrenceIndex])
  @@unique([id, assetId], map: "maintenance_periods_id_asset_key")
  @@index([status, dueDate])
  @@map("maintenance_periods")
}

model MaintenancePause {
  id        BigInt    @id @default(autoincrement())
  planId    BigInt    @map("plan_id")
  pausedAt  DateTime  @default(now()) @map("paused_at") @db.Timestamptz(6)
  resumedAt DateTime? @map("resumed_at") @db.Timestamptz(6)
  pausedBy  BigInt    @map("paused_by")
  resumedBy BigInt?   @map("resumed_by")
  reason    String    @db.Text
  plan     MaintenancePlan @relation(fields: [planId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  pauser   User @relation("MaintenancePauseActor", fields: [pausedBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
  resumer  User? @relation("MaintenanceResumeActor", fields: [resumedBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
  @@index([planId, pausedAt, id])
  @@map("maintenance_pauses")
}

model MaintenanceInspection {
  id           BigInt   @id @default(autoincrement())
  assetId      BigInt   @map("asset_id")
  observedAt   DateTime @map("observed_at") @db.Timestamptz(6)
  observation  String   @db.Text
  measurements Json?    @db.JsonB
  finding      String   @db.VarChar(30)
  createdBy    BigInt   @map("created_by")
  createdAt    DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  asset    Asset @relation("MaintenanceInspectionAsset", fields: [assetId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  creator  User @relation("MaintenanceInspectionCreator", fields: [createdBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
  works    MaintenanceWork[]
  @@unique([id, assetId], map: "maintenance_inspections_id_asset_key")
  @@index([assetId])
  @@map("maintenance_inspections")
}

model MaintenanceWork {
  id           BigInt   @id @default(autoincrement())
  assetId      BigInt   @map("asset_id")
  workCode     String   @unique @map("work_code") @db.VarChar(50)
  source       String   @db.VarChar(20)
  periodId     BigInt?  @map("period_id")
  inspectionId BigInt?  @map("inspection_id")
  dueDate      DateTime @map("due_date") @db.Date
  checklist    Json     @db.JsonB
  status       String   @default("UNASSIGNED") @db.VarChar(20)
  assignedTo   BigInt?  @map("assigned_to")
  assignedBy   BigInt?  @map("assigned_by")
  assignedAt   DateTime? @map("assigned_at") @db.Timestamptz(6)
  startedAt    DateTime? @map("started_at") @db.Timestamptz(6)
  completedAt  DateTime? @map("completed_at") @db.Timestamptz(6)
  cancelledBy  BigInt?  @map("cancelled_by")
  cancelledAt  DateTime? @map("cancelled_at") @db.Timestamptz(6)
  cancelReason String?  @map("cancel_reason") @db.Text
  createdBy    BigInt?  @map("created_by")
  createdAt    DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt    DateTime @default(now()) @updatedAt @map("updated_at") @db.Timestamptz(6)
  asset      Asset @relation("MaintenanceWorkAsset", fields: [assetId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  period     MaintenancePeriod? @relation(fields: [periodId, assetId], references: [id, assetId], onDelete: Restrict, onUpdate: Restrict)
  inspection MaintenanceInspection? @relation(fields: [inspectionId, assetId], references: [id, assetId], onDelete: Restrict, onUpdate: Restrict)
  assignee   User? @relation("MaintenanceWorkAssignee", fields: [assignedTo], references: [id], onDelete: Restrict, onUpdate: Restrict)
  assigner   User? @relation("MaintenanceWorkAssigner", fields: [assignedBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
  canceller  User? @relation("MaintenanceWorkCanceller", fields: [cancelledBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
  creator    User? @relation("MaintenanceWorkCreator", fields: [createdBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
  @@index([assignedTo, status, dueDate])
  @@index([assetId, status])
  @@index([periodId])
  @@index([inspectionId])
  @@map("maintenance_works")
}

model MaintenanceAuditLog {
  id         BigInt   @id @default(autoincrement())
  assetId    BigInt   @map("asset_id")
  planId     BigInt?  @map("plan_id")
  entityType String   @map("entity_type") @db.VarChar(30)
  entityId   BigInt   @map("entity_id")
  action     String   @db.VarChar(40)
  actorId    BigInt?  @map("actor_id")
  beforeData Json?    @map("before_data") @db.JsonB
  afterData  Json?    @map("after_data") @db.JsonB
  reason     String?  @db.Text
  createdAt  DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  asset  Asset @relation("MaintenanceAuditAsset", fields: [assetId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  plan   MaintenancePlan? @relation(fields: [planId, assetId], references: [id, assetId], onDelete: Restrict, onUpdate: Restrict)
  actor  User? @relation("MaintenanceAuditActor", fields: [actorId], references: [id], onDelete: Restrict, onUpdate: Restrict)
  @@index([entityType, entityId, createdAt, id])
  @@index([planId, createdAt, id])
  @@index([assetId])
  @@map("maintenance_audit_logs")
}
```

Inverse relations cần append vào model hiện có, không thay ID/fields cũ:

```prisma
// Asset:
maintenancePlans       MaintenancePlan[]       @relation("MaintenancePlanAsset")
maintenanceWorks       MaintenanceWork[]       @relation("MaintenanceWorkAsset")
maintenanceInspections MaintenanceInspection[] @relation("MaintenanceInspectionAsset")
maintenanceAuditLogs   MaintenanceAuditLog[]   @relation("MaintenanceAuditAsset")

// User:
maintenancePlansCreated  MaintenancePlan[]         @relation("MaintenancePlanCreator")
maintenancePlansUpdated  MaintenancePlan[]         @relation("MaintenancePlanUpdater")
maintenanceRevisions     MaintenancePlanRevision[] @relation("MaintenanceRevisionCreator")
maintenancePauses        MaintenancePause[]        @relation("MaintenancePauseActor")
maintenanceResumes       MaintenancePause[]        @relation("MaintenanceResumeActor")
maintenanceInspections   MaintenanceInspection[]   @relation("MaintenanceInspectionCreator")
maintenanceAssignments  MaintenanceWork[]         @relation("MaintenanceWorkAssignee")
maintenanceAssigned     MaintenanceWork[]         @relation("MaintenanceWorkAssigner")
maintenanceCancellations MaintenanceWork[]        @relation("MaintenanceWorkCanceller")
maintenanceWorksCreated MaintenanceWork[]         @relation("MaintenanceWorkCreator")
maintenanceAuditActions MaintenanceAuditLog[]     @relation("MaintenanceAuditActor")
```

### 5.3. SQL-only constraints/indexes và asset-consistency proof

Các đoạn dưới là **fragments review, không phải migration runnable**; FK/unique đã mô tả trong Prisma không tạo thêm lần hai. Tên SQL cuối cần ghim rõ trong migration/manifest tương lai.

```sql
CREATE UNIQUE INDEX maintenance_one_open_plan
  ON public.maintenance_plans(asset_id)
  WHERE status IN ('ACTIVE','PAUSED');
CREATE UNIQUE INDEX maintenance_one_applicable_due
  ON public.maintenance_periods(plan_id,due_date)
  WHERE status <> 'NOT_APPLICABLE';
CREATE UNIQUE INDEX maintenance_one_open_pause
  ON public.maintenance_pauses(plan_id) WHERE resumed_at IS NULL;
CREATE UNIQUE INDEX maintenance_one_live_work
  ON public.maintenance_works(period_id)
  WHERE period_id IS NOT NULL AND status <> 'CANCELLED';

-- Những CHECK này là ví dụ nội dung đầy đủ của invariant chính:
CHECK (source = 'PERIODIC' AND period_id IS NOT NULL AND inspection_id IS NULL
    OR source = 'CONDITION' AND inspection_id IS NOT NULL AND period_id IS NULL);
CHECK (resumed_at IS NULL AND resumed_by IS NULL
    OR resumed_at IS NOT NULL AND resumed_by IS NOT NULL AND resumed_at >= paused_at);
CHECK (status = 'COMPLETED' AND completed_at IS NOT NULL
    OR status IN ('OPEN','NOT_APPLICABLE') AND completed_at IS NULL);
```

Đường chứng minh FK không dựa vào service-only assertion:

1. Plan có UNIQUE(id,asset_id) và asset_id FK assets.id.
2. Period có FK `(plan_id,asset_id)`→plan `(id,asset_id)` và UNIQUE(id,asset_id). Vì vậy asset của period bằng asset của plan; revision FK `(revision_id,plan_id)`→revision `(id,plan_id)` đồng thời loại cross-plan revision.
3. Work PERIODIC bắt buộc period_id và asset_id nonnull. FK `(period_id,asset_id)`→period `(id,asset_id)` không cho work asset B trỏ period của asset A. Không dùng FK period_id độc lập rồi tin assetId client.
4. Inspection có UNIQUE(id,asset_id) và asset FK; work CONDITION bắt buộc inspection_id. FK `(inspection_id,asset_id)` làm điều tương tự. MATCH SIMPLE chỉ bỏ nhánh source không dùng có nullable FK; CHECK XOR bảo đảm nhánh được chọn luôn nonnull để FK thực sự kiểm tra.
5. Audit có optional FK `(plan_id,asset_id)`→plan; nếu plan_id có giá trị, asset root của audit không thể thuộc plan khác. Logical entity_type/id vẫn cần service tạo từ persisted object trong transaction, không nhận tùy ý từ client.

CHECK catalogue còn phải có: positive IDs/sequence/revision/K/S; cursor≥0; lock_version≥1; interval 1–1000/unit enum; status enums; nonblank name/code/reason; JSONB checklist là array 1–100; JSONB measurements nullable/array; audit before/after nullable/object; finding enum; calendar year trong miền được chọn. Cross-row monotonic boundaries, pause intervals không chồng, checklist key uniqueness/content và snapshot equality được kiểm tra transaction dưới plan lock; không CHECK subquery bảng khác.

State metadata bắt buộc:

- Plan ENDED có ended_at/end_reason nonblank; ACTIVE/PAUSED có cả hai NULL. PAUSED có đúng một open pause, ACTIVE không có; ENDED có thể giữ một open pause lịch sử nếu kết thúc từ PAUSED, effective end là ended_at và không giả resume. Invariant này kiểm tra trong transaction; bảng pause chỉ lưu resume thật.
- Period COMPLETED có completed_at; OPEN/NA không có. Current scope không cấp đường ghi COMPLETED/result.
- Work UNASSIGNED có assignment/start/complete/cancel fields NULL; ASSIGNED có đủ assigned_to/by/at, chưa start/complete/cancel; IN_PROGRESS có assigned và started_at, chưa complete/cancel; COMPLETED có assigned/start/complete; CANCELLED không started/completed và có cancelled_by/at/reason, giữ assignment triple cũ nếu đã assigned.
- Assignment triple hoặc đủ cả ba hoặc toàn NULL; timestamps không đi ngược created/start khi có. Work/period due/checklist bằng snapshot hiện hành trong transaction; work CANCELLED không bị rewrite khi plan đổi.
- Revision/audit không UPDATE/DELETE qua runtime; NA/COMPLETED không remap; period ID/plan/asset/global sequence/code và work ID/source/asset/source-FK/code là immutable sau insert.

Audit vocabulary proposal được giới hạn theo entity: PLAN→CREATE_PLAN/RENAME_PLAN/CHANGE_SCHEDULE/PAUSE_PLAN/RESUME_PLAN/END_PLAN/ADVANCE_CURSOR; REVISION→CREATE_REVISION; PERIOD→MATERIALIZE_PERIOD/RESCHEDULE_PERIOD/EXCLUDE_PERIOD; PAUSE→OPEN_PAUSE/CLOSE_PAUSE (chỉ resume thật); WORK→GENERATE_WORK/RESCHEDULE_WORK/CANCEL_FOR_PAUSE/CANCEL_FOR_END. CHECK entity/action pairing; mọi action hiện tại phải có plan_id/asset_id đúng root. MATERIALIZE_PERIOD/GENERATE_WORK/ADVANCE_CURSOR có actor NULL cho system path; các human transition/edit actions phải có actor. Revision CREATE_REVISION cùng actor tạo/sửa plan. Cursor reset do PATCH được chứa trong CHANGE_SCHEDULE, không giả system action. Không dùng audit vocabulary này như Notification event catalog hoặc permission code.

Không thể bảo đảm mọi cross-row/state invariant chỉ bằng CHECK; RLS/column ACL và repository conditional writes bổ sung, native integration tests phải chứng minh. Model blueprint chưa phải ORM-validated schema hay security proof đã chạy.

SQL #11 khi được duyệt phải dùng `BIGINT GENERATED BY DEFAULT AS IDENTITY` cho PK đúng thiết kế, kiểm tra `attidentity`/sequence dependency trong catalog. `@default(autoincrement())` ở Prisma chỉ là mapping ORM; không mặc định SQL BIGSERIAL sinh tự động đã tương đương fingerprint identity. Calendar DATE fields và UTC timestamp phải được giữ đúng kiểu vật lý, không thay bằng VARCHAR để tránh mapper.

### 5.4. Runtime RLS/ACL proposal, local-only

Kế thừa exact local stage #10 non-owner `ips_app_runtime_v1`, owner `ips_migration_owner_v1`, NOSUPERUSER/NOBYPASSRLS và không owner membership. Không tạo identity thật hoặc apply profile trong bước này. RLS server-only không tự phân biệt người dùng cuối; Backend enforce current asset scope. Các bảng mới không có access cho PUBLIC/anon/authenticated, QR backfill hoặc RBAC provisioner; không thêm service_role grants hoặc mặc nhiên chấp nhận managed/default ACL.

| Bảng | SELECT / INSERT runtime | Column UPDATE được đề xuất | Row policy giới hạn giai đoạn này |
| --- | --- | --- | --- |
| plans | Có / có | name,status,lock_version,generation_cursor_sequence_no,updated_by,updated_at,ended_at,end_reason | UPDATE chỉ old ACTIVE/PAUSED; không update ENDED; kiểm tra final metadata |
| revisions | Có / có | **Không** | Append-only; không FOR UPDATE/FOR SHARE trên history rows |
| periods | Có / có | revision_id,occurrence_index,due_date,checklist,status,updated_at | INSERT OPEN; UPDATE chỉ old OPEN, final OPEN/NA; không update NA/COMPLETED hoặc completed_at |
| pauses | Có / có | resumed_at,resumed_by | INSERT open pause; UPDATE chỉ open→closed và timestamp hợp lệ; closed row không sửa |
| works | Có / có, chỉ PERIODIC | due_date,checklist,status,cancelled_by,cancelled_at,cancel_reason,updated_at | INSERT PERIODIC/UNASSIGNED; UPDATE old UNASSIGNED/ASSIGNED → các trạng thái đó/CANCELLED; không assignment/start/complete/CONDITION |
| audit_logs | Có / có | **Không** | Append-only; actors nullable cho system generation |
| inspections | **Không / không** | **Không** | ENABLE RLS, không runtime policies; structural dependency duy nhất |

Không DELETE/TRUNCATE/DDL/GRANT OPTION, không UPDATE ID/asset/source/global sequence/code/created metadata. Sequence USAGE chỉ sáu bảng runtime có INSERT; không inspection sequence. Runtime SELECT trên history không đồng nghĩa row-lock privilege: không khóa revision/audit; plan serialization và history bất biến đủ. Authorization grant chain vẫn dùng existing lock-only rights; phải native-test đúng role, không dùng owner fallback hoặc cấp thêm quyền Permission Admin.

Nếu dùng một SELECT/INSERT/UPDATE policy cho từng bảng tương ứng bảng trên, candidate thêm 16 policies (3+2+3+3+3+2), inspection0; trên exact local #10/55 là 71. Đây là **target thiết kế**, chưa có catalog fingerprint hoặc policy-count test thực thi. Không thêm permissive policy “true” khác làm vô hiệu row guards; exact profile verifier phải reject extra policies, inherited/table grants, UPDATE table-wide hoặc default ACL lạ. FK engine có thể kiểm tra references dù runtime không được SELECT inspections; hành vi này phải được chứng minh ở native tests, không nới quyền structural table để né test.

### 5.5. Migration/stage compatibility

Remote main đã xác minh vẫn đúng #10. **TECHNICAL_PROPOSAL:** #11 additive, timestamp/tên cuối chỉ chốt sau baseline STEP 02. Giữ #1–#10/checksums/manifest/profile approvals nguyên trạng; structural #11 tách runtime profile local riêng. Không đổi history/checksum để chấp nhận shared drift.

Verifier Maintenance mới pin exact chain #1–#11, provider, tables/sequences (26 application), columns/types/nullability/default/identity, constraints/partial indexes/validation, trigger/functions source/security/config, owner/RLS/policies/ACL/default privileges/membership. Historical #8/#9/#10 vẫn dùng exact manifests của chúng trên source snapshots phù hợp; không sửa runner cũ thành chấp nhận migration tùy ý. QR/Notification runner không biết source #11 phải fail closed rõ ràng. Chưa tạo fake checksum/fingerprint #11 trong báo cáo.

Local tests ở bước implementation: fresh #1–#11 và upgrade #10→#11, preserve data/history/Auth mapping/QR UUID, transaction rollback, deny tests bằng runtime non-owner. Stop trước apply nếu unknown chain/catalog/security drift. Schema #11 additive không đồng nghĩa Supabase deployment approved; **SEC-03/DEP-01/DB-03 BLOCKED** và catalog tables drift được STEP 01 đọc không được hợp thức hóa bằng profile mới.

## 6. Scheduler và catch-up specification

### 6.1. Entry point, clock và limits

**CONFIRMED_REQUIREMENT:** server-only CLI runner, external scheduler kích hoạt; không public API, setInterval trong web process, Redis/BullMQ hoặc lựa chọn hosting provider. CLI dùng runtime credential non-owner từ cấu hình an toàn, không owner/admin fallback và không giả human actor/permission. Trusted system context chỉ tạo từ server-owned entry point, không nhận role/actor override từ HTTP. PERIODIC work created_by NULL, audit system actor NULL; không tự cấp một trong ba permission cho scheduler.

**TECHNICAL_PROPOSAL defaults** (cần review vận hành; chưa cài cron):

| Tham số | Giá trị / ý nghĩa |
| --- | --- |
| Daily trigger | **00:05 Asia/Ho_Chi_Minh**, tương đương17:05 UTC ngày trước; không phụ thuộc timezone host |
| Business clock | Capture một instant sau lock mỗi plan transaction; production adapter dùng DB UTC statement time, test inject fixed instant; mọi quyết định trong unit dùng cùng now/today |
| Generation upper bound | due≤today+7; future xa hơn projected, không materialize vô hạn |
| Initial lower bound | Logical occurrence đầu của plan/revision; cursor=0 nghĩa chưa phân loại, không phải “bắt đầu từ hôm nay”. Backdated-create policy cần Q6 |
| Plan discovery | Keyset id tăng dần, page50; highWaterPlanId của một sweep, không OFFSET |
| Unit transaction | Một plan / một contiguous prefix slice, tối đa100 slots xét (gồm skipped hợp lệ) và100 materializations; READ COMMITTED |
| Run budget | Tối đa2000 slots, soft wall-clock120s; không bắt đầu unit nếu không đủ thời gian. Đây là budget, không số kỳ được phép bỏ qua |
| Transaction limits | maxWait5s, timeout15s, lock_timeout2s, statement_timeout5s; review performance trước production |
| Retry | Tối đa3 attempts/unit cho 40P01/40001/P2034, backoff100/300ms có jitter giới hạn; không retry sai BA/FK/CHECK/ACL/catalog drift |

Clock calendar inject độc lập HTTP/Prisma; DB-time adapter chỉ ở service boundary. Timestamp audit lưu UTC không lấy timestamp client làm actor/state clock. Retry đọc lại state/revision/time sau lock, không reuse decisions stale qua midnight.

### 6.2. Prefix cursor và lower bound chính xác

`generation_cursor_sequence_no=C` nghĩa mọi logical slot≤C trong lịch hiện hành đã được phân loại: có period/work hợp lệ hoặc đã terminal/NA/skipped theo pause/historical cancellation. Không suy từ max(period.id/sequence_no), do rows có thể vắng vì pause/outage và IDENTITY có gap khi rollback.

Trong unit, bắt đầu C+1, dùng mapping mục3 và lịch prefix: chỉ tiến cursor qua slot được quyết định thành công; inherited NA đã có row được skip, virtual pause được tính/range-skip mà không tạo rows, terminal/canceled-history giữ nguyên. Với candidate applicable due>today+7 thì **dừng**, không tiến cursor qua nó. Positive interval/monotonicity bảo đảm không có due hợp lệ nhỏ hơn bị giấu phía sau. Arithmetic range skipping cho pause được phép nếu chứng minh toàn dải, counts/log phải phản ánh skipped; không biến budget thành arbitrary skip.

Plan PATCH tạo revision tại S phải reset cursor về `min(C,S−1)` trong chính transaction revision; generation sau đó kiểm tra existing period/work history nên không tạo trùng. Resume không reset về đầu pause để sinh bù; chỉ tiến qua skipped hợp lệ tới occurrence còn áp dụng, giữ IDs/schedule. PAUSED/ENDED/RETIRED/deleted không generation và không tiến cursor như thể job đã xử lý các kỳ hợp lệ.

Work history guard: period tồn tại và có **bất kỳ** work lịch sử, kể cả tất cả CANCELLED, không tự INSERT work mới. Nếu row period chưa có work do transaction cũ thất bại thì theo atomicity phải không có partial commit; nếu thực tế có inconsistent row, chỉ repair qua approved recovery hoặc đường generation idempotent được định nghĩa, không blanket “lấp work” cho mọi kỳ đã có history. Unique live work là backstop, không thay guard.

### 6.3. Catch-up, continuation và fairness

Operational outage khác pause: mọi applicable missed occurrence từ prefix chưa xử lý tới today+7 phải được xét, không chỉ kỳ mới nhất. Ví dụ DAY/1, cursor2 và đã qua sáu occurrence: một unit xử lý lần lượt3..8, tạo đúng các eligible rows, giữ lịch gốc. Nếu có pause covering4..5, chúng không sinh row/work nhưng vẫn chiếm logical slots; không nén index.

Nếu plan có3500 slots backlog, không tạo3500 trong một transaction dài: commit prefix slice≤100 cùng cursor/audit; trả `HAS_BACKLOG` và đi tiếp plan khác trong sweep. Lượt kế tiếp tiếp tục C+1; không commit cursor3500 khi chỉ tạo100. Mỗi plan được xử lý tối đa một slice trong một pass để tránh một plan chiếm hết run budget. Lỗi unit rollback cursor lẫn mọi row/audit của slice; các slice khác đã commit được báo riêng, không báo whole-run success.

**TECHNICAL_PROPOSAL continuation không thêm bảng thứ tám:** CLI yêu cầu durable checkpoint file riêng ngoài repository, không credentials, atomic replace và single-writer lock; hoặc external orchestrator cung cấp persistence tương đương được review. Nội dung: target/schema fingerprint, sweep highWaterPlanId, lastPlanId, pendingRetryPlanIds và schema version. Không cấu hình file thật trong bước này. Nếu không có persistence tương đương, không tuyên bố scheduler production-ready.

- Sau DB commit mới persist checkpoint. Crash trước persist chỉ làm quét lại; unique/history guard và DB cursor giữ idempotency. Không persist tiến độ trước commit.
- Khi hết budget, trả continuation/pending counts, giữ checkpoint; kế tiếp quét tiếp lastPlanId, không luôn bắt đầu ID nhỏ nhất gây starvation. Hết highWater thì mở sweep mới; plan mới và partial backlog được quét ở sweep tiếp.
- Plan lỗi sau retry có DB cursor không đổi, ID vào pendingRetryPlanIds trước khi advance scan. Retry subset có budget riêng tối đa10 plans/lượt; các plan khác vẫn tiến. Queue checkpoint tối đa1000 pending IDs; đầy/hỏng/mất target binding thì runner dừng với failure cần operator, không bỏ lỗi để reset queue.
- Nonzero exit/report `PARTIAL_FAILURE` khi còn lỗi; `HAS_BACKLOG` không đồng nghĩa lỗi dữ liệu nhưng cũng không `COMPLETE`. Chỉ COMPLETE khi sweep/pending/backlog đã xác nhận hết trong window hiện hành. Monitor phải cảnh báo lỗi lặp/backlog age; không tự deactivate plan, chuyển NA hoặc tự end để làm xanh.
- Checkpoint lost/corrupt: operator có thể duyệt rescan từ đầu dựa DB per-plan cursors; không xóa/sửa dữ liệu kỳ. Không dùng checkpoint không tin cậy để bỏ DB eligibility/history checks.

Ngoài kế hoạch backdated, lower bound không lùi lại theo ngày hoàn thành. Không có Notification emission trong runner này. Việc plan mới/resume khi due đã ở trong D−7 được nêu Q7: sinh ngay qua shared private generation primitive hay đợi daily CLI phải được chốt, không giả hệ thống có thể sinh trước khi plan tồn tại.

## 7. API Contract delta — 11 operations, chưa thay Word/OpenAPI

### 7.1. Strict common contract và resource budgets — TECHNICAL_PROPOSAL

- IDs: canonical decimal string `[1-9][0-9]{0,18}`, không whitespace/trailing newline/leading0/dấu+/scientific, ≤9223372036854775807. Version cùng canonical positive string; sequence/revision/index là integer≤2147483647, không biến chúng thành entity ID.
- DATE: strict `YYYY-MM-DD`, Gregorian năm0001–9999, không normalize invalid date; intervalValue integer1–1000, unit DAY/WEEK/MONTH/YEAR. Phải tính được first eligible due trong miền ngày; overflow trả400 VALIDATION_ERROR, không wrap năm hoặc tự kết thúc plan.
- Checklist1–100, keys theo `[A-Za-z][A-Za-z0-9_-]{0,63}`, unique; label trim1–500; required/measurementRequired boolean bắt buộc; strict item fields. Name1–200, reason1–2000. PlanCode/periodCode/workCode server-owned, không tái sử dụng; code có thể dùng prefix+UUID trong50 ký tự, không phải occurrence/idempotency identity.
- Body≤256KiB bằng bounded reader hiện có; JSON strict, không actor/status/audit/asset replacement. Quá cỡ413 PAYLOAD_TOO_LARGE, media type sai415 UNSUPPORTED_MEDIA_TYPE theo helper hiện hành. GET không nhận body; duplicate/unknown query và repeated include bị400.
- Pagination: page1–100000, limit1–100, default1/20; decimal canonical query, không coerce `1.0`/spaces. Revisions/pauses/audit/cancelled-work histories có pagination riêng, không trả array toàn lịch sử mặc định.
- Periods/progress: from/to inclusive; default cả cặp là today−30 tới today+30 (61 ngày), clamp tại miền calendar. Chỉ truyền một đầu thì400; explicit range≤366 ngày. Echo resolved window trong `data.queryWindow` cho progress hoặc root `queryWindow` trên periods; không khiến FE nhầm count trong window với toàn bộ lịch sử.
- Projected queries: tối đa1000 matching plans, 50000 logical occurrences xét/request, 5000 materialized exception/history rows dùng để resolve mapping. Đọc limit+1 để phát hiện vượt; trả400 VALIDATION_ERROR với field/window/filter và safe budget kind, **không partial data/total**. Không cộng counts của chỉ một page plan vào global progress. Lifecycle edit tối đa1000 affected periods/works; vượt thì409 INVALID_STATE và rollback, không sửa một phần.
- Stable order: plans created_at DESC,id DESC; assets asset_id ASC; periods due_date ASC,plan_id ASC,sequence_no ASC; histories created_at DESC,id DESC (revisions revision_no DESC,id DESC). Count/items/projections dùng cùng REPEATABLE READ snapshot và cùng today; các request riêng không hứa cùng snapshot.

Giới hạn số lượng là proposal vận hành để review, không yêu cầu BA đã phê duyệt. Nếu dataset lớn hơn, caller thu hẹp filter/window; không silent cap rồi báo total giả. Không thêm dependency cho date/pagination.

### 7.2. Exact query allowlist / body / result

Ký hiệu Qbase là **đúng tập** `page,limit,assetId,q,departmentId,locationId,categoryId`; mọi tên còn lại phải được liệt kê ở dòng endpoint, không có wildcard. q trim≤100; IDs áp canonical validator; include chỉ nhận literal `asset`. Writes chỉ chấp nhận empty query.

| Operation sau `/api/maintenance` | Query/body được phép | Result / permission |
| --- | --- | --- |
| GET `/plans` | Qbase + status(ACTIVE/PAUSED/ENDED),include | Plan DTO[] + root pagination; maintenance.read |
| POST `/plans` | Query rỗng; body assetId,name,intervalValue,intervalUnit,anchorDate,checklist | 201 Plan DTO + version; maintenance.plan.manage |
| GET `/plans/{id}` | include,revisionPage,revisionLimit,pausePage,pauseLimit,auditPage,auditLimit | Plan DTO + từng histories `{data,pagination}`; maintenance.read |
| PATCH `/plans/{id}` | Body subset nonempty name/intervalValue/intervalUnit/anchorDate/checklist + reason,expectedRevisionNo,expectedVersion | 200 Plan DTO; manage; ACTIVE |
| POST `/plans/{id}/pause` | Body đúng reason,expectedRevisionNo,expectedVersion | 200 Plan DTO; manage; ACTIVE |
| POST `/plans/{id}/resume` | Body như pause | 200 Plan DTO; manage; PAUSED |
| POST `/plans/{id}/end` | Body như pause | 200 Plan DTO; manage; ACTIVE/PAUSED, rule mục4 |
| GET `/periods` | Qbase + planId,from,to,dueStatus,include | Period DTO[] + pagination/queryWindow; maintenance.read |
| GET `/periods/{id}` | include,workPage,workLimit | Period DTO + current work + cancelledWorks `{data,pagination}`; maintenance.read |
| GET `/assets` | Qbase + dueStatus,include | Minimal asset schedule rows + pagination; maintenance.read |
| GET `/progress` | assetId,q,departmentId,locationId,categoryId,planId,from,to; không page/limit/include | Progress counts + queryWindow; maintenance.progress.read |

`dueStatus` period chỉ NOT_DUE/UPCOMING/DUE/OVERDUE/COMPLETED/NOT_APPLICABLE; assets cho thêm NO_PLAN nhưng không period detail bằng null ID. Trong scope hiện tại không hỗ trợ assignedTo, inspection/work/result filters: chưa có permission/workflow để thực hiện các truy vấn đó an toàn. Include asset chỉ trên read endpoints, không mở rộng write response vô điều kiện.

Assets hiển thị plan đang mở hiện tại (ACTIVE/PAUSED); không có open plan → NO_PLAN, không khẳng định “chưa từng có kế hoạch”. `nextDueDate` là occurrence applicable chưa hoàn thành sớm nhất (có thể overdue), không che kỳ tồn đọng bằng due tương lai. PAUSED giữ planStatus=PAUSED để FE không gọi nó là chưa có kế hoạch; cách loại overdue lúc pause vẫn theo Q3. Không tự thêm dueStatus PAUSED/ENDED ngoài vocabulary; trạng thái plan là field riêng.

### 7.3. Minimal asset projection và scope độc lập

**TECHNICAL_PROPOSAL, cần approval contract delta:** mặc định DTO chỉ có `assetId` và dữ liệu Maintenance được action cho phép (plan/period IDs, due/status/version/snapshots), không có serial/model/tên người/đơn vị/vị trí từ hồ sơ. `/maintenance/assets` default `{assetId,planId,planStatus,nextDueDate,dueStatus,asset:null}`. `include=asset` là opt-in, không bắt buộc asset.read để manage/read lịch.

Khi include=asset, batch-check `asset.read` độc lập và giao scope trên **từng asset**; chỉ trả nested asset tối thiểu `{id,assetCode,assetName}` cho asset được đọc. Nếu thiếu grant/ngoài giao, `asset:null`, không fail cả list hoặc mở rộng count/filter. Dữ liệu model/serial/department/location/custodian mở rộng lấy qua GET /api/assets/{assetId} với authorization FR-01 hiện hành; không thêm tùy chọn full-profile trong 11 operations. Technical error/hierarchy/config error khi kiểm tra asset.read phải throw, không masquerade thành redaction. Chỉ expected FORBIDDEN hoặc out-of-scope lookup mới redaction.

Qbase q được tìm **trong metadata Maintenance** (plan code/name và period code theo endpoint); riêng `/assets` q theo assetCode/assetName chỉ khi caller có asset.read bao phủ asset; lúc lọc q dùng giao scope, không dùng hồ sơ bị che làm existence oracle. Nếu muốn tìm asset name ở mọi endpoint, áp cùng gate/giao scope và ghi contract rõ ràng trước triển khai. Filter department/location/category chỉ là phạm vi lọc trên assets đã nằm trong Maintenance scope, không trả names/hierarchy counts ngoài scope. Không infer quyền FR-01 từ tên vai trò hoặc maintenance.read.

### 7.4. Before/after so với API Word

| Trước trong Word | Candidate sau review | Lý do / approval cần thiết |
| --- | --- | --- |
| expectedRevisionNo; DTO chưa có version | Giữ field cũ, thêm expectedVersion bắt buộc + response version | Bảo vệ name-only/state ABA; breaking input delta phải duyệt |
| Các list có common filters mô tả chung, chưa exact từng endpoint | Allowlists đúng11 dòng trên, reject assignedTo trong subset | Chống ambiguous semantics/mass filtering, không triển khai phần work ngoài scope |
| Range≤366, chưa default/one-sided rule | Default61 ngày, from/to phải cùng có, echo window | Không enumerate vô hạn hoặc trả OVERDUE tổng giả |
| Detail trả revision/pause/work-cancel history, chưa pagination | Nested history pages/limits, thêm audit scope-root history | Bounded response, audit review; không endpoint mới |
| Plan detail chưa quy định end từ pause hiển thị ra sao | Plan DTO có endedAt/endReason nullable; pause history có effectiveTo suy từ resumedAt hoặc endedAt, không ghi resume giả | Giữ đúng lịch sử end/resume và bounded history contract |
| interval nguyên dương và date hợp lệ | interval≤1000, year0001–9999, sequence/index Int limit | Overflow/DoS protection; proposal cần review |
| Projected id/workId/code null | Giữ null, thêm revisionNo/occurrenceIndex coordinate và read-only projection reference | Stable join với materialization; không fake database ID |
| Assets trả assetCode/name/model/department/location/custodian | Minimal schedule + optional asset.read-gated nested asset; full profile qua API FR-01 | Tránh Maintenance permission trở thành full-profile read bypass |
| Chưa cap projected/count/detail/mutation impact | Explicit budgets, fail cả request khi vượt, không partial totals | Bảo vệ runtime và tính đúng đắn counts |
| Mã BT-81/KY-91/CV-101 là ví dụ | Code hệ thống unique, có thể prefix+UUID; không gắn cứng với PK | Tránh insert-then-update history code/sequence owner privilege; không đổi ID BIGINT |
| Chưa mô tả COMPLETED/NA priority, PAUSED aggregate chi tiết | Giữ dueStatus độc lập planStatus; NO_PLAN là không có open plan; planned loại NA | Không tự thêm enum; Q3 ảnh hưởng overdue/paused counts |

Không thay Word gốc hoặc OpenAPI/Postman ở STEP 01.1. Sau approval phải đồng bộ backend contract/tests/docs cùng lúc; không tự coi bảng delta là API đang chạy.

### 7.5. Error contract

Giữ envelope `success/message/data`, list root `pagination`; errors root message và `error:{code,field,details}`. `Cache-Control: private, no-store`, Pragma no-cache,Vary Authorization, WWW-Authenticate Bearer khi401.

| HTTP | Code | Rule proposal |
| --- | --- | --- |
| 400 | VALIDATION_ERROR | Query/body/date/ID/interval/unknown field/budget; không trả partial payload |
| 401 | AUTH_REQUIRED / AUTH_INVALID_TOKEN | Resolver/provider/internal mapping hiện hành |
| 403 | FORBIDDEN | Thiếu permission hoặc vượt role ceiling; kiểm tra trước object lookup |
| 404 | MAINTENANCE_NOT_FOUND | Plan/period/asset không tồn tại, soft-deleted hoặc ngoài scope; cùng code để anti-inference |
| 409 | ACTIVE_PLAN_EXISTS | Đúng partial unique open-plan conflict |
| 409 | REVISION_CONFLICT | expectedVersion hoặc expectedRevisionNo stale sau lock |
| 409 | INVALID_STATE | Transition replay, edit PAUSED/ENDED, collision/order/impact unsafe; rollback |
| 409 | WORK_IN_PROGRESS / ASSET_RETIRED | Precondition lifecycle đã được phép reveal sau scoped lookup |
| 413/415 | PAYLOAD_TOO_LARGE / UNSUPPORTED_MEDIA_TYPE | Bounded JSON helper, không thay global helpers để mở rộng input ngoài scope |
| 500/503 | INTERNAL_SERVER_ERROR / DATABASE_UNAVAILABLE | Technical failure rollback; safe metadata, không SQL/stack/credentials |

Native deadlock/serialization exhausted retry map409 TRANSACTION_CONFLICT là convention đã có; cần ghi bổ sung vào contract Maintenance sau approval. Không map mọi unique thành ACTIVE_PLAN_EXISTS hoặc DO NOTHING success. REPAIR_OPEN/REPAIR_RECHECK_REQUIRED, PERIOD_WORK_EXISTS/IDEMPOTENCY_CONFLICT trong Word dành workflows ngoài subset, không triển khai adapter/endpoint giả để trả chúng.

## 8. Transaction/concurrency invariants và integration boundaries

**TECHNICAL_PROPOSAL invariants cần implementation/native tests:**

1. Create plan khóa asset trước, recheck current active user/grants/scope/deleted/RETIRED; unique ACTIVE/PAUSED chống hai open plans. Plan+R1+audit là một transaction, initial revision reason server-owned “Khởi tạo kế hoạch”, không đòi thêm body reason cho POST khi Word không có.
2. Các writes từ plan/period ID lookup asset minimally có scope, sau đó lock asset→plan→period ascending sequence/id→work ascending id; re-authorize sau locks, grant chain cùng transaction. Không khóa history append-only. Không gọi ngược AssetTransaction header từ Maintenance.
3. Revision append + all eligible materialized remaps + works chưa bắt đầu + audit + cursor reset + version bump commit hoặc rollback cùng nhau. Quá impact budget từ chối toàn request. Projected occurrences không cần tạo rows để rewrite lịch.
4. Monotonic S/revision_no, active segment ownership, unique period/global coordinate, inherited NA immutability là invariant được kiểm tra dưới plan lock; không cache mapping qua writes/revocations. Terminal rows không “sắp xếp lại” để sửa candidate.
5. Job prefix slice period/work/audit/cursor atomic; period asset/plan/revision consistency được FK thật bảo vệ. Existing history canceled ngăn scheduler replacement; DB unique chỉ là backstop.
6. Pause/end và job cùng locks; winner trước xác định precondition. Nếu job commit trước thì pause/end phải nhìn thấy/hủy eligible work vừa sinh; nếu pause/end trước thì job không sinh. Resume/cancel history không làm generation key đổi.
7. Version mismatch không sửa rows/audit/cursor. Retry transition 409; timeout không đồng nghĩa DB rollback — client reload trước khi thử lại, không hứa API create success-on-retry.
8. READ COMMITTED cho writes theo convention Allocation/Movement; read aggregation REPEATABLE READ với clock duy nhất. SQL statement params, không dynamic client identifiers. Chỉ retry technical transaction conflicts có thể lặp toàn unit an toàn, không side effects bên ngoài trước commit.
9. Audit append có asset/plan root; chỉ fields được whitelist, trước/sau/reason/actor từ server. Không credentials/tokens, hồ sơ cá nhân dư thừa hay SQL error text vào JSON. Null actor chỉ trusted system path, không client override.
10. SQL privileges/RLS không thay Application RBAC; non-owner profile và end-user scope cần test riêng. Không dùng ADMIN user hoặc owner PostgreSQL để chứng minh nghiệp vụ hay deny tests.

**M-09/M-10 — CONFIRMED_REQUIREMENT ngoài phạm vi:** FR-07 execution chưa có trustworthy state; không repairOpen=false/adapter giả. Open repair không cấm lập/xem plan; trước start/continue/result ở task sau phải có contract thật. Retirement FR-03 phải đồng bộ IN_PROGRESS/end/cancel trong transaction theo task riêng; hiện tại chỉ job/create recheck RETIRED, không tuyên bố đã triển khai full retirement invariant. Recovery giữ plan và không đổi condition. Maintenance Notification tám events/reference/recipient policy/catalog/FE routing chưa được mở; không nhét MAINTENANCE vào ALLOCATION hoặc gọi raw insert vượt Notification guard. Không sửa Notification/FR-03/source để mở các boundaries trong STEP 01.1.

## 9. Test Matrix bổ sung và validation evidence

Tất cả implementation tests dưới đây **NOT RUN / chưa có source**, không chuyển thành PASS bởi worked example hoặc kiểm tra Markdown. Mã D-* là nhãn bổ sung, nguồn FR/BR/TC là mã thật.

| Nhóm | Expected assertions bổ sung | Traceability |
| --- | --- | --- |
| D-PERM | 37/32/5; đúng3 additions; recover exact1.3.0; role×scope matrix; no grants by declaration;7 deferred codes deny | FR06-13, BR06-14, TC06-P01–P05; STEP01.1 M-01 |
| D-PERM-REG | CODES/effective catalog đồng bộ; aliases/admin stale grant; QR historical snapshot/version-aware tests không mất assertions | FR06-13/14, TC06-14; M-01 |
| D-MAP-01 | E01–E05; K không bằng global s; same-S successive revisions không xóa history | FR06-01/02/03, BR06-06/07/15, TC06-07/08/21; §16.1/16.2 |
| D-MAP-02 | E06–E09; materialized IDs/codes giữ nguyên, NA slot không reuse, không mất valid due mới, projection materialization đúng | FR06-02/04/14, TC06-07/22/26; §16.2–16.4 |
| D-MAP-03 | E10–E12/collision graph: final unique hợp lệ update đúng thứ tự, cycle/order/frozen conflict rollback | BR06-07/15, TC06-08/18; §16.2 |
| D-PAUSE | Q2/Q3/Q4 có expected sau BA; no revive/no backfill; same-day/midnight; canceled work history unchanged | TC06-25/26, BR06-17/18; §16.3/16.4 |
| D-END | IN_PROGRESS blocks; exact canceled/NA effects Q5; double end/resume/pause409 và audit/version không tăng | FR06-02/14, TC06-15/18; §16.7/16.8 |
| D-VERSION | RevNo giữ nguyên qua name/pause/resume nhưng version tăng; ABA stale request409; scheduler cursor không thay client version | FR06-14, TC06-18; M-04/M-07 |
| D-FK | Native cross-asset PERIODIC và CONDITION đều FK fail; cross-plan revision fail; XOR source và optional MATCH SIMPLE đúng | FR06-04/13/14, TC06-17; DB Word §3/6 |
| D-STATE | Invalid metadata/status/timestamps, second open plan/pause, duplicate coordinate/due/live work fail | FR06-01/04/14, TC06-02/22; §16.8 |
| D-ACL | Runtime non-owner: allowed6 table writes/locks; deny revision/audit UPDATE/DELETE, inspections access/sequence, CONDITION/start/complete, immutable identifiers; extra grants/policies drift fail | FR06-13/14, TC06-P05; M-06/security compatibility |
| D-CATCH-01 | Lower bound cursor0, outage multiple periods, pause logical gaps, history guard cancel, max(materialized) không che missing prefix | FR06-04, TC06-22/25/26; §16.1/16.3/16.4; M-05 |
| D-CATCH-02 | 3500 backlog/100 slice, no lost slots, cursor rollback khi insert/audit lỗi, reset on revision, D−7 stop không advance | FR06-14, TC06-18/22; M-05 |
| D-CATCH-03 | Crash DB-commit/checkpoint, continuation cross-day/target mismatch, pending poison plan không starvation, budget never marks complete | FR06-14, TC06-18/22; M-05 |
| D-CONCURRENT | Hai creates/jobs, edit vs job/start, pause/end/retire vs job, same-version PATCH: barriers/locks và nonowner profile | FR06-02/04/14, TC06-07/15/18/22; §16.8 |
| D-API-01 | Exact11 methods/allowlists; canonical ID/newline/version; strict checklist/body≤256KiB; nested histories≤limit | FR06-03/13, TC06-02/14/17; API Word §1–3 |
| D-API-02 | Inclusive61 default/366 max, budget fail không partial count, projected/materialized dedup, PAUSED vs NO_PLAN, old overdue không bị che | FR06-03/11, BR06-05, TC06-03/06/19; API Word §3.6 |
| D-PROJECTION | maintenance scope count đúng; include asset riêng read scope intersection; q không existence leak; NPT current custodian revoke | FR06-13, TC06-14/P02/P04; §12.1 |
| D-STAGE | Fresh #1–#11/upgrade #10→#11, old checksums/QR UUID/data unchanged, stage8–10 snapshots vẫn exact; unknown catalog/security fail | FR06-14, TC06-18; M-06/security compatibility |
| D-NO-SCOPE-CREEP | Chỉ3 permission mới; 7 permission còn lại và8 event Maintenance vẫn ngoài phạm vi; không execution/results/referrals/retirement hooks; no asset lifecycle/condition mutation | BR06-02/10/11, TC06-05/06/23; M-09/M-10 |

**Checks thực hiện STEP 01.1:** đọc yêu cầu/AGENTS/source tooling và bốn tài liệu đã có; static inventory Contract1.3.0=34/29/5; read-only remote PR19/20/main/tree/collision tại mục10; preservation/link/whitespace/secret-pattern review trên duy nhất báo cáo. Không migration/Prisma generate/build/native PostgreSQL/application tests hoặc dependency audit mới. Live catalog tại STEP01 (22/12 15:50:19.747Z) là evidence kế thừa, **không phải live check mới ở bước này**; tables drift và owner/BYPASSRLS finding giữ nguyên.

Đã kiểm tra arithmetic của worked examples bằng13 assertions offline trong bộ nhớ: lịch tháng, chọn K sau lower bound, nhiều revision, NA-rank và unique/increasing inverse mapping cho một dải hữu hạn đều nhất quán. Đây là design-oracle check, **không** chạy production Schedule Engine hoặc chứng minh SQL concurrency/RLS. Không tạo test file/artifact. Blueprint có đúng7 models,11 main sections và12 local links resolve; kiểm tra whitespace/secret patterns không có finding chưa xử lý. Chưa có in-memory Prisma validator phù hợp được cung cấp bởi package đang cài; không tuyên bố blueprint đã qua Prisma validate.

## 10. Git baseline, safety plan và STEP 02 file allowlist dự kiến

### 10.1. Read-only baseline đã xác minh lại

Snapshot remote **2026-12-22T16:23:25.436Z**:

| Nội dung | Kết quả |
| --- | --- |
| Local branch / HEAD / upstream | feat/notification-module / `14a19a7c0d37e9a96c02bb914652e9c9695860b9` / origin/feat/notification-module cùng SHA |
| Cached origin/main | `b17a194e13e3b19657e124aa4110eb6814e797ee`, vẫn stale; không fetch |
| Remote main | `ed0400fb92e92ca460a70434d23a97a78e181c08`, tree500 files, vẫn #10 và không Maintenance source |
| PR #19 | merged19/12 18:40:43Z, merge `b4c4c6260affdb9a3562e66a7487601e8c146d1a`, đúng Notification HEAD |
| PR #20 | merged20/12 16:01:54Z, merge remote main ed0400f, head `d86eb4b7241970caaf86cfac3bfea65203c4ed6b` |
| Contract blob | Local/remote cùng Git blob `08d78956191200d43b94d58b0cf136961e872bd8`; version1.3.0 chưa thay |
| Branch đích | `feat/maintenance-plan-cycle` chưa tồn tại local hoặc remote ở lúc kiểm tra |
| Working tree đầu bước | 498 tracked, staged/modified tracked rỗng; 434 untracked gồm tài liệu và evidence cũ/STEP01 |
| Path collision | 0 giữa434 untracked và remote500 files, gồm file↔directory prefixes; không có new remote paths trùng dữ liệu local chưa tracked |

Đã dùng Git read-only status/rev-parse/for-each-ref/ls-remote/hash-object (không `-w`) và GitHub GET PR/tree có xác thực trong bộ nhớ, không log/store credential. Remote main mới có patch Asset transaction timeout và FE integration đã được STEP01 đọc; không áp patch vào checkout hiện tại. Collision result là snapshot, không bảo đảm sau khi user tiếp tục thay file.

**Phương án sau approval riêng:** recheck status/hashes, fetch origin, xác nhận remote không tiến thêm/đối chiếu lại, kiểm tra collision rồi tạo branch trực tiếp origin/main mới; untracked được giữ nguyên. Nếu xuất hiện conflict hoặc branch đã tồn tại, dừng review; không stash/reset/discard/cherry-pick/rebase. Chưa chạy bất kỳ thao tác này trong STEP01.1.

### 10.2. STEP 02 allowlist dự kiến, có điều kiện

Không phải authorization tạo toàn bộ các file dưới đây; cần prompt/phê duyệt implementation tiếp theo và BA decisions phù hợp. Ưu tiên STEP02 database/contract/schedule foundation; REST/services/job được tách bước nếu chưa được giao.

| Nhóm | Exact paths hoặc pattern giới hạn đề xuất |
| --- | --- |
| Schema/SQL | `prisma/schema.prisma`; duy nhất `prisma/migrations/<timestamp>_add_maintenance_plan_cycle/migration.sql` dự kiến#11, chỉ7 tables và approved deltas |
| New stage tooling | `prisma/maintenance-deployment-safety.mjs`, `prisma/maintenance-catalog-manifest-v1.json`, `scripts/verify-maintenance-local.mjs`, `scripts/prepare-maintenance-runtime-profile.mjs`, `docs/security/maintenance-runtime-profile-v1.json`, target-bound local SQL review nếu được giao |
| Permission extension | `src/lib/security/permission-contract.json`, `src/lib/security/grants.ts`, `src/lib/permission-labels.ts`; provisioning/inventory logic chỉ sửa nếu test chỉ ra cần thiết, không thêm side effects |
| Pure schedule foundation | `src/modules/maintenance/maintenance.schedule.ts`, `maintenance.clock.ts`, `maintenance.types.ts`, `maintenance.constants.ts`, `maintenance.schema.ts` theo phạm vi STEP02 được duyệt |
| Focused tests/fixtures | `tests/maintenance/` chỉ new foundation/contract/calendar/schema/runtime tests; snapshot 1.3.0 mới lấy từ baseline exact. Version-aware delta tại `tests/asset-qr/authorization.unit.test.mjs`, `tests/asset-qr/authorization-postgres.test.mjs` nếu được duyệt, giữ assertions/history |
| Docs mới | Hướng dẫn database/schedule/authorization Maintenance và báo cáo STEP02; không rewrite Word/DBML/STEP01/STEP01.1/historical evidence |
| Bước sau, không mặc định STEP02 | `src/modules/maintenance/` plan/repository/policy/controller/mapper/generation service, `scripts/run-maintenance-scheduler.mjs`, 11 Route Handlers, OpenAPI/Postman/FE handoff, BODY_LIMIT Maintenance trong `src/lib/http-body.ts` khi API step được duyệt |

**Ngoài allowlist:** migration#1–#10, historical manifests/profile approvals, Notification/Allocation/Movement business logic, Permission Admin implementation/client, Frontend components/pages, `.env` và local Postman environment, dependencies/lockfile, raw evidence deletion, Supabase grants/data/migrations, production cron/hosting configuration. Không thay source chỉ để làm legacy suite xanh nếu chưa có dependency/approval cụ thể.

Preservation baseline đầu STEP01.1: aggregate SHA-256 tracked498 `b8a37c3061889733176ca0f09f8186f2b2ed1699e2ae73f1b952016242b12af7`; untracked434 `0d87daf155a5ae05d3b84f1f2e68f93c1461aba032a95e3159664b7cf0d62f51` (sorted path+NUL+content digest như STEP01). Chỉ báo cáo mới được thêm; không tạo script/log/checkpoint/fixture/schema tạm để chứng minh thiết kế.

## 11. Câu hỏi BA A/B, technical approvals và điểm dừng

Những câu hỏi sau là chỗ expected outputs khác nhau, không yêu cầu xác nhận lại fixed-anchor, k≥1, clamp, UTC+7 hoặc ba role ceilings đã được chọn để thiết kế.

| Câu hỏi | A | B | Khuyến nghị |
| --- | --- | --- | --- |
| Q1 — revision chọn local k nào? | K nhỏ nhất sau lower bound, global slots giữ nguyên/gap NA bỏ khỏi cấp phát; E02 next03-31 | Giữ k cũ tương đương số kỳ, E02 next05-31 | **A**, không mất một due tương lai hợp lệ chỉ vì global sequence; cần xác nhận đây là cách rebase mong muốn |
| Q2 — resume trước due của kỳ đã NA? | Cho ACTIVE, giữ NA/CANCELLED, chọn occurrence còn áp dụng kế tiếp (03-31 NA →04-30) | Chặn resume cho đến khi qua occurrence đã bị loại, vẫn không revive | **A**, giữ history và không tự tạo replacement |
| Q3 — overdue chưa bắt đầu lúc pause? | Giữ kỳ OPEN/OVERDUE như nghĩa vụ; xử lý cancel work theo pause nhưng không auto replacement | NA kỳ đó và loại khỏi progress/outstanding | **A**, tránh làm biến mất tồn đọng; cần làm rõ với §16.3(b) trước code |
| Q4 — pause/resume theo ngày? | Loại due trong [pauseDate,resumeDate] inclusive, cả pause/resume cùng ngày | Không loại ngày pause dở dang, chỉ các ngày sau pause tới resume | **A**, đơn giản và khớp next due>resumeDate; BA xác nhận tác động ngày đầu |
| Q5 — explicit end còn việc chưa bắt đầu? | Chặn IN_PROGRESS; hủy UNASSIGNED/ASSIGNED và NA future có audit, giữ lịch sử/overdue | Chặn end khi còn mọi open work, yêu cầu xử lý riêng trước | **A**, tránh việc future còn chạy sau khi plan kết thúc; không auto complete overdue |
| Q6 — create anchor cũ, first due đã qua? | Catch-up toàn applicable lịch từ k1, có backlog budget/continuation | Reject tạo plan backdated nếu first due trước today; người dùng phải chọn anchor khác | **A** nếu muốn giữ nghĩa lịch gốc; không được âm thầm bỏ kỳ cũ trong cả hai phương án |
| Q7 — create/resume có due đã trong D−7? | Gọi shared private generation primitive trong transaction plan cho first eligible slice; CLI vẫn là daily runner, không endpoint mới | Chờ daily CLI00:05, có thể sinh muộn khi plan mới tạo sát hạn | **A** để có work sớm; đây là side effect cần duyệt rõ, chưa được thêm vào contract/source |

**Technical approvals cần review, tách BA:** mapping columns/NA-rank rule; lock_version + expectedVersion breaking input delta; các defaults/budgets/caps/error details/nested pagination/minimal projection trong mục7; exact local stage#11/profile proposal; durable checkpoint contract và vận hành00:05; thời điểm fetch/tạo branch và STEP02 allowlist. User lựa chọn hướng thiết kế không tự là phê duyệt source/migration/ACL.

Chưa có approval cho ba integrations ngoài phạm vi hoặc deployment. Không đóng SEC-03/DEP-01/DB-03, không sửa Permission Admin 5 PASS/9 FAIL, không tự xác nhận FE. Nếu BA chọn phương án B thay khuyến nghị, cập nhật thiết kế/expected outputs trong bước review được giao trước khi implementation, không điều chỉnh source ngầm.

**Kết luận:** đủ dữ liệu để trình một thiết kế cụ thể và các phương án có kết quả khác nhau. **MAINTENANCE_STEP_01_1_READY_FOR_DECISION_REVIEW** chỉ áp dụng tài liệu này. Dừng chờ review, không tự chuyển STEP02.
