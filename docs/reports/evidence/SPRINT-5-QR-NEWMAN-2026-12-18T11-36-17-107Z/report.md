# Kết quả Newman — Mã QR tài sản

Ngày chạy: **18/12/2026**, Newman **6.2.3**. Kết quả cuối: **PASS**.

| Chỉ tiêu | Kết quả |
| --- | ---: |
| Tình huống QR thực chạy | 30/30 |
| PASS / FAIL / SKIP | **30 / 0 / 0** |
| Assertions PASS / FAIL | **98 / 0** |
| Request nghiệp vụ | 30 |
| Lượt tự đăng nhập | 9 |
| Tổng HTTP requests | 39 |

Chạy nguyên collection `postman/Asset-QR-Sprint5-API.postman_collection.json`, giữ các assertion và tài khoản/phạm vi riêng cho từng ca. [Kết quả JSON đầy đủ](summary.json), [bảng kết quả từng ca CSV](cases.csv).

## Môi trường và giới hạn

- Backend Next chạy bằng `next start` với production build hiện có; không dùng mock để thay các API tài sản/QR.
- PostgreSQL 17 cô lập tại `127.0.0.1:54324/ips_sprint3_test`, đủ migration #1–#9. Vai trò ứng dụng `ips_app_runtime_v1` không owner/NOSUPERUSER/NOBYPASSRLS; proposed profile local có 52 policies, chưa được phê duyệt triển khai shared.
- Dùng tài khoản fixture tạm và Auth server cục bộ hỗ trợ password login/JWKS/getUser. Backend vẫn chạy handler đăng nhập, kiểm tra chữ ký JWT và ánh xạ user/phân quyền thật. Đây không phải bằng chứng đăng nhập thành công bằng tài khoản demo trên Supabase thật.
- Environment được tạo trong bộ nhớ từ mẫu trống. Không đọc/sửa thông tin đăng nhập demo để chạy HTTP; file environment demo, `.env`, source, dependencies, migrations và evidence cũ giữ nguyên theo kiểm tra hash.
- Không migrate, backfill, provision hoặc ghi database Supabase dùng chung. Các dịch vụ HTTP và PostgreSQL của lượt test đã dừng sau khi hoàn tất; dữ liệu fixture local được giữ để đối chiếu.

## Nội dung đã chạy

- Tự động tạo QR cùng hồ sơ; lấy thông tin; ảnh PNG/SVG; tải/in lại và các header bảo vệ.
- Đầu vào UUID/ID/định dạng/truy vấn sai, lạ hoặc trùng; từ chối token QR do người gọi tự gửi.
- Chưa xác thực 401; ADMIN và thiếu một trong hai quyền 403; ngoài phạm vi/mã không tồn tại/tài sản xóa mềm 404.
- Chỉ asset.read vẫn tra cứu được; asset.qr.read đơn lẻ không đủ đọc thông tin/ảnh; giao hai phạm vi và hai phạm vi không giao nhau.
- Tạo hồ sơ khi thiếu quyền QR hoặc QR scope không bao phủ vẫn thành công, không lộ thông tin QR trong phản hồi.

## Kiểm chứng thêm tại database

- Cả ba hồ sơ tạo thành công đều có QR, kể cả hai trường hợp phản hồi không có `data.qr`.
- Tài sản chính có đúng một QR; UUID trong database khớp UUID đã nhận trước các lần đọc/in lại.
- GET tài sản cũ thiếu QR không tự tạo QR.
- UUID của tài sản xóa mềm giữ nguyên, truy cập bị ẩn theo collection.

Lượt chuẩn bị trước đó dừng vì PostgreSQL được khởi động ở cổng mặc định. Đã sửa riêng harness để chỉ định cổng 54324 và chạy lại toàn bộ collection; không sửa source nghiệp vụ, collection hoặc nới assertion. [Evidence lượt chuẩn bị](../SPRINT-5-QR-NEWMAN-2026-12-18T11-35-43-364Z/summary.json) được giữ nguyên.

Các kết quả trên không thay đổi trạng thái **SEC-03, DEP-01, DB-03: BLOCKED**, không xác nhận deployment, giao diện hoặc máy in sẵn sàng. Không commit/push/PR.
