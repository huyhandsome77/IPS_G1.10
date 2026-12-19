"use client";

import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
} from "react";

import type { LifecycleStatus } from "@/types/asset";
import type { QRAsset } from "./qrTypes";

export const QR_STATUS_LABELS: Record<LifecycleStatus, string> = {
  IN_STOCK: "Chưa phân bổ",
  IN_USE: "Đang sử dụng",
  RETIRED: "Ngừng sử dụng",
  LOST: "Thất lạc",
};

const STATUS_STYLES: Record<LifecycleStatus, string> = {
  IN_STOCK: "bg-slate-100 text-slate-600",
  IN_USE: "bg-blue-100 text-blue-700",
  RETIRED: "bg-gray-200 text-gray-700",
  LOST: "bg-red-100 text-red-700",
};

export const qrStyles = {
  button:
    "inline-flex items-center justify-center gap-2 rounded-md " +
    "border border-blue-600 bg-white px-4 py-2 text-sm font-medium " +
    "text-blue-600 transition-colors hover:bg-blue-50 " +
    "focus-visible:outline-2 focus-visible:outline-offset-2 " +
    "focus-visible:outline-blue-600 " +
    "disabled:cursor-not-allowed disabled:opacity-50",

  primaryButton:
    "inline-flex items-center justify-center gap-2 rounded-md " +
    "bg-blue-600 px-5 py-2 text-sm font-medium text-white " +
    "transition-colors hover:bg-blue-700 " +
    "focus-visible:outline-2 focus-visible:outline-offset-2 " +
    "focus-visible:outline-blue-600 " +
    "disabled:cursor-not-allowed disabled:opacity-50",

  secondaryButton:
    "inline-flex items-center justify-center gap-2 rounded-md " +
    "border border-slate-300 bg-white px-4 py-2 text-sm " +
    "font-medium text-slate-700 transition-colors hover:bg-slate-50 " +
    "focus-visible:outline-2 focus-visible:outline-offset-2 " +
    "focus-visible:outline-blue-600 " +
    "disabled:cursor-not-allowed disabled:opacity-50",

  input:
    "w-full min-w-0 rounded-md border border-slate-300 bg-white " +
    "px-3 py-2 text-sm text-slate-800 outline-none " +
    "placeholder:text-slate-400 focus:border-blue-600 " +
    "focus:ring-2 focus:ring-blue-100",

  card:
    "rounded-lg border border-slate-200 bg-white p-4 " +
    "text-sm text-slate-800 shadow-sm",
};

interface QRStatusBadgeProps {
  status: LifecycleStatus;
}

export function QRStatusBadge({ status }: QRStatusBadgeProps) {
  return (
    <span
      className={
        "inline-flex rounded-full px-3 py-1 text-xs font-medium " +
        STATUS_STYLES[status]
      }
    >
      {QR_STATUS_LABELS[status]}
    </span>
  );
}

interface QRAssetInfoProps {
  asset: QRAsset;
}

export function QRAssetInfo({ asset }: QRAssetInfoProps) {
  const rows: { label: string; value: ReactNode }[] = [
    {
      label: "Mã tài sản",
      value: asset.asset_code,
    },
    {
      label: "Tên tài sản",
      value: asset.asset_name,
    },
    {
      label: "Nhóm tài sản",
      value: asset.parent_category,
    },
    {
      label: "Trạng thái",
      value: <QRStatusBadge status={asset.lifecycle_status} />,
    },
  ];

  return (
    <dl className="w-full min-w-0 divide-y divide-slate-100">
      {rows.map((row) => (
        <div
          key={row.label}
          className="grid grid-cols-[110px_minmax(0,1fr)] gap-4 py-4 text-sm"
        >
          <dt className="text-slate-600">{row.label}</dt>

          <dd className="min-w-0 break-words text-right font-medium text-slate-800">
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

interface QRModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

export function QRModal({
  title,
  onClose,
  children,
  footer,
}: QRModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;

    if (!dialog) return;

    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;

    if (!dialog.open) {
      dialog.showModal();
    }

    document.body.style.overflow = "hidden";

    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;

      if (
        previousFocus instanceof HTMLElement &&
        previousFocus.isConnected
      ) {
        previousFocus.focus();
      }
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className={
        "m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-[640px] " +
        "overflow-y-auto rounded-xl bg-white p-0 text-slate-800 " +
        "shadow-xl backdrop:bg-black/40"
      }
    >
      <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>

        <button
          type="button"
          aria-label="Đóng cửa sổ"
          onClick={onClose}
          className={
            "rounded-md p-2 text-slate-500 hover:bg-slate-100 " +
            "focus-visible:outline-2 focus-visible:outline-blue-600"
          }
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      </div>

      <div className="p-5">{children}</div>

      {footer && (
        <div className="flex flex-wrap justify-end gap-3 border-t border-slate-100 px-5 py-4">
          {footer}
        </div>
      )}
    </dialog>
  );
}

export function QRLoading({
  message = "Đang tải dữ liệu...",
}: {
  message?: string;
}) {
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-3 py-12 text-sm text-slate-500"
    >
      <span
        aria-hidden="true"
        className={
          "h-5 w-5 rounded-full border-2 border-slate-200 " +
          "border-t-blue-600 motion-safe:animate-spin"
        }
      />
      <span>{message}</span>
    </div>
  );
}