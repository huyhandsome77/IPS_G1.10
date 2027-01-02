"use client";

import {
  useSyncExternalStore,
  type ReactNode,
} from "react";

import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Loader2,
} from "lucide-react";

import {
  repairStatusLabels,
  repairStatusStyles,
  repairPriorityLabels,
  repairPriorityStyles,
  repairOutcomeLabels,
  repairOutcomeStyles,
  type RepairStatus,
  type RepairPriority,
  type RepairOutcome,
} from "./repairTypes";

import {
  getRepairContext,
  getServerRepairContext,
  subscribeRepairService,
  repairService,
  type RepairContext,
} from "./repairService";

export const card =
  "rounded-xl border border-slate-200 bg-white p-5 shadow-sm";

export const input =
  "min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none transition-colors focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-100";

export const primary =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50";

export const secondary =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

export const danger =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50";

export const badge =
  "inline-flex items-center whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium";

export function inputClass(
  error?: string
): string {
  if (!error) return input;

  return `${input} !border-red-500 focus:!border-red-500 focus:!ring-red-100`;
}

export function useRepairAccess(): RepairContext {
  return useSyncExternalStore(
    subscribeRepairService,
    getRepairContext,
    getServerRepairContext
  );
}

export function formatRepairDate(
  value: string | null | undefined
): string {
  if (!value) return "—";

  if (
    /^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    const [year, month, day] =
      value.split("-");

    return `${day}/${month}/${year}`;
  }

  const date = new Date(value);

  if (
    !Number.isFinite(date.getTime())
  ) {
    return "—";
  }

  return new Intl.DateTimeFormat(
    "vi-VN",
    {
      timeZone: "Asia/Ho_Chi_Minh",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }
  ).format(date);
}

export function formatRepairDateTime(
  value: string | null | undefined
): string {
  if (!value) return "—";

  const date = new Date(value);

  if (
    !Number.isFinite(date.getTime())
  ) {
    return "—";
  }

  const time = new Intl.DateTimeFormat(
    "vi-VN",
    {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }
  ).format(date);

  return `${time} ${formatRepairDate(value)}`;
}

export function RepairHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          {title}
        </h1>

        {description && (
          <p className="mt-1 text-sm text-slate-500">
            {description}
          </p>
        )}
      </div>

      {action}
    </div>
  );
}

export function RepairStatusBadge({
  status,
}: {
  status: RepairStatus;
}) {
  return (
    <span
      className={`${badge} ${repairStatusStyles[status]}`}
    >
      {repairStatusLabels[status]}
    </span>
  );
}

export function RepairPriorityBadge({
  priority,
}: {
  priority: RepairPriority;
}) {
  return (
    <span
      className={`${badge} ${repairPriorityStyles[priority]}`}
    >
      {repairPriorityLabels[priority]}
    </span>
  );
}

export function RepairOutcomeBadge({
  outcome,
}: {
  outcome: RepairOutcome;
}) {
  return (
    <span
      className={`${badge} ${repairOutcomeStyles[outcome]}`}
    >
      {repairOutcomeLabels[outcome]}
    </span>
  );
}

export function FieldError({
  message,
}: {
  message?: string;
}) {
  if (!message) return null;

  return (
    <p
      role="alert"
      className="mt-1.5 flex items-start gap-1.5 text-xs text-red-600"
    >
      <AlertCircle
        size={14}
        className="mt-0.5 shrink-0"
      />
      {message}
    </p>
  );
}

export function RepairField({
  label,
  required,
  error,
  children,
  htmlFor,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label
        htmlFor={htmlFor}
        className="block text-sm font-medium text-slate-700"
      >
        {label}

        {required && (
          <span className="ml-1 text-red-500">
            *
          </span>
        )}
      </label>

      {children}

      <FieldError message={error} />
    </div>
  );
}

export function RepairErrorMessage({
  message,
}: {
  message?: string;
}) {
  if (!message) return null;

  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
    >
      <AlertCircle
        size={18}
        className="mt-0.5 shrink-0"
      />

      <span>{message}</span>
    </div>
  );
}

export function RepairSuccessMessage({
  message,
}: {
  message?: string;
}) {
  if (!message) return null;

  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700"
    >
      <CheckCircle2
        size={18}
        className="shrink-0"
      />

      {message}
    </div>
  );
}

export function RepairLoading({
  message = "Đang tải dữ liệu...",
}: {
  message?: string;
}) {
  return (
    <div
      role="status"
      className={`${card} flex min-h-36 items-center justify-center gap-2 text-sm text-slate-500`}
    >
      <Loader2
        size={18}
        className="animate-spin"
      />

      {message}
    </div>
  );
}

export function RepairEmpty({
  message = "Không có phiếu sửa chữa phù hợp.",
}: {
  message?: string;
}) {
  return (
    <div className="flex min-h-36 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-slate-500">
      <ClipboardList
        size={28}
        className="text-slate-300"
      />

      {message}
    </div>
  );
}

const roleLabels = {
  NVQLTS: "NVQLTS",
  NVKT: "NVKT",
  NQL: "NQL",
  NPT: "NPT",
};

export function RepairPreviewPanel({
  access,
  onError,
}: {
  access: RepairContext;
  onError?: (message: string) => void;
}) {
  if (!access.preview || !access.ready) {
    return null;
  }

  function runAction(
    action: () => void
  ) {
    try {
      action();
      onError?.("");
    } catch (error) {
      onError?.(
        error instanceof Error
          ? error.message
          : "Không thể cập nhật dữ liệu kiểm thử."
      );
    }
  }

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
      <div className="flex items-center gap-2">
        <ClipboardList size={17} />

        <p>
          <strong>Chế độ kiểm thử FE:</strong>{" "}

          Dữ liệu mô phỏng, chưa kết nối API.
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="repair-preview-user">
            Kiểm thử vai trò:
          </label>

          <select
            id="repair-preview-user"
            className={`${input} max-w-full sm:w-80`}
            value={access.actorId}
            onChange={(event) => {
              const userId = event.target.value;

              runAction(
                () =>
                  repairService.choosePreviewUser(
                    userId
                  )
              );
            }}
          >
            {access.users.map((user) => (
              <option
                key={user.id}
                value={user.id}
              >
                {user.name} - {roleLabels[user.role]}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          className="rounded-md border border-amber-300 bg-white px-3 py-2 text-xs text-amber-800 hover:bg-amber-100"
          onClick={() => {
            if (
              window.confirm(
                "Bạn có muốn đặt lại toàn bộ dữ liệu sửa chữa mô phỏng?"
              )
            ) {
              runAction(() => {
                repairService.resetPreview();
              });
            }
          }}
        >
          Đặt lại dữ liệu kiểm thử
        </button>
      </div>
    </div>
  );
}