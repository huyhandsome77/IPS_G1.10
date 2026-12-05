
"use client";

import { useState } from "react";

import HandoverHistoryTable from "@/components/handovers/HandoverHistoryTable";

import {
  InfoField,
  formatDateTime,
} from "@/components/handovers/HandoverInfo";

import {
  getAllocations,
} from "@/components/allocations/mockData";

import { lifecycleLabels } from "@/components/assets/mockData";

import type { UIAsset } from "@/types/asset";

type HandoverHistoryProps = {
  asset: UIAsset;
};

export default function HandoverHistory({
  asset,
}: HandoverHistoryProps) {
  const [transactions] = useState(() =>
    getAllocations().filter(
      (item) =>
        item.asset_id === asset.id &&
        item.transaction_type === "ALLOCATION"
    )
  );

  // Chỉ cập nhật trách nhiệm khi đã tiếp nhận thành công
  const latestAllocation = transactions
    .filter(
      (item) =>
        item.status === "COMPLETED" &&
        item.receipt_result === "RECEIVED"
    )
    .sort(
      (a, b) =>
        Date.parse(b.completed_at || b.updated_at) -
        Date.parse(a.completed_at || a.updated_at)
    )[0];

  const currentDepartment = latestAllocation
    ? latestAllocation.department_name
    : asset.department_name;

  const currentCustodian = latestAllocation
    ? latestAllocation.custodian_name
    : asset.custodian_name;

  const currentLocation = latestAllocation
    ? latestAllocation.location_name
    : asset.location_name;

  const currentResponsibility = [
    currentDepartment,
    currentCustodian,
  ]
    .filter(Boolean)
    .join(" / ");

  const currentLifecycle = latestAllocation
    ? "IN_USE"
    : asset.lifecycle_status;

  const hasPending = transactions.some(
    (item) =>
      item.status === "PENDING" &&
      item.receipt_result === null
  );

  const isPending =
    hasPending &&
    currentLifecycle === "IN_STOCK" &&
    !currentCustodian;

  const currentStatusLabel =
    currentLifecycle === "IN_USE"
      ? "Đang được giao"
      : isPending
        ? "Chờ tiếp nhận"
        : lifecycleLabels[currentLifecycle];

  const statusColor =
    currentLifecycle === "IN_USE"
      ? "bg-blue-100 text-blue-700"
      : isPending
        ? "bg-amber-100 text-amber-700"
        : "bg-slate-100 text-slate-600";

  const currentEffectiveAt =
    latestAllocation?.received_at ||
    latestAllocation?.completed_at ||
    null;

  return (
    <div className="space-y-5">
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3">
          <h2 className="text-lg font-semibold text-[#0F172A]">
            Thông tin phân bổ hiện tại
          </h2>

          {latestAllocation && (
            <span className="text-xs text-[#64748B]">
              Dữ liệu mô phỏng
            </span>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-x-5 gap-y-5 max-sm:grid-cols-1">
          <InfoField label="Đơn vị / người phụ trách">
            {currentResponsibility || "Chưa phân bổ"}
          </InfoField>

          <InfoField label="Vị trí sử dụng">
            {currentLocation || "Chưa xác định"}
          </InfoField>

          <div className="flex flex-wrap items-center gap-3">
            <p className="text-[13px] text-[#64748B]">
              Trạng thái phân bổ
            </p>

            <span
              className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${statusColor}`}
            >
              {currentStatusLabel}
            </span>
          </div>

          <InfoField label="Thời điểm hiệu lực">
            {currentEffectiveAt
              ? formatDateTime(currentEffectiveAt)
              : currentLifecycle === "IN_STOCK"
                ? "Chưa có hiệu lực"
                : "—"}
          </InfoField>
        </div>
      </section>

      <HandoverHistoryTable
        transactions={transactions}
      />
    </div>
  );
}
