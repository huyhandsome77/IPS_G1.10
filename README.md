# IPS_G1.10 - Security Asset Management System

> Hệ thống quản lý toàn bộ vòng đời tài sản và thiết bị an ninh cho doanh nghiệp (Camera, Sensor, Router/Switch, Server, NVR).  
> Dự án phối hợp Học kỳ doanh nghiệp: **Đại học GTVT TP.HCM (UTH) & Công ty GTel OTS**.

---

## 🚀 Tech Stack

* **Frontend:** Next.js 16.4.6 (App Router), React 19, Tailwind CSS
* **Backend:** Next.js Route Handlers (Node.js 22 & TypeScript 5)
* **Database & ORM:** PostgreSQL 17 (Supabase PgBouncer), Prisma ORM 6.19.3
* **Validation & Security:** Zod 4, Fail-Closed Authentication Resolver
* **Documentation UI:** Swagger UI (Thiết kế chuẩn phong cách Google Developers / Google Cloud)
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

### 2. Khởi động máy chủ Development (Frontend & Backend)
```bash
# (Tùy chọn) Khởi tạo dữ liệu mẫu 5 nhóm thiết bị an ninh GTel OTS lên Supabase
node --env-file=.env prisma/seed.mjs

# Khởi chạy ứng dụng
npm run dev
```
* **Trang chủ Ứng dụng:** [http://localhost:3000]
* **Giao diện Quản lý & Tra cứu Hồ sơ Tài sản (`/assets`):** [http://localhost:3000/assets](http://localhost:3000/assets)
* **Giao diện Ghi nhận Hồ sơ Tài sản mới (`/assets/new`):** [http://localhost:3000/assets/new](http://localhost:3000/assets/new)
* **Giao diện Tài liệu API Swagger UI tương tác trực tiếp:** [http://localhost:3000/api/docs](http://localhost:3000/api/docs)

### 3. Chạy kiểm thử tự động (Automated Test Suites)
```bash
# Kiểm thử tạo tài sản & transaction rollback (40 tests)
node tests/api/create-asset.test.mjs

# Kiểm thử truy xuất danh sách, phân trang, lọc xóa mềm (23 tests)
node tests/api/get-assets.test.mjs

# Kiểm thử cập nhật PATCH và xóa mềm DELETE tài sản (13 tests)
node --test tests/api/patch-delete-assets.test.mjs

# Kiểm thử API Danh mục hỗ trợ Categories & Models (14 tests)
node --test tests/api/categories-models.test.mjs

# Kiểm thử tích hợp Postman Collection E2E (20 tests)
node tests/api/postman-collection-runner.test.mjs
```
*(Toàn bộ 110/110 bài test đều tự động dọn dẹp dữ liệu thử nghiệm sau khi hoàn tất).*

---

## 📡 Danh mục API Hệ thống Hiện có

Hệ thống cung cấp bộ RESTful Route Handlers chuẩn mực, phân tầng Clean Architecture, hỗ trợ giao dịch nguyên tử (`$transaction`), kiểm tra thông số kỹ thuật động theo danh mục và bảo toàn khóa BigInt dạng chuỗi (String serialization):

### 1. API Quản lý Hồ sơ Tài sản (`/api/assets`)
| Phương thức | Đường dẫn API | Xác thực | Trạng thái | Chức năng chính |
| :---: | :--- | :---: | :---: | :--- |
| `POST` | `/api/assets` | `x-user-id` | 🟢 **Hoạt động** | Khởi tạo hồ sơ tài sản nguyên tử kèm thông số kỹ thuật động và lịch sử ban đầu (`CREATED`). |
| `GET` | `/api/assets` | Không | 🟢 **Hoạt động** | Lấy danh sách tài sản đang hoạt động (`createdAt DESC`, tự động loại trừ xóa mềm). |
| `GET` | `/api/assets/[id]` | Không | 🟢 **Hoạt động** | Xem chi tiết 1 tài sản theo ID khóa chính BigInt an toàn. |
| `GET` | `/api/assets?assetCode=...` | Không | 🟢 **Hoạt động** | Tra cứu nhanh tài sản theo mã (hỗ trợ case-insensitive, không phân biệt chữ hoa/thường). |
| `PATCH` | `/api/assets/[id]` | `x-user-id` | 🟢 **Hoạt động** | Cập nhật một phần thông tin tài sản, upsert thông số kỹ thuật động, ghi nhận lịch sử `UPDATED`. |
| `DELETE` | `/api/assets/[id]` | `x-user-id` | 🟢 **Hoạt động** | Xóa mềm hồ sơ tài sản (`deletedAt = now()`), chặn xóa tài sản đang sử dụng (`ASSET_IN_USE`), ghi lịch sử `RETIRED`. |

### 2. API Danh mục Hỗ trợ (`/api/categories` & `/api/models`)
| Phương thức | Đường dẫn API | Xác thực | Trạng thái | Chức năng chính |
| :---: | :--- | :---: | :---: | :--- |
| `GET` | `/api/categories` | Không | 🟢 **Hoạt động** | Lấy danh sách danh mục (hỗ trợ lọc `isActive`, `includeSpecs`, `includeModels`). |
| `GET` | `/api/categories/[id]` | Không | 🟢 **Hoạt động** | Xem chi tiết danh mục kèm toàn bộ định nghĩa thông số kỹ thuật động và danh sách models. |
| `POST` | `/api/categories` | Không | 🟢 **Hoạt động** | Tạo mới danh mục tài sản cùng các thông số kỹ thuật động khởi tạo. |
| `GET` | `/api/models` | Không | 🟢 **Hoạt động** | Lấy danh sách mẫu tài sản (hỗ trợ lọc `categoryId` phục vụ liên kết dropdown UI, `isActive`, `search`). |
| `GET` | `/api/models/[id]` | Không | 🟢 **Hoạt động** | Xem chi tiết mẫu tài sản kèm Category và các thông số kỹ thuật động của Category đó. |
| `POST` | `/api/models` | Không | 🟢 **Hoạt động** | Tạo mới mẫu tài sản liên kết với Category đang hoạt động. |

### 3. API Tài liệu & Kiểm tra Hệ thống
| Phương thức | Đường dẫn API | Xác thực | Trạng thái | Chức năng chính |
| :---: | :--- | :---: | :---: | :--- |
| `GET` | `/api/docs` | Không | 🟢 **Hoạt động** | Mở giao diện Swagger UI tương tác trực tiếp hoặc tải đặc tả OpenAPI YAML (`?format=yaml`). |
| `GET` | `/api/health/db` | Không | 🟢 **Hoạt động** | Kiểm tra kết nối cơ sở dữ liệu Supabase PostgreSQL. |

---

## 📖 Tài liệu Kỹ thuật Chi tiết

Toàn bộ tài liệu tích hợp và đặc tả đã được chuẩn hóa trong thư mục `docs/`:

Sprint 5: [QR API](docs/api/ASSET-QR-API.md), [deployment runbook](docs/api/ASSET-QR-DEPLOYMENT.md), [Final Readiness](docs/reports/SPRINT-5-FINAL-READINESS-REVIEW.md), [quyết định BA](docs/reports/SPRINT-5-G1GO-90-BA-DECISION-LOG.md) và [lịch sử triển khai](docs/reports/SPRINT-5-IMPLEMENTATION-HISTORY.md). **Migration #9 và backfill 11 tài sản đã hoàn tất trên Supabase; 11 UUID/asset_id duy nhất, không còn thiếu QR.** [Xác minh dữ liệu/API 93](docs/reports/evidence/QR-BACKFILL-SCOPED-2026-12-18T17-04-16-693Z/post-apply-verification.json) qua HTTP local tại thời điểm kiểm tra. Server hiện đã phục vụ HTTPS; trang giao diện `/qr/[token]` chưa triển khai nên mở link QR còn 404. Blockers full runtime rollout giữ nguyên; backup được miễn riêng cho DDL #9, ngoại lệ backfill được duyệt riêng cho tác vụ này.

* [docs/api/API-GUIDE.md](docs/api/API-GUIDE.md): Cẩm nang hướng dẫn tích hợp nhanh cho Frontend / Backend kèm sơ đồ luồng Mermaid và ví dụ cURL/PowerShell.
* [docs/api/ASSET-API.md](docs/api/ASSET-API.md): Tài liệu đặc tả kỹ thuật chi tiết từng trường dữ liệu, validation rules và mã lỗi toàn hệ thống.
* [docs/api/openapi.yaml](docs/api/openapi.yaml): Đặc tả tiêu chuẩn OpenAPI 3.1.0 dùng cho Swagger UI.
* [docs/reports/G1GO-23-PHASE-4.1-TEST-REPORT.md](docs/reports/G1GO-23-PHASE-4.1-TEST-REPORT.md): Báo cáo nghiệm thu & kết quả test suites.
* [postman/](postman/): Bộ Postman Collection & Environment đã được chuẩn hóa tiếng Việt.

---

