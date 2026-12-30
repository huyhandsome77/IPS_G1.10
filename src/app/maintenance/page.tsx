"use client";

import {
  useCallback,
  useEffect,
  useState,
} from "react";

import Link from "next/link";

import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Eye,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import Pagination from "@/components/common/Pagination";
import DateTimePicker from "@/components/DateTimePicker";

import {
  fetchMaintenanceProgress,
  fetchMaintenanceWorks,
  isCanonicalMaintenanceId,
  type MaintenancePagination,
  type MaintenanceProgressDto,
  type MaintenanceWorkDto,
  type MaintenanceWorkSource,
  type MaintenanceWorkStatus,
} from "@/lib/api/maintenance";

import {
  formatMaintenanceDate,
  kindLabels,
  statusLabels,
  statusStyles,
} from "@/components/maintenance/demoData";

import {
  ErrorMessage,
  Header,
  LoadingPanel,
  MaintenanceNavTabs,
  errorText,
  input,
  primary,
  secondary,
  useAccess,
} from "@/components/maintenance/MaintenanceCommon";

const PAGE_SIZE = 10;

const badgeClass =
  "inline-flex whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium";

type Filters = {
  q: string;
  source: "" | MaintenanceWorkSource;
  status: "" | MaintenanceWorkStatus;
  assignedTo: string;
  from: string;
  to: string;
};

const INITIAL_FILTERS: Filters = {
  q: "",
  source: "",
  status: "",
  assignedTo: "",
  from: "",
  to: "",
};

const EMPTY_PAGINATION: MaintenancePagination = {
  page: 1,
  limit: PAGE_SIZE,
  total: 0,
  totalPages: 0,
};

