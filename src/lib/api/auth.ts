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

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
  expiresAt: number | null;
  user: AuthUser;
  permissions?: string[];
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

/**
 * Kiểm tra thông tin tài khoản và quyền hiện tại qua GET /api/auth/me
 */
export async function fetchCurrentUser(): Promise<{
  user: AuthUser;
  permissions: string[];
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
    | AuthApiEnvelope<{ user: AuthUser; permissions: string[] }>
    | null;

  if (!json || !json.success) {
    return null;
  }

  const latest = getStoredAuthSession();
  if (latest) {
    setStoredAuthSession({
      ...latest,
      user: json.data.user,
      permissions: json.data.permissions,
    });
  }

  return json.data;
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
