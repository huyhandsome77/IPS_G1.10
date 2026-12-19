import { authorizedFetch } from "./auth";
import type { AdminPermissionsOverview, CreatePermissionGrant } from "@/types/permissions";

export class PermissionApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly code: string) { super(message); }
}

async function request<T>(url: string, init: RequestInit = {}): Promise<{ data: T; message: string }> {
  const response = await authorizedFetch(url, { ...init, cache: "no-store" });
  const json = await response.json().catch(() => null);
  if (!response.ok || !json?.success) throw new PermissionApiError(json?.message ?? "Không thể kết nối dịch vụ quản lý quyền.", response.status, json?.error?.code ?? "REQUEST_FAILED");
  return { data: json.data as T, message: json.message ?? "Thao tác thành công." };
}

export async function fetchPermissionOverview(query: { search: string; userId?: string; userPage: number; grantPage: number }, signal?: AbortSignal) {
  const params = new URLSearchParams({ search: query.search, userPage: String(query.userPage), grantPage: String(query.grantPage) });
  if (query.userId) params.set("userId", query.userId);
  return (await request<AdminPermissionsOverview>(`/api/admin/permission-grants?${params}`, { signal })).data;
}
export function createPermissionGrant(input: CreatePermissionGrant) {
  return request<{ id: string; created: boolean; userId: string }>("/api/admin/permission-grants", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
  });
}
export function revokePermissionGrant(id: string) {
  return request<{ id: string; revoked: boolean; userId: string }>(`/api/admin/permission-grants/${encodeURIComponent(id)}`, { method: "DELETE" });
}
