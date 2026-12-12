# Báo cáo triển khai Authentication & Account Management (`IPS_G1.10`)

- **Branch triển khai:** `feat/auth-account-management` (tạo từ `feat/backend-authorization` tại commit `c420df2`, kế thừa đầy đủ cơ chế phân quyền G1GO-72)
- **Commit message chuẩn bị:** `feat(auth): implement registration and password recovery`
- **Pull Request title chuẩn bị:** `Implement authentication and account recovery`
- **Trạng thái:** Hoàn thành triển khai, cập nhật OpenAPI/Postman và kiểm thử tự động; **đã dừng trước `git commit` / `git push` để review.**

---

## 1. Hiện trạng trước triển khai (Gap Analysis)

Trước khi triển khai trên branch `feat/auth-account-management`:

- **Đã có (tái sử dụng nguyên vẹn):**
  - 4 API xác thực nền: `POST /api/auth/login` (chỉ nhận `{ email, password }`), `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`.
  - Xác minh JWT Bearer bằng `@supabase/auth-js` chính thức (`getClaims` qua JWKS + `getUser` lấy trạng thái tài khoản trực tiếp từ Supabase Auth), ánh xạ `public.users.auth_user_id` (`UUID`, unique FK sang `auth.users(id)`) → `public.users.id` (`BIGINT`).
  - Phân quyền RBAC + Permission-specific Data Scope theo `src/lib/security/permission-contract.json` (G1GO-72): deny by default, không `ADMIN` bypass, không `x-user-id`, không quảng bá quyền `BLOCKED`/`RESERVED_NOT_ENABLED`.
  - Bảng `public.users` có sẵn `username` (unique), `email` (unique case-insensitive `uq_users_email_lower`), `phone` (nullable unique `VarChar(20)`), `auth_user_id` (nullable unique FK), `password_hash` (nullable `@deprecated`), `is_active` (`BOOLEAN`, chưa có enum `account_status`). Không có DB trigger tự tạo `public.users` từ `auth.users`.
- **Còn thiếu (đã bổ sung trong đợt này):**
  1. `POST /api/auth/register` kèm kiểm soát bật/tắt (`AUTH_REGISTRATION_ENABLED`), chặn mass assignment và cơ chế compensation an toàn khi tạo internal user thất bại.
  2. Hỗ trợ đăng nhập đa định danh (`email`, `username`, `phone`) ở `POST /api/auth/login` đồng thời giữ tương thích ngược `{ email, password }`, kiểm tra tách biệt `email_confirmed_at` với `is_active`, và trả kèm `roles`/`permissions` hợp lệ.
  3. `POST /api/auth/forgot-password` với phản hồi 200 chống enumeration và server-side redirect URL allowlist.
  4. `POST /api/auth/reset-password` hỗ trợ cả `tokenHash` (`verifyOtp` recovery) và cặp `recoveryAccessToken` + `recoveryRefreshToken`, thu hồi phiên `global`, không kích hoạt tài khoản đang khóa.
  5. `POST /api/auth/change-password` với Bearer auth, xác thực lại mật khẩu hiện tại qua Supabase Auth và thu hồi phiên `global`.
  6. Bộ validator mật khẩu dùng chung (`src/lib/security/password-policy.ts`) và bộ rate limiter theo IP/định danh/user (`src/lib/security/rate-limiter.ts`).

---

## 2. Danh sách API (`/api/auth/*`)

