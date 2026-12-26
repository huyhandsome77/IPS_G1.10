"use client";

import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import Link from "next/link";

import {
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  RefreshCw,
} from "lucide-react";

import {
  getStoredAuthSession,
  subscribeAuthSession,
  type AuthSession,
} from "@/lib/api/auth";

import { fetchAssetDetailById } from "@/lib/api/assets";
import {
  formatMaintenanceApiError,
  type MaintenanceAssetDueStatus,
  type MaintenanceAssetProjectionDto,
} from "@/lib/api/maintenance";
import type { UIAsset } from "@/types/asset";

import {
  dueStatusLabels,
  dueStatusStyles,
  type MaintenanceDueStatus,
} from "./demoData";

import {
  maintenancePreviewEnabled,
} from "./previewStore";

import {
  maintenanceCatalogAssets,
  getMaintenanceCatalog,
  getServerMaintenanceCatalog,
  subscribeMaintenanceCatalog,
  getMaintenanceAllWorks,
  getServerMaintenanceWorks,
  planStatusLabels,
  planStatusStyles,
  findMaintenanceAsset,
  type PlanStatus,
} from "./maintenanceCatalog";

export const card =
  "rounded-xl border border-slate-200 bg-white p-5 shadow-sm";

export const input =
  "w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100";

export const primary =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50";

export const secondary =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

export const danger =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50";

export const badge =
  "inline-flex whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium";

const getServerAuth = (): AuthSession | null => null;

export type PreviewRole =
  | "SESSION"
  | "NVKT"
  | "READ_ONLY";

let currentPreviewRole: PreviewRole = "SESSION";

const previewRoleListeners = new Set<() => void>();

function subscribePreviewRole(listener: () => void) {
  previewRoleListeners.add(listener);

  return () => {
    previewRoleListeners.delete(listener);
  };
}

function getPreviewRole(): PreviewRole {
  return maintenancePreviewEnabled
    ? currentPreviewRole
    : "SESSION";
}

function getServerPreviewRole(): PreviewRole {
  return "SESSION";
}

function setPreviewRole(role: PreviewRole) {
  if (!maintenancePreviewEnabled) return;

  if (currentPreviewRole === role) return;

  currentPreviewRole = role;

  previewRoleListeners.forEach((listener) => listener());
}

/**
 * Kiểm tra quyền độc lập theo phiên đăng nhập thực tế (/api/auth/me).
 * Theo contract Backend mục 1: maintenance.read, maintenance.plan.manage và
 * maintenance.progress.read là 3 quyền độc lập, không suy diễn chéo nhau.
 */
export function useAccess() {
  const session = useSyncExternalStore(
    subscribeAuthSession,
    getStoredAuthSession,
    getServerAuth
  );

  const role = useSyncExternalStore(
    subscribePreviewRole,
    getPreviewRole,
    getServerPreviewRole
  );

  const permissions = Array.isArray(session?.permissions)
    ? session.permissions
    : [];

  function hasRealPermission(permission: string) {
    return permissions.includes(permission);
  }

  function can(permission: string) {
    if (maintenancePreviewEnabled && role === "NVKT") {
      return true;
    }

    if (maintenancePreviewEnabled && role === "READ_ONLY") {
      return false;
    }

    return hasRealPermission(permission);
  }

  return {
    session,
    permissions,
    isAuthenticated: Boolean(session?.accessToken),
    role,
    setRole: setPreviewRole,
    hasPermission: hasRealPermission,
    can,
    actor:
      session?.user.fullName ||
      (role === "NVKT" ? "Nhân viên kỹ thuật" : "—"),
  };
}

export type MaintenanceAccess =
  ReturnType<typeof useAccess>;

