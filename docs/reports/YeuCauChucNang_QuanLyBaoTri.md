**TÀI LIỆU YÊU CẦU CHỨC NĂNG**

**FR-06 | QUẢN LÝ BẢO TRÌ, BẢO DƯỠNG THIẾT BỊ**



| **Thông tin** | **Giá trị** |
| --- | --- |
| Mã tài liệu | FR-06 |
| Tên chức năng | Quản lý bảo trì, bảo dưỡng thiết bị |
| Phạm vi | Lập kế hoạch bảo trì định kỳ; bảo trì phát sinh theo tình trạng; theo dõi kỳ hạn; ghi nhận kết quả và lịch sử bảo trì |
| Vai trò chính | Nhân viên kỹ thuật |
| Vai trò theo dõi | Người quản lý; các vai trò khác theo phạm vi được phân quyền |
# 1. Mục đích tài liệu
Tài liệu mô tả yêu cầu chức năng và quy tắc nghiệp vụ cho việc lập kế hoạch, theo dõi thời hạn, thực hiện, ghi nhận kết quả và tra cứu lịch sử bảo trì đối với tài sản/thiết bị an ninh thuộc phạm vi quản lý của GTel OTS. Mục tiêu là giúp nhom hiểu thống nhất khi nào thiết bị cần được bảo trì, ai thực hiện, dữ liệu nào phải ghi nhận và điều kiện nào để một kỳ bảo trì được xem là hoàn thành

Chức năng bao gồm bảo trì định kỳ theo kế hoạch và bảo trì phát sinh dựa trên kết quả kiểm tra tình trạng thực tế. Bảo trì theo tình trạng trong phạm vi này dựa trên việc nhân viên kiểm tra, quan sát hoặc ghi nhận chỉ số; hệ thống không tự động giám sát thiết bị bằng IoT

Bảo trì và sửa chữa là hai nghiệp vụ riêng. FR-06 tập trung duy trì, kiểm tra và bảo dưỡng thiết bị; khi phát hiện hư hỏng cần khắc phục, thông tin được chuyển sang FR-07 – Quản lý sửa chữa. Một nhân viên kỹ thuật có thể thực hiện cả hai loại công việc, nhưng kết quả và lịch sử phải được phân biệt
# 2. Cơ sở và phạm vi
## 2.1. User Story và Acceptance Criteria tham chiếu
Nguồn chính: US Map.xlsx, sheet US – nhóm vai trò Nhân viên kỹ thuật, nhóm Bảo trì; MucTieu_PhamVi.docx, phần III, IV, V, VI và VII. Các nhu cầu/AC được diễn giải lại để phục vụ đặc tả, không thay thế nội dung User Story gốc

| **Nhu cầu** | **Statement of Value** | **Goal** | **Acceptance Criteria trọng tâm** |
| --- | --- | --- | --- |
| Kế hoạch | Nhân viên kỹ thuật muốn xác lập kế hoạch bảo trì định kỳ cho thiết bị cần chăm sóc | Biết thiết bị nào cần bảo trì và chuẩn bị nguồn lực trước khi đến hạn | Kế hoạch xác định thiết bị, chu kỳ/kỳ dự kiến và thời điểm bắt đầu; điều chỉnh kỳ chưa thực hiện không làm sai lịch sử đã hoàn tất; phân biệt thiết bị chưa có lịch với thiết bị quá hạn |
| Theo dõi kỳ hạn | Nhân viên kỹ thuật muốn biết thiết bị sắp đến hạn, đến hạn hoặc quá hạn | Ưu tiên công việc đúng thời điểm, hạn chế bỏ sót | Xác định trạng thái theo kế hoạch; mốc đến hạn thay đổi theo quy tắc kế hoạch hoặc khi kỳ được hoàn thành; quá hạn không đồng nghĩa thiết bị hư hỏng |
| Kết quả bảo trì | Nhân viên kỹ thuật muốn ghi nhận kết quả bảo trì từng thiết bị | Có căn cứ về nội dung kiểm tra, kết quả và tình trạng thiết bị ở mỗi kỳ | Mỗi lần bảo trì có đúng thiết bị, thời điểm, người thực hiện, nội dung, kết quả; lưu lịch sử; chỉ tính hoàn thành kỳ khi đáp ứng điều kiện hoàn thành |
| Lịch sử | Nhân viên kỹ thuật muốn tra cứu các lần bảo trì đã thực hiện | Biết hạng mục và kết quả trước đó | Lịch sử đúng thiết bị, theo trình tự thời gian; xem được nội dung, người thực hiện, kết quả; chưa có bản ghi phải thể hiện rõ chưa phát sinh |
| Tiến độ bảo trì | Nhân viên kỹ thuật muốn biết các kỳ đã hoàn thành và còn tồn đọng | Đánh giá mức độ đáp ứng kế hoạch và ưu tiên thiết bị quá hạn | Phân biệt số kỳ theo kế hoạch, đã hoàn thành, đến hạn, quá hạn; số liệu khớp với kế hoạch và kết quả; không tính một lần bảo trì cho nhiều kỳ nếu không có căn cứ |
## 2.2. Trong phạm vi
- Thiết lập kế hoạch bảo trì định kỳ cho từng thiết bị, xác định chu kỳ/kỳ dự kiến và thời điểm bắt đầu áp dụng

- Điều chỉnh hoặc tạm dừng kế hoạch đối với các kỳ chưa thực hiện theo quyền được cấp; không làm thay đổi lịch sử các kỳ đã hoàn tất

- Theo dõi thiết bị chưa có lịch, chưa đến hạn, sắp đến hạn, đến hạn và quá hạn bảo trì

- Ghi nhận nhu cầu bảo trì phát sinh từ kết quả kiểm tra tình trạng thực tế, không phụ thuộc lịch định kỳ

- Phân công và theo dõi nhân viên kỹ thuật thực hiện công việc bảo trì

- Ghi nhận nội dung/hạng mục đã thực hiện, thời điểm, người thực hiện, kết quả và tình trạng kỹ thuật sau bảo trì

- Ghi nhận trường hợp cần thực hiện bổ sung hoặc phát hiện hư hỏng cần chuyển sang nghiệp vụ sửa chữa FR-07

- Tra cứu kế hoạch, các kỳ bảo trì, kết quả và lịch sử theo từng thiết bị

- Theo dõi tiến độ bảo trì theo kế hoạch; phát sinh cảnh báo sắp đến hạn, đến hạn hoặc quá hạn theo quy tắc được thống nhất

- Lưu dấu vết người lập, người thực hiện, người cập nhật và thời điểm tương ứng
## 2.3. Ngoài phạm vi chức năng này
- Tiếp nhận, quản lý và xử lý đầy đủ phiếu sửa chữa/hư hỏng; chẩn đoán nguyên nhân, thay thế linh kiện và xác nhận khắc phục thuộc FR-07 – Quản lý sửa chữa

- Giám sát tự động tình trạng thiết bị qua IoT, cảm biến, telemetry hoặc kết nối trực tiếp với camera/máy chủ

- Bảo trì dự đoán bằng AI/ML hoặc mô hình dự đoán hỏng hóc dựa trên dữ liệu vận hành

- Quản lý chuyên sâu kho vật tư, linh kiện, định mức tiêu hao, chi phí bảo trì, nhà cung cấp và hợp đồng dịch vụ

- Quản lý mua sắm, kế toán, khấu hao hoặc thanh lý tài sản

- Phê duyệt nhiều cấp hoặc quy trình nghiệm thu kỹ thuật độc lập chưa được PO xác nhận

- Quản lý bảo hành chuyên sâu; theo dõi thời hạn bảo hành có thể là chức năng mở rộng riêng

- Tự động kết luận thiết bị hư hỏng chỉ dựa trên việc đến hạn hoặc quá hạn bảo trì
## 2.4. Phân biệt các hình thức bảo trì


| **Hình thức** | **Căn cứ phát sinh** | **Ví dụ** | **Cách xử lý trong FR-06** |
| --- | --- | --- | --- |
| Bảo trì định kỳ | Chu kỳ hoặc lịch đã thiết lập trước | Vệ sinh camera 3 tháng/lần; kiểm tra UPS 6 tháng/lần | Hệ thống theo dõi kỳ hạn và tạo/ghi nhận công việc theo kế hoạch |
| Bảo trì theo tình trạng | Nhân viên kỹ thuật kiểm tra, quan sát hoặc ghi nhận chỉ số và nhận thấy cần chăm sóc/bảo dưỡng | Ống kính bám bụi; quạt tản nhiệt bẩn; đầu nối cần vệ sinh/kiểm tra | Ghi nhận kết quả kiểm tra và tạo công việc bảo trì phát sinh nếu phù hợp |
| Bảo trì dự đoán | Phân tích dữ liệu vận hành liên tục để dự đoán khả năng hỏng trong tương lai | Mô hình dự báo quạt máy chủ có nguy cơ hỏng | Chưa triển khai; nằm ngoài phạm vi ban đầu |
Lưu ý: Bảo trì theo tình trạng trong FR-06 là đánh giá do con người thực hiện. Hệ thống chỉ xử lý dữ liệu được nhân viên ghi nhận, không tự phát hiện tình trạng thiết bị. Nếu kiểm tra phát hiện hư hỏng cần sửa chữa, chuyển sang FR-07
# 3. Vai trò và trách nhiệm


