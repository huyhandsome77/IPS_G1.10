"use client";

import {
  useSyncExternalStore,
  type ReactNode,
} from "react";

import Link from "next/link";

import {
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  ClipboardList,
} from "lucide-react";

import {
  getStoredAuthSession,
  subscribeAuthSession,
  hasAllPermissions,
  type AuthSession,
} from "@/lib/api/auth";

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

// Giữ vai trò kiểm thử khi chuyển trang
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

  function can(permission: string) {
    if (!maintenancePreviewEnabled) {
      return false;
    }

    // Quyền mô phỏng để test FE
    if (role === "NVKT") {
      return true;
    }

    if (role === "READ_ONLY") {
      return false;
    }

    return (
      Array.isArray(session?.permissions) &&
      hasAllPermissions(
        ["maintenance.read", permission],
        session.permissions
      )
    );
  }

  return {
    role,
    setRole: setPreviewRole,
    can,
    actor:
      role === "NVKT"
        ? "Nhân viên kỹ thuật"
        : session?.user.fullName || "—",
  };
}

export type MaintenanceAccess =
  ReturnType<typeof useAccess>;

export function PreviewPanel({
  access,
}: {
  access: MaintenanceAccess;
}) {
  if (!maintenancePreviewEnabled) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
        Chưa kết nối nguồn dữ liệu bảo trì.
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <div className="flex items-center gap-2">
        <ClipboardList size={17} className="shrink-0" />

        <p>
          <strong>Chế độ kiểm thử FE:</strong>{" "}
          Dữ liệu và quyền mô phỏng không lưu vào hệ thống.
        </p>
      </div>

      <label className="flex flex-wrap items-center gap-3">
        <span>Kiểm thử vai trò:</span>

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
}: {
  message: string;
}) {
  if (!message) return null;

  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
    >
      <AlertCircle
        size={17}
        className="mt-0.5 shrink-0"
      />

      {message}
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

export function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Không thể thực hiện thao tác.";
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