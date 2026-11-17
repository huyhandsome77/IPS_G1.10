# Thiết lập Backend / PostgreSQL

Kết quả kiểm thử thực tế: [minh chứng kết nối](backend-verification.md).

## Chạy trên máy thành viên

1. Cài Node.js 22 LTS từ 22.12 trở lên (hoặc Node.js 24+) và Docker Desktop.
2. Clone repo, checkout nhánh/PR này hoặc `main` sau khi PR được merge.
3. Sao chép `.env.example` thành `.env` (`Copy-Item .env.example .env` trên PowerShell;
   `cp .env.example .env` trên macOS/Linux).
4. Đặt `POSTGRES_PASSWORD` trong `.env` thành mật khẩu local riêng và thay cùng mật khẩu
   vào `DATABASE_URL`. Mã hóa URL các ký tự đặc biệt trong user/password
   (ví dụ `@` → `%40`). Không dùng tiền tố `NEXT_PUBLIC_` cho chuỗi kết nối.
5. Chạy từ thư mục dự án:

```sh
npm ci
npm run db:up
npm run db:migrate
npm run db:check
npm run dev
```

`npm ci` tự sinh Prisma Client. `db:up` chờ PostgreSQL healthy; `db:migrate` áp dụng
các migration đã commit, không cần quyền tạo shadow database.
`db:check` chạy `SELECT 1`, tạo/đọc/xóa một dòng `ConnectionCheck` trong transaction
và đóng kết nối. Thành công in:

```text
PASS: PostgreSQL SELECT 1 = 1; Prisma create/read/delete succeeded.
```

Mở `http://localhost:3000/api/health/db` hoặc chạy:

```sh
curl -i http://localhost:3000/api/health/db
```

PowerShell có thể dùng `curl.exe -i http://localhost:3000/api/health/db`.

```text
HTTP/1.1 200 OK
Cache-Control: no-store
{"status":"ok","database":"connected","result":1}
```

Khi PostgreSQL không truy cập được, API trả HTTP 503 cùng
`{"status":"error","database":"unavailable"}`. API dùng Node.js runtime,
không cache và không trả URL, mật khẩu hoặc lỗi nội bộ. API chỉ kiểm tra kết nối;
`db:check` còn xác nhận bảng từ migration và truy vấn qua model Prisma.

## PostgreSQL có sẵn hoặc dịch vụ từ xa

Có thể bỏ qua `db:up` và đặt `DATABASE_URL` trỏ đến PostgreSQL riêng.
Tạo database trước, cấp quyền schema/migration cho tài khoản triển khai và dùng cấu hình
TLS của nhà cung cấp. Sau đó chạy `npm run db:migrate` và `npm run db:check`.
Các biến `POSTGRES_*` chỉ phục vụ Docker Compose.

## Cấu trúc và lệnh thường dùng

| Đường dẫn/lệnh | Mục đích |
| --- | --- |
| `prisma/schema.prisma` | PostgreSQL datasource và model kiểm tra độc lập |
| `prisma/migrations/` | Lịch sử SQL dùng chung cho cả nhóm |
| `prisma.config.ts` | Nạp `.env` cho Prisma CLI |
| `src/lib/database.ts` | Tạo Prisma Client với PostgreSQL driver adapter |
| `src/lib/prisma.ts` | Giữ một client qua các lần hot reload của Next.js |
| `src/app/api/health/db/route.ts` | Route Handler `GET /api/health/db` |
| `npm run db:generate` | Sinh lại client sau khi sửa schema |
| `npm run db:migrate:dev -- --name <ten>` | Tạo migration khi phát triển schema |
| `npm run db:migrate` | Áp dụng migration đã có cho máy thành viên/triển khai |
| `npm run db:down` | Dừng PostgreSQL, giữ dữ liệu trong volume |
| `npm run lint` / `npm run typecheck` / `npm run build` | Kiểm tra mã và bản build |

Chỉ dùng `db:migrate:dev` trên database phát triển của mình; lệnh này cần quyền tạo
shadow database. Commit schema và migration cùng nhau. `src/generated/prisma` được sinh
tự động và bỏ qua bởi Git. `npm run build` sinh client trước khi build và không cần
kết nối database; khi chạy ứng dụng vẫn cần `DATABASE_URL`.

## Xử lý lỗi

- **Docker daemon chưa chạy:** mở Docker Desktop, chờ engine sẵn sàng rồi chạy lại `db:up`.
- **Cổng 5432 đã dùng:** đổi `POSTGRES_PORT` (ví dụ `55432`) và cổng trong `DATABASE_URL`
  thành cùng giá trị, sau đó chạy lại `db:up`.
- **Cổng 3000 đã dùng:** `npm run dev -- --port 3001`, kiểm tra API ở cổng 3001.
- **Sai mật khẩu sau khi đổi `.env`:** PostgreSQL chỉ dùng `POSTGRES_*` để khởi tạo
  volume lần đầu. Đổi mật khẩu trong PostgreSQL hoặc dùng database/volume phát triển mới;
  không xóa volume đang có dữ liệu cần giữ.
- **Bảng chưa tồn tại:** chạy `npm run db:migrate` trên đúng database.
- **CLI và Next.js dùng database khác nhau:** tránh khai báo `DATABASE_URL` mâu thuẫn
  trong `.env.local` hoặc biến môi trường hệ thống; dùng `.env` làm cấu hình local chung.

`.gitignore` bỏ qua `.env` và `.env.*`, ngoại trừ `.env.example`. Không đưa file thật,
chuỗi kết nối thật hoặc ảnh chụp chứa mật khẩu lên GitHub. Các biến xác thực
`NEXTAUTH_*` chỉ được giữ làm mẫu cho công việc sau, chưa được sử dụng ở backend này.

Tham khảo cấu hình Prisma 7: [tài liệu chính thức](https://www.prisma.io/docs/ai/prompts/nextjs).
