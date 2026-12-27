# Kiểm thử Postman

Tám collection dùng chung **một environment**: `postman/IPS-Shared.postman_environment.json` (file local được tạo từ template). Các request tự đăng nhập từ tài khoản local, dùng lại token còn hạn và giữ nguyên kiểm tra quyền/đầu vào/trạng thái nghiệp vụ.

File dùng thực ở trên được Git bỏ qua vì có thể chứa thông tin đăng nhập local. [IPS-Shared.template.json](IPS-Shared.template.json) là mẫu nguồn không có tài khoản/mật khẩu; kiểm thử tự động và công cụ đồng bộ chỉ đọc mẫu này. Sau khi clone mới, nếu chưa có environment dùng thực, sao chép mẫu thành `postman/IPS-Shared.postman_environment.json`; không ghi đè file đã cấu hình.

## Bắt đầu

1. Import environment trên và các file `*.postman_collection.json` cần dùng, rồi chọn **IPS — Môi trường kiểm thử dùng chung** trong Postman hoặc Collection Runner.
2. Điền `baseUrl`, `authEmail`, `authPassword` trong **giá trị local** của environment. Không điền mật khẩu vào giá trị chia sẻ; các trường bí mật trong file mẫu đều trống. Tài khoản mặc định nên là NVQLTS có đúng quyền/phạm vi cho các tình huống thành công.
3. Gửi một request đọc đã có đủ ID dữ liệu. Collection tự gọi `POST /api/auth/login`, lưu JWT vào environment và gửi request với Bearer tương ứng. Không cần sao chép token hoặc chạy collection Auth trước.
4. Với ca nhiều người dùng, điền thêm cặp email/mật khẩu ở bảng dưới. Thiếu dữ liệu/tài khoản sẽ **bỏ qua request**, có lý do trong Console; bỏ qua không được tính là PASS.

