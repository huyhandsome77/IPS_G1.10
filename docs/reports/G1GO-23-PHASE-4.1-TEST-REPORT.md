# BÁO CÁO KẾT QUẢ KIỂM THỬ (TEST EXECUTION REPORT)
## Story G1GO-23: Phát triển API hồ sơ tài sản (Asset Profile APIs)
**Dự án:** Asset Management System (`IPS_G1.10`)  
**Môi trường kiểm thử:** Node.js v22.23.4 | Next.js 16.4.6 | PostgreSQL 17 (Supabase) | Prisma 6.19.3  
**Thời gian thực thi:** 24/11/2026  
**Kết quả tổng thể:** **83 / 83 TESTS PASSED (100% PASS RATE)**  

---

## 1. BẢNG TỔNG HỢP KẾT QUẢ KIỂM THỬ (SUMMARY)

| Bộ Test Suite | File thực thi | Tổng số test | Passed | Failed | Skipped | Tỷ lệ đạt |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **Postman Collection E2E** | `tests/api/postman-collection-runner.test.mjs` | **20** | 20 | 0 | 0 | **100%** |
| **GET Asset Retrieval APIs** | `tests/api/get-assets.test.mjs` | **23** | 23 | 0 | 0 | **100%** |
| **POST Asset Creation & Regression** | `tests/api/create-asset.test.mjs` | **40** | 40 | 0 | 0 | **100%** |
| **TỔNG CỘNG** | **3 Test Suites** | **83** | **83** | **0** | **0** | **100%** |

### Quality Gates Tiêu Chuẩn Mã Nguồn
- **Prisma Schema Validation:** `npx prisma validate` $\rightarrow$ **PASSED (Schema valid)**
- **TypeScript Compilation:** `npx tsc --noEmit` $\rightarrow$ **PASSED (0 errors)**
- **ESLint Code Quality:** `npm run lint` $\rightarrow$ **PASSED (0 errors, 0 warnings)**

---

## 2. CHI TIẾT KẾT QUẢ: POSTMAN COLLECTION E2E (20 TESTS)

Xác minh tích hợp end-to-end trên 4 thư mục của Postman Collection, kiểm tra Status Code, Contract DTO, Header và biến môi trường động:

| Test ID | Tên ca kiểm thử | Endpoint & Method | Kỳ vọng (Expected) | Thực tế (Actual) | Kết quả |
| :--- | :--- | :--- | :--- | :--- | :---: |
| `PC-CR-01` | Create Asset - Valid Request | `POST /api/assets` | HTTP 201, BigInt String IDs, lưu `assetId` | HTTP 201 Created, DTO hợp lệ | **PASS** |
| `PC-CR-02` | Create Asset - Missing Required Field | `POST /api/assets` | HTTP 400 `VALIDATION_ERROR` | HTTP 400 Bad Request | **PASS** |
| `PC-CR-03` | Create Asset - Invalid Model ID | `POST /api/assets` | HTTP 404 `MODEL_NOT_FOUND` | HTTP 404 Not Found | **PASS** |
| `PC-CR-04` | Create Asset - Invalid Specification | `POST /api/assets` | HTTP 400 `INVALID_SPECIFICATION_VALUE` | HTTP 400 Bad Request | **PASS** |
| `PC-CR-05` | Create Asset - Duplicate Asset Code | `POST /api/assets` | HTTP 409 `ASSET_CODE_DUPLICATE` | HTTP 409 Conflict | **PASS** |
| `PC-CR-06` | Create Asset - Duplicate Serial Number | `POST /api/assets` | HTTP 409 `SERIAL_NUMBER_DUPLICATE` | HTTP 409 Conflict | **PASS** |
| `PC-LS-01` | Get All Assets | `GET /api/assets` | HTTP 200, Array data, `createdAt DESC` | HTTP 200 OK | **PASS** |
| `PC-LS-02` | Verify Soft Deleted Asset Excluded | `GET /api/assets` | HTTP 200, loại trừ `deletedAt != null` | HTTP 200 OK, không có soft-deleted | **PASS** |
| `PC-LS-03` | Verify Model and Category | `GET /api/assets` | HTTP 200, nạp category qua model | HTTP 200 OK, quan hệ chính xác | **PASS** |
| `PC-LS-04` | Verify BigInt Serialization | `GET /api/assets` | HTTP 200, IDs là string `/^[1-9]\d*$/` | HTTP 200 OK, BigInt string an toàn | **PASS** |
| `PC-DT-01` | Get Asset By Valid ID | `GET /api/assets/[id]` | HTTP 200, `data.id == assetId` | HTTP 200 OK, khớp ID động | **PASS** |
| `PC-DT-02` | Get Asset By Invalid ID | `GET /api/assets/abc` | HTTP 400 `INVALID_ASSET_ID` | HTTP 400 Bad Request | **PASS** |
| `PC-DT-03` | Get Asset By Non-existent ID | `GET /api/assets/{id}` | HTTP 404 `ASSET_NOT_FOUND` | HTTP 404 Not Found | **PASS** |
| `PC-DT-04` | Get Asset By Soft Deleted ID | `GET /api/assets/{id}` | HTTP 404 `ASSET_NOT_FOUND` | HTTP 404 Not Found | **PASS** |
| `PC-LK-01` | Get Asset By Exact Asset Code | `GET /api/assets?assetCode=...` | HTTP 200, khớp mã tài sản | HTTP 200 OK | **PASS** |
| `PC-LK-02` | Get Asset By Lowercase Code | `GET /api/assets?assetCode=...` | HTTP 200, case-insensitive match | HTTP 200 OK | **PASS** |
| `PC-LK-03` | Get Asset By Non-existent Code | `GET /api/assets?assetCode=...` | HTTP 404 `ASSET_NOT_FOUND` | HTTP 404 Not Found | **PASS** |
| `PC-LK-04` | Get Asset By Empty Asset Code | `GET /api/assets?assetCode=` | HTTP 404 `ASSET_NOT_FOUND` | HTTP 404 Not Found | **PASS** |
| `PC-DC-01` | GET /api/docs?format=yaml | `GET /api/docs?format=yaml` | HTTP 200, text/yaml, OpenAPI 3.1 | HTTP 200 OK, text/yaml | **PASS** |
| `PC-DC-02` | GET /api/docs | `GET /api/docs` | HTTP 200, text/html, Swagger UI | HTTP 200 OK, text/html | **PASS** |

