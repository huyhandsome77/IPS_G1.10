# CẨM NANG TÍCH HỢP VÀ THAO TÁC ASSET APIS (API GUIDE)
## Story G1GO-23: Phát triển API hồ sơ tài sản
**Dự án:** Asset Management System (`IPS_G1.10`)  
**Đối tượng sử dụng:** Frontend Developers, Backend Developers, QA Automation Engineers  
**Phiên bản:** 1.1.0 — Cập nhật giao diện tương tác & nâng cao trải nghiệm thao tác  

---

## 📑 MỤC LỤC
1. [Khởi động nhanh trong 30 giây (Quick Start)](#1-khởi-động-nhanh-trong-30-giây-quick-start)
2. [Kiến trúc hệ thống & Luồng xử lý (Architecture & Data Flow)](#2-kiến-trúc-hệ-thống--luồng-xử-lý)
3. [Giao diện tương tác Swagger UI trực tiếp](#3-giao-diện-tương-tác-swagger-ui-trực-tiếp)
4. [Bảng tóm tắt các Endpoints](#4-bảng-tóm-tắt-các-endpoints)
5. [Cơ chế xác thực (Authentication)](#5-cơ-chế-xác-thực-authentication)
6. [Cấu trúc phản hồi chuẩn hóa (Uniform Envelope)](#6-cấu-trúc-phản-hồi-chuẩn-hóa-uniform-envelope)
7. [Bảng tra cứu mã lỗi & Cách xử lý (Error Codes Matrix)](#7-bảng-tra-cứu-mã-lỗi--cách-xử-lý-error-codes-matrix)
8. [Các quy tắc dữ liệu & Serialization quan trọng](#8-các-quy-tắc-dữ-liệu--serialization-quan-trọng)
9. [Bộ lệnh mẫu thao tác trực tiếp (cURL & PowerShell)](#9-bộ-lệnh-mẫu-thao-tác-trực-tiếp-curl--powershell)
10. [Hướng dẫn sử dụng Postman Collection](#10-hướng-dẫn-sử-dụng-postman-collection)

---

## 1. KHỞI ĐỘNG NHANH TRONG 30 GIÂY (QUICK START)

### Bước 1: Khởi động Server
```bash
# Di chuyển vào thư mục dự án và khởi động
cd IPS_G1.10
npm run dev
```
> Server hoạt động tại: **`http://localhost:3000`**

### Bước 2: Thao tác ngay qua cURL hoặc PowerShell

````carousel
```powershell
# 1. Tạo hồ sơ tài sản mới (Chuẩn Windows PowerShell)
$headers = @{
    "Content-Type" = "application/json"
    "x-user-id"    = "1"
}

$body = @{
    assetCode          = "AST-QUICK-001"
    assetName          = "Dell Latitude 5420 Workstation"
    modelId            = "1"
    serialNumber       = "SN-QUICK-001"
    description        = "Máy tính kỹ thuật cấp phát nhanh"
    receivedDate       = "2026-11-25"
    warrantyExpiryDate = "2028-11-25"
    specifications     = @(
        @{ definitionId = "1"; value = "Intel Core i7-1185G7" },
        @{ definitionId = "2"; value = 16 },
        @{ definitionId = "3"; value = 512 }
    )
} | ConvertTo-Json -Depth 5

# Gửi request
Invoke-RestMethod -Uri "http://localhost:3000/api/assets" -Method Post -Headers $headers -Body $body | ConvertTo-Json -Depth 4
```
<!-- slide -->
```bash
# 1. Tạo hồ sơ tài sản mới (cURL / Bash)
curl -X POST "http://localhost:3000/api/assets" \
  -H "Content-Type: application/json" \
  -H "x-user-id: 1" \
  -d '{
    "assetCode": "AST-QUICK-001",
    "assetName": "Dell Latitude 5420 Workstation",
    "modelId": "1",
    "serialNumber": "SN-QUICK-001",
    "description": "Máy tính kỹ thuật cấp phát nhanh",
    "receivedDate": "2026-11-25",
    "warrantyExpiryDate": "2028-11-25",
    "specifications": [
      { "definitionId": "1", "value": "Intel Core i7-1185G7" },
      { "definitionId": "2", "value": 16 },
      { "definitionId": "3", "value": 512 }
    ]
  }'
```
<!-- slide -->
```powershell
# 2. Lấy danh sách tài sản (PowerShell)
curl http://localhost:3000/api/assets
```
<!-- slide -->
```powershell
# 3. Tra cứu nhanh theo mã tài sản (PowerShell)
curl "http://localhost:3000/api/assets?assetCode=AST-QUICK-001"
```
````

---

## 2. KIẾN TRÚC HỆ THỐNG & LUỒNG XỬ LÝ

Hệ thống được thiết kế theo mô hình **Clean Layered Architecture**, phân tách độc lập giữa các tầng Presentation, Business Logic, Persistence, và Serialization:

```mermaid
sequenceDiagram
    autonumber
    actor Client as Frontend / Postman
    participant Route as Next.js Route Handler
    participant Auth as Auth Resolver (Fail-Closed)
    participant Schema as Zod Schema Validation
    participant Service as Asset Service
    participant Repo as Asset Repository (Prisma Tx)
    participant DB as Supabase PostgreSQL
    participant Mapper as Asset Mapper (DTO)

    Client->>Route: POST /api/assets (Header x-user-id + Body)
    Route->>Auth: resolveUser(headers)
    Auth-->>Route: User ID hợp lệ (Dev/Test)
    Route->>Schema: validateCreateAsset(body)
    Schema-->>Route: Clean Payload (Whitelist)
    Route->>Service: createAsset(payload, userId)
    Service->>Repo: findActiveModelWithCategory(modelId)
    Repo->>DB: Query Model & Category
    DB-->>Repo: Model Data
    Service->>Service: Validate Dynamic Specifications
    Service->>Repo: executeTransaction(Asset + Specs + History)
    Repo->>DB: BEGIN TRANSACTION
    DB-->>Repo: Insert Asset, Specs, Initial History (CREATED)
    Repo->>DB: COMMIT TRANSACTION
    Repo-->>Service: Raw Prisma Entity with BigInts
    Service->>Mapper: toAssetResponse(rawEntity)
    Mapper-->>Route: Safe BigInt-to-String JSON DTO
    Route-->>Client: HTTP 201 Created Envelope
```

---

## 3. GIAO DIỆN TƯƠNG TÁC SWAGGER UI TRỰC TIẾP

Để thử nghiệm API trực quan mà không cần gõ lệnh:

1. Mở trình duyệt tại địa chỉ: **[http://localhost:3000/api/docs](http://localhost:3000/api/docs)**
2. Giao diện được nâng cấp với các tiện ích:
   - **Tự động gắn Header `x-user-id: 1`** khi bấm nút **Execute** trên `POST /api/assets`.
   - **Nút Sao chép Base URL** với 1 cú click.
   - **Nút Tải OpenAPI Spec** (`openapi.yaml`) định dạng chuẩn 3.1.
   - **Bộ lọc tìm kiếm (Filter)** giúp định vị endpoint nhanh chóng.

---

## 4. BẢNG TÓM TẮT CÁC ENDPOINTS

| Phương thức | Đường dẫn API | Xác thực | Mục đích & Đặc điểm chính |
| :---: | :--- | :---: | :--- |
| `POST` | `/api/assets` | `x-user-id` | Tạo hồ sơ tài sản nguyên tử kèm thông số kỹ thuật và ghi lịch sử ban đầu (`CREATED`). |
| `GET` | `/api/assets` | Không yêu cầu | Lấy danh sách tài sản đang hoạt động (`deletedAt: null`), sắp xếp `createdAt DESC`. |
| `GET` | `/api/assets/[id]` | Không yêu cầu | Xem chi tiết 1 tài sản theo ID khóa chính (BigInt an toàn). Trả về 404 nếu đã xóa mềm. |
| `GET` | `/api/assets?assetCode=...` | Không yêu cầu | Tra cứu đơn lẻ theo mã tài sản (không phân biệt chữ hoa/thường). Trả về 404 nếu không thấy. |
| `PATCH` | `/api/assets/[id]` | — | *Đã vô hiệu hóa an toàn* (`HTTP 405 Method Not Allowed`). |
| `DELETE` | `/api/assets/[id]` | — | *Đã vô hiệu hóa an toàn* (`HTTP 405 Method Not Allowed`). |

---

## 5. CƠ CHẾ XÁC THỰC (AUTHENTICATION)

> [!IMPORTANT]
> **Cơ chế Test-Only Header (`x-user-id`):**
> - Chỉ hoạt động trong môi trường `development` và `test`.
> - Giá trị là chuỗi số nguyên dương đại diện cho `id` của một người dùng đang hoạt động (`is_active = true`) trong bảng `users`.
> - **Cơ chế Fail-Closed trong Production:** Khi chạy môi trường Production (`NODE_ENV=production`), server tự động từ chối tất cả request sử dụng header này với mã lỗi `401 AUTH_REQUIRED`.

---

## 6. CẤU TRÚC PHẢN HỒI CHUẨN HÓA (UNIFORM ENVELOPE)

Tất cả các API trả về cấu trúc JSON nhất quán:

### 6.1. Thành công (`HTTP 200` / `201`)
```json
{
  "success": true,
  "message": "Thông báo thành công",
  "data": { ... }
}
```

### 6.2. Thất bại (`HTTP 400`, `401`, `404`, `409`, `500`)
```json
{
  "success": false,
  "message": "Mô tả lỗi dễ hiểu cho người dùng",
  "error": {
    "code": "MÃ_LỖI_CHUẨN",
    "field": "tên_trường_lỗi_nếu_có",
    "details": null
  }
}
```

---

## 7. BẢNG TRA CỨU MÃ LỖI & CÁCH XỬ LÝ (ERROR CODES MATRIX)

| HTTP | Mã lỗi (`error.code`) | Nguyên nhân kích hoạt | Hướng dẫn xử lý cho Frontend |
| :---: | :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` | Thiếu trường bắt buộc (`modelId`, `assetCode`, `assetName`) hoặc ngày không có thật. | Báo đỏ trường tương ứng tại `error.field`. |
| `400` | `MALFORMED_JSON` | Payload không đúng chuẩn JSON. | Kiểm tra hàm `JSON.stringify`. |
| `400` | `DISALLOWED_FIELD` | Gửi trường bị cấm (`categoryId`, `createdBy`, `lifecycleStatus`...). | Loại bỏ trường bị cấm khỏi payload. |
| `400` | `INVALID_USER_ID` | `x-user-id` không phải số nguyên dương hợp lệ. | Sử dụng ID người dùng nguyên dương (vd: `"1"`). |
| `400` | `USER_INACTIVE` | Tài khoản trong `x-user-id` đã bị khóa (`is_active = false`). | Chọn tài khoản đang hoạt động. |
| `400` | `MODEL_INACTIVE` | Mẫu tài sản (`modelId`) đang bị vô hiệu hóa. | Chọn Model đang hoạt động. |
| `400` | `CATEGORY_INACTIVE` | Danh mục của Model đang bị vô hiệu hóa. | Chọn Model thuộc danh mục hoạt động. |
| `400` | `DUPLICATE_SPECIFICATION_DEFINITION` | Gửi 2 thông số trùng cùng một `definitionId`. | Không chọn trùng loại thông số. |
| `400` | `SPECIFICATION_NOT_IN_CATEGORY` | `definitionId` không thuộc danh mục của Model đã chọn. | Nạp lại danh sách thông số theo Model. |
| `400` | `REQUIRED_SPECIFICATION_MISSING` | Thiếu thông số bắt buộc của danh mục (`is_required = true`). | Điền giá trị cho thông số bắt buộc. |
| `400` | `INVALID_SPECIFICATION_VALUE` | Sai kiểu dữ liệu thông số (nhập chuỗi vào NUMBER, gửi `""` rỗng). | Kiểm tra định dạng dữ liệu theo `dataType`. |
| `400` | `INVALID_ASSET_ID` | ID trên URL `/api/assets/[id]` không phải số nguyên dương. | Kiểm tra lại route parameter trên Client. |
| `401` | `AUTH_REQUIRED` | Thiếu header `x-user-id` hoặc gọi Production mà chưa có auth. | Thêm header `x-user-id: 1` trong Dev. |
| `404` | `USER_NOT_FOUND` | User ID không tồn tại trong database. | Chọn User ID có thật. |
| `404` | `MODEL_NOT_FOUND` | `modelId` không tồn tại trong database. | Chọn Model có thật. |
| `404` | `ASSET_NOT_FOUND` | Không tìm thấy tài sản theo ID/Mã hoặc tài sản đã xóa mềm. | Hiển thị màn hình 404 Không tìm thấy. |
| `409` | `ASSET_CODE_DUPLICATE` | Mã `assetCode` đã tồn tại trên hệ thống. | Nhập mã khác hoặc sinh tự động mã mới. |
| `409` | `SERIAL_NUMBER_DUPLICATE` | Số `serialNumber` đã tồn tại trên tài sản khác. | Kiểm tra lại số Serial trên thiết bị thực. |
| `500` | `INTERNAL_SERVER_ERROR` | Lỗi database hoặc hạ tầng. | Báo người dùng thử lại sau. |

---

## 8. CÁC QUY TẮC DỮ LIỆU & SERIALIZATION QUAN TRỌNG

### 8.1. BigInt Safety — Bảo toàn định danh 64-bit
- Khóa chính trong PostgreSQL là `BIGINT` (tối đa $2^{63}-1 \approx 9.22 \times 10^{18}$). JavaScript `Number` chỉ an toàn đến $2^{53}-1 \approx 9.00 \times 10^{15}$.
- **Quy tắc:** Tất cả các trường định danh (`id`, `modelId`, `createdBy`, `definitionId`, `category.id`) luôn được chuyển hóa thành **Chuỗi (String)** khi gửi đi hoặc nhận về. Frontend tuyệt đối không ép kiểu qua `Number(id)`.

### 8.2. Kiểm tra thông số kỹ thuật động (Dynamic Specifications)
- **Kiểu `STRING`:** Không cho phép chuỗi rỗng `""` hoặc toàn khoảng trắng `"   "`.
- **Kiểu `NUMBER`:** Chấp nhận số thực/nguyên (`16`, `14.5`). Chặn hoàn toàn chuỗi rỗng `""` (tránh lỗi ép kiểu biến thành `0`), chặn `NaN`, `Infinity`, và chặn chuỗi kèm đơn vị `"16GB"`.
- **Kiểu `BOOLEAN`:** Chấp nhận `true`, `false` (hoặc chuỗi `"true"`, `"false"`). Không chấp nhận số `1`, `0`.
- **Kiểu `DATE`:** Chuỗi ngày chuẩn `YYYY-MM-DD` có thật trên lịch.

---

## 9. BỘ LỆNH MẪU THAO TÁC TRỰC TIẾP (CURL & POWERSHELL)

### 9.1. Lấy danh sách tài sản
```bash
curl -X GET "http://localhost:3000/api/assets" -H "Accept: application/json"
```

### 9.2. Tra cứu tài sản theo mã (Hỗ trợ chữ thường)
```bash
curl -X GET "http://localhost:3000/api/assets?assetCode=ast-quick-001" -H "Accept: application/json"
```

### 9.3. Lấy chi tiết tài sản theo ID
```bash
curl -X GET "http://localhost:3000/api/assets/1" -H "Accept: application/json"
```

---

## 10. HƯỚNG DẪN SỬ DỤNG POSTMAN COLLECTION

1. Mở Postman $\rightarrow$ Chọn **Import**.
2. Nạp 2 file có sẵn trong dự án:
   - [Asset-Management-API.postman_collection.json](file:///c:/Users/ADMIN/OneDrive%20-%20ut.edu.vn/Backup/Desktop/HKDN/1811/IPS_G1.10/postman/Asset-Management-API.postman_collection.json)
   - [Asset-Management-Development.postman_environment.json](file:///c:/Users/ADMIN/OneDrive%20-%20ut.edu.vn/Backup/Desktop/HKDN/1811/IPS_G1.10/postman/Asset-Management-Development.postman_environment.json)
3. Chọn môi trường **Asset Management - Development**.
4. Click chuột phải vào Collection $\rightarrow$ Chọn **Run Collection** để chạy toàn bộ 23 kịch bản kiểm thử tự động.
