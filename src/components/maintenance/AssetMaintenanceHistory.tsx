"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Eye, RefreshCw } from "lucide-react";

import Pagination from "@/components/common/Pagination";
import {
  fetchAssetMaintenanceHistory,
  fetchMaintenanceAssets,
  type MaintenanceAssetScheduleDto,
  type MaintenancePagination,
  type MaintenanceResultHistoryDto,
  type MaintenanceResultOutcome,
  type MaintenanceWorkSource,
} from "@/lib/api/maintenance";

import { formatMaintenanceDate, kindLabels } from "@/components/maintenance/demoData";
import {
  badge,
  card,
  DueStatusBadge,
  ErrorMessage,
  formatMaintenanceDateTime,
  input,
  LoadingPanel,
  PlanBadge,
  primary,
  ReadField,
  secondary,
  errorText,
  useAccess,
} from "@/components/maintenance/MaintenanceCommon";

const OUTCOME_LABELS: Record<string, string> = {
  PASSED: "Đạt yêu cầu",
  FOLLOW_UP: "Cần bổ sung",
  REPAIR_REQUIRED: "Phát hiện hư hỏng",
};

const OUTCOME_STYLES: Record<string, string> = {
  PASSED: "bg-emerald-50 text-emerald-700",
  FOLLOW_UP: "bg-amber-50 text-amber-700",
  REPAIR_REQUIRED: "bg-rose-50 text-rose-700",
};

