# Handoff Frontend — thông báo cá nhân

Contract: [Notification API](NOTIFICATION-API.md), [OpenAPI](openapi.yaml). Backend REST triển khai STEP 04; ba ALLOCATION events tích hợp STEP 05, sáu TRANSFER/RECOVERY events tích hợp và kiểm chứng local STEP 06. **Frontend chưa sửa/tích hợp, không FE_APPROVED**. ALLOCATION pending sau create SUBMIT/default hoặc submit DRAFT; Movement pending sau deliver DRAFT. Result sau receipt thành công nếu recipient đủ eligibility. Không backfill lịch sử hoặc chứng nhận shared deployment.

Bản bàn giao STEP 08 theo [scope realignment](../reports/SPRINT-5-NOTIFICATION-DECISION-LOG.md): [final review](../reports/SPRINT-5-NOTIFICATION-FINAL-REVIEW.md), [event/quyền](NOTIFICATION-EVENT-AUTHORIZATION-MATRIX.md), [coverage](NOTIFICATION-TEST-COVERAGE.md), [runbook](NOTIFICATION-DEPLOYMENT.md). Các ví dụ dưới là hướng dẫn tích hợp, không phải source Frontend đã triển khai hoặc FE approval.

## Bốn lời gọi

| Hành động | Request | Đọc kết quả |
| --- | --- | --- |
| Danh sách | GET `/api/notifications?page=1&limit=20&status=ALL` | `data[]`, root `pagination` |
| Badge chưa đọc | GET `/api/notifications/unread-count` | `data.unreadCount` number |
| Đọc một | PATCH `/api/notifications/{id}/read`, **không body** | `data.id`, `data.readAt` |
| Đọc tất cả | PATCH `/api/notifications/read-all`, **không body** | `data.updatedCount` number |

Tất cả gửi Bearer access token từ phiên đã xác thực. Không gửi userId/recipientId hoặc identity header tùy biến; Backend resolve current user, kể cả ADMIN. Không cần notification permission hoặc asset.read để mở inbox. Không gửi `{}` cho PATCH.

List response không có message bắt buộc: `{success:true,data:NotificationDto[],pagination:{page,limit,total,totalPages}}`. Ba response còn lại có message và data object. Error theo helper chung: `{success:false,message,error:{code,field,details}}`, field/details hiện có thể null. Không lấy `error.message` làm nguồn message mới.

DTO có đúng: `id`, `eventType`, `title`, `message`, `referenceType`, `referenceId`, `readAt`, `createdAt`. IDs là BIGINT decimal strings, không parse Number; timestamp UTC ISO. Unread iff `readAt === null`; UI có thể derive boolean cục bộ để render, không yêu cầu Backend thêm isRead.

## Khác biệt với mock hiện có

Đối chiếu read-only `src/components/notifications/notificationMockData.ts`, `NotificationBell.tsx`, `src/app/notifications/page.tsx`:

| Mock/UI hiện tại | Backend contract thực |
| --- | --- |
| id như TB-001 | Positive BIGINT string, có thể vượt Number.MAX_SAFE_INTEGER |
| type handover/transfer/maintenance/inventory/system | eventType đầy đủ; chín ALLOCATION/TRANSFER/RECOVERY events đã BUSINESS_APPROVED, triển khai/kiểm chứng local |
| isRead và read IDs trong localStorage `hkdn_notification_read_ids` | readAt persisted server; server là nguồn quyết định trạng thái đọc theo tài khoản |
| href tùy chọn | Không href; điều hướng nội bộ từ allowlist event/reference |
| Filter lowercase all/read/unread | Map sang ALL/READ/UNREAD trước gửi |
| Search title/message/ID và paginate client, PAGE_SIZE=8 | API chỉ page/limit/status; chưa có search. Có thể chọn limit=8 hợp contract, nhưng filter/search client trên một page không phải tìm toàn inbox |
| totalPages ép ít nhất 1 | Backend inbox rỗng totalPages=0; UI xử lý empty state |
| Badge đếm từ toàn bộ mock array | Dùng unread-count của current user, độc lập page/filter |

Không sửa các file trên trong STEP 04 hoặc thêm field Backend để giữ nguyên mock.