export function MaintenanceNavTabs({
  active,
}: {
  active: "works" | "plans" | "periods";
}) {
  const tabs: Array<{
    key: "works" | "plans" | "periods";
    label: string;
    href: string;
  }> = [
    { key: "plans", label: "Kế hoạch", href: "/maintenance/plans" },
    { key: "periods", label: "Kỳ hạn & Tiến độ", href: "/maintenance/periods" },
    { key: "works", label: "Công việc", href: "/maintenance" },
  ];

  return (
    <nav
      aria-label="Chức năng bảo trì"
      className="flex flex-wrap border-b border-slate-200 text-sm font-medium"
    >
      {tabs.map((tab) => {
        const isCurrent = tab.key === active;
        if (isCurrent) {
          return (
            <span
              key={tab.key}
              aria-current="page"
              className="border-b-2 border-blue-600 px-4 py-3 text-blue-700"
            >
              {tab.label}
            </span>
          );
        }
        return (
          <Link
            key={tab.key}
            href={tab.href}
            className="px-4 py-3 text-slate-500 hover:text-blue-700"
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function PreviewPanel({
  access,
}: {
  access: MaintenanceAccess;
}) {
  if (!maintenancePreviewEnabled) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
        Chưa kết nối nguồn dữ liệu công việc bảo trì (đang chờ API G1GO-103).
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <div className="flex items-center gap-2">
        <ClipboardList size={17} className="shrink-0" />

        <p>
          <strong>Chế độ xem trước FE (Công việc/Kết quả):</strong>{" "}
          Dữ liệu công việc đang chờ API Backend G1GO-103. Các màn hình Kế hoạch,
          Kỳ hạn và Tiến độ đã kết nối dữ liệu thật từ Backend.
        </p>
      </div>

      <label className="flex flex-wrap items-center gap-3">
        <span>Kiểm thử vai trò (chỉ áp dụng phần xem trước):</span>

        <select
          className={`${input} max-w-xs`}
          value={access.role}
          onChange={(event) =>
            access.setRole(event.target.value as PreviewRole)
          }
        >
          <option value="SESSION">
            Theo quyền tài khoản hiện tại
          </option>

          <option value="NVKT">
            NVKT - minh họa
          </option>

          <option value="READ_ONLY">
            Chỉ xem - minh họa
          </option>
        </select>
      </label>
    </div>
  );
}

export function useCatalog() {
  return useSyncExternalStore(
    subscribeMaintenanceCatalog,
    getMaintenanceCatalog,
    getServerMaintenanceCatalog
  );
}

export function useWorks() {
  return useSyncExternalStore(
    subscribeMaintenanceCatalog,
    getMaintenanceAllWorks,
    getServerMaintenanceWorks
  );
}

export function Header({
  title,
  description,
  back,
  actions,
}: {
  title: string;
  description: string;
  back?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          {title}
        </h1>

        <p className="mt-1 text-sm text-slate-500">
          {description}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {actions}

        {back && (
          <Link href={back} className={secondary}>
            <ArrowLeft size={16} />
            Quay lại
          </Link>
        )}
      </div>
    </div>
  );
}

export function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-2">
      <span className="text-sm font-medium text-slate-700">
        {label}

        {required && (
          <span className="ml-1 text-red-500">
            *
          </span>
        )}
      </span>

      {children}
    </label>
  );
}

export function ReadField({
  label,
  value,
}: {
  label: string;
  value?: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-slate-500">
        {label}
      </p>

      <div className="text-sm font-medium text-slate-800">
        {value ?? "—"}
      </div>
    </div>
  );
}

export function ErrorMessage({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  if (!message) return null;

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
    >
      <div className="flex items-start gap-2">
        <AlertCircle
          size={17}
          className="mt-0.5 shrink-0"
        />
        <span>{message}</span>
      </div>

      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
        >
          <RefreshCw size={13} />
          Tải lại
        </button>
      )}
    </div>
  );
}

export function SuccessMessage({
  message,
}: {
  message: string;
}) {
  if (!message) return null;

  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700"
    >
      <CheckCircle2
        size={17}
        className="mt-0.5 shrink-0"
      />

      {message}
    </div>
  );
}

export function LoadingPanel({
  message = "Đang tải dữ liệu bảo trì...",
}: {
  message?: string;
}) {
  return (
    <div
      role="status"
      className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 shadow-sm"
    >
      {message}
    </div>
  );
}

export function errorText(error: unknown) {
  return formatMaintenanceApiError(error);
}

