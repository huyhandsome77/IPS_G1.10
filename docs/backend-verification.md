# Minh chứng kết nối PostgreSQL qua Prisma

Kiểm thử ngày **17/11/2026** trên Windows, Node.js **22.23.4**, npm **10.9.9**,
Next.js **16.4.6**, Prisma **7.10.1**, PostgreSQL **17** (Docker Compose).
Database thử nghiệm riêng dùng cổng local **55432** vì cổng 5432 đã có dịch vụ khác.
Các kết quả dưới đây không chứa thông tin đăng nhập.

## Migration và truy vấn Prisma

```text
npm run db:up
Container ips-g110-backend-postgres-1 Healthy

npm run db:migrate:dev -- --name init_connection_check
Applying migration `20261117163314_init_connection_check`
Your database is now in sync with your schema.

npm run db:migrate
1 migration found in prisma/migrations
No pending migrations to apply.

npm run db:check
PASS: PostgreSQL SELECT 1 = 1; Prisma create/read/delete succeeded.
```

Kiểm tra trực tiếp bảng `ConnectionCheck` sau smoke check: **0 dòng**.
Script thực hiện truy vấn qua cả `$queryRaw` và model được sinh từ schema.

## Route Handler hoạt động và phục hồi

Chạy Next.js trên cổng 3001 để tránh ứng dụng khác đang dùng cổng 3000.
Đã kiểm tra HTTP 200 ở cả `next dev` và bản production `next start`;
`POST /api/health/db` trả HTTP 405.

```text
curl.exe -i http://localhost:3001/api/health/db
HTTP/1.1 200 OK
cache-control: no-store
{"status":"ok","database":"connected","result":1}

docker compose stop postgres
curl.exe -i http://localhost:3001/api/health/db
HTTP/1.1 503 Service Unavailable
cache-control: no-store
{"status":"error","database":"unavailable"}

npm run db:check
FAIL: Check DATABASE_URL, PostgreSQL availability, and run npm run db:migrate. Credentials are not logged.

docker compose up -d --wait
curl.exe -i http://localhost:3001/api/health/db
HTTP/1.1 200 OK
{"status":"ok","database":"connected","result":1}
```

## Kiểm tra mã và bảo vệ cấu hình

- `npm run lint`: thành công.
- `npm run typecheck`: thành công.
- `npm run build`: thành công; `/api/health/db` được đánh dấu dynamic (ƒ).
- `npm ci` (cài lại từ lockfile) và `npm run build` khi tạm bỏ `.env`: thành công;
  Prisma Client được sinh tự động, không yêu cầu database trong bước build.
- `npm audit --omit=dev`: **0** lỗ hổng trong dependency production tại thời điểm kiểm tra.
- `git check-ignore`: `.env`, `.env.local`, `.env.production`, `.env.test` và Prisma
  Client sinh tự động đều bị bỏ qua; `.env.example` được phép theo dõi.
- `git ls-files '.env*'`: chỉ có `.env.example` chứa placeholder.

`npm ci` có báo 7 lỗ hổng mức moderate trong cây dependency phát triển; kiểm tra
production ở trên không phát hiện lỗ hổng. Chưa nâng các dependency ngoài phạm vi
thiết lập backend này.

Làm lại theo [hướng dẫn thiết lập](backend-setup.md) để xác nhận trên máy thành viên.