| Method | Path | Xác thực | Rate Limit (15 phút) | Chức năng chính |
| :---: | :--- | :---: | :--- | :--- |
| `POST` | `/api/auth/register` | Public (gated `AUTH_REGISTRATION_ENABLED`) | 5/IP, 5/email | Đăng ký tài khoản mới (`is_active=false`, `password_hash=null`, 0 role/permission, không cấp token) |
| `POST` | `/api/auth/login` | Public | 5 lần sai/định danh, 20/IP | Đăng nhập bằng `email` (legacy) hoặc `identifier` (`email`/`username`/`phone`), trả token + `roles` + `permissions` |
| `POST` | `/api/auth/forgot-password` | Public | 3/email, 5/IP | Gửi yêu cầu khôi phục mật khẩu qua Supabase Auth; luôn trả `200` thống nhất, server-only redirect allowlist |
| `POST` | `/api/auth/reset-password` | Recovery context | 10/IP | Đặt lại mật khẩu qua `tokenHash` (`verifyOtp`) hoặc `recoveryAccessToken` + `recoveryRefreshToken`; revoke `global` |
| `POST` | `/api/auth/change-password` | Bearer JWT | 5/user, 15/IP | Xác thực lại `currentPassword` qua Supabase Auth, đổi sang `newPassword`, revoke `global` |
| `POST` | `/api/auth/refresh` | Public (refresh token) | 30/IP | Luân chuyển token bằng Supabase `refreshSession`, kiểm tra lại `public.users.is_active`, tải lại `roles`/`permissions` |
| `GET` | `/api/auth/me` | Bearer JWT | — | Trả `user` (không có `passwordHash`), `roles` active và `permissions` đã lọc theo `permission-contract.json` |
| `POST` | `/api/auth/logout` | Bearer JWT | — | Thu hồi phiên `local` qua Supabase `admin.signOut(jwt, "local")`, kèm ghi chú giới hạn hiệu lực JWT |

---

## 3. Authentication Flow (`login`, `refresh`, `me`, `logout`)

1. **Login (`POST /api/auth/login`):**
   - Kiểm tra rate limit theo IP (`login:ip`) và theo định danh chuẩn hóa (`login:failed`, theo dõi đồng thời `identifierKey` và `email:<resolved>` để ngăn né giới hạn bằng cách luân phiên `username`/`email`/`phone`).
   - Chuẩn hóa định danh (`email` / `username` / `phone`), tra cứu `public.users` lấy `email` nội bộ nếu đầu vào là `username` hoặc `phone`. Nếu không tìm thấy, ghi nhận 1 lần thất bại và trả đúng `401 AUTH_INVALID_CREDENTIALS` giống hệt sai mật khẩu (chống enumeration).
   - Gọi `supabase.auth.signInWithPassword({ email, password })` trên `AuthClient` mới theo từng request (`persistSession: false`). Không bao giờ so sánh `password_hash` trong PostgreSQL.
   - Chỉ **sau khi** Supabase xác thực mật khẩu hợp lệ:
     - Kiểm tra `email_confirmed_at` tách biệt với `is_active` → nếu chưa xác minh email, thu hồi phiên mồ côi và trả `403 EMAIL_NOT_VERIFIED`.
     - Kiểm tra ánh xạ `public.users` → nếu không tồn tại trả `401 AUTH_REQUIRED`, nếu `is_active === false` thu hồi phiên mồ côi và trả `403 ACCOUNT_INACTIVE`.
   - Khi hợp lệ: reset bộ đếm thất bại, tải `roles` active và `permissions` thông qua `loadEffectivePermissionCatalog(..., ENABLED_RUNTIME_PERMISSIONS)` (loại bỏ mọi stale grant của `ADMIN`, mọi quyền `BLOCKED`/`RESERVED_NOT_ENABLED`, không tự gán `NPT`).
2. **Refresh (`POST /api/auth/refresh`):** Rate-limit theo IP, gọi `refreshSession`, tái kiểm tra user nội bộ active + thu hồi phiên nếu user đã bị khóa, trả cặp token mới kèm `roles`/`permissions`.
3. **Me (`GET /api/auth/me`):** Xác minh Bearer token (`getClaims` + `getUser` + active `public.users`), dùng 1 batch query đọc `permissions` hợp lệ và trả `user` (không `passwordHash`), `roles`, `permissions`.
4. **Logout (`POST /api/auth/logout`):** Xác minh Bearer token, gọi `admin.signOut(jwt, "local")`, trả `{ signedOut: true, scope: "local", accessTokenNotice }` ghi rõ giới hạn hiệu lực còn lại của stateless access token.

---

## 4. Register Flow & Xử lý tính nhất quán dữ liệu

