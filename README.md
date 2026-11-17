# IPS_G1.10 - Security Asset Management System

> Hệ thống quản lý toàn bộ vòng đời tài sản và thiết bị an ninh cho doanh nghiệp (Camera, Sensor, Router/Switch, Server, NVR).  
> Dự án phối hợp Học kỳ doanh nghiệp: **Đại học GTVT TP.HCM (UTH) & Công ty GTel OTS**.

---

## 🚀 Tech Stack

* **Frontend:** Next.js (App Router), React, Tailwind CSS
* **Backend:** Next.js Route Handlers (Node.js & TypeScript)
* **Database & ORM:** PostgreSQL, Prisma ORM
* **Libraries:** `html5-qrcode` (Quét QR Code), `qrcode` (Sinh mã QR tem nhãn)

---

## ✨ Tính năng chính

* 📦 **Quản lý thiết bị an ninh:** Theo dõi thông số kỹ thuật (Serial, MAC, IP), vị trí và trạng thái hoạt động của Camera, Sensor, Switch, Server.
* 🔍 **Định danh QR Code:** Sinh mã QR tự động, hỗ trợ in tem nhãn và dùng camera quét mã tra cứu tức thời lý lịch thiết bị.
* 🛠️ **Bảo trì & Sự cố:** Lập lịch bảo dưỡng định kỳ, ghi nhận nhật ký sửa chữa kèm hình ảnh hiện trường.
* 📊 **Dashboard & Báo cáo:** Thống kê trực quan thiết bị theo phân loại/trạng thái và xuất báo cáo kiểm kê.

---

## 🛠️ Cài đặt & Khởi chạy (Getting Started)

Yêu cầu: **Node.js 22.12+ (nhánh 22 LTS) hoặc 24+**, npm và Docker Desktop đang chạy.
Hướng dẫn đầy đủ, xử lý lỗi và minh chứng: [Backend/PostgreSQL](docs/backend-setup.md).

### 1. Clone repository
```bash
git clone https://github.com/huyhandsome77/IPS_G1.10.git
cd IPS_G1.10
```

### 2. Cấu hình môi trường
Tạo file `.env` từ file mẫu:
```bash
copy .env.example .env
```
Đổi `POSTGRES_PASSWORD` thành mật khẩu local của bạn và cập nhật cùng mật khẩu trong
`DATABASE_URL`. File mẫu chỉ chứa placeholder; không commit `.env` hay mật khẩu thật.
macOS/Linux dùng `cp .env.example .env`.

### 3. Cài đặt thư viện & Đồng bộ CSDL
```bash
npm ci
npm run db:up
npm run db:migrate
npm run db:check
```

### 4. Khởi chạy dự án
```bash
npm run dev
```
Mở trình duyệt truy cập: [http://localhost:3000](http://localhost:3000)

Kiểm tra [http://localhost:3000/api/health/db](http://localhost:3000/api/health/db):
HTTP 200 với `{"status":"ok","database":"connected","result":1}`.

---

## 🌿 Quy ước Git (Git Workflow)

* **Nhánh `main`:** Nhánh ổn định (Production). Tuyệt đối **không push trực tiếp**.
* **Tạo nhánh tính năng:** `feature/<ten-tinh-nang>` (Ví dụ: `feature/asset-list`, `feature/qr-scanner`).
* **Pull Request:** Hoàn thành tính năng $\rightarrow$ Tạo PR vào `main` $\rightarrow$ Review & Merge.
* **Lưu ý:** Không push file `.env`. Luôn commit thư mục `prisma/migrations` khi thay đổi cấu trúc CSDL.

---
