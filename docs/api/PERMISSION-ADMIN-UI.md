# Đăng nhập và quản lý quyền

## Sử dụng

Chạy `npm run dev`, mở **http://localhost:3000/login**. Sau đăng nhập thành công, ứng dụng đọc `/api/auth/me` và chuyển đến **/permissions**. Phiên dùng chung với các trang tài sản, có refresh token và đăng xuất. Không điền sẵn hoặc đưa mật khẩu demo vào source.

Chỉ **membership ADMIN đang hoạt động, chưa thu hồi/hết hạn** được xem danh sách tài khoản và cấp/thu hồi quyền. Tài khoản khác chỉ thấy quyền của chính mình. Backend xác minh JWT/internal mapping và vai trò từ DB, không tin role/header hoặc state frontend. Đây là chức năng quản trị phân quyền; trần quyền nghiệp vụ ADMIN vẫn rỗng, không business bypass, contract 1.3.0 không đổi.

1. Tìm và chọn tài khoản.
2. Chọn vai trò đã được gán, quyền và phạm vi theo trần vai trò.
3. Với phạm vi đơn vị/vị trí, chọn đích tương ứng. Có thể đặt thời hạn theo giờ trình duyệt.
4. **Cấp quyền** lưu thật, không tự gán thêm vai trò, ALL hoặc quyền khác.
5. **Thu hồi** mở hộp xác nhận đúng người/quyền/phạm vi; xác nhận sẽ thu hồi mềm, giữ lịch sử và các grant khác.

Tài khoản chưa có vai trò/chưa liên kết đăng nhập cần xử lý qua quy trình quản trị tài khoản hiện có. Vai trò ADMIN không có business permissions để cấp. Xem/in QR vẫn cần asset.read và asset.qr.read với giao phạm vi; không tự cấp asset.read khi cấp QR.

## API

| Method | Endpoint | Chức năng |
| --- | --- | --- |
| GET | /api/admin/permission-grants | Tìm tài khoản; xem memberships/grants/options; phân trang 20 dòng |
| POST | /api/admin/permission-grants | Cấp một grant với scope rõ ràng, body tối đa 4096 byte |
| DELETE | /api/admin/permission-grants/{id} | Thu hồi một grant, không xóa vật lý |

GET nhận `search`, `userId`, `userPage`, `grantPage`. Response gồm actorId, users/usersTotal/userPage, selectedUser, memberships với permissions/scopes được phép, grants/grantsTotal/grantPage/pageSize và tối đa 500 departments/locations mỗi loại. Không trả Auth UUID/passwordHash. Xem `/api/docs` để biết schema/mã lỗi; OpenAPI hiện **54 operations / 15 nhóm**.

POST ví dụ, thay ID bằng dữ liệu GET:

```json
{
  "userRoleId": "12",
  "permission": "asset.qr.read",
  "scope": "LOCATION",
  "locationId": "1"
}
```

Grant đúng hệt đã tồn tại trả 200/created=false, mới trả 201. Không tự hồi sinh grant/edge ngừng hoạt động hoặc kéo dài expiry ngầm: trả 409 để review, thu hồi rồi cấp lại nếu cần. DELETE lặp lại trả 200/revoked=false. ADMIN bị thu hồi/khóa/hết hạn mất quyền ở request tiếp theo. Response không cache; mutation kiểm tra lại ADMIN trong transaction và khóa dữ liệu liên quan. Audit server log ghi actor/user/grant ID và hành động, không token/mật khẩu.

## Kiểm chứng và phạm vi

- [21 tests](../reports/evidence/LOGIN-PERMISSION-UI-2026-12-18T16-41-20-561Z/summary.json): dịch vụ/validation/redirect và hồi quy QR authorization, 21 PASS/0 FAIL/0 SKIP.
- [11 kiểm tra trình duyệt](../reports/evidence/LOGIN-PERMISSION-BROWSER-2026-12-18T14-43-28-627Z/summary.json): đăng nhập sai/đúng, /me, cấp thật, hủy xác nhận, thu hồi thật, logout, non-ADMIN/mobile. Production Backend + PostgreSQL cô lập + local Auth password/JWKS fixture xác minh JWT thật; không mock API quản trị.
- Production build/TypeScript/lint và 11 tests hợp đồng/tài liệu API PASS. Kết quả lỗi harness được tóm tắt trong mục lục evidence; bản chấp nhận liên kết ở trên.

Không ghi quyền/data Supabase trong lượt triển khai này. Không sửa .env, migrations hoặc credentials Postman. Không cần migration mới: dùng bảng RBAC hiện có. Khi ADMIN bấm cấp/thu hồi trên app kết nối database thật, thao tác sẽ ghi vào database đó.

Service quản trị dùng Prisma client Backend. Kết nối Supabase hiện có quyền RBAC phù hợp; profile runtime v1 ít quyền từng đề xuất không cấp INSERT/UPDATE RBAC cho app. Cutover profile đó cần review identity riêng và quyền thu hồi cho API quản trị, không tự nới runtime/provisioner profile. Tính năng này không đóng security/deployment blockers cũ hoặc thêm user-lifecycle/durable audit database mới.