---

## 3. CHI TIẾT KẾT QUẢ: GET ASSET RETRIEVAL APIS (23 TESTS)

Xác minh logic truy xuất danh sách, phân trang, lọc xóa mềm, chi tiết theo ID và tra cứu theo mã:

| Test ID | Nội dung kiểm thử chi tiết | Kỳ vọng | Kết quả |
| :--- | :--- | :--- | :---: |
| `TC-GL-01` | Lấy danh sách tài sản theo cấu trúc Uniform API Response | HTTP 200, `{ success: true, data: [...] }` | **PASS** |
| `TC-GL-02` | Tự động loại trừ tài sản đã bị xóa mềm (`deletedAt != null`) | Không chứa bất kỳ bản ghi xóa mềm nào | **PASS** |
| `TC-GL-03` | Sắp xếp danh sách giảm dần theo thời gian tạo (`createdAt DESC`) | Bản ghi mới nhất luôn đứng đầu | **PASS** |
| `TC-GL-04` | Nạp đúng quan hệ Model $\rightarrow$ Category (Asset không có `category_id`) | `model.category` đầy đủ thông tin | **PASS** |
| `TC-GL-05` | Nạp đúng Specifications và thông tin Definition tương ứng | Đầy đủ `key`, `label`, `dataType`, `value` | **PASS** |
| `TC-GL-06` | Toàn bộ BigInt IDs được chuyển đổi thành String an toàn | Các trường ID đều là chuỗi số nguyên | **PASS** |
| `TC-GL-07` | Kiểm tra định dạng ngày (`YYYY-MM-DD`) và thời gian (`ISO 8601`) | Format chuẩn UTC lịch thực tế | **PASS** |
| `TC-GD-01` | Lấy chi tiết tài sản với ID hợp lệ đang hoạt động | HTTP 200, Object chi tiết tài sản | **PASS** |
| `TC-GD-02` | Chi tiết tài sản có đầy đủ quan hệ Model, Category, Specifications | Quan hệ nạp chính xác và toàn vẹn | **PASS** |
| `TC-GD-03` | Truy vấn ID không tồn tại trong cơ sở dữ liệu | HTTP 404 `ASSET_NOT_FOUND` | **PASS** |
| `TC-GD-04` | Truy vấn ID của tài sản đã bị xóa mềm | HTTP 404 `ASSET_NOT_FOUND` | **PASS** |
| `TC-GD-05` | Tham số ID chứa ký tự chữ (`/api/assets/abc`) | HTTP 400 `INVALID_ASSET_ID` | **PASS** |
| `TC-GD-06` | Tham số ID bằng 0 (`/api/assets/0`) | HTTP 400 `INVALID_ASSET_ID` | **PASS** |
| `TC-GD-07` | Tham số ID là số âm (`/api/assets/-5`) | HTTP 400 `INVALID_ASSET_ID` | **PASS** |
| `TC-GD-08` | Tham số ID là số thập phân (`/api/assets/12.34`) | HTTP 400 `INVALID_ASSET_ID` | **PASS** |
| `TC-GD-09` | Tham số ID vượt quá giới hạn 64-bit (`> 9223372036854775807`) | HTTP 400 `INVALID_ASSET_ID` | **PASS** |
| `TC-GD-10` | Xử lý tài sản có các trường tùy chọn null (`serialNumber`, `description`...) | Trả về `null` chuẩn xác, không crash | **PASS** |
| `TC-AC-01` | Tìm kiếm chính xác theo mã tài sản (`assetCode`) | HTTP 200, trả về đúng tài sản | **PASS** |
| `TC-AC-02` | Tìm kiếm mã không phân biệt chữ hoa/chữ thường (Case-insensitive) | Tìm thấy tài sản khi query chữ thường | **PASS** |
| `TC-AC-03` | Tra cứu mã tài sản không tồn tại | HTTP 404 `ASSET_NOT_FOUND` | **PASS** |
| `TC-AC-04` | Tra cứu mã của tài sản đã bị xóa mềm | HTTP 404 `ASSET_NOT_FOUND` | **PASS** |
| `TC-AC-05` | Query param `assetCode` rỗng hoặc chỉ có khoảng trắng | HTTP 404 `ASSET_NOT_FOUND` | **PASS** |
| `TC-AC-06` | Chi tiết từ tra cứu mã có đầy đủ quan hệ và BigInt String | Dữ liệu đồng nhất với API Get Detail | **PASS** |