## Ví dụ gọi API từ Frontend

Truyền access token từ auth flow hiện hành, giữ token trong cơ chế phiên đã được thống nhất; không hardcode, log hoặc gắn token vào URL. Các URL dưới là same-origin; nếu FE và Backend khác origin thì cần cấu hình tích hợp/CORS riêng được duyệt, không suy rằng đã kiểm thử cross-origin.

```ts
async function inboxRequest(
  path: string,
  accessToken: string,
  method: "GET" | "PATCH" = "GET",
  signal?: AbortSignal,
) {
  const response = await fetch(path, {
    method,
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal,
    // Không body và không JSON.stringify({}), kể cả khi PATCH.
  });
  const payload = await response.json();
  if (!response.ok || payload.success !== true) {
    throw Object.assign(new Error(payload.message ?? "Không thể tải thông báo."), {
      status: response.status,
      code: payload.error?.code,
    });
  }
  return payload;
}

const query = new URLSearchParams({ page: "1", limit: "20", status: "ALL" });
const list = await inboxRequest(`/api/notifications?${query}`, accessToken);
// list.data là array; list.pagination nằm ở root.
const count = await inboxRequest("/api/notifications/unread-count", accessToken);
// count.data.unreadCount là number, độc lập trang/filter của list.
const read = await inboxRequest(
  `/api/notifications/${encodeURIComponent(notification.id)}/read`, accessToken, "PATCH",
);
// Cập nhật đúng row bằng read.data.readAt do server trả về.
const all = await inboxRequest("/api/notifications/read-all", accessToken, "PATCH");
// all.data.updatedCount là số rows đổi; sau thành công refresh list và count.
```

Ví dụ minh họa từng lời gọi, không yêu cầu tự động mark-read/read-all ngay khi mount. Chỉ gọi PATCH theo hành động người dùng. Giữ `notification.id` và `referenceId` dưới dạng string, không `Number`/`parseInt`. Khi production proxy trả non-JSON, FE cần fallback thông báo lỗi an toàn; không render raw HTML/stack. Không tự retry mutation nghiệp vụ từ API đích chỉ vì token hết hạn.

## Read operations và trạng thái giao diện

- List/loading: giữ bộ lọc và page đang yêu cầu; không hiển thị inbox của account cũ khi đổi phiên. Render empty state khi data rỗng, phân biệt inbox trống với page vượt totalPages. Pagination metadata ở root; đổi filter nên bắt đầu page=1 ở logic FE tích hợp sau.
- Mark-read: dùng đúng id string; cập nhật readAt từ response. Retry/concurrent request trả timestamp lần đầu, không tự tạo timestamp thay server. Nếu lỗi, hiển thị retry/error và không ghi localStorage như đã thành công.
- Read-all: chỉ unread của current user; updatedCount là số rows đổi. Sau thành công có thể refresh list/count trong bước tích hợp FE. Không giả định mọi thông báo đến sau UPDATE đều đã đọc hoặc unread-count luôn bằng 0 mãi sau đó.
- HTTP 400: kiểm tra query/path và bảo đảm PATCH không có body. 401: xử lý phiên bằng luồng auth hiện hành. 404 khi mark-read: thông báo đã không khả dụng trong inbox; không suy ra thuộc account nào. 500/503: error state và retry có kiểm soát; không hiện raw diagnostics.
- Loading/disabled states cần tránh gửi đồng thời do double-click ngoài chủ ý; vẫn xử lý idempotent read response. Clear dữ liệu inbox khi logout/đổi account. Không cache chia sẻ hoặc dùng một cache key chung giữa các danh tính.

Badge loading không được tự đổi thành 0 trước khi server trả kết quả; có thể giữ giá trị của **cùng account** và hiển thị trạng thái đang tải. Khi list lỗi, phân biệt error với empty state, cho retry có kiểm soát. Hủy/bỏ qua response của request cũ khi đổi account/filter/page để dữ liệu đến muộn không ghi đè phiên hiện tại. Sau mark-read, nếu filter UNREAD khiến trang không còn item, refresh metadata/count trước khi điều chỉnh page. Không suy tổng unread từ độ dài một page.