1. **Gate bật/tắt:** Kiểm tra `AUTH_REGISTRATION_ENABLED === "true"`. Mặc định `false` (fail-closed `403 REGISTRATION_DISABLED`) để không mở đăng ký công khai trên production khi chưa phê duyệt.
2. **Validation & Anti-Mass-Assignment:** `RegisterSchema` dùng `.strict()` từ chối `role`, `roles`, `permission`, `permissions`, `scope`, `isActive`, `status`, `authUserId`, `departmentId`. Kiểm tra `password === confirmPassword` và chạy `assertPasswordPolicy` với thông tin cá nhân (`username`, `email`, `fullName`, `phone`).
3. **Pre-check trùng lặp:** Tra cứu `public.users` theo `username` (lowercase), `email` (case-insensitive) và `phone` (chuẩn hóa) → trả `409` (`USERNAME_ALREADY_EXISTS` / `EMAIL_ALREADY_EXISTS` / `PHONE_ALREADY_EXISTS`) trước khi gọi Supabase Auth.
4. **Tạo Auth User & bảo vệ tài khoản sẵn có:**
   - Gọi `supabase.auth.signUp({ email, password, options: { data: { username, full_name } } })`.
   - Kiểm tra quyền sở hữu tạo mới bằng `Array.isArray(user.identities) && user.identities.length > 0`. Khi Supabase bật Confirm Email và email đã tồn tại từ trước, Supabase trả user giả lập với `identities: []` — hệ thống phát hiện ngay, trả `409 EMAIL_ALREADY_EXISTS` và **tuyệt đối không gọi `admin.deleteUser`**.
   - Nếu `signUp` trả về `session` (trường hợp tắt Confirm Email ở môi trường dev), lập tức thu hồi bằng `revokeOrphanSession(..., "REGISTER_PENDING_ACTIVATION")`.
5. **Tạo `public.users` & Compensation:**
   - Ghi `public.users` với `authUserId = createdAuthUser.id`, `passwordHash = null`, `isActive = false`, không tạo bất kỳ bản ghi `user_roles` hay `permission_scope_grants` nào.
   - Nếu `prisma.user.create` thất bại (ví dụ race condition `P2002` khi đăng ký đồng thời hoặc lỗi DB): chỉ vì `isNewlyCreated === true`, thực hiện compensation gọi `admin.deleteUser(createdAuthUser.id)` nếu server có cấu hình `SUPABASE_SECRET_KEY`/`SUPABASE_SERVICE_ROLE_KEY`; nếu không có key admin server-side, ghi log cảnh báo có cấu trúc (không chứa mật khẩu/token/email) và ánh xạ lỗi an toàn (`409` cho `P2002`, `503` cho lỗi hạ tầng).

---

## 5. Password Recovery & Change Password Flow

1. **Forgot Password (`POST /api/auth/forgot-password`):**
   - Chặn mọi trường lạ (gồm `redirectTo` do client gửi) bằng `.strict()`.
   - Rate limit theo IP (`5/15m`) và normalized email (`3/15m`).
   - Lấy `redirectTo` duy nhất từ cấu hình server `AUTH_PASSWORD_RESET_REDIRECT_URL` đã kiểm tra thuộc `AUTH_ALLOWED_REDIRECT_ORIGINS` (hoặc `NEXTAUTH_URL`), chặn non-HTTPS ngoài localhost và chặn URL chứa userinfo/hash. Thiếu hoặc sai cấu hình trả `503 AUTH_RECOVERY_NOT_CONFIGURED`.
   - Gọi `resetPasswordForEmail(email, { redirectTo })`; trả phản hồi `200` hoàn toàn đồng nhất bất kể email có tồn tại hay không; không trả và không log recovery link/token.
2. **Reset Password (`POST /api/auth/reset-password`):**
   - Hỗ trợ 2 flow chính thức của Supabase Auth:
     - `tokenHash`: gọi `verifyOtp({ token_hash, type: "recovery" })` (khuyến nghị cho server stateless, Supabase tự kiểm tra hạn và single-use).
     - `recoveryAccessToken` + `recoveryRefreshToken`: xác minh JWT qua `identity.verify` (JWKS + `getUser`) rồi `setSession`.
   - Chặn `email`/`userId` đơn thuần; kiểm tra ánh xạ `public.users` và từ chối `403 ACCOUNT_INACTIVE` nếu tài khoản đang bị khóa (tuyệt đối không tự bật `is_active`).
   - Kiểm tra `assertPasswordPolicy` với cả thông tin cá nhân từ `public.users`, gọi `updateUser({ password })` qua Supabase Auth, thu hồi phiên phạm vi `global`, không chỉnh sửa bất kỳ bảng RBAC nào.
3. **Change Password (`POST /api/auth/change-password`):**
   - Yêu cầu Bearer token hợp lệ + user nội bộ đang active; rate-limit theo IP và `userId`.
   - Cấm `newPassword === currentPassword`; xác thực lại `currentPassword` bằng `signInWithPassword` đối chiếu đúng `auth_user_id`; cập nhật mật khẩu trên Supabase Auth; thu hồi phiên phạm vi `global` (yêu cầu đăng nhập lại); giữ nguyên toàn bộ RBAC.

