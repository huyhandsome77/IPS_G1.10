import Link from "next/link";
import type { ReactNode } from "react";

import {
  getHandoverCode,
  getTransactionStatusLabel,
  type Handover,
  type TransactionStatus,
} from "@/components/allocations/mockData";

import type { UIAsset } from "@/types/asset";

type HandoverInfoProps = {
  handover: Handover;
  asset: UIAsset;
};

const statusColors: Record<TransactionStatus, string> = {
  DRAFT: "bg-slate-100 text-slate-600",
  PENDING: "bg-amber-100 text-amber-700",
  COMPLETED: "bg-green-100 text-green-700",
  CANCELLED: "bg-red-100 text-red-700",
};

export function formatDateTime(
  value: string | null | undefined
): string {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

export function InfoField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div>
      <p className="text-[13px] text-[#64748B]">
        {label}
      </p>

      <div className="mt-1 break-words text-sm font-medium text-[#334155]">
        {children}
      </div>
    </div>
  );
}

export function StatusBadge({
  handover,
}: {
  handover: Handover;
}) {
  const color =
    handover.receipt_result === "NOT_RECEIVED"
      ? "bg-red-100 text-red-700"
      : statusColors[handover.status];

  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${color}`}
    >
      {getTransactionStatusLabel(handover)}
    </span>
  );
}

export function Notice({
  children,
  variant = "info",
}: {
  children: ReactNode;
  variant?: "info" | "success" | "error";
}) {
  const colors = {
    info: "border-blue-100 bg-blue-50 text-[#475569]",
    success: "border-green-100 bg-green-100 text-green-700",
    error: "border-red-100 bg-red-50 text-red-700",
  };

  return (
    <div
      role="status"
      className={`flex items-start gap-3 rounded-md border px-4 py-3 text-[13px] leading-5 ${colors[variant]}`}
    >
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="mt-0.5 shrink-0"
      >
        <circle cx="12" cy="12" r="9" />

        {variant === "success" ? (
          <path d="m8 12 3 3 5-6" />
        ) : (
          <path d="M12 11v5M12 8h.01" />
        )}
      </svg>

      <div>{children}</div>
    </div>
  );
}

export default function HandoverInfo({
  handover,
  asset,
}: HandoverInfoProps) {
  const senderName = [handover.handover_by_name, asset.department_name]
    .filter(Boolean)
    .join(" / ");

  const receiverName = [
    handover.custodian_name,
    handover.department_name,
  ]
    .filter(Boolean)
    .join(" / ");

  return (
    <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
      <h2 className="border-b border-[#E2E8F0] pb-3 text-lg font-semibold text-[#0F172A]">
        Thông tin phiếu bàn giao
      </h2>

      <div className="mt-4 grid grid-cols-2 gap-x-5 gap-y-5 max-sm:grid-cols-1">
        <InfoField label="Mã phiếu">
          <span className="font-semibold text-[#2563EB]">
            {getHandoverCode(handover)}
          </span>
        </InfoField>

        <InfoField label="Tài sản">
          <Link
            href={`/assets/${encodeURIComponent(asset.id)}`}
            className="hover:text-[#2563EB] hover:underline"
          >
            {asset.asset_code} – {asset.asset_name}
          </Link>
        </InfoField>

        <InfoField label="Người giao / đơn vị giao">
          {senderName || "—"}
        </InfoField>

        <InfoField label="Người nhận / đơn vị nhận">
          {receiverName || "—"}
        </InfoField>

        <InfoField label="Vị trí nhận / thời điểm dự kiến">
          {handover.location_name || "—"}
          {" / "}
          {formatDateTime(handover.expected_handover_at || handover.planned_at)}
        </InfoField>

        <InfoField label="Trạng thái giao nhận">
          <StatusBadge handover={handover} />
        </InfoField>
      </div>
    </section>
  );
}
