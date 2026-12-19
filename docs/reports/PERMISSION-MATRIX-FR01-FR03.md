# Đặc tả vai trò và ma trận phân quyền

> Bổ sung theo yêu cầu người dùng 17/12/2026 (G1GO-90 BA-01): quản lý metadata/xem/tải/in/in lại QR cần `asset.read` **và** `asset.qr.read`, giao hai scope. Chỉ NVQLTS/ASSET_MANAGER được phép cấp QR permission theo scope quản lý (bao gồm tài sản trực tiếp phụ trách theo phạm vi NVQLTS hiện có); NVKT/NPT/NQL/ADMIN không có ceiling này. ADMIN kiêm NVQLTS chỉ dùng edge NVQLTS hợp lệ. Resolve QR giữ `asset.read` cho bốn vai trò nghiệp vụ. Không cấp tự động theo vai trò, không đổi ma trận FR-01/02/03 bên dưới, không thêm `asset.qr.print`; chưa tự ghi BA_APPROVED/FE_APPROVED. Đặc tả chi tiết: [ASSET-QR-API.md#phan-quyen](../api/ASSET-QR-API.md#phan-quyen).

## I. Vai trò và quyền hạn

### 01. Nhân viên quản lý tài sản (NVQLTS)

**Vai trò:** Thực hiện nghiệp vụ quản lý chính.

- **Được phép:** Xem, tìm kiếm, lọc hồ sơ; tạo hồ sơ; xem phiếu và lịch sử; lập, sửa, hủy phiếu phân bổ; lập phiếu bàn giao và ghi nhận đã giao; bàn giao lại; lập, sửa, hủy phiếu điều chuyển/thu hồi; đổi vị trí, ngừng sử dụng, đối chiếu; nhận lại khi được chỉ định; nhận hoặc từ chối phân bổ/điều chuyển nếu là người nhận được chỉ định.
- **Không được phép:** Xóa hồ sơ hoặc lịch sử; sửa phiếu kết thúc; xác nhận thay; sửa trực tiếp người phụ trách, vị trí, đơn vị, vòng đời; quản trị tài khoản nếu không kiêm Admin; sửa hồ sơ sau tạo chưa thuộc FR-01.
- **Phạm vi dữ liệu:** Đơn vị, dự án, kho được phân công và tài sản đang trực tiếp phụ trách; xử lý phiếu biến động phải có quyền nguồn và đích.
- **Giao diện hiển thị:** Ba menu nghiệp vụ; nút thêm hồ sơ, lập phiếu, menu thao tác, sửa/hủy, ghi nhận giao, đối chiếu theo quyền và trạng thái; form nhận đúng phiếu đang chờ.

### 02. Nhân viên kỹ thuật (NVKT)

**Vai trò:** Tra cứu phục vụ công việc kỹ thuật.

- **Được phép:** Xem, tìm kiếm, lọc hồ sơ; xem thông số, tình trạng kỹ thuật, danh sách/chi tiết phiếu phân bổ, bàn giao và lịch sử theo phạm vi; nhận hoặc từ chối khi được chỉ định.
- **Không được phép:** Tạo/sửa hồ sơ, lập/sửa/hủy phiếu, ghi nhận giao, điều chuyển, đổi vị trí, thu hồi, ngừng sử dụng, xác nhận thay.
- **Phạm vi dữ liệu:** Đơn vị/dự án kỹ thuật được cấp và tài sản đang trực tiếp phụ trách; xem phiếu biến động đầy đủ khi có quyền nguồn và đích; xem phiếu liên quan đến mình.
- **Giao diện hiển thị:** Ba menu nghiệp vụ ở chế độ tra cứu; form nhận chỉ xuất hiện cho đúng người nhận, phiếu đang chờ.

### 03. Người phụ trách thiết bị (NPT)

**Vai trò:** Chịu trách nhiệm với thiết bị được giao.

- **Được phép:** Xem, tìm kiếm, lọc tài sản đang phụ trách; xem chi tiết, phân bổ hiện tại; xem phiếu liên quan; xác nhận đã/chưa tiếp nhận, nhập lý do chưa nhận; xem kết quả giao nhận.
- **Không được phép:** Xem toàn bộ tài sản; tạo/sửa hồ sơ, lập/sửa/hủy phiếu, ghi nhận giao trên hệ thống; tự điều chuyển, đổi vị trí, thu hồi, ngừng sử dụng; xác nhận phiếu người khác.
- **Phạm vi dữ liệu:** Tài sản đang phụ trách; phiếu được chỉ định hoặc là bên nguồn/nhận; khi hết trách nhiệm chỉ còn xem phiếu liên quan, không mặc định xem toàn bộ hồ sơ.
- **Giao diện hiển thị:** Ba menu nghiệp vụ với dữ liệu của mình; không có nút quản lý; form nhận đúng phiếu đang chờ.

### 04. Người quản lý (NQL)

**Vai trò:** Giám sát, theo dõi tình hình tài sản.

- **Được phép:** Xem danh sách, chi tiết, tìm kiếm, lọc; xem tình hình phân bổ, bàn giao, điều chuyển, thu hồi và lịch sử theo quyền; nhận hoặc từ chối khi được chỉ định.
- **Không được phép:** Tạo/sửa hồ sơ; lập/sửa/hủy phiếu; ghi nhận giao, điều chuyển, đổi vị trí, thu hồi, ngừng sử dụng; phê duyệt trong MVP; xác nhận thay.
- **Phạm vi dữ liệu:** Đơn vị/dự án quản lý được cấp và tài sản đang trực tiếp phụ trách; xem phiếu biến động đầy đủ khi có quyền nguồn và đích; xem phiếu liên quan đến mình.
- **Giao diện hiển thị:** Ba menu nghiệp vụ ở chế độ tra cứu; form nhận đúng phiếu đang chờ.

### 05. Quản trị viên hệ thống (Admin)

**Vai trò:** Quản trị tài khoản và quyền; không mặc định tham gia nghiệp vụ.

- **Được phép:** Tạo, cập nhật, khóa/mở khóa tài khoản; gán vai trò, cấp quyền và phạm vi truy cập (module quản trị ngoài phạm vi ba FR).
- **Không được phép:** Mặc định không xem hoặc xử lý hồ sơ, phân bổ, bàn giao, biến động; không xác nhận thay.
- **Phạm vi dữ liệu:** Dữ liệu quản trị; chỉ có quyền nghiệp vụ nếu kiêm nhiệm vai trò nghiệp vụ tương ứng.
- **Giao diện hiển thị:** Không hiện ba menu nghiệp vụ nếu chỉ có vai trò Admin.

### Quyền nhận

NVQLTS, NVKT, NPT, NQL có quyền nhận mặc định; chỉ xác nhận phiếu được chỉ định, đang chờ tiếp nhận, tài khoản hoạt động; không cần gán thêm NPT; Admin thuần túy không nhận; nhận lại thu hồi chỉ dành cho NVQLTS được chỉ định.

## II. Ma trận phân quyền thao tác

- **Có:** Quyền mặc định của vai trò, vẫn kiểm tra phạm vi và điều kiện.
- **Không:** Không cấp mặc định.
- **Chưa làm:** Ngoài sprint.
- Bảng xét từng vai trò độc lập.

### 1. FR-01 – Hồ sơ tài sản

| Thao tác | NVQLTS | NVKT | NPT | NQL | Admin | Điều kiện / phạm vi |
|---|---|---|---|---|---|---|
| Xem danh sách, tìm kiếm, lọc | Có | Có | Có | Có | Không | Theo phạm vi được cấp |
| Xem chi tiết, thông số và tình trạng kỹ thuật | Có | Có | Có | Có | Không | Theo phạm vi hồ sơ |
| Tạo hồ sơ mới | Có | Không | Không | Không | Không | Đủ trường bắt buộc, mã duy nhất, danh mục hợp lệ |
| Nhập thông tin, thông số và tình trạng khi tạo | Có | Không | Không | Không | Không | Vòng đời, người tạo, thời điểm do hệ thống xác định |
| Sửa hồ sơ đã tạo | Có | Không | Không | Không | Không | |
| Xóa hồ sơ | Không | Không | Không | Không | Không | Không có nghiệp vụ xóa trong phạm vi hiện tại |
| Sửa trực tiếp đơn vị, người phụ trách, vị trí, vòng đời | Không | Không | Không | Không | Không | Phải qua FR-02/03 |

> **Lưu ý cần xác nhận:** Quyền sửa hồ sơ đã tạo đang ghi Có trong ma trận nhưng phần I ghi chưa thuộc FR-01. Giữ nguyên nội dung gốc, chưa tự điều chỉnh quyền.

### 2. FR-02 – Phân bổ và bàn giao

| Thao tác | NVQLTS | NVKT | NPT | NQL | Admin | Điều kiện / phạm vi |
|---|---|---|---|---|---|---|
| Xem danh sách, tìm kiếm, lọc PB/BG | Có | Có | Có | Có | Không | Theo phạm vi; người nhận xem phiếu liên quan đến mình |
| Xem chi tiết PB/BG, lịch sử phân bổ | Có | Có | Có | Có | Không | Theo phạm vi hồ sơ hoặc phiếu liên quan đến chính mình |
| Xem tài sản đủ điều kiện phân bổ | Có | Không | Không | Không | Không | Chưa phân bổ, không xung đột; chặn BROKEN; UNKNOWN/DEGRADED cần kiểm tra trước giao |
| Lập PB cho đơn vị/cá nhân | Có | Không | Không | Không | Không | Bên nhận, vị trí, thời điểm hợp lệ; lưu Chờ bàn giao |
| Sửa PB | Có | Không | Không | Không | Không | Chờ bàn giao và chưa có BG |
| Hủy PB | Có | Không | Không | Không | Không | Chờ bàn giao; không BG mở; xác minh thiết bị, có lý do |
| Lập BG / ghi nhận đã giao | Có | Không | Không | Không | Không | PB Chờ bàn giao; đã giao thực tế, đủ kỹ thuật; tạo BG mới |
| Xác nhận đã tiếp nhận | Có | Có | Có | Có | Không | Đúng người nhận, tài khoản hoạt động, có quyền nhận, BG Chờ tiếp nhận |
| Ghi nhận chưa tiếp nhận, nhập lý do | Có | Có | Có | Có | Không | Như trên; lý do bắt buộc; BG kết thúc, PB về Chờ bàn giao |
| Đối chiếu, bàn giao lại | Có | Không | Không | Không | Không | Xác minh thiết bị, PB còn đúng; tạo BG mới |
| Sửa/mở lại BG kết thúc; xóa phiếu; xác nhận thay | Không | Không | Không | Không | Không | Giữ lịch sử; không ghi đè |

### 3. FR-03 – Luân chuyển tài sản

| Thao tác | NVQLTS | NVKT | NPT | NQL | Admin | Điều kiện / phạm vi |
|---|---|---|---|---|---|---|
| Xem danh sách, tìm kiếm, lọc tài sản | Có | Có | Có | Có | Không | Theo phạm vi hồ sơ; NPT chỉ tài sản đang phụ trách |
| Xem danh sách/chi tiết phiếu, lịch sử | Có | Có | Có | Có | Không | Phiếu liên quan đến mình hoặc đúng phạm vi; xem đầy đủ theo quyền nguồn và đích |
| Lập phiếu điều chuyển | Có | Không | Không | Không | Không | Đang sử dụng; đổi người phụ trách; không xung đột; chặn BROKEN, kiểm tra UNKNOWN/DEGRADED |
| Lập phiếu thu hồi | Có | Không | Không | Không | Không | Đang sử dụng, có người phụ trách; cho phép BROKEN; kho hợp lệ |
| Sửa phiếu ĐC/TH | Có | Không | Không | Không | Không | Chờ bàn giao, chưa giao thực tế; không đổi tài sản |
| Hủy phiếu ĐC/TH | Có | Không | Không | Không | Không | Chờ bàn giao, có lý do; chờ nhận chỉ hủy ngoại lệ theo FR-03 mục 5.5 |
| Ghi nhận đã giao ĐC/TH | Có | Không | Không | Không | Không | Chờ bàn giao, đã giao thực tế |
| Nhận / từ chối điều chuyển | Có | Có | Có | Có | Không | Đúng người nhận có quyền, tài khoản hoạt động, Chờ tiếp nhận; từ chối có lý do |
| Nhận lại / từ chối thu hồi | Có | Không | Không | Không | Không | Đúng NVQLTS nhận lại, Chờ tiếp nhận; từ chối có lý do |
| Thay đổi vị trí | Có | Không | Không | Không | Không | Chưa phân bổ/đang sử dụng; vị trí khác, hợp lệ; không xung đột; quyền trước/sau |
| Ngừng sử dụng | Có | Không | Không | Không | Không | Chưa phân bổ, không người phụ trách, có nơi lưu giữ, không giao dịch/đối chiếu mở; lý do và căn cứ |
| Ghi nhận đối chiếu sau từ chối | Có | Không | Không | Không | Không | Phiếu Chưa tiếp nhận; chỉ mở khóa khi xác minh về nguồn/vị trí cũ |
| Lập phiếu mới sau thất bại/hủy | Có | Không | Không | Không | Không | Sau đối chiếu hoặc hủy hợp lệ; giữ phiếu cũ |
| Xóa, sửa, mở lại phiếu kết thúc; xác nhận thay; khôi phục NSD; phê duyệt | Không | Không | Không | Không | Không | Không hỗ trợ trong MVP |

### 4. Quy tắc triển khai chung

- **FE:** Ẩn menu/route không có quyền; ẩn nút nếu thiếu quyền hoặc không đúng người nhận; nếu có quyền nhưng sai trạng thái nghiệp vụ thì khóa nút và nêu lý do.
- **BE:** Kiểm tra tài khoản, quyền, phạm vi và điều kiện nghiệp vụ ở mọi API, kể cả truy cập trực tiếp, QR hoặc thông báo; chỉ trả dữ liệu trong phạm vi.
- **Full Stack:** Dùng chung cơ chế kiểm tra quyền và dữ liệu với FE/BE; không tự đặt quyền riêng từng module.
- **Kiêm nhiệm:** Kết hợp quyền theo từng vai trò và phạm vi tương ứng; không dùng phạm vi xem rộng để mở rộng quyền sửa.
- Chỉ tiếp nhận hợp lệ mới cập nhật trách nhiệm; từ chối không đổi hồ sơ; không xóa lịch sử, không ghi nhận trùng.

### 5. Quyết định áp dụng trong MVP

- NVQLTS quản lý theo đơn vị/dự án/kho được phân công; Admin không có quyền xem nghiệp vụ mặc định; NVKT tra cứu FR-02 theo phạm vi; bốn vai trò nghiệp vụ có quyền nhận mặc định, không đổi vai trò sau tiếp nhận; hiển thị ba menu nghiệp vụ cho bốn vai trò, ẩn với Admin thuần túy.
- **Kỹ thuật FR-02/03:** GOOD được phân bổ/điều chuyển; UNKNOWN/DEGRADED phải ghi nhận kiểm tra thực tế và đủ điều kiện trước khi giao; BROKEN không được phân bổ/điều chuyển; thu hồi được phép với mọi tình trạng nếu đủ điều kiện nghiệp vụ.
- Khi hết trách nhiệm, chỉ xem phiếu liên quan, trừ khi có quyền xem hồ sơ từ vai trò khác; không xác nhận thay.