---

## 6. Database Mapping & RBAC Invariance

- Không tạo thêm migration hay sửa historical migrations (`6` migrations trên `main` giữ nguyên 100%).
- Không tạo thêm bảng lưu mật khẩu hay refresh token; mọi bản ghi mới trong `public.users` luôn có `password_hash = NULL`, `auth_user_id = <Supabase UUID>`, `is_active = false`.
- Không thay đổi `src/lib/security/permission-contract.json`, `grants.ts`, `database-grants.ts` hay bất kỳ cơ chế phân quyền G1GO-72 nào. Tài khoản mới có `0` vai trò và `0` quyền cho tới khi Admin kích hoạt (`is_active = true`) và cấp quyền thông qua quy trình provisioning có kiểm soát.

---

## 7. Password Policy (`src/lib/security/password-policy.ts`)

Áp dụng thống nhất cho `register`, `reset-password` và `change-password`:

- Độ dài `8–64` ký tự, không chứa khoảng trắng (`\s`).
- Bắt buộc có ít nhất: 1 chữ hoa (`A-Z`), 1 chữ thường (`a-z`), 1 chữ số (`0-9`), 1 ký tự đặc biệt.
- Từ chối mật khẩu phổ biến (kể cả biến thể leet-speak cơ bản như `P@ssw0rd1!`, `Admin@1234`, `Qwerty123!`).
- Từ chối mật khẩu chứa thông tin cá nhân (`username`, phần local của `email`, từ >= 3 ký tự trong `fullName` đã bỏ dấu tiếng Việt, chuỗi số >= 6 ký tự của `phone`).
- Không lưu hoặc log mật khẩu plaintext.

---

## 8. Rate Limiting (`src/lib/security/rate-limiter.ts`)

- Thiết kế theo interface `RateLimiterStore` có thể thay thế backend lưu trữ (mặc định dùng `InMemorySlidingWindowStore` có giới hạn bộ nhớ `MAX_IN_MEMORY_KEYS = 10_000` và tự dọn bucket hết hạn).
- Trích xuất IP an toàn (`extractClientIp`): **không tin tưởng** `X-Forwarded-For` / `X-Real-IP` trừ khi biến môi trường `AUTH_TRUSTED_PROXY=true` được bật tường minh (kèm `AUTH_TRUSTED_PROXY_HOPS`).
- Khi vượt ngưỡng trả `429 AUTH_RATE_LIMITED` kèm header `Retry-After` chính xác theo cửa sổ trượt.
- **Lưu ý triển khai nhiều instance:** Bộ nhớ in-memory chỉ áp dụng hiệu quả cho 1 instance hoặc môi trường test; khi chạy multi-instance trên production cần phê duyệt hạ tầng store dùng chung (Redis hoặc bảng PostgreSQL chuyên dụng).

---

## 9. Security Considerations

- **Anti-Enumeration:** `login` trả cùng `401 AUTH_INVALID_CREDENTIALS` cho sai tài khoản và sai mật khẩu (kiểm tra `EMAIL_NOT_VERIFIED`/`ACCOUNT_INACTIVE` chỉ diễn ra **sau khi** Supabase xác thực đúng mật khẩu); `forgot-password` trả `200` giống hệt nhau cho email tồn tại và không tồn tại.
- **Mass Assignment Protection:** Mọi schema Zod đều dùng `.strict()` và read-bounded JSON body (`16 KiB`, `Content-Type: application/json`).
- **Session & JWT Caveat:** Thu hồi phiên (`local` ở Logout, `global` ở Reset/Change Password) vô hiệu hóa refresh token và phiên phía Supabase Auth; tuy nhiên stateless JWT access token đã cấp có thể vẫn còn thời hạn tự nhiên cho tới `expiresAt` nếu không được xác minh live qua `getUser` (hiện `src/lib/security/supabase.ts` luôn gọi `getUser` ở mỗi request protected API).
- **Secrets Hygiene:** Không gửi `SUPABASE_SERVICE_ROLE_KEY`/`SUPABASE_SECRET_KEY` về client, không ghi mật khẩu/token/recovery link vào log hay response.
- **Giới hạn kiểm thử email thực tế:** Các test tự động sử dụng local RS256 Stateful Supabase Auth HTTP stub; **chưa tuyên bố email recovery end-to-end (SMTP gửi/nhận hộp thư thật) PASS** do chưa cấu hình SMTP và trang FE recovery trên môi trường test riêng.

