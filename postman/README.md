# Kiểm thử Postman

Sáu collection dùng chung **một environment**: [IPS-Shared.postman_environment.json](IPS-Shared.postman_environment.json). Các request tự đăng nhập từ tài khoản local, dùng lại token còn hạn và giữ nguyên kiểm tra quyền/đầu vào/trạng thái nghiệp vụ.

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

Ngoài ba cặp NVQLTS/người lập/người giao nêu rõ ở bảng, **không dùng tài khoản mặc định thay cho người dùng khác**. Điền thiếu một nửa cặp cũng không tự chuyển tài khoản. Quyền và phạm vi thật do Backend kiểm tra; các collection không cấp quyền, tạo tài khoản hoặc tự chọn dữ liệu thay bạn.

Token được gắn với máy chủ/email, tự lấy lại khi đổi máy chủ, đổi email hoặc còn dưới 30 giây hiệu lực. Những profile dùng cùng tài khoản có thể dùng lại cùng phiên. Nếu API trả 401, bỏ cache liên quan để request kế tiếp đăng nhập lại; **không tự gửi lại thao tác nghiệp vụ**. Đăng nhập lỗi không dùng lại token cũ. Các ca noauth/token sai được giữ nguyên, không bị tự đăng nhập thay thế.

Collection **Xác thực tài khoản** vẫn có đăng nhập/làm mới/đăng xuất tường minh. Đăng xuất không tự tạo phiên mới để rồi đăng xuất; làm mới giữ đúng tài khoản của refresh token. Đặt `autoLogin=false` nếu muốn dùng JWT thô nhập tay, không gồm tiền tố Bearer. Không chia sẻ/export environment chứa mật khẩu hoặc token.

## Dữ liệu và thao tác ghi

Các ID tài sản/phiếu/người nhận/đơn vị/vị trí vẫn là biến môi trường, cần điền đúng dữ liệu và phạm vi của tài khoản. Các ID kết quả được lưu theo luồng hiện có; bộ hai tài sản của phân bổ/bàn giao phải độc lập. Không dùng ID mẫu để suy rằng dữ liệu đã tồn tại hoặc đủ điều kiện nghiệp vụ.

Mặc định `allowWriteTests=false`, `databaseIsolatedConfirmed=false`, `testTarget=unverified`. Ghi nghiệp vụ chỉ được gửi khi cả hai cờ là `true`, `testTarget=isolated-test`, `baseUrl` khớp `isolatedTestBaseUrl` và máy chủ là localhost. Phải xác nhận Backend dùng DB cô lập; localhost tự nó không chứng minh điều này. Đăng nhập/làm mới/đăng xuất là luồng phiên riêng, không bị cờ ghi nghiệp vụ chặn.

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
