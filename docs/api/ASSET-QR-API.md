# API mã QR tài sản — Sprint 5 PA1

Mỗi tài sản được cấp một UUID v4 cố định. Xem thông tin, tải ảnh và in lại mã QR cần đồng thời `asset.read` và `asset.qr.read`, áp dụng giao phạm vi của hai quyền. Quét và tra cứu chỉ cần `asset.read`. Không bỏ qua kiểm tra cho ADMIN hoặc tự cấp phạm vi ALL.

Các quyết định nghiệp vụ ngày 18/12/2026 đã được BA xác nhận theo thông tin người dùng cung cấp; xem [nhật ký quyết định](../reports/SPRINT-5-G1GO-90-BA-DECISION-LOG.md). Quy tắc kỹ thuật hai quyền/giao phạm vi giữ nguyên và chưa có xác nhận BA riêng. Kích thước tem còn chờ đánh giá giao diện; chưa có phê duyệt tích hợp giao diện hoặc triển khai. Trạng thái và điều kiện còn thiếu: [đánh giá sẵn sàng cuối](../reports/SPRINT-5-FINAL-READINESS-REVIEW.md).

## Quy ước chung

- `{id}` là **assetId BIGINT nội bộ dạng chuỗi số**, cùng quy ước `GET /api/assets/{id}`; không nhận mã tài sản `assetCode`. Giá trị tối đa 9223372036854775807.
- Xác thực bằng `Authorization: Bearer <access_token>`. UUID trong QR chỉ là định danh, không phải thông tin xác thực hoặc quyền nghiệp vụ.
- Thời gian theo ISO 8601 UTC. JSON thành công: `{success:true,message,data}`; lỗi: `{success:false,message,error:{code,field,details}}`.
- API mã QR dùng `Cache-Control: private, no-store`, `Vary: Authorization`, `X-Content-Type-Options: nosniff`; lỗi 401 có `WWW-Authenticate: Bearer`.
- Không nhận tham số truy vấn lạ hoặc trùng lặp; không gửi nội dung yêu cầu cho GET. Không có API tạo QR thủ công, cấp lại hoặc thu hồi QR trong PA1.
- Quyền `asset.qr.read` chỉ có thể cấp cho NVQLTS/ASSET_MANAGER, theo phạm vi tường minh; không có quyền `asset.qr.print` riêng.

<a id="phan-quyen"></a>

## Phân quyền và phạm vi

Hợp đồng **1.3.0** chỉ bổ sung `asset.qr.read`, không thay quyền/trần vai trò FR-01/02/03. NVKT, NPT, NQL và ADMIN thuần túy không có trần quyền này; cấu hình cũ không hợp lệ bị loại. ADMIN kiêm NVQLTS chỉ dùng quyền/phạm vi từ cấu hình NVQLTS hợp lệ.

Sáu phạm vi hiện có: `ALL`, `DEPARTMENT_TREE`, `DEPARTMENT`, `LOCATION_TREE`, `LOCATION`, `SELF` (tài sản trực tiếp phụ trách). Không tự cấp ALL, sao chép phạm vi từ `asset.read`, suy LOCATION thành DEPARTMENT hoặc thêm loại phạm vi mới. Có vai trò hoặc trần quyền chưa có nghĩa tài khoản đã được cấp quyền: `RolePermission` cấu hình quyền vai trò, `PermissionScopeGrant` gắn quyền với `UserRole`, đích và thời hạn cụ thể.

Backend đọc lại từng quyền, trần vai trò, trạng thái, thời hạn, thu hồi và đích theo dữ liệu hiện tại. Thiếu/không hợp lệ/hết hạn/không xác định phạm vi phải bị từ chối. Nhiều grants trong một permission giữ cơ chế hiện có; giữa `asset.read` và `asset.qr.read` luôn là **giao hai phạm vi**. Ví dụ quyền đọc bao phủ A hoặc B, quyền QR chỉ A thì chỉ xem/in QR của A.