---

## 10. Kết quả kiểm thử thực tế

Môi trường kiểm thử cô lập: Docker PostgreSQL `17` (`127.0.0.1:54329`, DB `ips_sprint3_test`, 6 migrations áp dụng bằng `ips_migrator`, kiểm chứng non-owner RLS với `ips_runtime` và `ips_no_policy`), Next.js `16.4.6` production server (`next start`), local loopback RS256 Stateful Supabase Auth stub (không dùng Supabase dùng chung, không gửi email thật).

| Hạng mục / Suite | Lệnh chạy | Kết quả thực tế | Ghi chú / Giới hạn |
| --- | --- | --- | --- |
| Prisma schema & client | `npx prisma validate`, `npx prisma generate` | **PASS** | 0 lỗi |
| Typecheck | `npm run typecheck` | **PASS** | 0 lỗi (`next typegen && tsc --noEmit`) |
| Lint | `npm run lint` | **PASS** | 0 lỗi, 0 cảnh báo |
| Production build | `npm run build` | **PASS** | Đủ 8 route `/api/auth/*` |
| Offline suite (gồm Auth mới + Postman + OpenAPI) | `npm run test:offline` | **367 PASS, 0 FAIL, 42 SKIP** | 42 SKIP = 30 PG baseline + 9 PG G1GO-72 + 3 PG Auth mới |
| Auth unit & PostgreSQL 17 suite | `npm run test:auth` | **15 PASS, 0 FAIL, 0 SKIP** | 12 offline (`AUTH-01..12`) + 3 PG17 (`PG-AUTH-01..03`, gồm concurrent register race + compensation) |
| Auth real Next.js HTTP suite | `npm run test:auth:http` | **10 PASS, 0 FAIL** | `AUTH-HTTP-01..10`: chạy qua `next start` + PG17 + Stateful GoTrue stub (không test gửi email SMTP thật) |
| Sprint 3 + RBAC PostgreSQL regression | `npm run test:postgres` | **29 PASS, 0 FAIL, 1 SKIP** | 1 SKIP: `CANCEL vs RECEIVED` (B06) |
| G1GO-72 Authorization regression | `npm run test:authorization` | **27 PASS, 0 FAIL, 0 SKIP** | 18 offline + 9 PG17 |
| G1GO-72 Next.js HTTP regression | `npm run test:authorization:http` | **26 PASS, 0 FAIL** | Không ảnh hưởng phân quyền |
| G1GO-72 Non-Owner RLS HTTP regression | `npm run test:authorization:nonowner` | **27 PASS, 0 FAIL** | `NONOWNER-RLS-01` + 26 HTTP |

---

## 11. Blocker & Prerequisites cần xác nhận trước khi bật trên Production

1. **SMTP & Email Templates trên Supabase Auth:** Cần cấu hình SMTP (hoặc nhà cung cấp mail hợp lệ) và cập nhật mẫu email **Reset Password** trỏ về trang FE kèm `token_hash` (`{{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}&type=recovery`) hoặc recovery hash flow trước khi nghiệm thu E2E email thật.
2. **Trang Frontend Recovery (`AUTH_PASSWORD_RESET_REDIRECT_URL`):** Cần URL trang đặt lại mật khẩu chính thức từ FE và thêm origin vào `AUTH_ALLOWED_REDIRECT_ORIGINS` (hiện fail-closed `503 AUTH_RECOVERY_NOT_CONFIGURED` nếu chưa cấu hình).
3. **Bật/tắt tự đăng ký (`AUTH_REGISTRATION_ENABLED`):** Đang mặc định `false`. Cần quyết định BA/Security trước khi bật trên staging/production.
4. **Key compensation server-side (`SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY`):** Hiện `.env` chỉ có `SUPABASE_PUBLISHABLE_KEY`. Nếu muốn tự động xóa orphan Auth user khi `prisma.user.create` lỗi hiếm gặp, cần cấu hình key admin server-only trên môi trường backend (không bao giờ cấp cho client).
5. **Phân biệt `PENDING_ADMIN_ACTIVATION` vs `LOCKED` trong DB:** Schema hiện chỉ có `public.users.is_active` (boolean). Nếu nghiệp vụ cần phân biệt trạng thái chờ duyệt và bị khóa lâu dài, cần duyệt migration thêm `account_status` ở task sau.
6. **Multi-instance Rate Limit Store:** Hiện dùng in-memory store có giới hạn bộ nhớ cho single-instance; triển khai nhiều instance trên production cần phê duyệt Redis hoặc shared DB limiter.