| **Vai trò** | **Trách nhiệm trong chức năng** |
| --- | --- |
| Nhân viên kỹ thuật (Primary) | Lập, sửa, tạm dừng, tiếp tục và kết thúc kế hoạch; ghi nhận kiểm tra, tạo việc phát sinh; thực hiện và hoàn thành việc được giao; tra cứu theo phạm vi |
| Người quản lý (Secondary – xem) | Theo dõi kế hoạch, tiến độ, lịch sử theo phạm vi; chỉ xem |
| Nhân viên quản lý tài sản | Phân công, đổi người, hủy việc chưa bắt đầu; theo dõi kế hoạch, công việc, tiến độ và lịch sử theo phạm vi |
| Người được giao phụ trách thiết bị | Chỉ xem kế hoạch, công việc và lịch sử của thiết bị đang được giao |
| Quản trị viên hệ thống | Quản trị tài khoản và quyền; không có quyền nghiệp vụ mặc định |
Mọi quyền xem/sửa/thực hiện đều phải kèm phạm vi dữ liệu. Frontend hiển thị thao tác theo quyền; Backend kiểm tra lại quyền và phạm vi tại API, kể cả khi người dùng truy cập trực tiếp bằng URL. 
# 4. Khái niệm và cách phân biệt nghiệp vụ


| **Khái niệm** | **Ý nghĩa trong FR-06** |
| --- | --- |
| Kế hoạch bảo trì | Thông tin định hướng bảo trì cho một thiết bị, gồm chu kỳ/kỳ dự kiến, thời điểm bắt đầu, nội dung/hạng mục và trạng thái kế hoạch |
| Kỳ bảo trì | Một lần đến hạn theo kế hoạch. Mỗi kỳ có thời điểm dự kiến và kết quả riêng; không được tính hoàn thành nếu chưa có bản ghi đạt điều kiện |
| Công việc bảo trì | Việc cụ thể được giao cho nhân viên kỹ thuật thực hiện trong một kỳ định kỳ hoặc phát sinh từ kiểm tra tình trạng |
| Bản ghi kết quả bảo trì | Ghi nhận thiết bị, thời điểm, người thực hiện, hạng mục, nội dung, kết quả và tình trạng kỹ thuật sau khi thực hiện |
| Bảo trì theo tình trạng | Công việc phát sinh từ kết quả kiểm tra/quan sát thực tế, không nhất thiết gắn với kỳ định kỳ |
| Sửa chữa | Nghiệp vụ khắc phục hư hỏng đã phát sinh; được quản lý riêng tại FR-07 |
| Tình trạng kỹ thuật | Thuộc tính riêng của hồ sơ tài sản theo FR-01: UNKNOWN, GOOD, DEGRADED, BROKEN; không đồng nhất với trạng thái vòng đời |
| Quá hạn bảo trì | Kỳ bảo trì đã đến ngày hạn nhưng chưa có kết quả hoàn thành hợp lệ; không đồng nghĩa tài sản đã hư hỏng |
# 5. Quy trình nghiệp vụ
## 5.1. Thiết lập kế hoạch bảo trì định kỳ
Nhân viên kỹ thuật mở chức năng Quản lý bảo trì và chọn thiết bị cần lập kế hoạch. Hệ thống hiển thị mã tài sản, tên thiết bị, model, vị trí, đơn vị/người phụ trách và tình trạng kỹ thuật hiện tại trong phạm vi được phép xem

Nhân viên kỹ thuật nhập thông tin kế hoạch: tên/mục đích, thiết bị áp dụng, chu kỳ hoặc kỳ dự kiến, ngày bắt đầu, hạng mục/nội dung bảo trì và ghi chú cần thiết

Hệ thống kiểm tra tài sản hợp lệ, không RETIRED, đủ trường bắt buộc, chu kỳ nguyên dương và không có kế hoạch định kỳ chưa kết thúc khác

Nếu hợp lệ, hệ thống lưu kế hoạch, người lập và thời điểm lập; xác định kỳ bảo trì tiếp theo theo quy tắc kế hoạch

Hệ thống hiển thị kế hoạch và trạng thái ban đầu. Thiết bị chưa có kế hoạch phải được phân biệt với thiết bị có kế hoạch nhưng đã quá hạn

NVKT chỉ điều chỉnh kế hoạch theo quy tắc tại mục 16.2; không sửa kết quả hoặc lịch sử đã hoàn tất. Khi tạm dừng, hệ thống không sinh kỳ/công việc mới; các công việc đã sinh nhưng chưa bắt đầu được xử lý theo mục 16.3. Khi tiếp tục, lịch gốc được giữ nguyên và không sinh bù kỳ trong thời gian tạm dừng. Kế hoạch đã kết thúc không được mở lại.
## 5.2. Theo dõi kỳ hạn bảo trì
Hệ thống tính kỳ theo lịch cố định từ ngày bắt đầu áp dụng; kỳ đầu tiên bằng ngày bắt đầu cộng một chu kỳ. Hệ thống chạy tác vụ hằng ngày theo UTC+7, sinh công việc trước ngày đến hạn 7 ngày và chống sinh trùng. Quy tắc tính ngày, tháng, năm và xử lý ngày cuối tháng thực hiện theo mục 16.1.

Người có quyền xem danh sách thiết bị chưa đến hạn, sắp đến hạn, đến hạn và quá hạn; có thể lọc theo thiết bị, nhóm/loại, đơn vị/vị trí, người thực hiện, khoảng thời gian và trạng thái

Hệ thống hiển thị ngày đến hạn, kỳ tương ứng, kế hoạch liên quan và trạng thái thực hiện

Khi kỳ hoàn thành, cập nhật tiến độ; kỳ tiếp theo vẫn theo lịch cố định, không phụ thuộc ngày hoàn thành thực tế

Nếu kỳ đã quá hạn nhưng chưa hoàn thành, hệ thống giữ trạng thái quá hạn và phát sinh cảnh báo theo cấu hình; không tự đổi tình trạng kỹ thuật thành Hư hỏng
## 5.3. Bảo trì phát sinh theo tình trạng thiết bị
Nhân viên kỹ thuật kiểm tra thiết bị tại hiện trường hoặc trong quá trình theo dõi công việc

Nhân viên ghi nhận dấu hiệu/tình trạng quan sát được, ví dụ bụi bẩn, kết nối không ổn định, nhiệt độ bất thường theo thiết bị đo, cần vệ sinh hoặc kiểm tra bổ sung

Hệ thống lưu thông tin kiểm tra gắn với đúng hồ sơ tài sản; người ghi nhận và thời điểm được lưu tự động

NVKT tạo công việc phát sinh từ kiểm tra tình trạng, nhập hạng mục và hạn thực hiện; NVQLTS phân công NVKT

Nếu phát hiện hư hỏng cần khắc phục, nhân viên ghi nhận phát hiện và chuyển sang FR-07 – Quản lý sửa chữa. Không ghi nhận hoạt động sửa chữa như một kết quả bảo trì

Công việc phát sinh có lịch sử riêng, không thay thế hoặc dời kỳ định kỳ
## 5.4. Phân công và thực hiện công việc bảo trì
Hệ thống tự sinh công việc định kỳ trước hạn 7 ngày; NVKT tạo công việc phát sinh từ kết quả kiểm tra tình trạng. NVQLTS phân công/đổi người trước khi công việc bắt đầu và được hủy công việc chưa bắt đầu khi có lý do. Kỳ định kỳ vẫn tồn tại khi công việc bị hủy; việc tạo công việc thay thế thực hiện theo mục 16.4.

Công việc có thiết bị, hạng mục, hạn thực hiện; một NVKT chính phải được phân công trước khi bắt đầu

Nhân viên kỹ thuật được phân công xem thông tin thiết bị, kế hoạch/kỳ liên quan và nội dung cần thực hiện

Chỉ NVKT được phân công mới được chuyển công việc sang Đang thực hiện và cập nhật kết quả. Hệ thống chặn bắt đầu/tiếp tục khi tài sản có phiếu sửa chữa đang mở; hiển thị lý do chặn và giữ nguyên dữ liệu đã ghi nhận.

Nhân viên thực hiện các hạng mục bảo trì, ghi nhận nội dung đã làm, chỉ số/kết quả kiểm tra nếu có, vật tư/ghi chú nếu phạm vi cho phép và tình trạng kỹ thuật sau thực hiện

NVKT được phân công lưu kết quả từng lần; hệ thống kiểm tra trường bắt buộc, hạng mục và điều kiện hoàn thành theo mục 16.5. Không yêu cầu bước duyệt độc lập của NVQLTS.
## 5.5. Ghi nhận kết quả và hoàn thành kỳ bảo trì
Mỗi bản ghi kết quả phải xác định đúng tài sản, công việc/kỳ liên quan (nếu có), thời điểm thực hiện, người thực hiện, nội dung và kết quả

