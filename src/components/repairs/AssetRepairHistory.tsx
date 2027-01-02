"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Eye, Plus, RefreshCw } from "lucide-react";

import Pagination from "@/components/common/Pagination";
import { hasPermission } from "@/lib/api/auth";
import {
  fetchAssetRepairHistoryApi,
  formatRepairApiError,
  type ApiAssetRepairHistoryItem,
  type ApiRepairPagination,
} from "@/lib/api/repairs";
import {
  repairConditionLabels,
  repairOutcomeLabels,
  repairPriorityLabels,
  repairStatusLabels,
  type RepairOutcome,
  type RepairPriority,
  type RepairStatus,
} from "@/components/repairs/repairTypes";
import {
  card,
  formatRepairDateTime,
  input,
  primary,
  RepairErrorMessage,
  RepairLoading,
  RepairOutcomeBadge,
  RepairPriorityBadge,
  RepairStatusBadge,
  secondary,
} from "@/components/repairs/RepairCommon";

export default function AssetRepairHistory({
  assetId,
  assetRetired = false,
}: {
  assetId: string;
  assetRetired?: boolean;
}) {
  const canRead = hasPermission("repair.read");
  const canCreate = hasPermission("repair.create");

  const [status, setStatus] = useState<"" | RepairStatus>("");
  const [outcome, setOutcome] = useState<"" | RepairOutcome>("");
  const [priority, setPriority] = useState<"" | RepairPriority>("");
  const [page, setPage] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  const loadKey = `${assetId}:${page}:${status}:${outcome}:${priority}:${refreshTick}`;
  const [state, setState] = useState<{
    key: string;
    data: ApiAssetRepairHistoryItem[];
    pagination: ApiRepairPagination;
    error: string;
  }>({
    key: "",
    data: [],
    pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    error: "",
  });

  const loading = canRead && state.key !== loadKey;
  const rows = state.key === loadKey ? state.data : [];
  const pagination =
    state.key === loadKey
      ? state.pagination
      : { page: 1, limit: 10, total: 0, totalPages: 0 };
  const error = state.key === loadKey ? state.error : "";

  useEffect(() => {
    if (!canRead) return;

    const controller = new AbortController();
    let active = true;

    fetchAssetRepairHistoryApi(
      assetId,
      {
        page,
        limit: 10,
        status: status || undefined,
        outcome: outcome || undefined,
        priority: priority || undefined,
      },
      controller.signal
    )
      .then((res) => {
        if (!active) return;
        setState({
          key: loadKey,
          data: res.data,
          pagination: res.pagination,
          error: "",
        });
      })
      .catch((caughtError) => {
        if (!active || controller.signal.aborted) return;
        setState({
          key: loadKey,
          data: [],
          pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
          error: formatRepairApiError(caughtError),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [canRead, loadKey, assetId, page, status, outcome, priority]);

  if (!canRead) {
    return (
      <section className={card}>
        <RepairErrorMessage message="Tài khoản hiện không có quyền repair.read để tra cứu lịch sử sửa chữa của tài sản." />
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Lịch sử sửa chữa thiết bị
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Tổng {pagination.total} đợt sửa chữa đã ghi nhận (độc lập với lịch sử
            bảo trì, mới nhất trước — UTC+7)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            className={`${input} w-40`}
            aria-label="Lọc trạng thái phiếu sửa chữa"
            value={status}
            onChange={(event) => {
              const nextStatus = event.target.value as "" | RepairStatus;
              setStatus(nextStatus);
              if (nextStatus && nextStatus !== "CLOSED") {
                setOutcome("");
              }
              setPage(1);
            }}
          >
            <option value="">Tất cả trạng thái</option>
            {Object.entries(repairStatusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>

          <select
            className={`${input} w-44`}
            aria-label="Lọc kết quả sửa chữa"
            value={outcome}
            onChange={(event) => {
              const nextOutcome = event.target.value as "" | RepairOutcome;
              setOutcome(nextOutcome);
              if (nextOutcome) {
                setStatus("CLOSED");
              }
              setPage(1);
            }}
          >
            <option value="">Tất cả kết quả</option>
            {Object.entries(repairOutcomeLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>

          <select
            className={`${input} w-36`}
            aria-label="Lọc mức ưu tiên"
            value={priority}
            onChange={(event) => {
              setPriority(event.target.value as "" | RepairPriority);
              setPage(1);
            }}
          >
            <option value="">Tất cả ưu tiên</option>
            {Object.entries(repairPriorityLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>

          <button
            type="button"
            className={secondary}
            onClick={triggerRefresh}
            disabled={loading}
          >
            <RefreshCw size={15} />
            Làm mới
          </button>

          {canCreate && !assetRetired && (
            <Link
              href={`/repairs/new?assetId=${encodeURIComponent(assetId)}`}
              className={primary}
            >
              <Plus size={15} />
              Lập phiếu sửa chữa
            </Link>
          )}
        </div>
      </div>

      {error && (
        <div className="space-y-3 p-5 pb-0">
          <RepairErrorMessage message={error} />
          <button
            type="button"
            className={secondary}
            onClick={triggerRefresh}
          >
            Thử lại
          </button>
        </div>
      )}

      {loading ? (
        <div className="p-5">
          <RepairLoading message="Đang tải lịch sử sửa chữa..." />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                {[
                  "Mã phiếu",
                  "Phát hiện lúc",
                  "Hiện tượng / Ưu tiên",
                  "Trạng thái",
                  "Kết quả cuối",
                  "Tình trạng (Trước → Sau)",
                  "Thao tác",
                ].map((label) => (
                  <th
                    key={label}
                    scope="col"
                    className="whitespace-nowrap px-4 py-3.5"
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.repairId} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-3.5 font-medium text-slate-900">
                    <Link
                      href={`/repairs/${encodeURIComponent(row.repairId)}`}
                      className="text-blue-600 hover:underline"
                    >
                      {row.repairCode}
                    </Link>
                    {row.previousRepairId && (
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Liên kết đợt trước #{row.previousRepairId}
                      </p>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-slate-700">
                    {formatRepairDateTime(row.detectedAt)}
                    {row.closedAt && (
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Đóng: {formatRepairDateTime(row.closedAt)}
                      </p>
                    )}
                  </td>
                  <td className="max-w-xs px-4 py-3.5">
                    <p
                      className="line-clamp-2 text-slate-700"
                      title={row.description ?? ""}
                    >
                      {row.description || "—"}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      <RepairPriorityBadge priority={row.priority} />
                      {row.initialSource === "MAINTENANCE" && (
                        <span className="rounded bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                          Từ bảo trì
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5">
                    <RepairStatusBadge status={row.status} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5">
                    {row.finalOutcome ? (
                      <RepairOutcomeBadge outcome={row.finalOutcome} />
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-700">
                    {row.result ? (
                      <div>
                        <span>
                          {repairConditionLabels[row.result.conditionBefore]} →{" "}
                          <strong>
                            {repairConditionLabels[row.result.conditionAfter]}
                          </strong>
                        </span>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {row.result.assessmentMode === "NEW"
                            ? "Đánh giá mới"
                            : "Giữ nguyên đánh giá"}
                        </p>
                      </div>
                    ) : (
                      <span className="text-slate-400">Chưa có kết quả</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5">
                    <Link
                      href={`/repairs/${encodeURIComponent(row.repairId)}`}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline"
                    >
                      <Eye size={15} />
                      Chi tiết
                    </Link>
                  </td>
                </tr>
              ))}

              {rows.length === 0 && !error && (
                <tr>
                  <td
                    colSpan={7}
                    className="p-10 text-center text-sm text-slate-500"
                  >
                    Tài sản chưa phát sinh lịch sử sửa chữa.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {pagination.totalPages > 1 && (
        <div className="flex justify-end border-t border-slate-200 p-4">
          <Pagination
            currentPage={pagination.page}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
          />
        </div>
      )}
    </section>
  );
}