export default function AssetMaintenanceHistory({
  assetId,
}: {
  assetId: string;
}) {
  const access = useAccess();
  const canReadWorks = access.hasPermission("maintenance.work.read");
  const canReadPlans = access.hasPermission("maintenance.read");
  const canManagePlans = access.hasPermission("maintenance.plan.manage");

  const [source, setSource] = useState<"" | MaintenanceWorkSource>("");
  const [outcome, setOutcome] = useState<"" | MaintenanceResultOutcome>("");
  const [page, setPage] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  const shouldLoadSummary = access.isAuthenticated && canReadPlans;
  const summaryKey = `${assetId}:${refreshTick}`;
  const [summaryState, setSummaryState] = useState<{
    key: string;
    data: MaintenanceAssetScheduleDto | null;
  }>({ key: "", data: null });

  const summary =
    shouldLoadSummary && summaryState.key === summaryKey
      ? summaryState.data
      : null;

  const shouldLoadHistory = access.isAuthenticated && canReadWorks;
  const historyKey = `${assetId}:${page}:${source}:${outcome}:${refreshTick}`;
  const [historyState, setHistoryState] = useState<{
    key: string;
    data: MaintenanceResultHistoryDto[];
    pagination: MaintenancePagination;
    error: string;
  }>({
    key: "",
    data: [],
    pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    error: "",
  });

  const loading = shouldLoadHistory && historyState.key !== historyKey;
  const rows = historyState.key === historyKey ? historyState.data : [];
  const pagination =
    historyState.key === historyKey
      ? historyState.pagination
      : { page: 1, limit: 10, total: 0, totalPages: 0 };
  const error = historyState.key === historyKey ? historyState.error : "";

  useEffect(() => {
    if (!shouldLoadSummary) return;

    const controller = new AbortController();
    let active = true;

    fetchMaintenanceAssets({ assetId, page: 1, limit: 1 }, controller.signal)
      .then((res) => {
        if (!active) return;
        setSummaryState({ key: summaryKey, data: res.data[0] ?? null });
      })
      .catch(() => {
        if (!active || controller.signal.aborted) return;
        setSummaryState({ key: summaryKey, data: null });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoadSummary, summaryKey, assetId]);

  useEffect(() => {
    if (!shouldLoadHistory) return;

    const controller = new AbortController();
    let active = true;

    fetchAssetMaintenanceHistory(
      assetId,
      {
        page,
        limit: 10,
        source: source || undefined,
        outcome: outcome || undefined,
      },
      controller.signal
    )
      .then((res) => {
        if (!active) return;
        setHistoryState({
          key: historyKey,
          data: res.data,
          pagination: res.pagination,
          error: "",
        });
      })
      .catch((caughtError) => {
        if (!active || controller.signal.aborted) return;
        setHistoryState({
          key: historyKey,
          data: [],
          pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
          error: errorText(caughtError),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoadHistory, historyKey, assetId, page, source, outcome]);

  return (
    <div className="space-y-5">
      {summary && (
        <section className={`${card} space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-900">
              Trạng thái kế hoạch &amp; kỳ hạn bảo trì hiện tại
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {summary.planId ? (
                <Link
                  href={`/maintenance/plans/${encodeURIComponent(summary.planId)}`}
                  className={secondary}
                >
                  Xem kế hoạch #{summary.planId}
                </Link>
              ) : canManagePlans ? (
                <Link
                  href={`/maintenance/plans/new?assetId=${encodeURIComponent(assetId)}`}
                  className={primary}
                >
                  + Lập kế hoạch bảo trì
                </Link>
              ) : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <ReadField
              label="Kế hoạch"
              value={
                summary.planStatus === "NO_PLAN" ? (
                  <DueStatusBadge status="NO_PLAN" />
                ) : summary.planStatus === "ACTIVE" ||
                  summary.planStatus === "PAUSED" ||
                  summary.planStatus === "ENDED" ? (
                  <PlanBadge status={summary.planStatus} />
                ) : (
                  summary.planStatus
                )
              }
            />
            <ReadField
              label="Tình trạng kỳ hạn"
              value={<DueStatusBadge status={summary.dueStatus} />}
            />
            <ReadField
              label="Hạn bảo trì tiếp theo"
              value={
                summary.nextDueDate
                  ? formatMaintenanceDate(summary.nextDueDate)
                  : "Chưa có lịch"
              }
            />
          </div>
        </section>
      )}

      {!canReadWorks ? (
        <ErrorMessage message="Tài khoản hiện không có quyền maintenance.work.read để tra cứu lịch sử bảo trì của tài sản." />
      ) : (
        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-5">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Lịch sử bảo trì thiết bị
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Tổng {pagination.total} lần bảo trì đã ghi nhận (sắp xếp mới nhất trước, UTC+7)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                className={`${input} w-44`}
                aria-label="Lọc loại bảo trì"
                value={source}
                onChange={(e) => {
                  setSource(e.target.value as "" | MaintenanceWorkSource);
                  setPage(1);
                }}
              >
                <option value="">Tất cả loại</option>
                <option value="PERIODIC">Bảo trì định kỳ</option>
                <option value="CONDITION">Bảo trì phát sinh</option>
              </select>

              <select
                className={`${input} w-48`}
                aria-label="Lọc kết quả bảo trì"
                value={outcome}
                onChange={(e) => {
                  setOutcome(e.target.value as "" | MaintenanceResultOutcome);
                  setPage(1);
                }}
              >
                <option value="">Tất cả kết quả</option>
                <option value="PASSED">Đạt yêu cầu</option>
                <option value="FOLLOW_UP">Cần bổ sung</option>
                <option value="REPAIR_REQUIRED">Phát hiện hư hỏng</option>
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
            </div>
          </div>

          {error && (
            <div className="p-5 pb-0">
              <ErrorMessage message={error} onRetry={triggerRefresh} />
            </div>
          )}

          {loading ? (
            <LoadingPanel message="Đang tải lịch sử bảo trì..." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    {[
                      "Thời điểm thực hiện",
                      "Loại bảo trì",
                      "Công việc / Kỳ",
                      "Người thực hiện",
                      "Kết quả",
                      "Nội dung / Tồn tại",
                      "Thao tác",
                    ].map((label) => (
                      <th key={label} scope="col" className="whitespace-nowrap px-4 py-3.5">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {rows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-4 py-3.5 text-slate-700">
                        {formatMaintenanceDateTime(row.performedAt)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-slate-700">
                        {kindLabels[row.source]}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <Link
                          href={`/maintenance/works/${encodeURIComponent(row.workId)}`}
                          className="font-medium text-blue-600 hover:underline"
                        >
                          {row.workCode}
                        </Link>
                        {row.periodCode && (
                          <p className="text-xs text-slate-500">{row.periodCode}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-slate-700">
                        {row.performedByName}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span
                          className={`${badge} ${
                            OUTCOME_STYLES[row.outcome] || "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {OUTCOME_LABELS[row.outcome] || row.outcome}
                        </span>
                      </td>
                      <td className="max-w-xs truncate px-4 py-3.5 text-slate-600">
                        {row.defectDescription || row.outstanding || row.content}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <Link
                          href={`/maintenance/results/${encodeURIComponent(row.id)}`}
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
                      <td colSpan={7} className="p-10 text-center text-sm text-slate-500">
                        Tài sản chưa phát sinh lịch sử bảo trì.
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
      )}
    </div>
  );
}