---

## 12. Hướng dẫn kiểm thử thủ công bằng Postman

Import [postman/Auth-API.postman_collection.json](../../postman/Auth-API.postman_collection.json) cùng environment cục bộ (không chạy write request lên Supabase dùng chung):

1. Đặt `baseUrl` (ví dụ `http://localhost:3000`).
2. Các request đọc/đăng nhập (`Đăng nhập (Email)`, `Đăng nhập (Identifier)`, `Thông tin và quyền hiện tại (Me)`, `Làm mới phiên (Refresh)`, `Đăng xuất phiên hiện tại (Logout)`, `Kiểm tra thiếu Bearer token`, `Register - Chặn mass assignment`): điền `authEmail`/`authIdentifier` và `authPassword` vào **Current Value** cục bộ rồi chạy trực tiếp.
3. Các request ghi/gửi recovery (`Đăng ký tài khoản`, `Quên mật khẩu`, `Đặt lại mật khẩu`, `Đổi mật khẩu`): chỉ bật `allowAuthMutation = true` trên môi trường test cô lập đã cấu hình `AUTH_REGISTRATION_ENABLED=true` và `AUTH_PASSWORD_RESET_REDIRECT_URL`, sau đó điền các biến tương ứng (`registerUsername`, `registerFullName`, `registerEmail`, `registerPhone`, `registerPassword`, `recoveryTokenHash`, `newAuthPassword`).

---

## 13. Cấu hình Supabase & Biến môi trường cần thiết

| Biến môi trường | Bắt buộc | Mặc định | Mục đích |
| --- | :---: | :--- | --- |
| `SUPABASE_URL` | Có | — | Origin dự án Supabase Auth (`https://...` ngoài localhost) |
| `SUPABASE_PUBLISHABLE_KEY` | Có | — | Publishable/anon key cho Auth API công khai |
| `SUPABASE_SECRET_KEY` (hoặc `SUPABASE_SERVICE_ROLE_KEY`) | Tùy chọn | Không có | Chỉ dùng phía server để compensation xóa Auth user mới tạo khi lỗi DB |
| `AUTH_REGISTRATION_ENABLED` | Tùy chọn | `false` | Bật/tắt `POST /api/auth/register` (giữ `false` ở production khi chưa duyệt) |
| `AUTH_REQUIRE_EMAIL_VERIFIED` | Tùy chọn | `true` | Bắt buộc `email_confirmed_at` hợp lệ trước khi cho đăng nhập |
| `AUTH_PASSWORD_RESET_REDIRECT_URL` | Có (cho forgot-password) | — | URL trang đặt lại mật khẩu FE (bắt buộc thuộc allowlist) |
| `AUTH_ALLOWED_REDIRECT_ORIGINS` | Có (hoặc `NEXTAUTH_URL`) | `NEXTAUTH_URL` | Danh sách origin hợp lệ cách nhau bằng dấu phẩy |
| `AUTH_TRUSTED_PROXY` | Tùy chọn | `false` | Chỉ bật `true` khi đứng sau reverse proxy tin cậy để đọc `X-Forwarded-For` |
| `AUTH_TRUSTED_PROXY_HOPS` | Tùy chọn | `1` | Số hop proxy tin cậy khi phân tích `X-Forwarded-For` |

**Cấu hình trên Supabase Dashboard (thực hiện thủ công bởi quản trị viên):**
- Bật **Confirm Email** trong Auth → Providers → Email.
- Đồng bộ **Minimum Password Length = 8** và yêu cầu độ phức tạp mật khẩu trong Auth → Providers → Email.
- Cấu hình **Site URL** và **Redirect URLs** khớp chính xác với `AUTH_PASSWORD_RESET_REDIRECT_URL`.
- Cấu hình **Custom SMTP** và mẫu email Recovery chứa `{{ .TokenHash }}` nếu sử dụng flow `tokenHash`.
