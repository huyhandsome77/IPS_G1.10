"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useState,
} from "react";

import Link from "next/link";

import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Eye,
  RefreshCw,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import Pagination from "@/components/common/Pagination";
import DateTimePicker from "@/components/DateTimePicker";

import {
  fetchMaintenancePeriods,
  fetchMaintenanceProgress,
  type MaintenancePagination,
  type MaintenancePeriodDto,
  type MaintenanceProgressDto,
  type MaintenanceQueryWindow,
} from "@/lib/api/maintenance";

import {
  dueStatusLabels,
  formatMaintenanceDate,
  type MaintenanceDueStatus,
} from "@/components/maintenance/demoData";

import {
  badge,
  card,
  input,
  primary,
  secondary,
  useAccess,
  Header,
  MaintenanceNavTabs,
  DueStatusBadge,
  ErrorMessage,
  LoadingPanel,
  errorText,
} from "@/components/maintenance/MaintenanceCommon";

const PAGE_SIZE = 10;

const PERIOD_STATUS_LABELS: Record<string, string> = {
  OPEN: "Đang mở",
  COMPLETED: "Hoàn thành",
  NOT_APPLICABLE: "Không áp dụng",
};

type PeriodFilters = {
  q: string;
  dueStatus: "" | MaintenanceDueStatus;
  from: string;
  to: string;
};

const EMPTY_FILTERS: PeriodFilters = {
  q: "",
  dueStatus: "",
  from: "",
  to: "",
};

const EMPTY_PAGINATION: MaintenancePagination = {
  page: 1,
  limit: PAGE_SIZE,
  total: 0,
  totalPages: 0,
};

