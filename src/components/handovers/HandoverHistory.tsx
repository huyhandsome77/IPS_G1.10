"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import HandoverHistoryTable from "@/components/handovers/HandoverHistoryTable";
import {
  InfoField,
  formatDateTime,
} from "@/components/handovers/HandoverInfo";
import type { Allocation } from "@/components/allocations/mockData";
import { lifecycleLabels } from "@/components/assets/mockData";
import { fetchAssetAllocationHistory } from "@/lib/api/allocations";
import {
  businessStateColors,
  businessStateLabels,
  fetchUnifiedMovementHistory,
  transactionTypeLabels,
  type ApiMovementHistoryEntryDto,
  type MovementTransactionType,
} from "@/lib/api/movements";
import type { UIAsset } from "@/types/asset";

type HandoverHistoryProps = {
  asset: UIAsset;
};

function formatParty(
  dept?: string | null,
  cust?: string | null,
  loc?: string | null
): string {
  const parts = [dept, cust, loc].filter(Boolean);
  return parts.length > 0 ? parts.join(" / ") : "—";
}

function getDetailHref(entry: ApiMovementHistoryEntryDto): string | null {
  if (entry.transactionType === "ALLOCATION") {
    return entry.status === "DRAFT"
      ? `/allocations/${encodeURIComponent(entry.id)}`
      : `/handovers/${encodeURIComponent(entry.id)}`;
  }
  if (entry.transactionType === "TRANSFER") {
    return `/movements/transfers/${encodeURIComponent(entry.id)}`;
  }
  if (entry.transactionType === "RECOVERY") {
    return `/movements/recalls/${encodeURIComponent(entry.id)}`;
  }
  return null;
}