Inbox 401 đi theo quy trình refresh/login hiện hành; nếu refresh thất bại thì clear dữ liệu phiên. Không thử account khác hoặc dùng ADMIN để vượt lỗi. Khi API phiếu trả 403/404, hiển thị “Không có quyền hoặc phiếu không còn khả dụng”, giữ lịch sử Notification; khi inbox foreign ID trả 404 không tiết lộ chủ sở hữu. Inbox read permission và quyền thực hiện receive/deliver/cancel trên phiếu là các kiểm tra khác nhau.

Đây là handoff, chưa triển khai polling/realtime/bell hoặc thay UI. Không chốt interval polling từ đề xuất DOCX thành yêu cầu đã duyệt.

## Điều hướng nghiệp vụ

| eventType | referenceType | Target API đã có |
| --- | --- | --- |
| ALLOCATION_HANDOVER_PENDING | ALLOCATION | GET `/api/handovers/{referenceId}` |
| ALLOCATION_RECEIVED | ALLOCATION | GET `/api/allocations/{referenceId}` |
| ALLOCATION_NOT_RECEIVED | ALLOCATION | GET `/api/allocations/{referenceId}` |
| TRANSFER_HANDOVER_PENDING / RECEIVED / NOT_RECEIVED | TRANSFER | GET `/api/transfers/{referenceId}` |
| RECOVERY_HANDOVER_PENDING / RECEIVED / NOT_RECEIVED | RECOVERY | GET `/api/recoveries/{referenceId}` |

Frontend tự map sang route UI nội bộ ở bước tích hợp; target API ở bảng không phải URL điều hướng UI mới được phê duyệt. Notification/reference ID không cấp quyền truy cập. Sau revoke, notification cũ vẫn ở inbox nhưng API phiếu có thể 403/404: hiển thị không còn quyền/đối tượng không khả dụng, không xóa lịch sử hoặc bypass bằng notification.

Các page đang có trong source để FE owner đối chiếu: `/handovers/[id]`, `/allocations/[id]`, `/movements/transfers/[id]`. Đây là **ứng viên mapping UI**, chưa là bằng chứng page đã đọc API thật hoặc đã nhận đúng referenceId từ Notification. Chưa tìm thấy page detail RECOVERY tương ứng trong `src/app`; FE owner cần chốt đích UI riêng, Backend `GET /api/recoveries/{referenceId}` đã có. Không tự tạo URL `/recoveries/...` hoặc route mới trong task bàn giao này.

Khi mở item: lấy cặp eventType/referenceType từ allowlist bảng, dùng nguyên referenceId để gọi API phiếu kiểm tra quyền hiện tại; điều hướng qua route UI đã được FE thống nhất. Nếu đánh dấu đã đọc, chỉ áp dụng readAt sau response thành công; lỗi mark-read cần thông báo/retry, không ghi localStorage giả thành công. Event/reference lạ dùng fallback an toàn, không ghép URL ngoài allowlist. Render title/message như text, không HTML.

TRANSFER/RECOVERY referenceId là PK phiếu. NOT_RECEIVED giữ PENDING/NOT_RECEIVED, businessState AWAITING_RECONCILIATION; không hiển thị như phiếu đã hủy chỉ từ event type. Reconcile không tạo notification mới. Mapping UI route vẫn thuộc bước FE riêng; event chưa biết dùng generic state, không suy URL tùy ý hoặc capability từ reference.

## Phạm vi nghiệm thu

Backend self-access/read semantics kiểm chứng local STEP 04; ALLOCATION workflow tại STEP 05; TRANSFER/RECOVERY workflow, rollback/concurrency và target API mapping tại STEP 06 qua business routes/PG thật. STEP 07 đã có production build và full 94 QR regression PASS, STEP 07.2 chạy lại 282 Notification mandatory entries PASS; đây là evidence lịch sử được liên kết tại coverage, không phải lần chạy FE E2E hoặc Supabase E2E. SEC-03, DEP-01, DB-03 giữ BLOCKED; approval local không phải deployment approval. Nối FE, route RECOVERY và xử lý lint/dialog thuộc phạm vi FE riêng.