Kết quả có thể là Đạt yêu cầu; Cần theo dõi/thực hiện bổ sung; hoặc Phát hiện hư hỏng cần chuyển sửa chữa

Kỳ định kỳ chỉ được tính hoàn thành khi công việc liên quan có kết quả “Đạt yêu cầu”, tất cả hạng mục bắt buộc đã được ghi nhận hoàn tất và không còn nội dung cần bổ sung hoặc phát hiện hư hỏng chưa xử lý. Quy tắc chi tiết tại mục 16.5.

Nếu kết quả là “Cần theo dõi/thực hiện bổ sung”, hệ thống lưu bản ghi kết quả và nội dung tồn tại; công việc giữ trạng thái “Đang thực hiện”, kỳ chưa hoàn thành và NVKT tiếp tục xử lý trên cùng công việc. Mỗi lần gửi bổ sung phải lưu dấu vết, không ghi đè bản ghi trước.

Nếu phát hiện hư hỏng cần khắc phục, hệ thống lưu kết quả bảo trì và thông tin phát hiện, cung cấp liên kết/chuyển sang FR-07. Công việc bảo trì không được tự chuyển “Hoàn thành”; khi phiếu sửa chữa còn mở thì chặn bắt đầu/tiếp tục. Sau khi sửa chữa kết thúc, NVKT kiểm tra lại và ghi nhận kết quả bảo trì theo mục 16.5.

Hệ thống lưu lịch sử kết quả, người thực hiện và thời điểm; cập nhật tiến độ kỳ và xác định kỳ tiếp theo theo quy tắc đã chốt
## 5.6. Tra cứu lịch sử và tiến độ bảo trì
Người dùng có quyền chọn một thiết bị để xem kế hoạch, các kỳ bảo trì, các công việc phát sinh và lịch sử kết quả theo thời gian

Lịch sử thể hiện tối thiểu thời điểm, loại bảo trì, nội dung/hạng mục, người thực hiện, kết quả và vấn đề còn tồn tại

Hệ thống phân biệt rõ thiết bị chưa từng có lịch sử bảo trì với thiết bị có lịch nhưng chưa đến hạn hoặc đã quá hạn

Người có quyền theo dõi tiến độ có thể xem số kỳ theo kế hoạch, đã hoàn thành, đến hạn, quá hạn và còn tồn đọng trong khoảng thời gian được chọn
# 6. Yêu cầu chức năng (Functional Requirements)


| **Mã FR** | **Tên yêu cầu** | **Mô tả** | **Kết quả/điều kiện nghiệm thu** |
| --- | --- | --- | --- |
| FR06-01 | Thiết lập kế hoạch bảo trì định kỳ | Cho phép NVKT lập kế hoạch cho thiết bị, xác định chu kỳ/kỳ dự kiến, ngày bắt đầu và hạng mục bảo trì | Kế hoạch xác định được đúng thiết bị, chu kỳ/kỳ và thời điểm bắt đầu; không lưu nếu thiếu dữ liệu bắt buộc hoặc thiết bị không hợp lệ |
| FR06-02 | Điều chỉnh kế hoạch | Cho phép người có quyền điều chỉnh kỳ chưa thực hiện hoặc tạm dừng kế hoạch theo điều kiện | Kỳ đã hoàn tất và lịch sử cũ không bị thay đổi; hệ thống ghi nhận người sửa, thời điểm và nội dung thay đổi |
| FR06-03 | Theo dõi kỳ hạn | Xác định thiết bị chưa đến hạn, sắp đến hạn, đến hạn và quá hạn theo kế hoạch | Phân biệt thiết bị chưa có lịch với thiết bị quá hạn; ngày hạn và trạng thái khớp dữ liệu kế hoạch. Quá hạn không tự suy ra hư hỏng |
| FR06-04 | Phát sinh công việc bảo trì | Cho phép tạo công việc từ kỳ định kỳ hoặc từ kết quả kiểm tra tình trạng thực tế | Công việc gắn đúng tài sản; thể hiện nguồn phát sinh định kỳ hoặc theo tình trạng; không tạo trùng cho cùng một kỳ nếu đã có công việc hợp lệ |
| FR06-05 | Phân công công việc | Cho phép người có quyền phân công NVKT thực hiện công việc bảo trì | Người được phân công có tài khoản hoạt động và nằm trong phạm vi được cấp; lưu người phân công, người thực hiện và thời điểm |
| FR06-06 | Thực hiện và cập nhật tiến độ | Cho phép NVKT xem công việc được giao và cập nhật trạng thái thực hiện | Trạng thái phản ánh đúng tiến độ; người không được phân công/không có quyền không thể cập nhật |
| FR06-07 | Ghi nhận kết quả bảo trì | Cho phép NVKT ghi nhận thời điểm, nội dung, hạng mục, kết quả và tình trạng kỹ thuật sau bảo trì | Bản ghi gắn đúng thiết bị; có người thực hiện và thời điểm; không chấp nhận kết quả thiếu trường bắt buộc |
| FR06-08 | Hoàn thành kỳ bảo trì | Xác định một kỳ được hoàn thành khi kết quả đáp ứng điều kiện hoàn thành đã thiết lập | Một kỳ chỉ được tính hoàn thành một lần; kết quả chưa đạt hoặc còn tồn tại không tự động hoàn thành kỳ |
| FR06-09 | Chuyển phát hiện sang sửa chữa | Cho phép ghi nhận phát hiện hư hỏng trong quá trình bảo trì và chuyển sang FR-07 | Thông tin phát hiện gắn đúng tài sản; lịch sử bảo trì và lịch sử sửa chữa được phân biệt; không tự ghi nhận sửa chữa trong FR-06 |
| FR06-10 | Tra cứu lịch sử bảo trì | Cho phép xem các lần bảo trì của đúng tài sản theo trình tự thời gian | Hiển thị nội dung, người thực hiện, thời điểm, kết quả; khi chưa có dữ liệu phải thể hiện rõ chưa phát sinh lịch sử |
| FR06-11 | Theo dõi tiến độ kế hoạch | Tổng hợp số kỳ theo kế hoạch, hoàn thành, đến hạn, quá hạn và tồn đọng | Số liệu khớp với kế hoạch và kết quả; một bản ghi không được tính cho nhiều kỳ nếu không có căn cứ |
| FR06-12 | Thông báo bảo trì | Phát sinh thông báo sắp đến hạn, đến hạn, quá hạn và công việc được phân công theo quy tắc được duyệt | Đúng người nhận, đúng thiết bị/kỳ, không gửi trùng; nhấn thông báo phải kiểm tra lại quyền truy cập |
| FR06-13 | Kiểm soát quyền và phạm vi | Kiểm soát quyền xem kế hoạch, thực hiện, cập nhật kết quả và xem lịch sử theo vai trò/phạm vi | Backend kiểm tra quyền tại API và truy vấn; không truy cập được dữ liệu ngoài phạm vi dù biết URL hoặc mã tài sản |
| FR06-14 | Lưu dấu vết và tính nhất quán | Lưu người tạo, người phân công, người thực hiện, thời điểm và thay đổi trạng thái | Lịch sử đã hoàn tất không bị ghi đè; thao tác lỗi không tạo dữ liệu dở dang hoặc hoàn thành trùng |
# 7. Danh sách trường dữ liệu
## 7.1. Thông tin kế hoạch bảo trì


| **Trường** | **Mức độ** | **Ý nghĩa / quy tắc** |
| --- | --- | --- |
| Mã kế hoạch | Hệ thống | Định danh duy nhất; không cho phép trùng hoặc tái sử dụng |
| Tên kế hoạch | Bắt buộc | Tên dễ nhận biết, ví dụ “Bảo trì camera định kỳ” |
| Tài sản (asset_id) | Bắt buộc | Liên kết đúng hồ sơ FR-01; không lưu trùng thông tin nhận diện tài sản |
| Loại bảo trì | Bắt buộc | Chỉ định kỳ; bảo trì theo tình trạng là nguồn công việc phát sinh |
| Chu kỳ / đơn vị chu kỳ | Bắt buộc với định kỳ | Số nguyên dương; đơn vị ngày, tuần, tháng, năm |
| Ngày bắt đầu áp dụng | Bắt buộc | Ngày kế hoạch bắt đầu có hiệu lực |
| Ngày đến hạn tiếp theo | Hệ thống xác định | Tính theo quy tắc chu kỳ và kỳ đã hoàn thành; không nhập tùy ý nếu hệ thống đã có quy tắc |
| Hạng mục / nội dung bảo trì | Bắt buộc | Danh sách nội dung cần kiểm tra hoặc thực hiện; có thể là văn bản/checklist trong phiên bản đầu |
| Trạng thái kế hoạch | Hệ thống / người có quyền | Đang áp dụng, Tạm dừng, Kết thúc; theo mục 5.1 |
| Người lập / thời điểm lập | Hệ thống | Lưu tài khoản và thời điểm tạo |
| Người cập nhật / thời điểm cập nhật | Hệ thống | Lưu dấu vết mỗi lần điều chỉnh kế hoạch |
## 7.2. Thông tin công việc / kỳ bảo trì


