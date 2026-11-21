# Backend / Supabase

Yêu cầu: Node.js 22 LTS. Chạy lệnh từ thư mục gốc dự án.

## Khởi chạy

```sh
npm ci
npm run db:migrate
npm run db:check
npm run dev
```

- `db:migrate`: tạo bảng.
- `db:check`: kiểm tra kết nối và tạo/đọc/xóa dữ liệu thử qua Prisma.
- Chỉ chạy `npm run dev` không tạo bảng. Không dùng `migrate reset` trên CSDL chung.

## Kiểm tra

- `GET http://localhost:3000/api/health/db`: HTTP 200 khi kết nối và bảng đã sẵn sàng; lỗi trả 503.
- `GET http://localhost:3000/api/assets`: danh sách tài sản; `[]` nếu chưa có dữ liệu.
- Supabase Table Editor: chọn schema `public`, refresh để thấy bảng `Asset`.

Đã kiểm thử ngày 19/11/2026: migration, truy vấn Prisma, API CRUD, lint và build đều thành công.
Prisma CLI và Client cùng phiên bản `6.19.3`; `npm audit` còn 3 high và 7 moderate trong cây dependency.