Giao diện dùng quyền thực tế từ `/api/auth/me` để hiển thị nút xem/tải/in; Backend kiểm tra phạm vi từng tài sản. Trang quét và hồ sơ dùng `asset.read`, không chặn toàn bộ `/qr/*` bằng quyền tem. Sau thay đổi quyền phải đọc lại dữ liệu, không coi JWT/bộ nhớ đệm hoặc tên vai trò là kết luận phân quyền.

### Cấp quyền cho tài khoản

1. Kiểm kê tài khoản đang hoạt động, cấu hình NVQLTS, đích/phạm vi/thời hạn được duyệt; cấp `asset.read` độc lập. Có thể dùng [giao diện quản trị quyền](./PERMISSION-ADMIN-UI.md) với tài khoản quản trị hợp lệ.
2. Với CLI, điền [mẫu cấp quyền](../security/examples/asset-qr-read.provision.example.json) rồi chạy `node scripts/security-provision.mjs plan.json` để kiểm tra kế hoạch không ghi. Giá trị giữ chỗ trong mẫu cố ý chưa hợp lệ.
3. Khi được phép cấp quyền, dùng `DIRECT_URL` và bộ `DB_MIGRATION_*` khớp đúng đích rồi chạy `node scripts/security-provision.mjs plan.json --apply`. Không tự sửa schema/RLS/helper hoặc cấp hàng loạt cho mọi NVQLTS.
4. Kiểm kê trước/sau: chỉ grant được duyệt thay đổi; chạy lại không tạo trùng, tự khôi phục grant hết hạn/thu hồi hoặc kéo dài thời hạn. Permission catalog được upsert khi cấp cụ thể, không tự cấp quyền theo vai trò.

Kiểm kê local: `node scripts/authorization-inventory.mjs --local-test --out inventory.json`, dùng `SECURITY_TEST_DATABASE_URL`. Chế độ `--read-only-direct` chỉ dùng khi được phép kiểm tra đích đã xác nhận; công cụ kiểm kê không cấp quyền.

## POST /api/assets — tự động cấp mã QR

Giữ nguyên yêu cầu tạo hồ sơ, quyền `asset.create` với phạm vi ALL và các quy tắc kiểm tra hiện hành. Không nhận `token`, `qrId`, `assetId`, `qr` hoặc thông tin liên kết QR do người gọi tự gửi.

```json
{"modelId":"12","assetCode":"TS000101","assetName":"Laptop Dell","conditionStatus":"GOOD"}
```

Model, danh mục và thông số bắt buộc phải hợp lệ. Hồ sơ, QR, thông số kỹ thuật và lịch sử CREATED được ghi trong cùng giao dịch; lỗi QR hoặc dựng dữ liệu phản hồi hoàn tác toàn bộ. Ảnh được tạo khi đọc, bên ngoài giao dịch tạo hồ sơ.

Phản hồi 201 giữ nguyên các trường hồ sơ. Chỉ thêm `data.qr` khi **cả hai quyền và phạm vi hiện tại đều bao phủ tài sản mới**, được kiểm tra lại trong giao dịch. Thiếu quyền hoặc ngoài một phạm vi vẫn tạo hồ sơ và QR thành công, nhưng không trả `data.qr`, token hoặc URL qua trường khác. API danh sách/chi tiết hồ sơ không bổ sung thông tin quản lý QR.

Ví dụ nội dung `data.qr` khi đủ quyền:

```json
{
  "assetId":"101",
  "assetCode":"TS000101",
  "token":"c73d5b89-2b76-4b50-987a-0e2a913f3f1c",
  "qrUrl":"https://assets.example.com/qr/c73d5b89-2b76-4b50-987a-0e2a913f3f1c",
  "imageUrl":"/api/assets/101/qr/image",
  "createdAt":"2026-12-16T06:00:00.000Z"
}
```

Khi được phép trả thông tin mã QR, cấu hình `ASSET_QR_BASE_URL` và dữ liệu phản hồi phải hợp lệ trước khi xác nhận giao dịch; lỗi sẽ hoàn tác hồ sơ. Khi không được xem QR, không cần dựng thông tin này hoặc kiểm tra cấu hình URL ảnh. POST giữ các header của hồ sơ và trả nosniff trên cả thành công/lỗi. Không bổ sung khóa chống gửi lặp cho toàn bộ POST; ràng buộc duy nhất của mã tài sản/số sê-ri giữ nguyên.