| **Trường** | **Mức độ** | **Ý nghĩa / quy tắc** |
| --- | --- | --- |
| Mã công việc / mã kỳ | Hệ thống | Định danh duy nhất cho từng công việc hoặc kỳ bảo trì |
| Nguồn phát sinh | Bắt buộc | Từ kế hoạch định kỳ hoặc từ kiểm tra tình trạng |
| Kế hoạch / kỳ liên quan | Có điều kiện | Bắt buộc nếu công việc phát sinh từ kế hoạch; không bắt buộc với bảo trì theo tình trạng |
| Tài sản (asset_id) | Bắt buộc | Liên kết đúng một hồ sơ tài sản |
| Ngày dự kiến / hạn thực hiện | Bắt buộc theo loại | Dùng để theo dõi tiến độ và quá hạn |
| Nhân viên kỹ thuật được phân công | Bắt buộc trước khi thực hiện | Tài khoản hoạt động và thuộc phạm vi quyền |
| Trạng thái công việc | Hệ thống cập nhật | Chưa phân công, Đã phân công, Đang thực hiện, Hoàn thành, Đã hủy |
| Lý do / ghi chú | Có điều kiện | Lý do bảo trì phát sinh, điều chỉnh, hủy hoặc tồn tại cần theo dõi |
## 7.3. Thông tin kết quả bảo trì


| **Trường** | **Mức độ** | **Ý nghĩa / quy tắc** |
| --- | --- | --- |
| Mã bản ghi | Hệ thống | Định danh duy nhất cho một lần thực hiện bảo trì |
| Tài sản / công việc / kỳ | Bắt buộc | Liên kết đúng tài sản và kỳ/công việc liên quan nếu có |
| Thời điểm thực hiện | Bắt buộc | Thời gian thực tế; lưu theo UTC, hiển thị UTC+7 |
| Người thực hiện | Hệ thống / phân công | Tài khoản NVKT thực hiện; không nhập thay người khác nếu không có quyền |
| Hạng mục đã thực hiện | Bắt buộc | Ghi rõ các nội dung đã kiểm tra, vệ sinh, bảo dưỡng |
| Chỉ số / kết quả kiểm tra | Có điều kiện | Ghi nhận giá trị đo hoặc kết quả quan sát nếu hạng mục yêu cầu |
| Kết quả | Bắt buộc | Đạt yêu cầu; Cần theo dõi/thực hiện bổ sung; Phát hiện hư hỏng cần chuyển sửa chữa |
| Tình trạng kỹ thuật sau bảo trì | Bắt buộc theo quy tắc | Sử dụng giá trị FR-01: UNKNOWN, GOOD, DEGRADED, BROKEN; chỉ cập nhật khi có căn cứ kiểm tra và quyền |
| Nội dung tồn tại / đề xuất | Có điều kiện | Bắt buộc khi kết quả cần theo dõi, bổ sung hoặc phát hiện hư hỏng |
| Tệp đính kèm | Ngoài phạm vi MVP | Không hỗ trợ tệp đính kèm trong MVP |
# 8. Quy tắc nghiệp vụ (Business Rules)


| **Mã BR** | **Tên quy tắc** | **Nội dung** |
| --- | --- | --- |
| BR06-01 | Phạm vi thiết bị | Chỉ quản lý bảo trì đối với tài sản/thiết bị thuộc phạm vi nội bộ GTel OTS và có hồ sơ hợp lệ trong FR-01 |
| BR06-02 | Tách bảo trì và sửa chữa | Bảo trì và sửa chữa là hai nghiệp vụ riêng. Hư hỏng cần khắc phục được chuyển sang FR-07; không ghi nhận nội dung sửa chữa như một lần bảo trì định kỳ |
| BR06-03 | Bảo trì định kỳ | Kế hoạch định kỳ phải xác định thiết bị, chu kỳ/kỳ dự kiến, thời điểm bắt đầu và nội dung/hạng mục |
| BR06-04 | Bảo trì theo tình trạng | Chỉ phát sinh từ kết quả kiểm tra/quan sát hoặc chỉ số do người có quyền ghi nhận; hệ thống không tự suy ra tình trạng nếu chưa có dữ liệu |
| BR06-05 | Không có lịch khác quá hạn | Thiết bị chưa có kế hoạch bảo trì phải được phân biệt với thiết bị có kế hoạch nhưng kỳ hiện tại đã quá hạn |
| BR06-06 | Tính kỳ hạn | Lịch cố định từ ngày bắt đầu cộng n chu kỳ; ngày không tồn tại lấy cuối tháng; không dời lịch theo ngày hoàn thành |
| BR06-07 | Điều chỉnh kế hoạch | Chỉ điều chỉnh kỳ chưa thực hiện theo quyền; không sửa hoặc xóa kết quả và lịch sử của kỳ đã hoàn tất |
| BR06-08 | Hoàn thành kỳ | Một kỳ chỉ được tính hoàn thành khi có bản ghi kết quả hợp lệ và đáp ứng điều kiện hoàn thành đã xác định |
| BR06-09 | Không hoàn thành mặc định | Kết quả còn tồn tại hoặc cần thực hiện bổ sung không được tự động tính hoàn thành kỳ |
| BR06-10 | Không suy diễn hư hỏng | Thiết bị đến hạn/quá hạn bảo trì không mặc định là hư hỏng; chỉ cập nhật condition_status khi có kết quả kiểm tra có căn cứ |
| BR06-11 | Tình trạng kỹ thuật độc lập | condition_status (UNKNOWN, GOOD, DEGRADED, BROKEN) độc lập với lifecycle_status; bảo trì không tự thay đổi trạng thái vòng đời |
| BR06-12 | Chuyển sửa chữa | Khi phát hiện hư hỏng cần khắc phục, ghi nhận phát hiện và chuyển sang FR-07; lịch sử bảo trì vẫn được lưu riêng |
| BR06-13 | Không ghi trùng kỳ | Một kỳ không được có nhiều kết quả hoàn thành hợp lệ; gửi lặp hoặc xử lý đồng thời không tạo hoàn thành trùng |
| BR06-14 | Phân quyền và phạm vi | NVKT chỉ xem/thực hiện trong phạm vi được cấp; NQL xem theo phạm vi được cấp; Admin không mặc định có quyền nghiệp vụ. Backend kiểm tra quyền tại API |
| BR06-15 | Lịch sử bất biến | Bản ghi bảo trì đã hoàn tất không bị xóa hoặc ghi đè; nếu cần điều chỉnh phải có cơ chế lưu dấu vết và quyền phù hợp |
| BR06-16 | Thông báo | Theo mục 13; gửi một lần mỗi mốc và người nhận |
| BR06-17 | Tài sản ngừng sử dụng | Thu hồi giữ kế hoạch; ngừng sử dụng kết thúc kế hoạch, hủy việc chưa bắt đầu; việc đang làm phải được xử lý trước khi ngừng sử dụng |
| BR06-18 | Thời gian hệ thống | Thời điểm tạo, thực hiện, hoàn thành lưu theo UTC và hiển thị theo múi giờ Việt Nam UTC+7 |
# 9. Trạng thái và dữ liệu cần phân biệt
## 9.1. Trạng thái kỳ hạn


| **Trạng thái** | **Ý nghĩa** | **Quy tắc** |
| --- | --- | --- |
| Chưa đến hạn | Ngày đến hạn còn ở tương lai và chưa đến ngưỡng cảnh báo | Xác định theo kế hoạch đang áp dụng |
| Sắp đến hạn | Còn trong khoảng cảnh báo trước ngày đến hạn | Còn 1–7 ngày trước hạn |
| Đến hạn | Đã đến ngày phải thực hiện | Nếu chưa có kết quả hoàn thành hợp lệ thì kỳ vẫn còn tồn đọng |
| Quá hạn | Đã qua ngày đến hạn nhưng chưa hoàn thành hợp lệ | Không tự đổi tình trạng kỹ thuật sang Hư hỏng |
| Hoàn thành | Kết quả hợp lệ đáp ứng điều kiện hoàn thành kỳ | Kỳ được ghi nhận trong lịch sử; cập nhật kỳ tiếp theo theo quy tắc kế hoạch |
| Đã hủy / Không còn áp dụng | Kỳ hoặc kế hoạch bị hủy/tạm dừng theo quyền và lý do | Không xóa lịch sử kỳ đã hoàn tất |
## 9.2. Trạng thái công việc bảo trì


| **Trạng thái** | **Ý nghĩa** |
| --- | --- |
| Chưa phân công | Công việc đã được tạo nhưng chưa có NVKT thực hiện |
| Đã phân công | Đã xác định người thực hiện, chưa bắt đầu |
| Đang thực hiện | NVKT đã bắt đầu công việc |
| Hoàn thành | Đã ghi nhận kết quả hợp lệ và đáp ứng điều kiện hoàn thành |
| Hủy | Công việc không tiếp tục thực hiện; phải lưu lý do và người/thời điểm hủy |
## 9.3. Kết quả bảo trì


