/**
 * Tầng Quản lý Phiên Đăng nhập & Xác thực Bearer JWT (Supabase Auth)
 * Dự án: IPS_G1.10 - Security Asset Management System
 * Task: G1GO-46 (Tích hợp FE/BE Sprint 3)
 */

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  departmentId: string | null;
}

export interface AuthPermissionScope {
  type: string;
  departmentId: string | null;
  locationId?: string | null;
}

export interface AuthPermissionEntry {
  permission: string;
  scopes: AuthPermissionScope[];
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
  expiresAt: number | null;
  user: AuthUser;
  permissions?: string[];
  permissionCatalog?: AuthPermissionEntry[];
}

interface AuthApiSuccess<T> {
  success: true;
  message: string;
  data: T;
}

interface AuthApiError {
  success: false;
  message: string;
  error?: {
    code?: string;
    field?: string | null;
  };
}

type AuthApiEnvelope<T> = AuthApiSuccess<T> | AuthApiError;

const AUTH_STORAGE_KEY = "ips_g110_auth_session_v1";
const AUTH_CHANGE_EVENT = "ips-g110-auth-changed";

let refreshInFlight: Promise<AuthSession | null> | null = null;
let cachedRawSession: string | null | undefined = undefined;
let cachedParsedSession: AuthSession | null = null;

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function emitAuthChanged() {
  if (!isBrowser()) return;
  cachedRawSession = undefined;
  window.dispatchEvent(new CustomEvent(AUTH_CHANGE_EVENT));
}

export function getStoredAuthSession(): AuthSession | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (raw === cachedRawSession) {
      return cachedParsedSession;
    }
    cachedRawSession = raw;
    if (!raw) {
      cachedParsedSession = null;
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (!parsed?.accessToken || !parsed?.user?.id) {
      cachedParsedSession = null;
      return null;
    }
    cachedParsedSession = parsed as AuthSession;
    return cachedParsedSession;
  } catch {
    cachedRawSession = null;
    cachedParsedSession = null;
    return null;
  }
}

export function setStoredAuthSession(session: AuthSession): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Bỏ qua lỗi quota của localStorage
  }
  emitAuthChanged();
}

export function clearStoredAuthSession(): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // Bỏ qua lỗi storage
  }
  emitAuthChanged();
}

export function subscribeAuthSession(
  listener: (session: AuthSession | null) => void
): () => void {
  if (!isBrowser()) return () => {};

  const handleChange = () => {
    listener(getStoredAuthSession());
  };

  window.addEventListener(AUTH_CHANGE_EVENT, handleChange);
  window.addEventListener("storage", handleChange);

  return () => {
    window.removeEventListener(AUTH_CHANGE_EVENT, handleChange);
    window.removeEventListener("storage", handleChange);
  };
}

/**
 * Đăng nhập bằng email và mật khẩu qua POST /api/auth/login
 */
export async function loginWithPassword(
  email: string,
  password: string
): Promise<AuthSession> {
  const response = await fetch("/api/auth/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      email: email.trim(),
      password,
    }),
  });

  const json = (await response.json().catch(() => null)) as
    | AuthApiEnvelope<AuthSession>
    | null;

  if (!response.ok || !json || !json.success) {
    const message =
      json && !json.success && json.message
        ? json.message
        : "Đăng nhập thất bại. Vui lòng kiểm tra lại email và mật khẩu.";
    throw new Error(message);
  }

  const session: AuthSession = {
    ...json.data,
  };

  setStoredAuthSession(session);
  return session;
}

/**
 * Làm mới Access Token từ Refresh Token qua POST /api/auth/refresh
 */
