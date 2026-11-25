# TÀI LIỆU KỸ THUẬT ĐẶC TẢ CHI TIẾT ASSET APIS (ASSET API REFERENCE)
## Story G1GO-23 — Asset Profile APIs
**Dự án:** Asset Management System (`IPS_G1.10`)  
**Tác giả:** Senior Backend & QA Automation Engineer  
**Phiên bản:** 1.1.0 — Chuẩn hóa đặc tả, sơ đồ giao dịch & hướng dẫn tích hợp chi tiết  

---

## 📑 MỤC LỤC
1. [Tổng quan kiến trúc & Thiết kế giao dịch](#1-tổng-quan-kiến-trúc--thiết-kế-giao-dịch)
2. [POST /api/assets — Tạo mới hồ sơ tài sản](#2-post-apiassets--tạo-mới-hồ-sơ-tài-sản)
3. [GET /api/assets — Lấy danh sách hồ sơ tài sản](#3-get-apiassets--lấy-danh-sách-hồ-sơ-tài-sản)
4. [GET /api/assets/[id] — Xem chi tiết tài sản theo ID](#4-get-apiassetsid--xem-chi-tiết-tài-sản-theo-id)
5. [GET /api/assets?assetCode=... — Tra cứu nhanh theo mã](#5-get-apiassetsassetcode--tra-cứu-nhanh-theo-mã)
6. [Quy chuẩn kiểm tra thông số kỹ thuật động (Dynamic Specifications Engine)](#6-quy-chuẩn-kiểm-tra-thông-số-kỹ-thuật-động)
7. [Bảng mã lỗi toàn hệ thống (Error Code Reference)](#7-bảng-mã-lỗi-toàn-hệ-thống)

---

## 1. TỔNG QUAN KIẾN TRÚC & THIẾT KẾ GIAO DỊCH

Hệ thống quản lý tài sản xử lý dữ liệu phức hợp gồm tài sản chính (`Asset`), các thông số kỹ thuật động theo danh mục (`AssetSpecification`) và lịch sử biến động (`AssetHistory`).

### Sơ đồ Giao dịch Nguyên tử (Atomic Transaction):
```mermaid
flowchart TD
    Start([Bắt đầu Request POST]) --> AuthCheck{Header x-user-id?}
    AuthCheck -- Không có / Sai --> ErrAuth[HTTP 401 / 400]
    AuthCheck -- Hợp lệ --> ZodCheck{Zod Schema Validation}
    ZodCheck -- Thất bại --> ErrVal[HTTP 400 VALIDATION_ERROR]
    ZodCheck -- Đạt --> CheckModel{Model & Category Active?}
    CheckModel -- Không tồn tại / Bị khóa --> ErrModel[HTTP 404 / 400]
    CheckModel -- Hoạt động --> SpecCheck{Validate Dynamic Specs}
    SpecCheck -- Sai kiểu / Thiếu spec bắt buộc --> ErrSpec[HTTP 400]
    SpecCheck -- Đạt chuẩn --> TxBegin[Khởi tạo Prisma $transaction]
    
    subgraph Atomic_Transaction [Giao dịch Database nguyên tử]
        TxBegin --> InsertAsset[1. Thêm bản ghi Asset]
        InsertAsset --> InsertSpecs[2. Thêm danh sách AssetSpecification]
        InsertSpecs --> InsertHistory[3. Thêm AssetHistory event=CREATED]
    end

    Atomic_Transaction -- Có lỗi DB / Trùng mã --> TxRollback[ROLLBACK TOÀN BỘ]
    TxRollback --> ErrConflict[HTTP 409 Conflict / 500]
    Atomic_Transaction -- Thành công --> TxCommit[COMMIT GIAO DỊCH]
    TxCommit --> SafeDTO[Chuyển đổi BigInt -> String DTO]
    SafeDTO --> SuccessRes([HTTP 201 Created])
```

---

## 2. POST /api/assets — TẠO MỚI HỒ SƠ TÀI SẢN

### 2.1. Mục đích
Tạo mới một hồ sơ tài sản cùng các thông số kỹ thuật động tương ứng với danh mục của thiết bị và tự động ghi nhận nhật ký lịch sử khởi tạo (`CREATED`).

### 2.2. Request Headers
| Header | Kiểu | Bắt buộc | Mô tả & Giá trị |
| :--- | :---: | :---: | :--- |
| `Content-Type` | `string` | **Có** | Bắt buộc `application/json`. |
| `x-user-id` | `string` | **Có** | ID người dùng thực hiện (chuỗi BigInt). Chỉ hỗ trợ trong Development/Test. |

### 2.3. Request Body Schema
```json
{
  "modelId": "1",
  "assetCode": "AST-DELL-5420-001",
  "assetName": "Dell Latitude 5420 Workstation",
  "serialNumber": "SN-DL-88219",
  "description": "Máy tính kỹ thuật cho phòng IT",
  "receivedDate": "2026-11-20",
  "warrantyExpiryDate": "2028-11-20",
  "specifications": [
    {
      "definitionId": "1",
      "value": "Intel Core i7-1185G7"
    },
    {
      "definitionId": "2",
      "value": 16
    },
    {
      "definitionId": "3",
      "value": 512
    }
  ]
}
```

### 2.4. Chi tiết các trường dữ liệu
| Trường dữ liệu | Kiểu dữ liệu | Bắt buộc | Ràng buộc & Quy tắc kiểm tra (Validation Rules) |
| :--- | :---: | :---: | :--- |
| `modelId` | `string` | **Có** | Chuỗi số nguyên dương (`/^[1-9]\d*$/`), $\le 9223372036854775807$. Model và Category chứa nó phải đang hoạt động (`is_active = true`). |
| `assetCode` | `string` | **Có** | Chuỗi 1 – 50 ký tự, không được rỗng. Duy nhất toàn hệ thống (Unique Constraint). |
| `assetName` | `string` | **Có** | Chuỗi 1 – 200 ký tự. Tên định danh thiết bị. |
| `serialNumber` | `string` \| `null` | Không | Tối đa 150 ký tự. Nếu cung cấp, phải là duy nhất toàn hệ thống. |
| `description` | `string` \| `null` | Không | Văn bản mô tả, ghi chú tự do. |
| `receivedDate` | `string` \| `null` | Không | Ngày tiếp nhận, định dạng `YYYY-MM-DD`. Bắt buộc phải là ngày có thật trên lịch. |
| `warrantyExpiryDate` | `string` \| `null` | Không | Ngày hết hạn bảo hành, định dạng `YYYY-MM-DD`. Phải là ngày có thật trên lịch. |
| `specifications` | `array` | Không | Mảng thông số kỹ thuật động. Mặc định `[]` nếu không gửi. |
| `specifications[].definitionId` | `string` | **Có** | Khóa chính của thông số kỹ thuật (`AssetSpecDefinition`), phải thuộc về Category của Model. Không được trùng lặp. |
| `specifications[].value` | `string` \| `number` \| `boolean` | **Có** | Giá trị thông số. Phải tương thích với `dataType` của định nghĩa. Không được để rỗng `""`. |

> [!CAUTION]
> **Các trường nghiêm cấm gửi trong request body (trả về HTTP 400 DISALLOWED_FIELD nếu có):**
> `categoryId`, `createdBy`, `lifecycleStatus`, `conditionStatus`, `departmentId`, `locationId`, `custodianId`.

### 2.5. Phản hồi thành công (`HTTP 201 Created`)
```json
{
  "success": true,
  "message": "Tạo hồ sơ tài sản thành công",
  "data": {
    "id": "10025",
    "assetCode": "AST-DELL-5420-001",
    "assetName": "Dell Latitude 5420 Workstation",
    "serialNumber": "SN-DL-88219",
    "description": "Máy tính kỹ thuật cho phòng IT",
    "lifecycleStatus": "IN_STOCK",
    "conditionStatus": "UNKNOWN",
    "receivedDate": "2026-11-20",
    "warrantyExpiryDate": "2028-11-20",
    "departmentId": null,
    "locationId": null,
    "custodianId": null,
    "createdBy": "1",
    "model": {
      "id": "1",
      "modelCode": "LATITUDE-5420",
      "modelName": "Dell Latitude 5420",
      "category": {
        "id": "1",
        "categoryCode": "LAPTOP",
        "categoryName": "Máy tính xách tay"
      }
    },
    "specifications": [
      {
        "definitionId": "1",
        "key": "CPU",
        "label": "Bộ vi xử lý",
        "dataType": "STRING",
        "value": "Intel Core i7-1185G7"
      },
      {
        "definitionId": "2",
        "key": "RAM",
        "label": "Dung lượng RAM (GB)",
        "dataType": "NUMBER",
        "value": 16
      },
      {
        "definitionId": "3",
        "key": "STORAGE",
        "label": "Dung lượng ổ cứng (GB)",
        "dataType": "NUMBER",
        "value": 512
      }
    ],
    "createdAt": "2026-11-25T04:15:00.000Z",
    "updatedAt": "2026-11-25T04:15:00.000Z"
  }
}
```

---

## 3. GET /api/assets — LẤY DANH SÁCH HỒ SƠ TÀI SẢN

### 3.1. Mục đích
Lấy danh sách tất cả các tài sản đang hoạt động trong hệ thống, sắp xếp theo thời gian tạo mới nhất lên đầu (`createdAt DESC`).

### 3.2. Query Parameters
| Tham số | Kiểu | Mặc định | Mô tả |
| :--- | :---: | :---: | :--- |
| `assetCode` | `string` | *(Không)* | Nếu truyền tham số này, API tự động chuyển sang chế độ tra cứu đơn lẻ (xem mục 5). |

### 3.3. Phản hồi thành công (`HTTP 200 OK`)
```json
{
  "success": true,
  "message": "Lấy danh sách hồ sơ tài sản thành công",
  "data": [
    {
      "id": "10025",
      "assetCode": "AST-DELL-5420-001",
      "assetName": "Dell Latitude 5420 Workstation",
      "serialNumber": "SN-DL-88219",
      "lifecycleStatus": "IN_STOCK",
      "conditionStatus": "UNKNOWN",
      "model": {
        "id": "1",
        "modelCode": "LATITUDE-5420",
        "modelName": "Dell Latitude 5420",
        "category": {
          "id": "1",
          "categoryCode": "LAPTOP",
          "categoryName": "Máy tính xách tay"
        }
      },
      "specifications": [ ... ],
      "createdAt": "2026-11-25T04:15:00.000Z",
      "updatedAt": "2026-11-25T04:15:00.000Z"
    }
  ]
}
```

---

## 4. GET /api/assets/[id] — XEM CHI TIẾT TÀI SẢN THEO ID

### 4.1. Mục đích
Truy xuất đầy đủ thông tin của một tài sản dựa trên ID khóa chính.

### 4.2. Path Parameters
| Tham số | Kiểu | Bắt buộc | Ràng buộc |
| :--- | :---: | :---: | :--- |
| `id` | `string` | **Có** | Chuỗi số nguyên dương BigInt (`1` đến `9223372036854775807`). |

### 4.3. Phản hồi thành công (`HTTP 200 OK`)
Trả về cấu trúc Object chi tiết tương tự `POST /api/assets`.

### 4.4. Các mã lỗi thường gặp
- `400 INVALID_ASSET_ID`: Giá trị `id` không phải số nguyên dương hoặc chứa ký tự đặc biệt.
- `404 ASSET_NOT_FOUND`: ID không tồn tại hoặc tài sản đã bị xóa mềm (`deleted_at != null`).

---

## 5. GET /api/assets?assetCode=... — TRA CỨU NHANH THEO MÃ

### 5.1. Mục đích
Tra cứu một tài sản duy nhất thông qua mã định danh `assetCode`. Hỗ trợ tìm kiếm không phân biệt chữ hoa hay chữ thường (case-insensitive).

### 5.2. Ví dụ Request
```http
GET /api/assets?assetCode=ast-dell-5420-001 HTTP/1.1
Host: localhost:3000
Accept: application/json
```

### 5.3. Phản hồi thành công (`HTTP 200 OK`)
Trả về một Object duy nhất chứa thông tin chi tiết tài sản (`data: { id: "10025", ... }`).

---

## 6. QUY CHUẨN KIỂM TRA THÔNG SỐ KỸ THUẬT ĐỘNG

| Kiểu dữ liệu (`dataType`) | Giá trị hợp lệ | Giá trị bị từ chối (HTTP 400) | Lưu ý kỹ thuật |
| :--- | :--- | :--- | :--- |
| **`STRING`** | `"Intel Core i7"`, `"Màu bạc"` | `""`, `"   "`, `true`, `false` | Không cho phép chuỗi rỗng. Không chấp nhận boolean. |
| **`NUMBER`** | `16`, `512`, `14.5`, `"16"`, `"14.5"` | `""`, `"16GB"`, `NaN`, `Infinity`, `true` | Chặn đứng lỗi ép kiểu `Number("") === 0`. Không chấp nhận chuỗi kèm đơn vị. |
| **`BOOLEAN`** | `true`, `false`, `"true"`, `"false"` | `1`, `0`, `"yes"`, `"no"`, `""` | Chỉ nhận đúng giá trị nhị phân logic. |
| **`DATE`** | `"2026-11-25"` | `"2026-02-30"`, `"25/11/2026"`, `""` | Phải là chuỗi ngày chuẩn `YYYY-MM-DD` có thật trên lịch. |

---

## 7. BẢNG MÃ LỖI TOÀN HỆ THỐNG

| HTTP Status | Mã lỗi hệ thống (`error.code`) | Mô tả chi tiết |
| :---: | :--- | :--- |
| **`400`** | `VALIDATION_ERROR` | Lỗi kiểm tra dữ liệu đầu vào (thiếu trường, sai format). |
| **`400`** | `MALFORMED_JSON` | Body request không đúng chuẩn cú pháp JSON. |
| **`400`** | `DISALLOWED_FIELD` | Payload chứa các trường bị cấm can thiệp trực tiếp. |
| **`400`** | `INVALID_USER_ID` | Header `x-user-id` không hợp lệ. |
| **`400`** | `USER_INACTIVE` | Tài khoản người dùng đang bị vô hiệu hóa. |
| **`400`** | `MODEL_INACTIVE` | Mẫu tài sản đang bị vô hiệu hóa. |
| **`400`** | `CATEGORY_INACTIVE` | Danh mục chứa mẫu tài sản đang bị vô hiệu hóa. |
| **`400`** | `DUPLICATE_SPECIFICATION_DEFINITION` | Gửi 2 lần cùng một `definitionId` trong mảng thông số. |
| **`400`** | `SPECIFICATION_NOT_IN_CATEGORY` | `definitionId` không thuộc danh mục của mẫu tài sản đã chọn. |
| **`400`** | `REQUIRED_SPECIFICATION_MISSING` | Thiếu giá trị cho thông số kỹ thuật bắt buộc của danh mục. |
| **`400`** | `INVALID_SPECIFICATION_VALUE` | Giá trị thông số kỹ thuật sai kiểu dữ liệu theo định nghĩa. |
| **`400`** | `INVALID_ASSET_ID` | Tham số đường dẫn `id` không phải số nguyên dương hợp lệ. |
| **`401`** | `AUTH_REQUIRED` | Thiếu header `x-user-id` (Dev) hoặc gọi vào môi trường Production. |
| **`404`** | `USER_NOT_FOUND` | User ID truyền qua `x-user-id` không tồn tại trong hệ thống. |
| **`404`** | `MODEL_NOT_FOUND` | Mẫu tài sản (`modelId`) không tồn tại trong hệ thống. |
| **`404`** | `ASSET_NOT_FOUND` | Tài sản không tồn tại hoặc đã bị xóa mềm (`deleted_at != null`). |
| **`409`** | `ASSET_CODE_DUPLICATE` | Mã `assetCode` đã tồn tại trên một tài sản khác. |
| **`409`** | `SERIAL_NUMBER_DUPLICATE` | Số `serialNumber` đã tồn tại trên một tài sản khác. |
| **`405`** | `METHOD_NOT_ALLOWED` | Gọi vào các phương thức đã vô hiệu hóa (`PATCH`, `DELETE`). |
| **`500`** | `INTERNAL_SERVER_ERROR` | Lỗi kết nối cơ sở dữ liệu hoặc lỗi hệ thống không xác định. |