export default function HandoverHistory({ asset }: HandoverHistoryProps) {
  const [unifiedEntries, setUnifiedEntries] = useState<
    ApiMovementHistoryEntryDto[] | null
  >(null);
  const [legacyTransactions, setLegacyTransactions] = useState<Allocation[]>(
    []
  );
  const [typeFilter, setTypeFilter] = useState<"" | MovementTransactionType>(
    ""
  );
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let isMounted = true;

    async function loadHistory() {
      setIsReady(false);
      setError("");
      try {
        const res = await fetchUnifiedMovementHistory(asset.asset_code, {
          limit: 100,
          sortOrder: "desc",
          transactionType: typeFilter || undefined,
        });
        if (!isMounted) return;
        setUnifiedEntries(res.history);
        setLegacyTransactions([]);
      } catch (unifiedErr) {
        // Fallback sang API lịch sử phân bổ Sprint 3 nếu tài khoản chưa có quyền movement.history.read
        try {
          const data = await fetchAssetAllocationHistory(asset.asset_code);
          if (!isMounted) return;
          setUnifiedEntries(null);
          setLegacyTransactions(data);
        } catch {
          if (!isMounted) return;
          setUnifiedEntries(null);
          setLegacyTransactions([]);
          setError(
            unifiedErr instanceof Error
              ? unifiedErr.message
              : "Không thể tải lịch sử phân bổ / biến động."
          );
        }
      } finally {
        if (isMounted) setIsReady(true);
      }
    }

    void loadHistory();
    return () => {
      isMounted = false;
    };
  }, [asset.asset_code, typeFilter, reloadKey]);

  const currentDepartment = asset.department_name;
  const currentCustodian = asset.custodian_name;
  const currentLocation = asset.location_name;
  const currentResponsibility = [currentDepartment, currentCustodian]
    .filter(Boolean)
    .join(" / ");
  const currentLifecycle = asset.lifecycle_status;

  const latestEffective = unifiedEntries
    ? unifiedEntries.find(
        (e) =>
          e.status === "COMPLETED" &&
          (e.transactionType === "ALLOCATION" ||
            e.transactionType === "TRANSFER" ||
            e.transactionType === "RECOVERY" ||
            e.transactionType === "LOCATION_CHANGE")
      )
    : null;

  const latestLegacy = legacyTransactions
    .filter(
      (item) =>
        item.status === "COMPLETED" && item.receipt_result === "RECEIVED"
    )
    .sort(
      (a, b) =>
        Date.parse(b.completed_at || b.updated_at) -
        Date.parse(a.completed_at || a.updated_at)
    )[0];

  const currentEffectiveAt =
    latestEffective?.effectiveAt ||
    latestEffective?.completedAt ||
    latestLegacy?.received_at ||
    latestLegacy?.completed_at ||
    null;

  const currentStatusLabel =
    currentLifecycle === "IN_USE"
      ? "Đang được giao"
      : lifecycleLabels[currentLifecycle];

  const statusColor =
    currentLifecycle === "IN_USE"
      ? "bg-blue-100 text-blue-700"
      : "bg-slate-100 text-slate-600";

  return (
    <div className="space-y-5">
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3">
          <h2 className="text-lg font-semibold text-[#0F172A]">
            Thông tin quản lý hiện tại
          </h2>
          <Link
            href="/movements"
            className="text-xs font-medium text-[#2563EB] hover:underline"
          >
            Đi tới Quản lý biến động →
          </Link>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-x-5 gap-y-5 max-sm:grid-cols-1">
          <InfoField label="Đơn vị / người phụ trách">
            {currentResponsibility || "Chưa phân bổ"}
          </InfoField>

          <InfoField label="Vị trí sử dụng">
            {currentLocation || "Chưa xác định"}
          </InfoField>

          <div className="flex flex-wrap items-center gap-3">
            <p className="text-[13px] text-[#64748B]">Trạng thái quản lý</p>
            <span
              className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${statusColor}`}
            >
              {currentStatusLabel}
            </span>
          </div>

          <InfoField label="Thời điểm biến động hiệu lực gần nhất">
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
          Đang tải lịch sử biến động tài sản...
        </div>
      ) : error ? (
        <div
          role="alert"
          className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center"
        >
          <p className="text-sm text-red-600">{error}</p>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="mt-4 rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Thử lại
          </button>
        </div>
      ) : unifiedEntries !== null ? (
        <section className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] px-5 py-4">
            <div>
              <h2 className="text-lg font-semibold text-[#0F172A]">
                Lịch sử biến động thống nhất (Phân bổ · Điều chuyển · Đổi vị trí · Thu hồi)
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Hiển thị theo thời gian giảm dần (UTC+7), giữ nguyên lịch sử cũ
                và phân biệt giao dịch có hiệu lực / chưa hoàn tất.
              </p>
            </div>

            <select
              aria-label="Lọc theo loại biến động"
              value={typeFilter}
              onChange={(e) =>
                setTypeFilter(e.target.value as "" | MovementTransactionType)
              }
              className="h-9 rounded-md border border-[#CBD5E1] bg-white px-3 text-xs text-[#334155] outline-none focus:border-[#2563EB]"
            >
              <option value="">Tất cả loại biến động</option>
              <option value="ALLOCATION">Phân bổ / Bàn giao</option>
              <option value="TRANSFER">Điều chuyển</option>
              <option value="LOCATION_CHANGE">Thay đổi vị trí</option>
              <option value="RECOVERY">Thu hồi</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] border-collapse text-left text-[13px]">
              <thead className="bg-[#F1F5F9] text-[#334155]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Thời điểm</th>
                  <th className="px-4 py-3 font-semibold">Loại / Mã phiếu</th>
                  <th className="px-4 py-3 font-semibold">Trước biến động</th>
                  <th className="px-4 py-3 font-semibold">Sau / Đích biến động</th>
                  <th className="px-4 py-3 font-semibold">Người thực hiện / Lý do</th>
                  <th className="px-4 py-3 text-center font-semibold">Trạng thái</th>
                  <th className="px-4 py-3 text-center font-semibold">Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {unifiedEntries.map((entry) => {
                  const href = getDetailHref(entry);
                  const actorName =
                    entry.completer?.fullName ||
                    entry.receiver?.fullName ||
                    entry.creator?.fullName ||
                    "—";

                  return (
                    <tr
                      key={entry.id}
                      className="border-b border-[#E2E8F0] hover:bg-slate-50"
                    >
                      <td className="whitespace-nowrap px-4 py-3.5 text-[#334155]">
                        <p>{formatDateTime(entry.effectiveAt || entry.createdAt)}</p>
                        {entry.effectiveAt && (
                          <p className="text-[11px] text-green-700">
                            Có hiệu lực
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-[#0F172A]">
                          {transactionTypeLabels[entry.transactionType] ||
                            entry.transactionType}
                        </p>
                        <p className="text-xs text-[#64748B]">
                          {entry.transactionCode}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#475569]">
                        {formatParty(
                          entry.from?.department?.departmentName,
                          entry.from?.custodian?.fullName,
                          entry.from?.location?.locationName
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#0F172A]">
                        {formatParty(
                          entry.to?.department?.departmentName,
                          entry.to?.custodian?.fullName ||
                            entry.expectedReceiver?.fullName,
                          entry.to?.location?.locationName
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#334155]">
                        <p className="font-medium">{actorName}</p>
                        <p className="mt-0.5 text-[#64748B]">
                          {entry.reason || entry.receiptNote || "—"}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <span
                          className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${
                            businessStateColors[entry.businessState]
                          }`}
                        >
                          {businessStateLabels[entry.businessState]}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        {href ? (
                          <Link
                            href={href}
                            className="font-medium text-[#2563EB] hover:underline"
                          >
                            Xem phiếu
                          </Link>
                        ) : (
                          <span className="text-xs text-[#94A3B8]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {unifiedEntries.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-14 text-center text-sm text-[#64748B]"
                    >
                      Tài sản chưa có lịch sử biến động nào phù hợp bộ lọc.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="px-5 py-3 text-xs text-[#64748B]">
            Tổng cộng {unifiedEntries.length} bản ghi biến động.
          </div>
        </section>
      ) : (
        <HandoverHistoryTable transactions={legacyTransactions} />
      )}
    </div>
  );
}