## GET /api/assets/{id}/qr — lấy thông tin mã QR tài sản

Cần Bearer, `asset.read`, `asset.qr.read` và giao hai phạm vi. Không nhận tham số truy vấn hoặc nội dung yêu cầu. Ví dụ `/api/assets/101/qr` trả 200:

```json
{
  "success":true,
  "message":"Thao tác thành công",
  "data":{
    "assetId":"101","assetCode":"TS000101",
    "token":"c73d5b89-2b76-4b50-987a-0e2a913f3f1c",
    "qrUrl":"https://assets.example.com/qr/c73d5b89-2b76-4b50-987a-0e2a913f3f1c",
    "imageUrl":"/api/assets/101/qr/image","createdAt":"2026-12-16T06:00:00.000Z"
  }
}
```

Thiếu một quyền trả 403. Tài sản không tồn tại, xóa mềm hoặc ngoài một phạm vi trả 404 `ASSET_NOT_FOUND`; tài sản hợp lệ nhưng chưa có QR trả 404 `QR_NOT_FOUND`. GET không tự tạo hoặc bổ sung QR.

## GET /api/assets/{id}/qr/image — xem, tải hoặc in lại mã QR tài sản

Kiểm tra cùng quyền và phạm vi với API lấy thông tin trước khi tạo ảnh. Chỉ nhận hai tham số truy vấn:

| Tên | Giá trị | Mặc định |
| --- | --- | --- |
| format | `png`, `svg` | `png` |
| download | Chuỗi `true`, `false` | `false` |

Không nhận kích thước, URL hoặc nội dung tùy ý. Ảnh vuông 512 × 512 px, đen trên nền trắng, vùng trống 4 mô-đun, mức sửa lỗi Q. Ví dụ `/api/assets/101/qr/image?format=svg&download=true`:

```http
HTTP/1.1 200 OK
Content-Type: image/svg+xml
Content-Disposition: attachment; filename="TS000101-qr.svg"
Cache-Control: private, no-store
Vary: Authorization
X-Content-Type-Options: nosniff
```

Trả ảnh PNG/SVG trực tiếp, không bọc JSON; khi lỗi trả JSON theo cấu trúc chung. `download=false` trả `inline`, còn `true` trả `attachment`; tên tệp lấy từ mã tài sản đã chuẩn hóa an toàn. In lại không ghi cơ sở dữ liệu hoặc đổi UUID. Không lưu ảnh/base64 vào cơ sở dữ liệu hoặc kho lưu trữ.

Giao diện tải ảnh bằng `fetch` kèm Bearer, kiểm tra trạng thái/MIME, đọc `blob()`, tạo rồi thu hồi URL tạm sau sử dụng. Không đặt access token trong URL hoặc `img src` công khai.

## GET /api/qr/{token} — tra cứu tài sản bằng mã QR

Chỉ cần Bearer, `asset.read` và phạm vi đọc hồ sơ; **không yêu cầu `asset.qr.read`**. NVQLTS/NVKT/NPT/NQL có quyền hợp lệ đều quét được trong phạm vi được cấp. Token phải là UUID v4; không nhận tham số truy vấn hoặc nội dung yêu cầu. Chỉ trả hai trường định danh:

```json
{"success":true,"message":"Thao tác thành công","data":{"assetId":"101","assetCode":"TS000101"}}
```

QR không tồn tại, tài sản xóa mềm hoặc ngoài phạm vi đều trả 404 `QR_NOT_FOUND`. Không trả tên, người phụ trách, đơn vị hoặc vị trí. Quyền và phạm vi được đánh giá theo dữ liệu hiện tại; sau điều chuyển, người phụ trách cũ có thể mất quyền trên cùng UUID.