| **Kết quả** | **Ý nghĩa / xử lý** |
| --- | --- |
| Đạt yêu cầu | Các hạng mục cần thiết đã hoàn thành, kết quả kiểm tra đáp ứng tiêu chí. Có thể hoàn thành kỳ nếu thỏa điều kiện |
| Cần theo dõi / thực hiện bổ sung | Còn hạng mục hoặc vấn đề cần xử lý tiếp; không tự động tính hoàn thành kỳ |
| Phát hiện hư hỏng cần sửa chữa | Ghi nhận phát hiện và chuyển sang FR-07; không gộp kết quả sửa chữa vào bản ghi bảo trì |
## 9.4. Phân biệt trạng thái tài sản và trạng thái bảo trì


| **Dữ liệu** | **Ví dụ** | **Ý nghĩa** |
| --- | --- | --- |
| Trạng thái vòng đời (FR-01/02/03) | IN_STOCK, IN_USE, RETIRED | Thiết bị đang ở giai đoạn quản lý nào; FR-06 không tự thay đổi trạng thái này |
| Tình trạng kỹ thuật (FR-01) | UNKNOWN, GOOD, DEGRADED, BROKEN | Tình trạng kỹ thuật hiện tại; chỉ cập nhật khi có căn cứ kiểm tra hoặc nghiệp vụ tương ứng |
| Trạng thái kế hoạch/kỳ | Sắp đến hạn, Đến hạn, Quá hạn, Hoàn thành | Tiến độ so với kế hoạch bảo trì |
| Trạng thái công việc | Đã phân công, Đang thực hiện, Hoàn thành | Tiến độ thực hiện một công việc cụ thể |
| Kết quả bảo trì | Đạt yêu cầu, Cần bổ sung, Phát hiện hư hỏng | Kết quả chuyên môn của lần thực hiện |
# 10. Trường hợp hợp lệ, ngoại lệ và vấn đề cần thống nhất
## 10.1. Tình huống hợp lệ và không hợp lệ


| **Mã TC** | **Tình huống** | **Phân loại** | **Kết quả mong đợi** |
| --- | --- | --- | --- |
| TC06-01 | Tạo kế hoạch định kỳ đủ thiết bị, chu kỳ, ngày bắt đầu và hạng mục | Hợp lệ | Lưu kế hoạch; xác định kỳ đầu tiên; lưu người lập và thời điểm |
| TC06-02 | Tạo kế hoạch thiếu thiết bị hoặc chu kỳ | Không hợp lệ | Không lưu; chỉ rõ trường bắt buộc |
| TC06-03 | Thiết bị chưa có kế hoạch bảo trì | Hợp lệ | Hiển thị “Chưa có kế hoạch”, không hiển thị nhầm là “Quá hạn” |
| TC06-04 | Thiết bị có kế hoạch và chưa đến hạn | Hợp lệ | Hiển thị ngày đến hạn và trạng thái chưa đến hạn |
| TC06-05 | Thiết bị đến hạn nhưng chưa có kết quả | Hợp lệ / cần xử lý | Hiển thị Đến hạn; không tự đánh dấu hoàn thành hoặc hư hỏng |
| TC06-06 | Thiết bị quá hạn chưa thực hiện | Hợp lệ / cảnh báo | Hiển thị Quá hạn; phát sinh cảnh báo theo quy tắc; không tự đổi condition_status |
| TC06-07 | Điều chỉnh kỳ chưa thực hiện | Hợp lệ nếu có quyền | Cập nhật kỳ tương lai; giữ nguyên các kỳ/kết quả đã hoàn tất |
| TC06-08 | Điều chỉnh hoặc xóa kết quả kỳ đã hoàn tất | Không được phép | Từ chối hoặc yêu cầu quy trình điều chỉnh có lưu dấu vết; không ghi đè lịch sử |
| TC06-09 | NVKT kiểm tra và phát hiện cần vệ sinh/bảo dưỡng | Hợp lệ | Ghi nhận tình trạng kiểm tra và tạo công việc bảo trì phát sinh |
| TC06-10 | NVKT kiểm tra và phát hiện hư hỏng cần sửa chữa | Chuyển FR-07 | Lưu phát hiện và chuyển quy trình sửa chữa; không ghi nhận sửa chữa như bảo trì |
| TC06-11 | NVKT ghi kết quả bảo trì đầy đủ, đạt yêu cầu | Hợp lệ | Lưu bản ghi, cập nhật lịch sử và hoàn thành kỳ nếu đáp ứng điều kiện |
| TC06-12 | Kết quả còn hạng mục cần bổ sung | Chưa hoàn thành | Lưu nội dung tồn tại; kỳ không được tính hoàn thành |
| TC06-13 | Gửi kết quả hoàn thành lặp nhiều lần | Không hợp lệ lần lặp | Không tạo nhiều bản ghi hoàn thành hoặc tính một kỳ nhiều lần |
| TC06-14 | Người dùng ngoài phạm vi mở trực tiếp URL kế hoạch | Không được phép | Backend từ chối; không trả dữ liệu kế hoạch/kết quả |
| TC06-15 | Tài sản đã ngừng sử dụng nhưng còn kế hoạch đang áp dụng | Cần xử lý theo quy tắc | Không phát sinh kỳ mới; giữ lịch sử và yêu cầu xử lý kế hoạch còn mở |
| TC06-16 | Không có lịch sử bảo trì | Hợp lệ | Hiển thị rõ chưa phát sinh lịch sử; không hiển thị danh sách rỗng gây hiểu nhầm |
| TC06-17 | Một bản ghi được gán nhầm sang tài sản khác | Không hợp lệ | Không lưu nếu asset_id không đúng hoặc người dùng không có quyền với tài sản |
| TC06-18 | Lỗi mạng/lỗi máy chủ khi lưu kết quả | Lỗi hệ thống | Thông báo thất bại; không tạo bản ghi hoặc trạng thái hoàn thành dở dang |
| TC06-19 | Một lần bảo trì được đề nghị tính cho nhiều kỳ | Cần căn cứ | Không tự tính nhiều kỳ; chỉ chấp nhận nếu có quy tắc và phê duyệt nghiệp vụ rõ ràng |
| TC06-20 | Thông báo đến hạn gửi lặp | Không hợp lệ | Không tạo/gửi trùng thông báo cho cùng sự kiện và người nhận |
| TC06-21 | Hoàn thành muộn | Hợp lệ | Giữ lịch kỳ tiếp theo theo lịch gốc |
| TC06-22 | Tác vụ sinh kỳ chạy lặp | Hợp lệ | Không sinh trùng kỳ hoặc công việc |
| TC06-23 | Phiếu sửa chữa đang mở | Bị chặn | Không bắt đầu/tiếp tục bảo trì; giữ kỳ hạn |
| TC06-24 | Kết quả cần bổ sung | Hợp lệ | Giữ Đang thực hiện, lưu bản ghi riêng |
| TC06-25 | Hủy công việc định kỳ chưa bắt đầu | Hợp lệ | Giữ kỳ, cho tạo việc thay thế |
| TC06-26 | Tạm dừng rồi tiếp tục | Hợp lệ | Không sinh bù kỳ trong thời gian dừng |
## 10.2. Quyết định nghiệp vụ áp dụng


| **Mã** | **Chủ đề** | **Quy tắc áp dụng** | **Trạng thái** |
| --- | --- | --- | --- |
| A-01 | Phạm vi hình thức bảo trì | Bảo trì định kỳ và theo tình trạng do NVKT kiểm tra; không AI/IoT | Áp dụng |
| A-02 | Người lập kế hoạch | NVKT lập, sửa, tạm dừng và kết thúc kế hoạch; không qua phê duyệt | Áp dụng |
| A-03 | Cách sinh công việc đến hạn | Tự sinh công việc trước hạn 7 ngày; mỗi kỳ chỉ có một công việc chưa hủy; NVKT tạo công việc phát sinh | Áp dụng |
| A-04 | Cách tính kỳ tiếp theo | Lịch cố định từ ngày bắt đầu cộng n chu kỳ; ngày không tồn tại lấy cuối tháng; không dời lịch theo ngày hoàn thành | Áp dụng |
| A-05 | Ngưỡng “sắp đến hạn” | Cảnh báo trước 7 ngày theo lịch Việt Nam; không nhắc lặp hằng ngày | Áp dụng |
| A-06 | Checklist bảo trì | Checklist do NVKT nhập theo thiết bị; lưu bản chụp hạng mục tại thời điểm sinh công việc | Áp dụng |
| A-07 | Xác nhận hoàn thành | NVKT được giao tự ghi kết quả và hoàn thành khi đủ điều kiện; không duyệt độc lập | Áp dụng |
| A-08 | Nhiều nhân viên kỹ thuật | Một NVKT chịu trách nhiệm chính mỗi công việc | Áp dụng |
| A-09 | Tài sản đang sửa chữa | Cho lập kế hoạch nhưng chặn bắt đầu hoặc tiếp tục bảo trì khi phiếu sửa chữa đang mở; giữ kỳ hạn | Áp dụng |
| A-10 | Kết quả bảo trì theo tình trạng | Bảo dưỡng nếu chỉ cần chăm sóc phòng ngừa; chuyển FR-07 nếu cần khắc phục hư hỏng; không suy diễn từ mã tình trạng | Áp dụng |
| A-11 | Người nhận thông báo | Theo ma trận thông báo mục 13; chỉ gửi cho tài khoản có quyền và phạm vi liên quan | Áp dụng |
| A-12 | Tài sản ngừng sử dụng/thu hồi | Thu hồi giữ kế hoạch; ngừng sử dụng kết thúc kế hoạch, hủy việc chưa bắt đầu; việc đang làm phải được xử lý trước khi ngừng sử dụng | Áp dụng |
# 11. UI/UX, Dev và Tester