function MaintenanceWorksList() {
  const access = useAccess();
  const canReadWorks = access.hasPermission("maintenance.work.read");
  const canReadProgress = access.hasPermission("maintenance.progress.read");
  const canReadAsset = access.hasPermission("asset.read");
  const canCreateConditionWork = access.hasPermission(
    "maintenance.inspection.create"
  );

  const [filters, setFilters] = useState<Filters>(INITIAL_FILTERS);
  const [applied, setApplied] = useState<Filters>(INITIAL_FILTERS);
  const [filterError, setFilterError] = useState("");
  const [page, setPage] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  const shouldLoadWorks = access.isAuthenticated && canReadWorks;
  const worksKey = `${page}:${applied.q}:${applied.source}:${applied.status}:${applied.assignedTo}:${applied.from}:${applied.to}:${canReadAsset}:${refreshTick}`;
  const [worksState, setWorksState] = useState<{
    key: string;
    data: MaintenanceWorkDto[];
    pagination: MaintenancePagination;
    error: string;
  }>({ key: "", data: [], pagination: EMPTY_PAGINATION, error: "" });

  const worksLoading = shouldLoadWorks && worksState.key !== worksKey;
  const works = worksState.key === worksKey ? worksState.data : [];
  const pagination =
    worksState.key === worksKey ? worksState.pagination : EMPTY_PAGINATION;
  const worksError = worksState.key === worksKey ? worksState.error : "";

  const shouldLoadProgress = access.isAuthenticated && canReadProgress;
  const progressKey = `${refreshTick}`;
  const [progressState, setProgressState] = useState<{
    key: string;
    data: MaintenanceProgressDto | null;
    error: string;
  }>({ key: "", data: null, error: "" });

  const progress =
    shouldLoadProgress && progressState.key === progressKey
      ? progressState.data
      : null;

  useEffect(() => {
    if (!shouldLoadProgress) return;

    const controller = new AbortController();
    let active = true;

    fetchMaintenanceProgress({}, controller.signal)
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
  }, [shouldLoadProgress, progressKey]);

  useEffect(() => {
    if (!shouldLoadWorks) return;

    const controller = new AbortController();
    let active = true;

    fetchMaintenanceWorks(
      {
        page,
        limit: PAGE_SIZE,
        q: applied.q || undefined,
        source: applied.source || undefined,
        status: applied.status || undefined,
        assignedTo: applied.assignedTo || undefined,
        from: applied.from || undefined,
        to: applied.to || undefined,
        include: canReadAsset ? "asset" : undefined,
      },
      controller.signal
    )
      .then((res) => {
        if (!active) return;
        setWorksState({
          key: worksKey,
          data: res.data,
          pagination: res.pagination,
          error: "",
        });
      })
      .catch((caughtError) => {
        if (!active || controller.signal.aborted) return;
        setWorksState({
          key: worksKey,
          data: [],
          pagination: EMPTY_PAGINATION,
          error: errorText(caughtError),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoadWorks, worksKey, page, applied, canReadAsset]);

  function applyFilters() {
    if (filters.from && filters.to && filters.from > filters.to) {
      setFilterError("Từ ngày không được lớn hơn Đến ngày.");
      return;
    }

    const trimmedAssignee = filters.assignedTo.trim();
    if (trimmedAssignee && !isCanonicalMaintenanceId(trimmedAssignee)) {
      setFilterError("ID người thực hiện phải là số nguyên dương hợp lệ.");
      return;
    }

    setFilterError("");
    setApplied({
      q: filters.q.trim(),
      source: filters.source,
      status: filters.status,
      assignedTo: trimmedAssignee,
      from: filters.from,
      to: filters.to,
    });
    setPage(1);
  }

  function resetFilters() {
    setFilters(INITIAL_FILTERS);
    setApplied(INITIAL_FILTERS);
    setFilterError("");
    setPage(1);
  }

  return (
    <div className="space-y-5 pb-8">
      <Header
        title="Công việc bảo trì"
        description="Theo dõi công việc bảo trì định kỳ, công việc phát sinh, phân công và kết quả thực hiện"
        actions={
          <>
            <button
              type="button"
              className={secondary}
              onClick={triggerRefresh}
              disabled={worksLoading}
            >
              <RefreshCw size={15} />
              Làm mới
            </button>

            {canCreateConditionWork && (
              <Link href="/maintenance/works/new" className={primary}>
                <Plus size={16} />
                Kiểm tra / Tạo việc phát sinh
              </Link>
            )}
          </>
        }
      />

      <MaintenanceNavTabs active="works" />

      {!canReadWorks && (
        <ErrorMessage message="Tài khoản hiện tại chưa được cấp quyền maintenance.work.read để xem danh sách công việc bảo trì." />
      )}

      {progress && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="flex items-center gap-3 rounded-lg bg-slate-50 p-4 text-slate-700">
            <ClipboardList size={22} aria-hidden="true" />
            <div>
              <p className="text-xs font-medium">Kỳ theo kế hoạch</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{progress.planned}</p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-lg bg-amber-50 p-4 text-amber-700">
            <CalendarClock size={22} aria-hidden="true" />
            <div>
              <p className="text-xs font-medium">Sắp hạn &amp; Đến hạn</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">
                {progress.statusCounts.UPCOMING + progress.statusCounts.DUE}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-lg bg-rose-50 p-4 text-rose-700">
            <AlertTriangle size={22} aria-hidden="true" />
            <div>
              <p className="text-xs font-medium">Kỳ quá hạn</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">
                {progress.statusCounts.OVERDUE}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-lg bg-emerald-50 p-4 text-emerald-700">
            <CheckCircle2 size={22} aria-hidden="true" />
            <div>
              <p className="text-xs font-medium">
                Kỳ hoàn thành ({progress.completionRate}%)
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums">
                {progress.completed}
              </p>
            </div>
          </div>
        </div>
      )}

      {canReadWorks && (
        <>
          <form
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            onSubmit={(event) => {
              event.preventDefault();
              applyFilters();
            }}
          >
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
              <label className="space-y-1.5 xl:col-span-2">
                <span className="text-xs font-medium text-slate-600">
                  Tìm kiếm
                </span>
                <input
                  className={input}
                  maxLength={100}
                  placeholder="Mã công việc, mã/tên tài sản..."
                  value={filters.q}
                  onChange={(event) =>
                    setFilters((prev) => ({ ...prev, q: event.target.value }))
                  }
                />
              </label>

              <label className="space-y-1.5">
                <span className="text-xs font-medium text-slate-600">
                  Nguồn phát sinh
                </span>
                <select
                  className={input}
                  value={filters.source}
                  onChange={(event) =>
                    setFilters((prev) => ({
                      ...prev,
                      source: event.target.value as "" | MaintenanceWorkSource,
                    }))
                  }
                >
                  <option value="">Tất cả loại</option>
                  {Object.entries(kindLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-xs font-medium text-slate-600">
                  Trạng thái
                </span>
                <select
                  className={input}
                  value={filters.status}
                  onChange={(event) =>
                    setFilters((prev) => ({
                      ...prev,
                      status: event.target.value as "" | MaintenanceWorkStatus,
                    }))
                  }
                >
                  <option value="">Tất cả trạng thái</option>
                  {Object.entries(statusLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-xs font-medium text-slate-600">
                  ID NVKT được giao
                </span>
                <input
                  className={input}
                  inputMode="numeric"
                  placeholder="VD: 13"
                  value={filters.assignedTo}
                  onChange={(event) =>
                    setFilters((prev) => ({
                      ...prev,
                      assignedTo: event.target.value,
                    }))
                  }
                />
              </label>

              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={resetFilters}
                  className={`${secondary} w-full`}
                >
                  Đặt lại
                </button>
                <button type="submit" className={`${primary} w-full`}>
                  <Search size={15} />
                  Lọc
                </button>
              </div>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="space-y-1">
                <span className="text-xs font-medium text-slate-600">
                  Hạn từ ngày
                </span>
                <DateTimePicker
                  id="works-from"
                  value={filters.from}
                  onChange={(value) => {
                    setFilters((prev) => ({ ...prev, from: value }));
                    setFilterError("");
                  }}
                  dateOnly
                  clearable
                />
              </div>

              <div className="space-y-1">
                <span className="text-xs font-medium text-slate-600">
                  Hạn đến ngày
                </span>
                <DateTimePicker
                  id="works-to"
                  value={filters.to}
                  onChange={(value) => {
                    setFilters((prev) => ({ ...prev, to: value }));
                    setFilterError("");
                  }}
                  dateOnly
                  clearable
                />
              </div>
            </div>

            {filterError && (
              <div className="mt-3">
                <ErrorMessage message={filterError} />
              </div>
            )}
          </form>

          {worksError && (
            <ErrorMessage message={worksError} onRetry={triggerRefresh} />
          )}

          {worksLoading ? (
            <LoadingPanel message="Đang tải danh sách công việc bảo trì..." />
          ) : (
            <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                <h2 className="text-lg font-semibold text-slate-900">
                  Danh sách công việc bảo trì
                </h2>
                <span className="text-xs text-slate-500">
                  Tổng: {pagination.total} công việc
                </span>
              </div>

              <div className="overflow-x-auto px-5">
                <table className="w-full min-w-[940px] text-left text-sm">
                  <thead className="border-y border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      {[
                        "Mã công việc",
                        "Tài sản",
                        "Loại",
                        "Hạn thực hiện",
                        "Người thực hiện",
                        "Trạng thái",
                        "Liên kết",
                        "Thao tác",
                      ].map((label) => (
                        <th key={label} scope="col" className="whitespace-nowrap px-3 py-4">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100">
                    {works.map((work) => (
                      <tr key={work.id} className="hover:bg-slate-50">
                        <td className="whitespace-nowrap px-3 py-4 font-medium text-blue-600">
                          <Link
                            href={`/maintenance/works/${encodeURIComponent(work.id)}`}
                            className="hover:underline"
                          >
                            {work.workCode}
                          </Link>
                        </td>

                        <td className="px-3 py-4 text-slate-700">
                          {work.asset ? (
                            <div>
                              <p className="font-medium text-slate-800">
                                {work.asset.assetCode}
                              </p>
                              <p className="text-xs text-slate-500">
                                {work.asset.assetName}
                              </p>
                            </div>
                          ) : (
                            <span className="text-slate-500">Tài sản #{work.assetId}</span>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4 text-slate-700">
                          {kindLabels[work.source]}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4 font-medium text-slate-800">
                          {formatMaintenanceDate(work.dueDate)}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4 text-slate-700">
                          {work.assignedTo ? `NVKT #${work.assignedTo}` : "Chưa phân công"}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4">
                          <span className={`${badgeClass} ${statusStyles[work.status]}`}>
                            {statusLabels[work.status]}
                          </span>
                        </td>

                        <td className="whitespace-nowrap px-3 py-4 text-xs">
                          {work.periodId ? (
                            <Link
                              href={`/maintenance/periods/${encodeURIComponent(work.periodId)}`}
                              className="text-blue-600 hover:underline"
                            >
                              Kỳ #{work.periodId}
                            </Link>
                          ) : work.inspectionId ? (
                            <Link
                              href={`/maintenance/inspections/${encodeURIComponent(work.inspectionId)}`}
                              className="text-blue-600 hover:underline"
                            >
                              Kiểm tra #{work.inspectionId}
                            </Link>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4">
                          <Link
                            href={`/maintenance/works/${encodeURIComponent(work.id)}`}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline"
                          >
                            <Eye size={15} />
                            Xem chi tiết
                          </Link>
                        </td>
                      </tr>
                    ))}

                    {works.length === 0 && !worksError && (
                      <tr>
                        <td colSpan={8} className="p-12 text-center text-sm text-slate-500">
                          Chưa có công việc bảo trì nào trong phạm vi và bộ lọc hiện tại.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 p-5">
                <span className="text-sm text-slate-500">
                  Trang {pagination.totalPages > 0 ? pagination.page : 0} /{" "}
                  {pagination.totalPages} · Tổng {pagination.total} công việc
                </span>

                <Pagination
                  currentPage={pagination.page}
                  totalPages={Math.max(1, pagination.totalPages)}
                  onPageChange={setPage}
                />
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

export default function MaintenancePage() {
  return (
    <AssetLayout>
      <MaintenanceWorksList />
    </AssetLayout>
  );
}
