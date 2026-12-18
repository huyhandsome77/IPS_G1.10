# G1GO-90 — Decision Log BA-01 đến BA-05

Ngày ghi nhận: **18/12/2026, Asia/Bangkok**. Nguồn xác nhận: **người dùng thông báo trong phiên làm việc rằng BA Nguyễn Thùy Linh đã xem xét và xác nhận 5 nội dung tại mục 7 G1GO-90**. Không sửa DOCX gốc, không tự ghi FE_APPROVED.

| ID | Quyết định được BA xác nhận | Trạng thái và giới hạn |
| --- | --- | --- |
| BA-01 | NVQLTS được cấp asset.qr.read để xem danh sách/chi tiết/in QR theo scope; NVQLTS/NVKT/NPT/NQL dùng asset.read khi scan; ADMIN không mặc định có quyền nghiệp vụ | **BA_APPROVED — nghiệp vụ phân quyền**. Không tự cấp ALL/grants. Quy tắc BE yêu cầu đồng thời asset.read AND asset.qr.read và giao scope là **technical rule giữ nguyên, BA chưa xác nhận riêng**, không gộp vào approval nghiệp vụ |
| BA-02 | Giữ màn hình trung gian kết quả quét **05.4**, sau đó người dùng chọn Xem chi tiết để tới FR-01 | **BA_APPROVED — luồng nghiệp vụ**; không suy ra FE đã triển khai/kiểm thử hoặc FE_APPROVED |
| BA-03 | Tem gồm hình QR + mã tài sản + tên tài sản | **BA_APPROVED — nội dung tem**. Kích thước **50 × 40 mm chỉ đề xuất, PENDING_UI_REVIEW**; domain chính thức và máy in chưa được duyệt |
| BA-04 | RETIRED vẫn scan/tra cứu nếu đủ quyền/scope; soft-deleted không truy cập; QR không cấp quyền FR-02/FR-03 | **BA_APPROVED — hành vi tra cứu**. UUID giữ nguyên; không lazy-create/rotate khi scan/in lại. Không tạo endpoint chuyển RETIRED hoặc thay quy trình retirement |
| BA-05 | Chờ tiếp nhận → thông báo người nhận; Đã tiếp nhận hoặc Chưa tiếp nhận → thông báo NVQLTS lập phiếu; không thông báo khi hủy phiếu phân bổ Nháp trước bàn giao | **BA_APPROVED — yêu cầu notification**, chuyển tiếp **FR-02/G1GO-82**. Implementation notification ngoài phạm vi QR; không đổi state machine hoặc mở lại cancellation endpoint đang bị chặn |

## Luồng tích hợp 05.4 (BA-02)

1. Quét QR, FE gọi `GET /api/qr/{token}` với Bearer JWT.
2. BE xác thực và kiểm tra asset.read/current scope, trả đúng `{assetId, assetCode}` trong data.
3. FE gọi `GET /api/assets/{assetId}` với Bearer, API FR-01 kiểm tra quyền độc lập và trả tên/mã/trạng thái cùng hồ sơ hiện có.
4. FE hiển thị thông tin cơ bản trên **05.4**; người dùng chọn **Xem chi tiết** mới điều hướng hồ sơ FR-01.

Giữ assetId BIGINT decimal string, không thay bằng assetCode. API FR-01 đã có các field cần thiết, không thêm API/field resolve. GET hồ sơ là read API; việc gọi để lấy thông tin không có nghĩa tự bỏ qua màn hình 05.4. Không chặn toàn bộ `/qr/*` bằng quyền tem.

## Bàn giao tem (BA-03)

BE image giữ PNG/SVG, QR vuông, quiet zone, UUID/URL ổn định và Bearer Authentication. Image là QR code, không phải tem đã dàn trang. FE lấy tên/mã từ hồ sơ được phép đọc rồi bố trí cùng hình QR, cấu hình giấy/tem/in. Không biến 50 × 40 mm thành validation hoặc acceptance criterion bắt buộc của BE; pixel size 512 của QR image không là kích thước tem vật lý.

## Approval không bao gồm deployment

SEC-03, DEP-01, DB-03 **vẫn BLOCKED**. Profile v1 đã được người dùng duyệt riêng làm cấu hình mục tiêu, đã test local nhưng chưa triển khai/kiểm chứng đầy đủ trên Supabase. Logical restore còn mismatch catalog/sequence-owner ACL. BA approval không duyệt security profile, quyền database, domain, printer, FE integration, risk acceptance hoặc production readiness. Quyền commit/push lưu tiến độ được người dùng cấp sau đó; không suy ra cho phép triển khai Supabase hoặc tạo PR.