| **Nhóm** | **Đầu vào cần có** | **Đầu ra mong đợi** |
| --- | --- | --- |
| UI/UX | Quy trình lập kế hoạch; theo dõi kỳ hạn; danh sách công việc; ghi nhận kết quả; lịch sử; quyền và trạng thái | Màn hình danh sách kế hoạch; tạo/chỉnh sửa kế hoạch; lịch bảo trì; danh sách công việc; chi tiết công việc; form ghi nhận kết quả; lịch sử theo tài sản; trạng thái loading/empty/error và hiển thị theo quyền |
| Backend/API | Quy tắc chu kỳ; mô hình kế hoạch/kỳ/công việc/kết quả; trạng thái; quyền; cách sinh kỳ; quy tắc chống trùng | API CRUD kế hoạch theo quyền; API danh sách kỳ đến hạn/quá hạn; API tạo/phân công/cập nhật công việc; API ghi nhận kết quả; API lịch sử/tiến độ; xử lý transaction, audit log và thông báo |
| Frontend | Figma, API contract, trạng thái và quy tắc hiển thị | Giao diện kế hoạch, lịch, công việc, form kết quả; bộ lọc; cảnh báo; kiểm soát thao tác theo quyền; hiển thị đúng trạng thái và thông báo lỗi |
| Tester | FR/BR/AC; ma trận quyền; quy tắc tính kỳ; trạng thái công việc/kết quả; dữ liệu mẫu thiết bị | Test Scenario/Test Case cho lập và sửa kế hoạch, tính kỳ, đến hạn/quá hạn, bảo trì theo tình trạng, ghi kết quả, chuyển sửa chữa, lịch sử, tiến độ, phân quyền, gửi thông báo và lỗi đồng thời |
| BA/PO | Quyết định mục 10.2 và phân quyền mục 12 | Đồng bộ FR-06 và FR-07; kiểm tra tiêu chí nghiệm thu |
## 11.1. Nguyên tắc giao diện đề xuất
Danh sách bảo trì cần phân biệt rõ kế hoạch, kỳ đến hạn và công việc thực tế; không dùng một trạng thái chung cho cả ba đối tượng

Bộ lọc tối thiểu: mã/tên tài sản, loại bảo trì, người thực hiện, trạng thái kỳ hạn, trạng thái công việc và khoảng thời gian

Màn hình chi tiết cần hiển thị thông tin tài sản lấy từ FR-01, không tạo bản sao có thể gây sai lệch thông tin hiện tại

Form kết quả phải thể hiện rõ hạng mục đã thực hiện, kết quả, tình trạng kỹ thuật sau kiểm tra và nội dung còn tồn tại

Khi phát hiện hư hỏng, giao diện cung cấp hướng xử lý/chuyển sang FR-07 theo phạm vi quyền; không gộp form sửa chữa vào form bảo trì

Thông báo sắp đến hạn/đến hạn/quá hạn phải có liên kết tới đúng kế hoạch hoặc công việc; khi mở vẫn kiểm tra quyền
## 11.2. Tài liệu và chức năng liên quan
FR-01 cung cấp hồ sơ tài sản và tình trạng kỹ thuật; FR-02/FR-03 cung cấp thông tin phân bổ, bàn giao, điều chuyển, thu hồi và trạng thái vòng đời; FR-07 quản lý sửa chữa và lịch sử sửa chữa; Notification Module cung cấp chuông/thông báo dùng chung; QR Code hỗ trợ nhận diện và truy cập hồ sơ theo quyền

FR-06 không được tự cập nhật người phụ trách, đơn vị, vị trí hoặc trạng thái vòng đời thay cho FR-02/FR-03. Khi bảo trì làm thay đổi tình trạng kỹ thuật, chỉ cập nhật trường condition_status theo kết quả kiểm tra hợp lệ và quyền được cấp

**12. Ma trận phân quyền chức năng bảo trì**

Quy ước: C = tạo; R = xem; U = cập nhật; A = hoàn tất; — = không cấp. Quyền giới hạn theo phạm vi đơn vị/dự án/kho/tài sản được cấp

| **Chức năng** | **NVQLTS** | **NVKT** | **NPT** | **NQL** | **Admin** |
| --- | --- | --- | --- | --- | --- |
| Xem danh sách kế hoạch và kỳ hạn | R | R | R | R | — |
| Tạo kế hoạch bảo trì định kỳ | — | C | — | — | — |
| Chỉnh sửa/tạm dừng kế hoạch | — | U | — | — | — |
| Tạo công việc bảo trì phát sinh | — | C | — | — | — |
| Phân công/đổi NVKT thực hiện | C/U | — | — | — | — |
| Xem công việc được giao | R | R | R | R | — |
| Cập nhật tiến độ thực hiện | — | U | — | — | — |
| Ghi nhận kết quả bảo trì | — | C/U | — | — | — |
| Xác nhận hoàn thành kết quả | — | A | — | — | — |
| Xem lịch sử bảo trì | R | R | R | R | — |
| Xem tiến độ/báo cáo bảo trì | R | R | — | R | — |
| Quản lý cấu hình quyền hệ thống | — | — | — | — | C/U |
| Ghi nhận kiểm tra tình trạng | — | C | — | — | — |
| Hủy việc chưa bắt đầu | U | — | — | — | — |
| Chuyển phát hiện sang FR-07 | — | C | — | — | — |
NPT chỉ xem dữ liệu bảo trì của thiết bị đang được giao; không tạo yêu cầu hoặc ghi kết quả kỹ thuật. NVKT lập kế hoạch và tự hoàn thành công việc được giao; NVQLTS điều phối, không xác nhận kỹ thuật

** Admin không mặc định có quyền nghiệp vụ bảo trì chỉ vì là quản trị viên hệ thống. Nếu Admin kiêm nhiệm vai trò NVQLTS/NVKT thì quyền nghiệp vụ được cấp thông qua vai trò tương ứng

Ma trận mục 12 là căn cứ phân quyền FR-06; Dev ánh xạ permission code và data scope hiện có, kiểm tra tại từng API
## 12.1. Nguyên tắc kiểm soát quyền
Người dùng chỉ xem kế hoạch, công việc và lịch sử thuộc phạm vi dữ liệu được cấp

NVKT chỉ cập nhật tiến độ và kết quả công việc được phân công

NPT chỉ xem, không tạo yêu cầu hoặc sửa kết quả kỹ thuật

NQL mặc định chỉ xem và theo dõi; không tự động có quyền sửa, phân công hoặc xác nhận

Admin quản trị tài khoản, vai trò và cấu hình quyền; không mặc định được đọc hoặc chỉnh sửa dữ liệu nghiệp vụ

FE ẩn/hiện thao tác theo quyền để hỗ trợ trải nghiệm; BE vẫn phải xác thực và phân quyền độc lập

Truy cập trực tiếp URL/API, thay asset_id hoặc work_id không được vượt qua kiểm tra quyền và data scope
# 13. Quy trình và quy tắc thông báo bảo trì
Thông báo bảo trì sử dụng Notification Module dùng chung của hệ thống. FR-06 chỉ xác định các sự kiện bảo trì cần phát thông báo, người nhận dự kiến và đường dẫn điều hướng. Không xây dựng một module thông báo riêng trong FR-06

| **Mã** | **Sự kiện phát sinh** | **Người nhận** | **Điều kiện / nội dung thông báo** | **Điều hướng** |
| --- | --- | --- | --- | --- |
| NT-BT-01 | Sắp đến hạn | NVKT được giao; NVQLTS nếu chưa giao | Trước hạn 7 ngày, kỳ chưa hoàn thành | Chi tiết kỳ/kế hoạch bảo trì |
| NT-BT-02 | Đến hạn | NVKT được giao; NVQLTS nếu chưa giao | Ngày đến hạn, kỳ chưa hoàn thành | Chi tiết kỳ/công việc bảo trì |
| NT-BT-03 | Quá hạn | NVKT được giao, NVQLTS, NQL | Ngày sau hạn, kỳ chưa hoàn thành | Chi tiết kỳ/công việc quá hạn |
| NT-BT-04 | Được phân công | NVKT được giao | Sau khi lưu phân công | Chi tiết công việc bảo trì |
| NT-BT-05 | Thay đổi phân công | NVKT cũ và mới | Sau khi lưu thay đổi | Chi tiết công việc bảo trì |
| NT-BT-06 | Cần bổ sung | NVQLTS | Lưu kết quả cần bổ sung | Chi tiết kết quả bảo trì |
| NT-BT-07 | Hoàn thành | NVQLTS, NPT đang phụ trách | Công việc hoàn thành hợp lệ | Chi tiết công việc và kết quả |
| NT-BT-08 | Phát hiện hư hỏng | NVQLTS; người tiếp nhận theo FR-07 | Lưu phát hiện cần sửa chữa | Chi tiết phát hiện hoặc yêu cầu sửa chữa FR-07 |
## 13.1. Quy tắc chung về thông báo
Thông báo chỉ được tạo sau khi sự kiện nghiệp vụ tương ứng lưu thành công; không gửi khi giao dịch thất bại hoặc bị hủy

