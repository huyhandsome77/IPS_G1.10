# IPS_G1.10 - Security Asset Management System

> Hệ thống quản lý toàn bộ vòng đời tài sản và thiết bị an ninh cho doanh nghiệp (Camera, Sensor, Router/Switch, Server, NVR).  
> Dự án phối hợp Học kỳ doanh nghiệp: **Đại học GTVT TP.HCM (UTH) & Công ty GTel OTS**.

---

## 🚀 Tech Stack

* **Frontend:** Next.js 16.4.6 (App Router), React 19, Tailwind CSS
* **Backend:** Next.js Route Handlers (Node.js 22 & TypeScript 5)
* **Database & ORM:** PostgreSQL 17 (Supabase PgBouncer), Prisma ORM 6.19.3
* **Validation & Security:** Zod 4, Fail-Closed Authentication Resolver
* **Libraries:** `html5-qrcode` (Quét QR Code), `qrcode` (Sinh mã QR tem nhãn)

---

## 🛠️ Hướng dẫn Khởi chạy Backend (Getting Started)

### 1. Cài đặt thư viện & Cấu hình môi trường
```bash
# Di chuyển vào thư mục dự án
cd IPS_G1.10

# Cài đặt các gói phụ thuộc
npm install

# Sinh mã Prisma Client tương thích database
npx prisma generate
```

### 2. Khởi động máy chủ Backend Development
```bash
npm run dev
```
* **Ứng dụng & API Backend lắng nghe tại:** [http://localhost:3000](http://localhost:3000)
* **Giao diện Tài liệu API Swagger UI tương tác trực tiếp:** [http://localhost:3000/api/docs](http://localhost:3000/api/docs)

### 3. Chạy kiểm thử tự động (Automated Test Suites)
```bash
# Kiểm thử tạo tài sản & transaction rollback (40 tests)
node tests/api/create-asset.test.mjs

# Kiểm thử truy xuất danh sách, phân trang, lọc xóa mềm (23 tests)
node tests/api/get-assets.test.mjs

# Kiểm thử tích hợp Postman Collection E2E (20 tests)
node tests/api/postman-collection-runner.test.mjs
```
*(Tất cả 83/83 bài test đều tự động dọn dẹp dữ liệu thử nghiệm sau khi hoàn tất).*

---

## 📡 Danh mục API Hồ sơ Tài sản Hiện có (Story G1GO-23)

Hệ thống cung cấp bộ RESTful Route Handlers chuẩn mực, phân tầng Clean Architecture, hỗ trợ giao dịch nguyên tử (`$transaction`), kiểm tra thông số kỹ thuật động theo danh mục và bảo toàn khóa BigInt dạng chuỗi:

| Phương thức | Đường dẫn API | Xác thực | Trạng thái | Chức năng chính |
| :---: | :--- | :---: | :---: | :--- |
| `POST` | `/api/assets` | `x-user-id` | 🟢 **Hoạt động** | Khởi tạo hồ sơ tài sản nguyên tử kèm thông số kỹ thuật động và lịch sử ban đầu (`CREATED`). |
| `GET` | `/api/assets` | Không | 🟢 **Hoạt động** | Lấy danh sách tài sản đang hoạt động (`createdAt DESC`, tự động loại trừ xóa mềm). |
| `GET` | `/api/assets/[id]` | Không | 🟢 **Hoạt động** | Xem chi tiết 1 tài sản theo ID khóa chính BigInt an toàn. |
| `GET` | `/api/assets?assetCode=...` | Không | 🟢 **Hoạt động** | Tra cứu nhanh tài sản theo mã (hỗ trợ case-insensitive, không phân biệt chữ hoa/thường). |
| `GET` | `/api/docs` | Không | 🟢 **Hoạt động** | Mở Swagger UI tương tác 1-click hoặc tải spec OpenAPI YAML (`?format=yaml`). |
| `PATCH` | `/api/assets/[id]` | — | 🔴 **Vô hiệu hóa** | Vô hiệu hóa an toàn theo thiết kế kiến trúc (trả về HTTP 405). |
| `DELETE` | `/api/assets/[id]` | — | 🔴 **Vô hiệu hóa** | Vô hiệu hóa an toàn theo thiết kế kiến trúc (trả về HTTP 405). |

---

## 📖 Tài liệu Kỹ thuật Chi tiết

Toàn bộ tài liệu tích hợp và đặc tả đã được chuẩn hóa trong thư mục `docs/`:
* [docs/api/API-GUIDE.md](docs/api/API-GUIDE.md): Cẩm nang hướng dẫn tích hợp nhanh cho Frontend / Backend kèm sơ đồ luồng Mermaid và ví dụ cURL/PowerShell.
* [docs/api/ASSET-API.md](docs/api/ASSET-API.md): Tài liệu đặc tả kỹ thuật chi tiết từng trường dữ liệu, validation rules và mã lỗi.
* [docs/api/openapi.yaml](docs/api/openapi.yaml): Đặc tả tiêu chuẩn OpenAPI 3.1.0 dùng cho Swagger UI.
* [docs/reports/G1GO-23-PHASE-4.1-TEST-REPORT.md](docs/reports/G1GO-23-PHASE-4.1-TEST-REPORT.md): Báo cáo nghiệm thu & kết quả 83/83 test passed.
* [postman/](postman/): Bộ Postman Collection & Environment đã được chuẩn hóa tiếng Việt.
