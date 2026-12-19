# Chạy Backend và PostgreSQL

Sprint 5 QR có runner riêng `prisma/migrate-qr.mjs` (mặc định chỉ đọc) và `scripts/backfill-asset-qr.mjs` (mặc định dry-run). Không dùng runner Sprint 3/4 để triển khai migration #9. **#9 đã áp dụng/kiểm chứng trên Supabase ngày 18/12/2026**, phạm vi schema-only và backup được miễn riêng; [evidence DDL](../docs/reports/evidence/SPRINT-5-MIGRATION9-SUPABASE-APPLY-2026-12-18T14-05-44-251Z/README.md). Sau phê duyệt profile hẹp riêng, người dùng backfill 11 QR và rerun 0 inserts; [xác minh dữ liệu/API](../docs/reports/evidence/QR-BACKFILL-SCOPED-2026-12-18T17-04-16-693Z/post-apply-verification.json) xác nhận đủ/không trùng. Full runtime profile và blockers deployment chưa đóng; không chạy lại migration để tạo QR.

Final review: [runbook hiện tại](../docs/api/ASSET-QR-DEPLOYMENT.md). Preflight so sánh catalog thực tế với `prisma/qr-catalog-manifest.json`, gồm RLS/function/trigger; khác biệt phải được review, không tự tắt RLS hoặc sửa checksum. Shared runtime owner/BYPASSRLS và các security blockers trong [final report](../docs/reports/SPRINT-5-FINAL-READINESS-REVIEW.md) chưa được giải quyết trên database chung.

Ngày 18/12, người dùng đã duyệt profile v1 làm cấu hình mục tiêu. `ASSET_QR_SECURITY_PROFILE=ips-qr-runtime/1.0.0` kiểm tra 17/18 bảng và 48/52 policies, cùng chính xác quyền/identities; shared chưa cutover full profile này. [Phê duyệt có ghim hash](../docs/security/qr-runtime-profile-v1.approval.json) và rollout readiness tách biệt với DDL #9 đã áp dụng. `scripts/prepare-qr-runtime-profile.mjs` chỉ sinh SQL review. Để kiểm tra lại DDL hiện tại, xóa/để trống `ASSET_QR_SECURITY_PROFILE`, đặt `ASSET_QR_MIGRATION_SCOPE=schema-only` rồi chạy `node --env-file=.env prisma/migrate-qr.mjs`; phải báo #9 already applied. Hai chế độ không chạy đồng thời. [Runbook](../docs/api/ASSET-QR-DEPLOYMENT.md) hướng dẫn đầy đủ.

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
> các migration FR-01 đã được áp dụng. Snapshot lịch sử này không thay thế
> [readiness hiện tại](../docs/reports/SPRINT-5-FINAL-READINESS-REVIEW.md).

PR hiện có: [#3](https://github.com/huyhandsome77/IPS_G1.10/pull/3).