Mỗi thông báo phải gắn với người nhận cụ thể, loại sự kiện, đối tượng liên quan, thời điểm phát sinh và trạng thái đọc

Thông báo chỉ hiển thị trong chuông thông báo nội bộ của Web ở phạm vi Sprint hiện tại; email, SMS và push notification không nằm trong phạm vi nếu chưa được PO yêu cầu

Trạng thái thông báo tối thiểu: Chưa đọc và Đã đọc. Đánh dấu đã đọc không làm thay đổi trạng thái kế hoạch/công việc bảo trì

Nhấn thông báo điều hướng đến đúng kế hoạch, kỳ, công việc hoặc kết quả liên quan; hệ thống kiểm tra lại đăng nhập và quyền truy cập tại trang đích

Không hiển thị nội dung chi tiết tài sản cho người nhận không có quyền; nếu quyền đã bị thu hồi, hệ thống từ chối truy cập trang đích

Không tạo thông báo trùng cho cùng sự kiện, cùng đối tượng và cùng người nhận; cần có khóa chống trùng/idempotency phù hợp

Thông báo quá hạn không tự động tạo thêm công việc bảo trì và không tự động đổi tình trạng kỹ thuật của tài sản

Cảnh báo trước hạn 7 ngày, đến hạn và quá hạn gửi một lần mỗi mốc cho mỗi người nhận; không nhắc lặp hằng ngày

# 14. Bổ sung tình huống kiểm thử phân quyền và thông báo


| **Mã TC** | **Tình huống** | **Kết quả mong đợi** |
| --- | --- | --- |
| TC06-P01 | NVKT xem và cập nhật công việc được phân công trong phạm vi | Cho phép theo quyền; lưu người thực hiện và thời điểm |
| TC06-P02 | NVKT truy cập công việc không được phân công/ngoài phạm vi | Từ chối nếu không có quyền thay thế; không trả dữ liệu |
| TC06-P03 | NPT thử tạo yêu cầu bảo trì | Từ chối; NPT chỉ xem thiết bị được giao |
| TC06-P04 | NQL mở danh sách bảo trì ngoài phạm vi | Không hiển thị dữ liệu ngoài data scope |
| TC06-P05 | Admin không có vai trò nghiệp vụ mở chi tiết bảo trì | Không mặc định được truy cập dữ liệu nghiệp vụ |
| TC06-N01 | Kỳ vào ngưỡng sắp đến hạn | Tạo thông báo đúng người nhận đã cấu hình, có liên kết đúng kỳ |
| TC06-N02 | Kỳ đến hạn nhưng chưa hoàn thành | Tạo thông báo đến hạn; không tự đánh dấu hư hỏng |
| TC06-N03 | Kỳ quá hạn chưa hoàn thành | Tạo thông báo quá hạn theo quy tắc; không gửi trùng |
| TC06-N04 | Công việc được phân công cho NVKT | NVKT được phân công nhận thông báo sau khi lưu phân công thành công |
| TC06-N05 | Phân công bị thay đổi | Người nhận được cập nhật theo quy tắc; không tiếp tục gửi cho người đã bị gỡ nếu không còn liên quan |
| TC06-N06 | Người dùng nhấn thông báo nhưng quyền đã bị thu hồi | Trang đích từ chối truy cập; không tiết lộ thông tin tài sản/công việc |
| TC06-N07 | Người dùng đánh dấu thông báo đã đọc | Chỉ thay đổi trạng thái đọc; không thay đổi công việc bảo trì |
| TC06-N08 | Sự kiện nghiệp vụ lưu thất bại | Không phát sinh thông báo thành công |
| TC06-N09 | Sự kiện được gửi lặp do retry | Không tạo thông báo trùng cho cùng người nhận và đối tượng |
| TC06-N10 | Không có thông báo bảo trì | Hiển thị trạng thái danh sách rỗng; không báo lỗi |
# 15. Tổng hợp quyết định triển khai


| **STT** | **Nội dung cần chốt** | **Quyết định áp dụng** |
| --- | --- | --- |
| 1 | Vai trò lập kế hoạch | NVKT lập, sửa, tạm dừng và kết thúc kế hoạch; không qua phê duyệt |
| 2 | Vai trò phân công | NVQLTS phân công, đổi người và hủy công việc chưa bắt đầu |
| 3 | Vai trò xác nhận hoàn thành | NVKT được giao tự ghi kết quả và hoàn thành khi đủ điều kiện; không duyệt độc lập |
| 4 | Sinh công việc đến hạn | Tự sinh công việc trước hạn 7 ngày; mỗi kỳ chỉ có một công việc chưa hủy; NVKT tạo công việc phát sinh |
| 5 | Tính kỳ tiếp theo | Lịch cố định từ ngày bắt đầu cộng n chu kỳ; ngày không tồn tại lấy cuối tháng; không dời lịch theo ngày hoàn thành |
| 6 | Ngưỡng sắp đến hạn | Cảnh báo trước 7 ngày theo lịch Việt Nam; không nhắc lặp hằng ngày |
| 7 | Người nhận thông báo | Theo ma trận thông báo mục 13; chỉ gửi cho tài khoản có quyền và phạm vi liên quan |
| 8 | Bảo trì theo tình trạng | Checklist do NVKT nhập theo thiết bị; lưu bản chụp hạng mục tại thời điểm sinh công việc; Bảo dưỡng nếu chỉ cần chăm sóc phòng ngừa; chuyển FR-07 nếu cần khắc phục hư hỏng; không suy diễn từ mã tình trạng |
| 9 | Tài sản đang sửa chữa/ngừng sử dụng | Cho lập kế hoạch nhưng chặn bắt đầu hoặc tiếp tục bảo trì khi phiếu sửa chữa đang mở; giữ kỳ hạn; Thu hồi giữ kế hoạch; ngừng sử dụng kết thúc kế hoạch, hủy việc chưa bắt đầu; việc đang làm phải được xử lý trước khi ngừng sử dụng |
| 10 | Ánh xạ AUTH-01 | Phân quyền FR-06 theo mục 12; Dev ánh xạ permission code và data scope hiện có |
# 16. Quy tắc triển khai chi tiết và làm rõ nghiệp vụ
## 16.1. Quy tắc tính chu kỳ và ngày đến hạn
a) Ngày bắt đầu áp dụng là mốc gốc của toàn bộ kế hoạch. Kỳ thứ k có ngày đến hạn được tính từ ngày bắt đầu cộng k lần chu kỳ (k bắt đầu từ 1); không lấy ngày hoàn thành thực tế làm mốc cộng chu kỳ.

b) Chu kỳ ngày/tuần: cộng đúng số ngày hoặc số tuần theo lịch. Chu kỳ tháng/năm: tính trực tiếp từ ngày gốc cho từng kỳ, không cộng dồn từ ngày đã bị điều chỉnh về cuối tháng.

c) Nếu ngày gốc không tồn tại trong tháng đích, dùng ngày cuối cùng của tháng đích cho kỳ đó. Ví dụ: ngày gốc 31/01, chu kỳ 1 tháng: kỳ 1 là 28/02 (hoặc 29/02 năm nhuận), kỳ 2 là 31/03, kỳ 3 là 30/04. Việc rút ngắn ngày trong một kỳ không làm thay đổi ngày gốc của các kỳ sau.

d) Ngày đến hạn là ngày lịch Việt Nam (UTC+7). Kỳ được xem là đến hạn trong toàn bộ ngày đến hạn; chỉ chuyển quá hạn từ 00:00 ngày kế tiếp nếu chưa có kết quả hoàn thành hợp lệ.

e) Trạng thái kỳ hạn: Chưa đến hạn khi còn hơn 7 ngày; Sắp đến hạn khi còn từ 1 đến 7 ngày; Đến hạn trong ngày đến hạn; Quá hạn từ ngày kế tiếp đến khi hoàn thành hợp lệ; Hoàn thành khi đạt điều kiện tại mục 16.5. Tác vụ ngày chạy theo UTC+7 và phải xử lý idempotent để không sinh kỳ/công việc hoặc thông báo trùng.
## 16.2. Điều chỉnh kế hoạch
a) Chỉ NVKT có quyền mới được điều chỉnh kế hoạch. Mọi thay đổi phải lưu người cập nhật, thời điểm, giá trị trước/sau và lý do; không sửa hoặc xóa bản ghi kết quả đã hoàn tất.