Luồng giao diện: quét → `GET /api/qr/{token}` → `GET /api/assets/{assetId}` → hiển thị màn hình kết quả 05.4 → người dùng chọn **Xem chi tiết**. API hồ sơ kiểm tra quyền độc lập. Không đổi `assetId` thành `assetCode` hoặc bổ sung trường vào kết quả tra cứu QR.

## Nội dung tem và trạng thái tài sản

Hình QR mã hóa `${ASSET_QR_BASE_URL}/qr/{token}`. Giao diện bố trí tem gồm hình QR, mã và tên tài sản. **50 × 40 mm còn chờ đánh giá giao diện**, không phải yêu cầu bắt buộc của Backend.

Tài sản RETIRED vẫn được tra cứu nếu đủ quyền/phạm vi; tài sản xóa mềm trả 404. Quét hoặc in lại không tạo QR mới, không đổi UUID và không cấp quyền phân bổ, bàn giao hoặc điều chuyển. Thông báo phân bổ là tác vụ riêng, không thuộc API mã QR.

## Mã lỗi

| HTTP | Mã lỗi | Trường hợp |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR`, mã kiểm tra hồ sơ hiện có như `DISALLOWED_FIELD` | ID/UUID/tham số truy vấn hoặc yêu cầu tạo hồ sơ không hợp lệ |
| 401 | `AUTH_REQUIRED`, `AUTH_INVALID_TOKEN`, mã xác thực hiện có | Thiếu/sai/hết hạn JWT hoặc ánh xạ tài khoản không hoạt động |
| 403 | `FORBIDDEN`, `AUTHORIZATION_NOT_CONFIGURED` | Thiếu quyền hoặc phân quyền chưa cấu hình |
| 404 | `ASSET_NOT_FOUND` | Không thể lấy thông tin/ảnh vì tài sản không tồn tại, xóa mềm hoặc ngoài phạm vi |
| 404 | `QR_NOT_FOUND` | Tài sản chưa có QR hoặc không tra cứu được tài sản hợp lệ trong phạm vi |
| 409 | `ASSET_CODE_DUPLICATE`, `SERIAL_NUMBER_DUPLICATE` | Trùng dữ liệu hồ sơ |
| 409 | `QR_ASSET_CONFLICT`, `QR_TOKEN_CONFLICT`, `CONCURRENT_MODIFICATION` | Xung đột QR hoặc giao dịch |
| 500 | `INTERNAL_SERVER_ERROR` | Cấu hình URL sai, tạo ảnh lỗi hoặc lỗi nội bộ |
| 503 | `DATABASE_UNAVAILABLE`, mã xác thực/phân quyền hiện có | Cơ sở dữ liệu hoặc dịch vụ xác thực không khả dụng |

Không bổ sung giới hạn tần suất trong PA1; 429 chỉ áp dụng nếu hạ tầng triển khai có cấu hình riêng. Không trả SQL, lỗi Prisma thô, thông tin đăng nhập hoặc dấu vết ngăn xếp. Giá trị thông báo trong ví dụ OpenAPI phản ánh API hiện tại; mã lỗi và trường JSON giữ nguyên.

## Cấu hình và tài liệu đồng bộ

`ASSET_QR_BASE_URL` là gốc URL HTTPS chính thức, ví dụ `https://assets.example.com`, không chứa đường dẫn, tham số truy vấn, thông tin đăng nhập hoặc phần sau dấu #. Không lấy từ Host header, URL yêu cầu hoặc dữ liệu người gọi. Duy trì tên miền ổn định để tem đã in còn hiệu lực; tên miền thật và kiểm thử camera/máy in chưa được duyệt.

- [OpenAPI](./openapi.yaml), hiển thị tại `/api/docs`.
- Postman: `postman/Asset-QR-Sprint5-API.postman_collection.json`, tên hiển thị **Mã QR tài sản**. Dùng `IPS-Shared.postman_environment.json`, điền email/mật khẩu local để tự lấy token; xem [hướng dẫn Postman](../../postman/README.md).
- [Phạm vi kiểm thử](./SPRINT-5-TEST-COVERAGE.md), [hướng dẫn triển khai](./ASSET-QR-DEPLOYMENT.md).