function PeriodsAndProgressScreen() {
  const access = useAccess();
  const canRead = access.hasPermission("maintenance.read");
  const canReadProgress = access.hasPermission("maintenance.progress.read");
  const canReadAsset = access.hasPermission("asset.read");

  const [filters, setFilters] = useState<PeriodFilters>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<PeriodFilters>(EMPTY_FILTERS);
  const [validationError, setValidationError] = useState("");
  const [page, setPage] = useState(1);

  const [refreshTick, setRefreshTick] = useState(0);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  const shouldLoadProgress = access.isAuthenticated && canReadProgress;
  const progressKey = `${applied.q}:${applied.from}:${applied.to}:${refreshTick}`;
  const [progressState, setProgressState] = useState<{
    key: string;
    data: MaintenanceProgressDto | null;
    error: string;
  }>({ key: "", data: null, error: "" });

  const progressLoading = shouldLoadProgress && progressState.key !== progressKey;
  const progress =
    shouldLoadProgress && progressState.key === progressKey
      ? progressState.data
      : null;
  const progressError =
    shouldLoadProgress && progressState.key === progressKey
      ? progressState.error
      : "";

  const shouldLoadPeriods = access.isAuthenticated && canRead;
  const periodsKey = `${page}:${applied.q}:${applied.dueStatus}:${applied.from}:${applied.to}:${canReadAsset}:${refreshTick}`;
  const [periodsState, setPeriodsState] = useState<{
    key: string;
    data: MaintenancePeriodDto[];
    pagination: MaintenancePagination;
    queryWindow: MaintenanceQueryWindow | null;
    error: string;
  }>({
    key: "",
    data: [],
    pagination: EMPTY_PAGINATION,
    queryWindow: null,
    error: "",
  });

  const periodsLoading = shouldLoadPeriods && periodsState.key !== periodsKey;
  const periods =
    shouldLoadPeriods && periodsState.key === periodsKey ? periodsState.data : [];
  const pagination =
    shouldLoadPeriods && periodsState.key === periodsKey
      ? periodsState.pagination
      : EMPTY_PAGINATION;
  const queryWindow =
    shouldLoadPeriods && periodsState.key === periodsKey
      ? periodsState.queryWindow
      : null;
  const periodsError =
    shouldLoadPeriods && periodsState.key === periodsKey ? periodsState.error : "";

  useEffect(() => {
    if (!shouldLoadProgress) return;

    const controller = new AbortController();
    let active = true;

    fetchMaintenanceProgress(
      {
        q: applied.q || undefined,
        from: applied.from || undefined,
        to: applied.to || undefined,
      },
      controller.signal
    )
      .then((data) => {
        if (!active) return;
        setProgressState({ key: progressKey, data, error: "" });
      })
      .catch((caughtError) => {
        if (!active || controller.signal.aborted) return;
        setProgressState({
          key: progressKey,
          data: null,
          error: errorText(caughtError),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoadProgress, progressKey, applied.q, applied.from, applied.to]);

  useEffect(() => {
    if (!shouldLoadPeriods) return;

    const controller = new AbortController();
    let active = true;

    fetchMaintenancePeriods(
      {
        page,
        limit: PAGE_SIZE,
        q: applied.q || undefined,
        dueStatus: applied.dueStatus || undefined,
        from: applied.from || undefined,
        to: applied.to || undefined,
        include: canReadAsset ? "asset" : undefined,
      },
      controller.signal
    )
      .then((res) => {
        if (!active) return;
        setPeriodsState({
          key: periodsKey,
          data: res.data,
          pagination: res.pagination,
          queryWindow: res.queryWindow,
          error: "",
        });
      })
      .catch((caughtError) => {
        if (!active || controller.signal.aborted) return;
        setPeriodsState({
          key: periodsKey,
          data: [],
          pagination: EMPTY_PAGINATION,
          queryWindow: null,
          error: errorText(caughtError),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoadPeriods, periodsKey, page, applied, canReadAsset]);

  function applyFilters() {
    const hasFrom = Boolean(filters.from.trim());
    const hasTo = Boolean(filters.to.trim());

    if (hasFrom !== hasTo) {
      setValidationError(
        "Cần nhập đồng thời cả Từ ngày và Đến ngày (hoặc bỏ trống cả hai để dùng mặc định D-30..D+30)."
      );
      return;
    }

    if (hasFrom && hasTo) {
      if (filters.from > filters.to) {
        setValidationError("Từ ngày không được lớn hơn Đến ngày.");
        return;
      }
      const diffDays =
        (Date.parse(`${filters.to}T00:00:00Z`) -
          Date.parse(`${filters.from}T00:00:00Z`)) /
        86400000;
      if (diffDays > 365) {
        setValidationError("Khoảng thời gian truy vấn tối đa 366 ngày.");
        return;
      }
    }

    setValidationError("");
    setApplied({
      q: filters.q.trim(),
      dueStatus: filters.dueStatus,
      from: filters.from,
      to: filters.to,
    });
    setPage(1);
  }

  function resetFilters() {
    setFilters(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    setValidationError("");
    setPage(1);
  }

  const effectiveWindow = progress?.queryWindow ?? queryWindow;

  return (
    <div className="space-y-5 pb-8">
      <Header
        title="Theo dõi kỳ hạn & Tiến độ bảo trì"
        description="Tổng hợp số kỳ theo kế hoạch, tỷ lệ hoàn thành và danh sách kỳ sắp hạn, đến hạn, quá hạn"
        actions={
          <button
            type="button"
            className={secondary}
            onClick={triggerRefresh}
            disabled={periodsLoading || progressLoading}
          >
            <RefreshCw size={15} />
            Làm mới
          </button>
        }
      />

      <MaintenanceNavTabs active="periods" />

      {!canRead && !canReadProgress && (
        <ErrorMessage message="Tài khoản hiện không có quyền maintenance.read hoặc maintenance.progress.read để xem kỳ hạn và tiến độ bảo trì." />
      )}

      {canReadProgress && progressError && (
        <ErrorMessage message={progressError} onRetry={triggerRefresh} />
      )}

      {canReadProgress && progress && (
        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              Tổng hợp toàn phạm vi trong cửa sổ{" "}
              <strong className="text-slate-700">
                {formatMaintenanceDate(progress.queryWindow.from)} →{" "}
                {formatMaintenanceDate(progress.queryWindow.to)}
              </strong>{" "}
              (loại trừ {progress.notApplicable} kỳ không áp dụng)
            </span>
            <span>
              Tồn đọng: <strong>{progress.planned - progress.completed}</strong> kỳ
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <div className="flex items-center gap-3 rounded-lg bg-blue-50 p-4 text-blue-800">
              <CalendarDays size={22} />
              <div>
                <p className="text-xs font-medium">Theo kế hoạch</p>
                <p className="mt-0.5 text-2xl font-bold tabular-nums">{progress.planned}</p>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-lg bg-emerald-50 p-4 text-emerald-800">
              <CheckCircle2 size={22} />
              <div>
                <p className="text-xs font-medium">Hoàn thành ({progress.completionRate}%)</p>
                <p className="mt-0.5 text-2xl font-bold tabular-nums">{progress.completed}</p>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-lg bg-amber-50 p-4 text-amber-800">
              <CalendarClock size={22} />
              <div>
                <p className="text-xs font-medium">Sắp đến hạn</p>
                <p className="mt-0.5 text-2xl font-bold tabular-nums">
                  {progress.statusCounts.UPCOMING}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-lg bg-orange-50 p-4 text-orange-800">
              <CalendarClock size={22} />
              <div>
                <p className="text-xs font-medium">Đến hạn hôm nay</p>
                <p className="mt-0.5 text-2xl font-bold tabular-nums">
                  {progress.statusCounts.DUE}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-lg bg-rose-50 p-4 text-rose-800">
              <AlertTriangle size={22} />
              <div>
                <p className="text-xs font-medium">Quá hạn</p>
                <p className="mt-0.5 text-2xl font-bold tabular-nums">
                  {progress.statusCounts.OVERDUE}
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {(canRead || canReadProgress) && (
        <form
          className={`${card} space-y-4`}
          onSubmit={(event) => {
            event.preventDefault();
            applyFilters();
          }}
        >
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            <input
              className={input}
              aria-label="Tìm kiếm kỳ bảo trì"
              maxLength={100}
              placeholder="Tìm mã kỳ, mã/tên kế hoạch..."
              value={filters.q}
              onChange={(event) =>
                setFilters((prev) => ({ ...prev, q: event.target.value }))
              }
            />

            <select
              className={input}
              aria-label="Lọc trạng thái kỳ hạn"
              value={filters.dueStatus}
              disabled={!canRead}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  dueStatus: event.target.value as "" | MaintenanceDueStatus,
                }))
              }
            >
              <option value="">Tất cả trạng thái kỳ hạn</option>
              {Object.entries(dueStatusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>

            <DateTimePicker
              id="periods-from"
              value={filters.from}
              onChange={(value) => {
                setFilters((prev) => ({ ...prev, from: value }));
                setValidationError("");
              }}
              dateOnly
              clearable
            />

            <DateTimePicker
              id="periods-to"
              value={filters.to}
              onChange={(value) => {
                setFilters((prev) => ({ ...prev, to: value }));
                setValidationError("");
              }}
              dateOnly
              clearable
            />

            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={secondary} onClick={resetFilters}>
                Đặt lại
              </button>
              <button type="submit" className={primary}>
                Áp dụng
              </button>
            </div>
          </div>

          {validationError && <ErrorMessage message={validationError} />}
        </form>
      )}

      {canRead && periodsError && (
        <ErrorMessage message={periodsError} onRetry={triggerRefresh} />
      )}

      {canRead &&
        (periodsLoading ? (
          <LoadingPanel message="Đang tải danh sách kỳ bảo trì..." />
        ) : (
          <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 p-5">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Danh sách kỳ bảo trì
                </h2>
                {effectiveWindow?.from && (
                  <p className="mt-0.5 text-xs text-slate-500">
                    Cửa sổ hiển thị: {formatMaintenanceDate(effectiveWindow.from)} →{" "}
                    {formatMaintenanceDate(effectiveWindow.to)}
                  </p>
                )}
              </div>

              <span className="text-xs text-slate-500">
                Tổng: {pagination.total} kỳ
              </span>
            </div>

            <div className="overflow-x-auto px-5">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="border-y border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    {[
                      "Mã kỳ / Loại",
                      "Tài sản",
                      "Kế hoạch",
                      "Ngày đến hạn",
                      "Trạng thái kỳ",
                      "Tiến độ kỳ hạn",
                      "Công việc",
                      "Thao tác",
                    ].map((label) => (
                      <th key={label} scope="col" className="whitespace-nowrap px-3 py-4">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {periods.map((period) => {
                    const rowKey =
                      period.id ??
                      `proj-${period.logicalIdentity.planId}-${period.logicalIdentity.revisionNo}-${period.logicalIdentity.sequenceNo}-${period.logicalIdentity.occurrenceIndex}`;

                    return (
                      <tr key={rowKey} className="hover:bg-slate-50">
                        <td className="whitespace-nowrap px-3 py-4">
                          {period.isProjected || !period.id ? (
                            <span className={`${badge} bg-slate-100 text-slate-600`}>
                              Dự kiến (#{period.sequenceNo})
                            </span>
                          ) : (
                            <Link
                              href={`/maintenance/periods/${encodeURIComponent(period.id)}`}
                              className="font-medium text-blue-600 hover:underline"
                            >
                              {period.periodCode || `KY-${period.id}`}
                            </Link>
                          )}
                        </td>

                        <td className="px-3 py-4 text-slate-700">
                          {period.asset ? (
                            <div>
                              <p className="font-medium text-slate-800">
                                {period.asset.assetCode}
                              </p>
                              <p className="text-xs text-slate-500">
                                {period.asset.assetName}
                              </p>
                            </div>
                          ) : (
                            <span className="text-slate-500">#{period.assetId}</span>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4">
                          <Link
                            href={`/maintenance/plans/${encodeURIComponent(period.planId)}`}
                            className="text-xs font-medium text-blue-600 hover:underline"
                          >
                            Kế hoạch #{period.planId} (Rev {period.revisionNo})
                          </Link>
                        </td>

                        <td className="whitespace-nowrap px-3 py-4 font-medium text-slate-800">
                          {formatMaintenanceDate(period.dueDate)}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4 text-slate-700">
                          {PERIOD_STATUS_LABELS[period.status] || period.status}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4">
                          <DueStatusBadge status={period.dueStatus} />
                        </td>

                        <td className="whitespace-nowrap px-3 py-4 text-slate-700">
                          {period.workId ? `CV #${period.workId}` : "Chưa sinh việc"}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4">
                          {!period.isProjected && period.id ? (
                            <Link
                              href={`/maintenance/periods/${encodeURIComponent(period.id)}`}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline"
                            >
                              <Eye size={15} />
                              Chi tiết kỳ
                            </Link>
                          ) : (
                            <span className="text-xs text-slate-400">Chưa materialize</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}

                  {periods.length === 0 && !periodsError && (
                    <tr>
                      <td colSpan={8} className="p-12 text-center text-sm text-slate-500">
                        Không có kỳ bảo trì nào trong cửa sổ và bộ lọc hiện tại.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 p-5">
              <span className="text-sm text-slate-500">
                Trang {pagination.totalPages > 0 ? pagination.page : 0} /{" "}
                {pagination.totalPages} · Tổng {pagination.total} kỳ
              </span>

              <Pagination
                currentPage={pagination.page}
                totalPages={Math.max(1, pagination.totalPages)}
                onPageChange={setPage}
              />
            </div>
          </section>
        ))}
    </div>
  );
}

export default function MaintenancePeriodsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-center text-sm text-slate-500">
          Đang tải danh sách kỳ bảo trì...
        </div>
      }
    >
      <AssetLayout>
        <PeriodsAndProgressScreen />
      </AssetLayout>
    </Suspense>
  );
}
