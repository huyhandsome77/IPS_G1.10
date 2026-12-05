"use client";

import { useEffect, useState } from "react";

import HandoverHistoryTable from "@/components/handovers/HandoverHistoryTable";

import {
  InfoField,
  formatDateTime,
} from "@/components/handovers/HandoverInfo";

import type { Allocation } from "@/components/allocations/mockData";

import { lifecycleLabels } from "@/components/assets/mockData";

import { fetchAssetAllocationHistory } from "@/lib/api/allocations";

import type { UIAsset } from "@/types/asset";

type HandoverHistoryProps = {
  asset: UIAsset;
};

export default function HandoverHistory({
  asset,
}: HandoverHistoryProps) {
  const [transactions, setTransactions] = useState<Allocation[]>([]);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let isMounted = true;

    async function loadHistory() {
      try {
        const data = await fetchAssetAllocationHistory(asset.asset_code);
        if (!isMounted) return;
        setTransactions(data);
        setError("");
      } catch (err) {
        if (!isMounted) return;
        setTransactions([]);
        setError(
          err instanceof Error
            ? err.message
            : "Không thể tải lịch sử phân bổ / bàn giao."
        );
      } finally {
        if (isMounted) {
          setIsReady(true);
        }
      }
    }

    loadHistory();

    return () => {
      isMounted = false;
    };
  }, [asset.asset_code, reloadKey]);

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

  const currentDepartment = asset.department_name;
  const currentCustodian = asset.custodian_name;
  const currentLocation = asset.location_name;

  const currentResponsibility = [
    currentDepartment,
    currentCustodian,
  ]
    .filter(Boolean)
    .join(" / ");

  const currentLifecycle = asset.lifecycle_status;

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

      {!isReady ? (
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
          Đang tải lịch sử phân bổ / bàn giao...
        </div>
      ) : error ? (
        <div
          role="alert"
          className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center"
        >
          <p className="text-sm text-red-600">{error}</p>
          <button
            type="button"
            onClick={() => {
              setIsReady(false);
              setError("");
              setReloadKey((k) => k + 1);
            }}
            className="mt-4 rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Thử lại
          </button>
        </div>
      ) : (
        <HandoverHistoryTable transactions={transactions} />
      )}
    </div>
  );
}