Postman hiện dùng giá trị local khi gửi request; các phiên bản cũ có thể gọi là **Current value**. Chỉ thao tác trong environment đang chọn, không đặt tài khoản trong Globals hoặc dữ liệu iteration. [Hướng dẫn environment của Postman](https://learning.postman.com/docs/use/send-requests/variables/managing-environments).

## Tài khoản dùng chung

| Email / mật khẩu local | Token được quản lý | Mục đích |
| --- | --- | --- |
| authEmail / authPassword | accessToken, refreshToken | Tài khoản mặc định |
| nvqltsEmail / nvqltsPassword | nvqltsToken | NVQLTS; để trống cả cặp thì dùng tài khoản mặc định |
| creatorEmail / creatorPassword | creatorAccessToken | Người lập phiếu; để trống cả cặp thì dùng mặc định |
| handoverEmail / handoverPassword | handoverAccessToken | Người bàn giao; để trống cả cặp thì dùng mặc định |
| recipientEmail / recipientPassword | recipientAccessToken, receiverToken | Người được chỉ định tiếp nhận; phải khớp ID người nhận trong dữ liệu kiểm thử |
| nvktEmail / nvktPassword | nvktToken | Nhân viên kỹ thuật |
| nptEmail / nptPassword | nptToken | Người phụ trách |
| nqlEmail / nqlPassword | nqlToken | Người quản lý |
| adminEmail / adminPassword | adminToken, adminAccessToken | ADMIN không có quyền nghiệp vụ mặc định |
| dualRoleEmail / dualRolePassword | dualRoleToken | Tài khoản kiêm vai trò |
| outsideScopeEmail / outsideScopePassword | otherUserToken, outsideScopeAccessToken | Tài khoản ngoài phạm vi |
| assetReadOnlyEmail / assetReadOnlyPassword | assetReadOnlyToken | Chỉ đọc hồ sơ, không có quyền tem QR |
| qrOnlyEmail / qrOnlyPassword | qrOnlyAccessToken | Chỉ có quyền QR, thiếu quyền đọc hồ sơ |
| qrScopeOutsideEmail / qrScopeOutsidePassword | qrScopeOutsideAccessToken | Ngoài phạm vi quyền QR |
| disjointScopeEmail / disjointScopePassword | disjointScopeAccessToken | Hai phạm vi không giao nhau |
| createReadOnlyEmail / createReadOnlyPassword | createReadOnlyAccessToken | Tạo + đọc hồ sơ, thiếu quyền QR |
| createQrScopedEmail / createQrScopedPassword | createQrScopedAccessToken | Tạo hồ sơ nhưng tài sản ngoài phạm vi QR |
| notificationExpiredEmail / notificationExpiredPassword | notificationExpiredToken | Fixture token hết hạn cho Notification |
| notificationInactiveEmail / notificationInactivePassword | notificationInactiveToken | Fixture tài khoản nội bộ đã ngừng hoạt động |
| notificationUnmappedEmail / notificationUnmappedPassword | notificationUnmappedToken | Fixture provider identity không có internal mapping |

Ngoài ba cặp NVQLTS/người lập/người giao nêu rõ ở bảng, **không dùng tài khoản mặc định thay cho người dùng khác**. Điền thiếu một nửa cặp cũng không tự chuyển tài khoản. Quyền và phạm vi thật do Backend kiểm tra; các collection không cấp quyền, tạo tài khoản hoặc tự chọn dữ liệu thay bạn.

Token được gắn với máy chủ/email, tự lấy lại khi đổi máy chủ, đổi email hoặc còn dưới 30 giây hiệu lực. Những profile dùng cùng tài khoản có thể dùng lại cùng phiên. Nếu API trả 401, bỏ cache liên quan để request kế tiếp đăng nhập lại; **không tự gửi lại thao tác nghiệp vụ**. Đăng nhập lỗi không dùng lại token cũ. Các ca noauth/token sai được giữ nguyên, không bị tự đăng nhập thay thế.

Ba fixture xác thực âm tính Notification cần JWT local có sẵn: lấy token trước khi hết hạn/vô hiệu hóa/bỏ mapping, để trống email/password của profile tương ứng rồi điền token ở giá trị local. Shared script giữ JWT nhập tay khi cả cặp credentials trống. Không có fixture thì request SKIP có lý do, không tính PASS; không đăng nhập lại để thay token hết hạn bằng token mới. File dùng thực đã có sẵn không bị công cụ đồng bộ ghi đè: bổ sung thủ công các key mới từ template nếu cần, không export token thật.

JWT thủ công được gắn cache context riêng theo profile; HTTP 401 xóa profile đó và các alias của nó, không xóa fixture của profile âm tính khác chỉ vì cùng máy chủ. Context manual cũ được nâng sang dạng riêng khi profile được dùng; không dùng nhãn này để chứng minh quyền hoặc danh tính token.

Collection **Xác thực tài khoản** vẫn có đăng nhập/làm mới/đăng xuất tường minh. Đăng xuất không tự tạo phiên mới để rồi đăng xuất; làm mới giữ đúng tài khoản của refresh token. Đặt `autoLogin=false` nếu muốn dùng JWT thô nhập tay, không gồm tiền tố Bearer. Không chia sẻ/export environment chứa mật khẩu hoặc token.

## Dữ liệu và thao tác ghi

Các ID tài sản/phiếu/người nhận/đơn vị/vị trí vẫn là biến môi trường, cần điền đúng dữ liệu và phạm vi của tài khoản. Các ID kết quả được lưu theo luồng hiện có; bộ hai tài sản của phân bổ/bàn giao phải độc lập. Không dùng ID mẫu để suy rằng dữ liệu đã tồn tại hoặc đủ điều kiện nghiệp vụ.

Mặc định `allowWriteTests=false`, `databaseIsolatedConfirmed=false`, `testTarget=unverified`. Ghi nghiệp vụ chỉ được gửi khi cả hai cờ là `true`, `testTarget=isolated-test`, `baseUrl` khớp `isolatedTestBaseUrl` và máy chủ là localhost. Phải xác nhận Backend dùng DB cô lập; localhost tự nó không chứng minh điều này. Đăng nhập/làm mới/đăng xuất là luồng phiên riêng, không bị cờ ghi nghiệp vụ chặn.

Collection [Thông báo cá nhân](Notification-API.postman_collection.json) có 35 request. Điền `notificationId` thuộc tài khoản mặc định, `foreignNotificationId` thuộc người khác (cũng ngoài ADMIN dùng kiểm thử) và `missingNotificationId` đã xác nhận không tồn tại. `notificationFirstReadAt` được lưu sau mark-read để kiểm tra retry; chạy theo thứ tự trong folder đọc. Hai PATCH dùng nguyên shared write guard. Ca retry read-all=0 giả định fixture ổn định, không có thông báo mới giữa hai request. STEP 05–06 tạo thông báo từ chín ALLOCATION/TRANSFER/RECOVERY events thật trên DB local cô lập hoặc test-only seed; không có API tạo riêng/backfill. Dùng collection phân bổ/bàn giao hoặc điều chuyển/thu hồi hiện có, rồi chuyển đúng tài khoản recipient/creator khi xem inbox. Movement NOT_RECEIVED giữ PENDING chờ đối chiếu, reconcile không emit. Không tự bật cờ ghi hoặc chạy Supabase. [API](../docs/api/NOTIFICATION-API.md), [handoff Frontend](../docs/api/NOTIFICATION-FRONTEND-HANDOFF.md).

### Kịch bản chạy Notification để bàn giao

1. Chọn Backend/DB **cô lập** đã migrate #1–#10, profile runtime đã verify; localhost đơn thuần không xác nhận DB cô lập. Xem [runbook](../docs/api/NOTIFICATION-DEPLOYMENT.md). Không chạy PATCH trên Supabase theo tài liệu bàn giao này.
2. Dùng workflow Allocation/Movement trên DB đó để tạo event mới, rồi xác định ID notification trong inbox của đúng designated receiver hoặc creator. Chọn `authEmail`/`authPassword` local theo người nhận cần kiểm tra; không cấp quyền hoặc tạo membership để collection chạy xanh.
3. Chạy folder đọc/list/count trước; chọn notification của chính tài khoản đang dùng cho ca mark-read. Foreign ID phải có thật, thuộc tài khoản khác cả default user và ADMIN fixture. Missing ID phải thực sự không tồn tại. Không dùng ID ví dụ làm fixture.
4. Chỉ trên đích cô lập được phép ghi, bật đủ bốn điều kiện write guard đã nêu, rồi chạy mark-read → retry → read-all → retry theo thứ tự. Không có body, kể cả `{}`. Nếu có event mới giữa hai lần read-all, không thể kỳ vọng updatedCount=0 từ ca retry ổn định.
5. Chạy các ca auth/validation/foreign inbox với fixture đã chuẩn bị. Negative expired/inactive/unmapped tokens tuân thủ hướng dẫn phía trên; không tự đăng nhập lại để đổi bản chất ca âm tính. Tổng hợp riêng PASS/FAIL/SKIP; thiếu fixture không được tính thành PASS.

[Coverage bàn giao](../docs/api/NOTIFICATION-TEST-COVERAGE.md) phân biệt Node HTTP/PG tests đã thực chạy với collection contracts. **Không có kết quả Newman E2E mới trong STEP 08**, không tuyên bố collection đã chạy trên Supabase. Kế hoạch Permission Admin live grant/revoke đã **CANCELLED**; không có bước cấp/thu hồi quyền trong kịch bản Notification này.

## Định dạng thống nhất

- Tên collection và mô tả bằng tiếng Việt; tên request là `MÃ-CA: METHOD | Tình huống`, giữ mã ca hiện có để truy vết.
- Mọi collection kế thừa Bearer `accessToken`; request dùng tài khoản khác có cấu hình Bearer riêng, ca âm tính dùng noauth/token sai.
- URL có `raw`, `host`, `path` và danh sách query giữ nguyên thứ tự/trùng lặp. Không thay dữ liệu đầu vào để biến ca lỗi thành thành công.
- Mọi request có hai phần script: chuẩn bị trước gửi và kiểm tra sau phản hồi. Đăng nhập/cache/điều kiện chung ở cấp collection; assertion nghiệp vụ ở cấp request được giữ nguyên.
- Tên assertion có nhóm `[HTTP]`, `[Bảo mật]`, `[Dữ liệu]` hoặc `[Chung]`; JSON thụt 2 khoảng trắng, JavaScript theo cùng bộ định dạng.

Nguồn script chung: [pre-request.js](scripts/pre-request.js), [post-response.js](scripts/post-response.js), [auth-profiles.json](auth-profiles.json). Sau khi sửa nguồn hoặc script từng request, đồng bộ bằng:

```text
node scripts/sync-postman.mjs
node scripts/sync-postman.mjs --check
node --test tests/postman/shared-environment.test.mjs tests/allocation/postman.test.mjs tests/asset-qr/contracts.test.mjs tests/movement/movement.unit.test.mjs tests/allocation/api-docs.test.mjs
```

Script được nhúng sẵn nên import collection là chạy được, không cần thư viện dùng chung qua cloud hoặc eval. `--check` chỉ kiểm tra, không ghi file. Các kiểm thử cục bộ mô phỏng đăng nhập/phiên và không dùng tài khoản thật. Chạy E2E thật cần dữ liệu và môi trường được phép; không coi kiểm thử script là bằng chứng đã ghi Supabase.

API Postman được dùng: [pm.sendRequest](https://learning.postman.com/latest-v-12/docs/tests-and-scripts/write-scripts/postman-sandbox-reference/pm-send-request), [pm.execution.skipRequest](https://learning.postman.com/docs/tests-and-scripts/write-scripts/postman-sandbox-reference/pm-execution/). Cần runtime hỗ trợ bỏ qua request trước gửi.

## Kế hoạch và chu kỳ bảo trì

[Collection Maintenance](Maintenance-API.postman_collection.json): **24 requests / 11 operations**. Dùng cùng [shared template](IPS-Shared.template.json), không tạo thêm environment độc lập và không sửa environment local đã có. [Hướng dẫn FE/Postman/Scheduler](../docs/api/MAINTENANCE-API-INTEGRATION.md) có prerequisites, thứ tự chạy, fixture End riêng, negative actors, biến cần điền và giới hạn. Shared auto-login/cache/write guards được giữ nguyên. Chỉ bật write guards sau khi xác nhận Backend nối DB stage12 cô lập; localhost không chứng minh điều này. Mutation ghi dữ liệu thật trong DB test. Không chạy toàn bộ collection trên Supabase.

Tái lập kiểm chứng tài liệu và Newman bằng `node tests/maintenance/documentation-mvp-runner.mjs`. Runner tái sử dụng fixture stage12, tạo token test chỉ trong bộ nhớ, chạy collection rồi cleanup. Không dùng credentials/environment local; không export Newman environment hoặc raw headers/tokens. Báo cáo MVP05 và raw evidence được giữ tại workspace/OneDrive, ngoài bộ file trên Git; không suy kết quả structure validation thành HTTP/Newman E2E PASS.

### Công việc và kết quả bảo trì

[Collection Work/Result](Maintenance-Work-Result-API.postman_collection.json) có **26 requests / 17 operations**, dùng shared environment và auto-login/write guards. Dùng NVKT mặc định và profile NVQLTS cho assignment/cancel/replacement. Workflow cần Work `IN_PROGRESS` có Result đã lưu, một PERIODIC Work đã hủy và DB test stage 15. Ca chi tiết Result lấy `wrResultId` từ lịch sử Work hoặc cấu hình local. Start, Continue và PASSED kiểm 503; `REPAIR_REQUIRED` kiểm 201 lưu phát hiện và `repairHandoffStatus=UNAVAILABLE`. [Hướng dẫn API và fixture](../docs/api/MAINTENANCE-WORK-RESULT-API.md).
