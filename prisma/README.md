# Chạy Backend và PostgreSQL

## 1. Cài đặt

Cần Node.js 22. Tại thư mục gốc dự án:

```powershell
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Điền cấu hình Supabase vào `.env`. `DATABASE_URL` là kết nối ứng dụng;
`DIRECT_URL` cùng các biến `DB_MIGRATION_*` dùng cho migration. Có thể đặt chung
trong `.env`; file này đã được Git ignore. Không commit hoặc chia sẻ mật khẩu.

## 2. Chuẩn bị database FR-01

Chỉ migrate trên database development đã được xác nhận. `DIRECT_URL` cần dùng
direct connection hoặc Session pooler; các biến `DB_MIGRATION_ALLOWED_*` phải khớp
chính xác host, port, database và user của URL đó.

```powershell
npm run db:migrate
```

Runner kiểm tra target và baseline trước khi triển khai. Chuỗi này chỉ hỗ trợ
baseline `init_assets` đã áp dụng, bảng `Asset` trống và chưa có bảng FR-01.
Nếu preflight dừng, không reset/resolve hoặc chạy SQL migration riêng.

## 3. Chạy ứng dụng

```powershell
npm run dev
```

Mở `http://localhost:3000`. Kiểm tra kết nối tại
`http://localhost:3000/api/health/db`.

> Bằng chứng kết nối ngày 19/11/2026 chỉ xác nhận baseline trước FR-01; không xác nhận
> các migration FR-01 đã được áp dụng. Xem [báo cáo triển khai](FR01-DEPLOYMENT-SAFETY.md).

PR hiện có: [#3](https://github.com/huyhandsome77/IPS_G1.10/pull/3).