b) Kỳ đã đến hạn, đang thực hiện hoặc đã hoàn thành không được thay đổi ngày đến hạn, chu kỳ hay hạng mục đã chốt của chính kỳ đó. Kỳ tương lai chưa bắt đầu mới được điều chỉnh.

c) Khi thay đổi chu kỳ/ngày bắt đầu/hạng mục, thay đổi có hiệu lực từ kỳ tương lai chưa bắt đầu gần nhất. Kỳ đã sinh công việc nhưng công việc chưa bắt đầu được cập nhật theo kế hoạch mới và phải lưu dấu vết thay đổi; công việc đang thực hiện không bị thay đổi hồi tố. Nếu không thể cập nhật an toàn, hệ thống từ chối và yêu cầu xử lý công việc hiện tại trước.

d) Sau điều chỉnh, hệ thống tính lại các kỳ tương lai từ ngày gốc hiệu lực mới; không tạo lại kỳ đã hoàn thành, không tạo trùng kỳ và không thay đổi lịch sử.
## 16.3. Tạm dừng và tiếp tục kế hoạch
a) Khi tạm dừng, hệ thống ghi nhận thời điểm và lý do; không sinh kỳ mới và không gửi cảnh báo cho các kỳ có ngày đến hạn nằm trong khoảng thời gian tạm dừng.

b) Công việc đã sinh nhưng chưa bắt đầu được chuyển sang trạng thái Hủy do kế hoạch tạm dừng, lưu lý do và dấu vết; kỳ tương ứng được đánh dấu không áp dụng trong thời gian tạm dừng, không tính là hoàn thành hoặc quá hạn.

c) Công việc đang thực hiện phải được xử lý/ghi nhận kết quả trước khi tạm dừng có hiệu lực; không tự động hủy hoặc xóa kết quả đã ghi nhận.

d) Khi tiếp tục, hệ thống giữ ngày gốc và chu kỳ ban đầu, bỏ qua các kỳ rơi trong khoảng tạm dừng và chọn kỳ kế tiếp có ngày đến hạn sau ngày tiếp tục. Không sinh bù các kỳ đã bỏ qua; hiển thị rõ khoảng thời gian tạm dừng trong lịch sử kế hoạch.
## 16.4. Hủy và tạo công việc thay thế
a) Chỉ NVQLTS được hủy công việc chưa bắt đầu; bắt buộc nhập lý do. Không cho hủy công việc đang thực hiện hoặc đã hoàn thành bằng thao tác hủy thông thường.

b) Hủy công việc định kỳ không hủy kỳ bảo trì. Sau khi hủy thành công, hệ thống cho phép NVQLTS tạo một công việc thay thế cho đúng kỳ đó; công việc thay thế giữ nguyên tài sản, kỳ, ngày đến hạn và hạng mục của kỳ, trừ khi người có quyền điều chỉnh theo mục 16.2.

c) Tại cùng một thời điểm, mỗi kỳ chỉ có tối đa một công việc chưa hủy. Hệ thống không tự sinh công việc thay thế lặp lại; việc thay thế phải được kích hoạt từ thao tác hợp lệ của NVQLTS hoặc quy trình tự động đã được xác định rõ.

d) Công việc phát sinh theo tình trạng không gắn kỳ định kỳ; hủy công việc phát sinh không tạo kỳ định kỳ thay thế.
## 16.5. Điều kiện ghi nhận kết quả và hoàn thành công việc/kỳ
a) Khi lưu kết quả, hệ thống bắt buộc xác định công việc/tài sản, người thực hiện từ tài khoản đăng nhập, thời điểm thực hiện, nội dung/hạng mục đã làm và kết quả. Hạng mục có chỉ số đo thì bắt buộc nhập chỉ số; hạng mục không yêu cầu đo thì không bắt buộc.

b) Kết quả “Đạt yêu cầu”: chỉ được chọn khi toàn bộ hạng mục bắt buộc của công việc đã hoàn tất và không còn tồn tại cần xử lý. Khi lưu thành công, công việc chuyển Hoàn thành. Nếu là công việc định kỳ, kỳ liên quan chuyển Hoàn thành.

c) Kết quả “Cần theo dõi/thực hiện bổ sung”: bắt buộc nhập nội dung tồn tại/việc cần bổ sung; hệ thống lưu bản ghi, giữ công việc Đang thực hiện và kỳ chưa hoàn thành. NVKT tiếp tục cập nhật trên cùng công việc; mỗi lần ghi nhận phải có lịch sử riêng.

d) Kết quả “Phát hiện hư hỏng cần chuyển sửa chữa”: bắt buộc mô tả phát hiện; hệ thống lưu kết quả và liên kết thông tin sang FR-07. Công việc bảo trì giữ trạng thái Đang thực hiện/đang bị chặn, kỳ chưa hoàn thành. Chỉ tiếp tục sau khi phiếu sửa chữa liên quan đóng và NVKT thực hiện kiểm tra lại; không tự động coi sửa chữa là hoàn thành bảo trì.

e) Công việc bảo trì phát sinh theo tình trạng không làm thay đổi trạng thái kỳ định kỳ và không được dùng để hoàn thành kỳ định kỳ, trừ khi có liên kết kỳ cụ thể được tạo từ nghiệp vụ định kỳ.

f) Tình trạng kỹ thuật sau bảo trì là trường riêng theo FR-01. NVKT chỉ cập nhật khi có căn cứ kiểm tra và quyền; hệ thống không tự suy ra GOOD/DEGRADED/BROKEN từ kết quả bảo trì hoặc trạng thái đến hạn/quá hạn. Không thay đổi trạng thái vòng đời tài sản.

g) Chống gửi lặp: cùng một yêu cầu lưu được gửi lại do retry không tạo nhiều bản ghi hoàn thành hoặc hoàn thành kỳ nhiều lần. Nếu lưu thất bại, không cập nhật công việc/kỳ sang Hoàn thành và không phát thông báo thành công.
## 16.6. Quy tắc người nhận và thời điểm thông báo
a) Tại mốc trước hạn 7 ngày: gửi NVKT được phân công; nếu chưa có người được phân công thì gửi NVQLTS phụ trách phạm vi. Tại ngày đến hạn: áp dụng cùng quy tắc người nhận.

b) Từ ngày quá hạn: gửi NVKT được phân công, NVQLTS và NQL có quyền theo dõi trong phạm vi. Mỗi mốc chỉ gửi một lần cho mỗi người nhận; không gửi lặp hằng ngày.

c) Khi phân công/thay đổi người thực hiện, chỉ gửi thông báo phân công sau khi lưu thành công. Người mới nhận thông báo; người cũ chỉ nhận thông báo thay đổi theo sự kiện và không nhận cảnh báo thời hạn tiếp theo nếu đã bị gỡ khỏi công việc.

d) Nếu người nhận không còn tài khoản hoạt động hoặc không còn quyền/phạm vi liên quan tại thời điểm gửi, không gửi cho người đó. Mở liên kết thông báo luôn kiểm tra lại quyền tại thời điểm truy cập.
## 16.7. Điều kiện chặn do tài sản đang sửa chữa/ngừng sử dụng
a) Tài sản có phiếu sửa chữa đang mở: vẫn được xem kế hoạch và lịch sử; không cho bắt đầu hoặc tiếp tục công việc bảo trì. Khi phiếu sửa chữa đóng, NVKT được phân công kiểm tra lại và tiếp tục công việc nếu kế hoạch/công việc còn hiệu lực.

b) Thu hồi tài sản không tự kết thúc kế hoạch bảo trì; kế hoạch được giữ để theo dõi. Ngừng sử dụng: kết thúc kế hoạch, hủy công việc chưa bắt đầu và lưu lý do; công việc đang thực hiện phải được xử lý trước khi hoàn tất nghiệp vụ ngừng sử dụng.

c) Tài sản RETIRED không được tạo kế hoạch mới hoặc sinh kỳ/công việc mới.
## 16.8. Nguyên tắc triển khai và kiểm thử
a) Backend là nguồn xác định kỳ hạn, sinh công việc, trạng thái, quyền và người nhận thông báo. Frontend chỉ hiển thị dữ liệu/trạng thái Backend trả về, không tự tính khác quy tắc.

b) Mọi thao tác tạo/sửa/tạm dừng/tiếp tục/hủy/phân công/ghi kết quả phải lưu người thao tác, thời điểm và dữ liệu thay đổi phù hợp; các cập nhật liên quan phải thực hiện nhất quán, tránh lưu dở dang.

c) Tester phải có dữ liệu kiểm thử cho ngày cuối tháng, năm nhuận, chạy tác vụ lặp, hoàn thành muộn, tạm dừng/tiếp tục, thay đổi chu kỳ, hủy và thay thế công việc, gửi kết quả lặp, người nhận bị thu hồi quyền và tài sản đang sửa chữa/ngừng sử dụng.

d) Các quy tắc tại mục 16 là phần bổ sung có hiệu lực cùng FR-06 v0.4; nếu có nội dung cũ diễn đạt khác, áp dụng nội dung chi tiết tại mục 16.