---

## 4. CHI TIẾT KẾT QUẢ: POST ASSET CREATION & REGRESSION (40 TESTS)

Xác minh toàn diện các quy tắc nghiệp vụ, validation schema, động hóa thông số kỹ thuật và tính nguyên tử của giao dịch:

| Nhóm kiểm thử | Mã Test | Nội dung ca kiểm thử | Kết quả mong đợi | Kết quả |
| :--- | :--- | :--- | :--- | :---: |
| **Authentication** | `TC-AUTH-01` | Thiếu header `x-user-id` | HTTP 401 `AUTH_REQUIRED` | **PASS** |
| | `TC-AUTH-02` | Header `x-user-id` chứa chữ cái | HTTP 400 `INVALID_USER_ID` | **PASS** |
| | `TC-AUTH-03` | Header `x-user-id` bằng 0 hoặc số âm | HTTP 400 `INVALID_USER_ID` | **PASS** |
| | `TC-AUTH-04` | User ID không tồn tại trong database | HTTP 404 `USER_NOT_FOUND` | **PASS** |
| | `TC-AUTH-05` | User ID bị khóa (`is_active = false`) | HTTP 400 `USER_INACTIVE` | **PASS** |
| **Zod Validation** | `TC-VAL-01` | Thiếu trường bắt buộc `modelId` | HTTP 400 `VALIDATION_ERROR` | **PASS** |
| | `TC-VAL-02` | Thiếu trường bắt buộc `assetCode` | HTTP 400 `VALIDATION_ERROR` | **PASS** |
| | `TC-VAL-03` | Thiếu trường bắt buộc `assetName` | HTTP 400 `VALIDATION_ERROR` | **PASS** |
| | `TC-VAL-04` | `modelId` sai định dạng chuỗi số | HTTP 400 `VALIDATION_ERROR` | **PASS** |
| | `TC-VAL-05` | `modelId` vượt quá BigInt max | HTTP 400 `VALIDATION_ERROR` | **PASS** |
| | `TC-VAL-06` | `modelId` bằng 0 hoặc âm | HTTP 400 `VALIDATION_ERROR` | **PASS** |
| | `TC-VAL-07` | Gửi trường bị cấm `categoryId` | HTTP 400 `DISALLOWED_FIELD` | **PASS** |
| | `TC-VAL-08` | Gửi trường bị cấm `createdBy` | HTTP 400 `DISALLOWED_FIELD` | **PASS** |
| | `TC-VAL-09` | Gửi trường bị cấm `lifecycleStatus` | HTTP 400 `DISALLOWED_FIELD` | **PASS** |
| | `TC-VAL-10` | Gửi trường bị cấm phân bổ (`departmentId`) | HTTP 400 `DISALLOWED_FIELD` | **PASS** |
| | `TC-VAL-11` | `assetCode` vượt quá 50 ký tự | HTTP 400 `VALIDATION_ERROR` | **PASS** |
| | `TC-VAL-12` | Ngày sai định dạng (`YYYY/MM/DD`) | HTTP 400 `VALIDATION_ERROR` | **PASS** |
| | `TC-VAL-13` | Ngày không có trên lịch (`2026-02-30`) | HTTP 400 `VALIDATION_ERROR` | **PASS** |
| | `TC-VAL-14` | Malformed JSON body | HTTP 400 `MALFORMED_JSON` | **PASS** |
| **Model / Category** | `TC-MOD-01` | `modelId` không tồn tại trong database | HTTP 404 `MODEL_NOT_FOUND` | **PASS** |
| | `TC-MOD-02` | `AssetModel` đang bị vô hiệu hóa | HTTP 400 `MODEL_INACTIVE` | **PASS** |
| | `TC-MOD-03` | `AssetCategory` của Model bị vô hiệu hóa | HTTP 400 `CATEGORY_INACTIVE` | **PASS** |
| **Dynamic Specs** | `TC-SPEC-01` | Thiếu thông số kỹ thuật bắt buộc của Category | HTTP 400 `REQUIRED_SPECIFICATION_MISSING` | **PASS** |
| | `TC-SPEC-02` | `definitionId` không thuộc Category của Model | HTTP 400 `SPECIFICATION_NOT_IN_CATEGORY` | **PASS** |
| | `TC-SPEC-03` | Trùng lặp `definitionId` trong mảng request | HTTP 400 `DUPLICATE_SPECIFICATION_DEFINITION` | **PASS** |
| | `TC-SPEC-04` | Kiểu NUMBER là chuỗi rỗng `""` | HTTP 400 `INVALID_SPECIFICATION_VALUE` | **PASS** |
| | `TC-SPEC-05` | Kiểu NUMBER chứa chữ cái hoặc NaN | HTTP 400 `INVALID_SPECIFICATION_VALUE` | **PASS** |
| | `TC-SPEC-06` | Kiểu NUMBER là số thập phân hợp lệ (`14.5`) | HTTP 201 Created | **PASS** |
| | `TC-SPEC-07` | Kiểu BOOLEAN sai định dạng (`yes`, `1`) | HTTP 400 `INVALID_SPECIFICATION_VALUE` | **PASS** |
| | `TC-SPEC-08` | Kiểu DATE sai lịch (`2023-02-29` năm không nhuận) | HTTP 400 `INVALID_SPECIFICATION_VALUE` | **PASS** |
| | `TC-SPEC-09` | Bỏ qua thông số kỹ thuật tùy chọn (`optional`) | HTTP 201 Created (không tạo spec thừa) | **PASS** |
| | `TC-SPEC-10` | Gửi thông số tùy chọn nhưng giá trị rỗng `""` | HTTP 400 `INVALID_SPECIFICATION_VALUE` | **PASS** |
| | `TC-SPEC-11` | Category không có spec bắt buộc, gửi mảng rỗng `[]` | HTTP 201 Created | **PASS** |
| **Unique & Concurrency** | `TC-UNIQ-01` | Tạo tài sản trùng lặp `assetCode` đã có | HTTP 409 `ASSET_CODE_DUPLICATE` | **PASS** |
| | `TC-UNIQ-02` | Tạo tài sản trùng lặp `serialNumber` đã có | HTTP 409 `SERIAL_NUMBER_DUPLICATE` | **PASS** |
| | `TC-CONC-01` | Hai request đồng thời cùng `assetCode` | Đúng 1 request 201, 1 request 409 | **PASS** |
| | `TC-CONC-02` | Hai request đồng thời cùng `serialNumber` | Đúng 1 request 201, 1 request 409 | **PASS** |
| **Transactions & DB** | `TC-TX-01` | Tạo thành công: 1 Asset, Specs, 1 History CREATED | Database ghi nhận đầy đủ 3 bảng | **PASS** |
| | `TC-TX-02` | Tạo thành công với `serialNumber = null` | HTTP 201 Created | **PASS** |
| | `TC-TX-03` | Rollback giao dịch khi xảy ra lỗi nội bộ | Không để lại bất kỳ bản ghi Asset mồ côi nào | **PASS** |

---

## 5. KẾT LUẬN KIỂM THỬ (TEST VERDICT)

- **Tổng số ca kiểm thử:** 83
- **Passed:** 83 (100%)
- **Failed:** 0 (0%)
- **Tình trạng Flaky / Regression:** Không có (0 regression)
- **Đánh giá:** Toàn bộ các API tạo mới và truy xuất hồ sơ tài sản (Story G1GO-23) đều hoạt động chính xác, đảm bảo tính nguyên tử của giao dịch, xác thực chặt chẽ thông số kỹ thuật động, bảo toàn khóa BigInt và định dạng lỗi chuẩn mực.