export function formatMaintenanceDateTime(value?: string | null): string {
  if (!value) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-");
    return `${day}/${month}/${year}`;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function DueStatusBadge({
  status,
  title,
}: {
  status: MaintenanceAssetDueStatus | null | undefined;
  title?: string;
}) {
  if (!status) {
    return <span className="text-xs text-slate-400">—</span>;
  }

  if (status === "NO_PLAN") {
    return (
      <span
        title={title}
        className={`${badge} bg-slate-100 text-slate-700`}
      >
        Chưa có kế hoạch
      </span>
    );
  }

  return (
    <span
      title={title}
      className={`${badge} ${dueStatusStyles[status as MaintenanceDueStatus]}`}
    >
      {dueStatusLabels[status as MaintenanceDueStatus]}
    </span>
  );
}

export function AssetSelect({
  value,
  onChange,
  disabled,
  unavailable = [],
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  unavailable?: string[];
}) {
  return (
    <select
      className={input}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">
        Chọn tài sản...
      </option>

      {maintenancePreviewEnabled &&
        maintenanceCatalogAssets.map((asset) => {
          const isUnavailable =
            unavailable.includes(asset.id || "") &&
            asset.id !== value;

          return (
            <option
              key={asset.id}
              value={asset.id}
              disabled={isUnavailable}
            >
              {asset.code} - {asset.name}
              {isUnavailable ? " (Đã có kế hoạch)" : ""}
            </option>
          );
        })}
    </select>
  );
}

export type RealAssetOption = {
  id: string;
  code: string;
  name: string;
  disabled?: boolean;
  disabledReason?: string;
};

export function RealAssetSelect({
  value,
  options,
  loading = false,
  disabled = false,
  onChange,
}: {
  value: string;
  options: RealAssetOption[];
  loading?: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <select
      className={input}
      value={value}
      disabled={disabled || loading}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">
        {loading
          ? "Đang tải danh sách tài sản..."
          : options.length === 0
            ? "Không có tài sản khả dụng trong phạm vi"
            : "Chọn tài sản..."}
      </option>

      {options.map((option) => (
        <option
          key={option.id}
          value={option.id}
          disabled={option.disabled && option.id !== value}
        >
          {option.code} - {option.name}
          {option.disabled && option.disabledReason
            ? ` (${option.disabledReason})`
            : ""}
        </option>
      ))}
    </select>
  );
}

export function AssetInformation({
  assetId,
}: {
  assetId: string;
}) {
  const asset = findMaintenanceAsset(assetId);

  if (!asset) return null;

  return (
    <div className="grid gap-4 rounded-lg bg-slate-50 p-4 sm:grid-cols-2">
      <ReadField
        label="Mã tài sản"
        value={asset.code}
      />

      <ReadField
        label="Loại tài sản"
        value={asset.category}
      />

      <ReadField
        label="Model"
        value={asset.model}
      />

      <ReadField
        label="Vị trí"
        value={asset.location}
      />
    </div>
  );
}

/**
 * Hiển thị hồ sơ tài sản lấy trực tiếp từ FR-01 (GET /api/assets/{assetId}) khi
 * người dùng có quyền asset.read; nếu không có asset.read, hiển thị fallback an toàn
 * theo projection từ API Maintenance (không rò rỉ dữ liệu ngoài quyền).
 */
export function RealAssetInformation({
  assetId,
  projection,
  canReadAsset,
}: {
  assetId: string;
  projection?: MaintenanceAssetProjectionDto | null;
  canReadAsset: boolean;
}) {
  const [state, setState] = useState<{
    assetId: string;
    detail: UIAsset | null;
  }>({ assetId: "", detail: null });

  useEffect(() => {
    if (!assetId || !canReadAsset) {
      return;
    }

    let cancelled = false;

    fetchAssetDetailById(assetId)
      .then((asset) => {
        if (!cancelled) {
          setState({ assetId, detail: asset });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState({ assetId, detail: null });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [assetId, canReadAsset]);

  if (!assetId) return null;

  const detail = canReadAsset && state.assetId === assetId ? state.detail : null;

  if (detail) {
    return (
      <div className="space-y-3 rounded-lg bg-slate-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-slate-800">
            {detail.asset_code} - {detail.asset_name}
          </p>

          <Link
            href={`/assets/${encodeURIComponent(detail.id)}`}
            className="text-xs font-medium text-blue-600 hover:underline"
          >
            Xem hồ sơ tài sản
          </Link>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <ReadField label="Loại thiết bị" value={detail.category_name} />
          <ReadField label="Model" value={detail.model_name} />
          <ReadField label="Vị trí" value={detail.location_name || "Chưa gán vị trí"} />
          <ReadField label="Đơn vị / Phụ trách" value={detail.department_name || detail.custodian_name || "—"} />
        </div>
      </div>
    );
  }

  if (projection) {
    return (
      <div className="grid gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-2">
        <ReadField label="Mã tài sản" value={projection.assetCode} />
        <ReadField label="Tên thiết bị" value={projection.assetName} />
      </div>
    );
  }

  return (
    <div className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
      Mã định danh tài sản: <strong>#{assetId}</strong>
      {!canReadAsset && (
        <p className="mt-1 text-xs text-slate-500">
          Tài khoản hiện không có quyền <code>asset.read</code> để xem chi tiết hồ sơ tài sản.
        </p>
      )}
    </div>
  );
}

export function PlanBadge({
  status,
}: {
  status: PlanStatus;
}) {
  return (
    <span className={`${badge} ${planStatusStyles[status]}`}>
      {planStatusLabels[status]}
    </span>
  );
}

export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/40 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col rounded-xl bg-white shadow-xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <h2 className="text-lg font-semibold text-slate-900">
            {title}
          </h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-2xl text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            ×
          </button>
        </div>

        <div className="min-h-0 overflow-y-auto p-5">
          {children}
        </div>
      </section>
    </div>
  );
}