export async function refreshAuthSession(): Promise<AuthSession | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  const current = getStoredAuthSession();
  if (!current?.refreshToken) {
    clearStoredAuthSession();
    return null;
  }

  refreshInFlight = (async () => {
    try {
      const response = await fetch("/api/auth/refresh", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          refreshToken: current.refreshToken,
        }),
      });

      const json = (await response.json().catch(() => null)) as
        | AuthApiEnvelope<AuthSession>
        | null;

      if (!response.ok || !json || !json.success || !json.data?.accessToken) {
        clearStoredAuthSession();
        return null;
      }

      const nextSession: AuthSession = {
        ...json.data,
        permissions: current.permissions,
        permissionCatalog: current.permissionCatalog,
      };
      setStoredAuthSession(nextSession);
      return nextSession;
    } catch {
      clearStoredAuthSession();
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

/**
 * Đăng xuất phiên hiện tại qua POST /api/auth/logout
 */
export async function logoutSession(): Promise<void> {
  const current = getStoredAuthSession();
  if (current?.accessToken) {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${current.accessToken}`,
          Accept: "application/json",
        },
      });
    } catch {
      // Vẫn tiếp tục xóa phiên cục bộ nếu mạng lỗi
    }
  }
  clearStoredAuthSession();
}

function normalizePermissionPayload(
  raw: unknown
): { codes: string[]; catalog: AuthPermissionEntry[] } {
  if (!Array.isArray(raw)) {
    return { codes: [], catalog: [] };
  }

  const codes: string[] = [];
  const catalog: AuthPermissionEntry[] = [];

  for (const entry of raw) {
    if (typeof entry === "string" && entry.trim()) {
      codes.push(entry.trim());
      catalog.push({ permission: entry.trim(), scopes: [] });
    } else if (
      entry &&
      typeof entry === "object" &&
      "permission" in entry &&
      typeof (entry as { permission: unknown }).permission === "string"
    ) {
      const typed = entry as AuthPermissionEntry;
      codes.push(typed.permission);
      catalog.push({
        permission: typed.permission,
        scopes: Array.isArray(typed.scopes) ? typed.scopes : [],
      });
    }
  }

  return { codes, catalog };
}

/**
 * Kiểm tra quyền RBAC fail-closed trên Frontend (dựa trên /api/auth/me)
 */
export function hasPermission(permission: string): boolean {
  const perms = getStoredAuthSession()?.permissions;
  return Array.isArray(perms) && perms.includes(permission);
}

export function hasAnyPermission(
  required: readonly string[],
  permissions?: readonly string[]
): boolean {
  const perms = permissions ?? getStoredAuthSession()?.permissions;
  if (!Array.isArray(perms)) return false;
  return required.some((code) => perms.includes(code));
}

export function hasAllPermissions(
  required: readonly string[],
  permissions?: readonly string[]
): boolean {
  const perms = permissions ?? getStoredAuthSession()?.permissions;
  if (!Array.isArray(perms)) return false;
  return required.every((code) => perms.includes(code));
}

export function isRouteAllowed(
  pathname: string,
  permissions: readonly string[]
): boolean {
  if (pathname === "/" || pathname === "") return true;

  if (pathname === "/permissions" || pathname.startsWith("/permissions/")) {
    return true;
  }
  if (pathname === "/notifications" || pathname.startsWith("/notifications/")) {
    return true;
  }
  if (pathname === "/qr") {
    return (
      permissions.includes("asset.read") &&
      permissions.includes("asset.qr.read")
    );
  }
  if (pathname === "/qr/scan" || pathname === "/qr/invalid") {
    return permissions.includes("asset.read");
  }
  if (pathname.startsWith("/qr/")) {
    // Cho phép vào trang kết quả tra cứu /qr/[token] để Backend xác thực và
    // trả 403/404 hiển thị đúng màn hình Figma 05.6 / 05.5 không lộ dữ liệu.
    return true;
  }

  if (pathname === "/assets/new") {
    return permissions.includes("asset.create");
  }
  if (pathname === "/assets" || pathname.startsWith("/assets/")) {
    return permissions.includes("asset.read");
  }
  if (pathname === "/allocations/new") {
    return permissions.includes("asset.allocation.create");
  }
  if (pathname === "/allocations" || pathname.startsWith("/allocations/")) {
    return hasAnyPermission(
      ["asset.allocation.read", "asset.allocation.create"],
      permissions
    );
  }
  if (pathname === "/handovers/new") {
    return permissions.includes("asset.handover.create");
  }
  if (pathname === "/handovers/history") {
    return hasAnyPermission(
      ["asset.allocation.history.read", "asset.movement.history.read"],
      permissions
    );
  }
  if (pathname === "/handovers" || pathname.startsWith("/handovers/")) {
    return hasAnyPermission(
      ["asset.handover.read", "asset.handover.receive"],
      permissions
    );
  }
  if (pathname === "/movements/transfers/new") {
    return permissions.includes("asset.transfer.create");
  }
  if (pathname.startsWith("/movements/transfers/")) {
    return hasAnyPermission(
      ["asset.transfer.read", "asset.transfer.receive"],
      permissions
    );
  }
  if (pathname === "/movements/recalls/new") {
    return permissions.includes("asset.recovery.create");
  }
  if (pathname.startsWith("/movements/recalls/")) {
    return hasAnyPermission(
      ["asset.recovery.read", "asset.recovery.receive"],
      permissions
    );
  }
  if (pathname === "/movements" || pathname.startsWith("/movements/")) {
    return hasAnyPermission(
      [
        "asset.transfer.read",
        "asset.transfer.create",
        "asset.transfer.receive",
        "asset.recovery.read",
        "asset.recovery.create",
        "asset.recovery.receive",
        "asset.relocation.create",
        "asset.movement.history.read",
      ],
      permissions
    );
  }

  if (
    pathname === "/maintenance/plans/new" ||
    (pathname.startsWith("/maintenance/plans/") && pathname.endsWith("/edit"))
  ) {
    return permissions.includes("maintenance.plan.manage");
  }
  if (pathname === "/maintenance/works/new") {
    return hasAnyPermission(
      ["maintenance.inspection.create", "maintenance.work.create"],
      permissions
    );
  }
  if (
    pathname.startsWith("/maintenance/works/") &&
    pathname.endsWith("/results/new")
  ) {
    return permissions.includes("maintenance.result.create");
  }
  if (
    pathname === "/maintenance/plans" ||
    pathname.startsWith("/maintenance/plans/") ||
    pathname === "/maintenance/periods" ||
    pathname.startsWith("/maintenance/periods/")
  ) {
    return hasAnyPermission(
      ["maintenance.read", "maintenance.plan.manage", "maintenance.progress.read"],
      permissions
    );
  }
  if (pathname === "/maintenance" || pathname.startsWith("/maintenance/")) {
    return hasAnyPermission(
      [
        "maintenance.read",
        "maintenance.plan.manage",
        "maintenance.progress.read",
        "maintenance.work.read",
        "maintenance.inspection.create",
        "maintenance.work.create",
        "maintenance.work.assign",
        "maintenance.work.cancel",
        "maintenance.work.replace",
        "maintenance.work.execute",
        "maintenance.result.create",
      ],
      permissions
    );
  }

  if (pathname === "/repairs/new") {
    return permissions.includes("repair.create");
  }
  if (
    pathname.startsWith("/repairs/") &&
    pathname.endsWith("/edit")
  ) {
    return permissions.includes("repair.edit");
  }
  if (/^\/repairs\/[^/]+\/results\/new\/?$/.test(pathname)) {
    return hasAllPermissions(
      ["repair.execute", "repair.result.create", "repair.assessment.update"],
      permissions
    );
  }
  if (pathname === "/repairs" || pathname.startsWith("/repairs/")) {
    return hasAnyPermission(
      [
        "repair.read",
        "repair.create",
        "repair.claim",
        "repair.assign",
        "repair.execute",
        "repair.edit",
        "repair.observe",
        "repair.observe.exclude",
        "repair.coordinate",
        "repair.cancel",
        "repair.result.create",
        "repair.assessment.update",
      ],
      permissions
    );
  }

  return true;
}

/**
 * Kiểm tra thông tin tài khoản và quyền hiện tại qua GET /api/auth/me
 */
export async function fetchCurrentUser(): Promise<{
  user: AuthUser;
  permissions: string[];
  permissionCatalog: AuthPermissionEntry[];
} | null> {
  const current = getStoredAuthSession();
  if (!current?.accessToken) return null;

  const response = await authorizedFetch("/api/auth/me", {
    method: "GET",
    cache: "no-store",
  });

  if (!response.ok) {
    return null;
  }

  const json = (await response.json().catch(() => null)) as
    | AuthApiEnvelope<{ user: AuthUser; permissions: unknown }>
    | null;

  if (!json || !json.success) {
    return null;
  }

  const { codes, catalog } = normalizePermissionPayload(json.data.permissions);

  const latest = getStoredAuthSession();
  if (latest) {
    setStoredAuthSession({
      ...latest,
      user: json.data.user,
      permissions: codes,
      permissionCatalog: catalog,
    });
  }

  return {
    user: json.data.user,
    permissions: codes,
    permissionCatalog: catalog,
  };
}

/**
 * Hàm fetch có tự động gắn header Authorization: Bearer <token>
 * và tự động refresh token 1 lần nếu gặp HTTP 401.
 */
export async function authorizedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const session = getStoredAuthSession();
  const headers = new Headers(init.headers);

  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  if (session?.accessToken) {
    headers.set("Authorization", `Bearer ${session.accessToken}`);
  }

  const response = await fetch(input, {
    ...init,
    headers,
  });

  if (response.status !== 401 || !session?.refreshToken) {
    return response;
  }

  const refreshed = await refreshAuthSession();
  if (!refreshed?.accessToken) {
    return response;
  }

  const retryHeaders = new Headers(init.headers);
  if (!retryHeaders.has("Accept")) {
    retryHeaders.set("Accept", "application/json");
  }
  retryHeaders.set("Authorization", `Bearer ${refreshed.accessToken}`);

  return fetch(input, {
    ...init,
    headers: retryHeaders,
  });
}
