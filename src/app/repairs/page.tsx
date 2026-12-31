"use client";

import {
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import Link from "next/link";

import {
  ClipboardList,
  Clock,
  CalendarClock,
  PauseCircle,
  CheckCircle2,
  Search,
  Plus,
  Eye,
  SlidersHorizontal,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import Pagination from "@/components/common/Pagination";
import DateTimePicker from "@/components/DateTimePicker";

import {
  repairStatusLabels,
  repairPriorityLabels,
  repairOutcomeLabels,
  type RepairStatus,
  type RepairPriority,
  type RepairOutcome,
} from "@/components/repairs/repairTypes";

import {
  repairService,
  initialRepairFilters,
  validateRepairFilters,
  type RepairFilters,
  type RepairListResponse,
  type RepairContext,
} from "@/components/repairs/repairService";

import {
  card,
  input,
  primary,
  secondary,
  useRepairAccess,
  RepairHeader,
  RepairStatusBadge,
  RepairPriorityBadge,
  RepairOutcomeBadge,
  RepairPreviewPanel,
  RepairErrorMessage,
  RepairField,
  RepairLoading,
  RepairEmpty,
  inputClass,
  formatRepairDate,
} from "@/components/repairs/RepairCommon";

const PAGE_SIZE = 10;

type ListState = {
  context: RepairContext;
  filters: RepairFilters;
  page: number;
  response: RepairListResponse | null;
  error: string;
};

function SummaryCard({
  title,
  value,
  icon,
  color,
}: {
  title: string;
  value?: number;
  icon: ReactNode;
  color: string;
}) {
  return (
    <div
      className={`flex min-h-24 items-center gap-3 rounded-xl border border-slate-100 p-4 ${color}`}
    >
      <div className="shrink-0">
        {icon}
      </div>

      <div>
        <p className="text-xs font-medium">
          {title}
        </p>

        <p className="mt-1 text-2xl font-bold tabular-nums">
          {value ?? "—"}
        </p>
      </div>
    </div>
  );
}

function RepairListContent() {
  const access = useRepairAccess();

  const [filters, setFilters] =
    useState<RepairFilters>({
      ...initialRepairFilters,
    });

  const [applied, setApplied] =
    useState<RepairFilters>({
      ...initialRepairFilters,
    });

  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState(false);

  const [errors, setErrors] =
    useState<Record<string, string>>({});

  const [previewError, setPreviewError] =
    useState("");

  const [listState, setListState] =
    useState<ListState | null>(null);

  useEffect(() => {
    if (!access.ready) return;

    let active = true;

    repairService
      .list(applied, page, PAGE_SIZE)
      .then((response) => {
        if (!active) return;

        setListState({
          context: access,
          filters: applied,
          page,
          response,
          error: "",
        });
      })
      .catch((error: unknown) => {
        if (!active) return;

        setListState({
          context: access,
          filters: applied,
          page,
          response: null,
          error:
            error instanceof Error
              ? error.message
              : "Không thể tải danh sách phiếu sửa chữa.",
        });
      });

    return () => {
      active = false;
    };
  }, [access, applied, page]);

  const currentList =
    listState?.context === access &&
    listState.filters === applied &&
    listState.page === page
      ? listState
      : null;

  const loading =
    access.ready && !currentList;

  const response =
    currentList?.response ?? null;

  const rows = response?.data ?? [];
  const summary = response?.summary;
  const pagination = response?.pagination;

  function updateFilter<K extends keyof RepairFilters>(
    key: K,
    value: RepairFilters[K]
  ) {
    setFilters((current) => ({
      ...current,
      [key]: value,
    }));

    setErrors({});
  }

  function applyFilters(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    const nextErrors =
      validateRepairFilters(filters);

    setErrors(nextErrors);

    if (Object.keys(nextErrors).length) {
      setExpanded(true);
      return;
    }

    setPage(1);

    setApplied({
      ...filters,
      q: filters.q.trim(),
    });
  }

  function resetFilters() {
    setFilters({ ...initialRepairFilters });
    setApplied({ ...initialRepairFilters });
    setErrors({});
    setPage(1);
  }

  return (
    <div className="space-y-5 pb-8">
      <RepairHeader
        title="Quản lý sửa chữa"
        description="Theo dõi phiếu sửa chữa, phân công và kết quả xử lý"
      />

      <RepairPreviewPanel
        access={access}
        onError={setPreviewError}
      />

      <RepairErrorMessage message={previewError} />

      {!access.ready ? (
        access.preview ? (
          <RepairLoading />
        ) : (
          <RepairErrorMessage
            message="Chức năng sửa chữa chưa kết nối API."
          />
        )
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <SummaryCard
              title="Tổng số phiếu"
              value={summary?.total}
              icon={<ClipboardList size={23} />}
              color="bg-white text-slate-700"
            />

            <SummaryCard
              title="Chờ xử lý"
              value={summary?.waiting}
              icon={<Clock size={23} />}
              color="bg-amber-50 text-amber-700"
            />

            <SummaryCard
              title="Đang xử lý"
              value={summary?.inProgress}
              icon={<CalendarClock size={23} />}
              color="bg-blue-50 text-blue-700"
            />

            <SummaryCard
              title="Tạm dừng"
              value={summary?.paused}
              icon={<PauseCircle size={23} />}
              color="bg-orange-50 text-orange-700"
            />

            <SummaryCard
              title="Đã kết thúc"
              value={summary?.closed}
              icon={<CheckCircle2 size={23} />}
              color="bg-emerald-50 text-emerald-700"
            />
          </div>

          <form
            className={`${card} space-y-4`}
            noValidate
            onSubmit={applyFilters}
          >
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <RepairField
                label="Tìm kiếm"
                htmlFor="repair-search"
              >
                <input
                  id="repair-search"
                  type="text"
                  maxLength={100}
                  className={input}
                  placeholder="Mã phiếu, mã hoặc tên tài sản..."
                  value={filters.q}
                  onChange={(event) =>
                    updateFilter("q", event.target.value)
                  }
                />
              </RepairField>

              <RepairField
                label="Trạng thái"
                htmlFor="repair-status"
              >
                <select
                  id="repair-status"
                  className={input}
                  value={filters.status}
                  onChange={(event) =>
                    updateFilter(
                      "status",
                      event.target.value as "" | RepairStatus
                    )
                  }
                >
                  <option value="">
                    Tất cả trạng thái
                  </option>

                  {Object.entries(repairStatusLabels).map(
                    ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    )
                  )}
                </select>
              </RepairField>

              <RepairField
                label="Mức ưu tiên"
                htmlFor="repair-priority"
              >
                <select
                  id="repair-priority"
                  className={input}
                  value={filters.priority}
                  onChange={(event) =>
                    updateFilter(
                      "priority",
                      event.target.value as "" | RepairPriority
                    )
                  }
                >
                  <option value="">
                    Tất cả mức ưu tiên
                  </option>

                  {Object.entries(repairPriorityLabels).map(
                    ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    )
                  )}
                </select>
              </RepairField>
            </div>

            {expanded && (
              <div className="grid gap-4 border-t border-slate-100 pt-4 md:grid-cols-2 xl:grid-cols-4">
                <RepairField
                  label="Tài sản"
                  htmlFor="repair-filter-asset"
                >
                  <select
                    id="repair-filter-asset"
                    className={input}
                    value={filters.assetId}
                    onChange={(event) =>
                      updateFilter("assetId", event.target.value)
                    }
                  >
                    <option value="">Tất cả tài sản</option>

                    {access.assets.map((asset) => (
                      <option key={asset.id} value={asset.id}>
                        {asset.code} - {asset.name}
                      </option>
                    ))}
                  </select>
                </RepairField>

                <RepairField
                  label="Người thực hiện"
                  htmlFor="repair-assignee"
                  error={errors.assigneeId}
                >
                  <select
                    id="repair-assignee"
                    className={inputClass(errors.assigneeId)}
                    value={filters.assigneeId}
                    onChange={(event) => {
                      setFilters((current) => ({
                        ...current,
                        assigneeId: event.target.value,
                        assignment: "",
                      }));

                      setErrors({});
                    }}
                  >
                    <option value="">Tất cả nhân viên</option>

                    {access.technicians.map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.name}
                      </option>
                    ))}
                  </select>
                </RepairField>

                <RepairField
                  label="Phân công"
                  htmlFor="repair-assignment"
                >
                  <select
                    id="repair-assignment"
                    className={input}
                    value={filters.assignment}
                    onChange={(event) => {
                      setFilters((current) => ({
                        ...current,
                        assignment: event.target.value as
                          RepairFilters["assignment"],
                        assigneeId: "",
                      }));

                      setErrors({});
                    }}
                  >
                    <option value="">Tất cả phiếu</option>

                    <option value="MINE">
                      Phiếu của tôi
                    </option>

                    <option value="UNASSIGNED">
                      Chưa phân công
                    </option>
                  </select>
                </RepairField>

                <RepairField
                  label="Kết quả sửa chữa"
                  htmlFor="repair-outcome"
                >
                  <select
                    id="repair-outcome"
                    className={input}
                    value={filters.outcome}
                    onChange={(event) =>
                      updateFilter(
                        "outcome",
                        event.target.value as "" | RepairOutcome
                      )
                    }
                  >
                    <option value="">Tất cả kết quả</option>

                    {Object.entries(repairOutcomeLabels).map(
                      ([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      )
                    )}
                  </select>
                </RepairField>

                <RepairField
                  label="Phát hiện từ ngày"
                  htmlFor="repair-detected-from"
                >
                  <DateTimePicker
                    id="repair-detected-from"
                    dateOnly
                    clearable
                    value={filters.detectedFrom}
                    maxDate={filters.detectedTo || undefined}
                    onChange={(value) =>
                      updateFilter("detectedFrom", value)
                    }
                  />
                </RepairField>

                <RepairField
                  label="Phát hiện đến ngày"
                  htmlFor="repair-detected-to"
                >
                  <DateTimePicker
                    id="repair-detected-to"
                    dateOnly
                    clearable
                    value={filters.detectedTo}
                    minDate={filters.detectedFrom || undefined}
                    error={errors.detectedTo}
                    onChange={(value) =>
                      updateFilter("detectedTo", value)
                    }
                  />
                </RepairField>

                <RepairField
                  label="Ngày xem lại từ"
                  htmlFor="repair-review-from"
                >
                  <DateTimePicker
                    id="repair-review-from"
                    dateOnly
                    clearable
                    value={filters.reviewDateFrom}
                    maxDate={filters.reviewDateTo || undefined}
                    onChange={(value) =>
                      updateFilter("reviewDateFrom", value)
                    }
                  />
                </RepairField>

                <RepairField
                  label="Ngày xem lại đến"
                  htmlFor="repair-review-to"
                >
                  <DateTimePicker
                    id="repair-review-to"
                    dateOnly
                    clearable
                    value={filters.reviewDateTo}
                    minDate={filters.reviewDateFrom || undefined}
                    error={errors.reviewDateTo}
                    onChange={(value) =>
                      updateFilter("reviewDateTo", value)
                    }
                  />
                </RepairField>

                <label className="flex items-center gap-2 text-sm text-slate-600 md:col-span-2 xl:col-span-4">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-blue-600"
                    checked={filters.needsCoordination}
                    onChange={(event) =>
                      updateFilter(
                        "needsCoordination",
                        event.target.checked
                      )
                    }
                  />
                  Chỉ hiển thị phiếu cần điều phối
                </label>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                className={`${secondary} text-slate-600`}
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                <SlidersHorizontal size={16} />

                {expanded
                  ? "Thu gọn bộ lọc"
                  : "Bộ lọc nâng cao"}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className={secondary}
                  onClick={resetFilters}
                >
                  Đặt lại
                </button>

                <button
                  type="submit"
                  className={primary}
                >
                  <Search size={16} />
                  Tìm kiếm
                </button>
              </div>
            </div>
          </form>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
              <h2 className="text-lg font-semibold text-slate-900">
                Danh sách phiếu sửa chữa
              </h2>

              {access.canCreate && (
                <Link
                  href="/repairs/new"
                  className={primary}
                >
                  <Plus size={17} />
                  Lập phiếu sửa chữa
                </Link>
              )}
            </div>

            {loading ? (
              <div className="p-4">
                <RepairLoading
                  message="Đang tải danh sách phiếu sửa chữa..."
                />
              </div>
            ) : currentList?.error ? (
              <div className="space-y-3 p-5">
                <RepairErrorMessage
                  message={currentList.error}
                />

                <button
                  type="button"
                  className={secondary}
                  onClick={() =>
                    setApplied((current) => ({
                      ...current,
                    }))
                  }
                >
                  Thử lại
                </button>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[950px] text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <tr>
                        <th className="whitespace-nowrap px-4 py-4">
                          Mã phiếu
                        </th>

                        <th className="px-4 py-4">
                          Thiết bị / Hiện tượng
                        </th>

                        <th className="whitespace-nowrap px-4 py-4">
                          Ngày phát hiện
                        </th>

                        <th className="whitespace-nowrap px-4 py-4">
                          Người thực hiện
                        </th>

                        <th className="whitespace-nowrap px-4 py-4">
                          Trạng thái
                        </th>

                        <th className="whitespace-nowrap px-4 py-4 text-center">
                          Thao tác
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {rows.map(
                        ({ ticket, asset, assigneeName }) => (
                          <tr
                            key={ticket.id}
                            className="transition-colors hover:bg-slate-50"
                          >
                            <td className="whitespace-nowrap px-4 py-4 font-medium text-slate-800">
                              {ticket.repairCode}
                            </td>

                            <td className="min-w-[260px] max-w-sm px-4 py-4">
                              <div className="space-y-1">
                                <p className="font-medium text-slate-900">
                                  {asset?.name ??
                                    "Tài sản không xác định"}
                                </p>

                                <p className="text-xs text-slate-500">
                                  {asset?.code ?? "—"}
                                </p>

                                <p
                                  className="line-clamp-2 text-sm text-slate-600"
                                  title={ticket.description}
                                >
                                  {ticket.description}
                                </p>

                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  <RepairPriorityBadge
                                    priority={ticket.priority}
                                  />

                                  {ticket.initialSource ===
                                    "MAINTENANCE" && (
                                    <span className="rounded-md bg-blue-50 px-2 py-1 text-xs text-blue-700">
                                      Từ bảo trì
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>

                            <td className="whitespace-nowrap px-4 py-4">
                              {formatRepairDate(ticket.detectedAt)}
                            </td>

                            <td className="px-4 py-4">
                              {assigneeName ??
                                (ticket.assigneeId
                                  ? "Không xác định"
                                  : "Chưa phân công")}
                            </td>

                            <td className="px-4 py-4">
                              <div className="flex flex-col items-start gap-1.5">
                                <RepairStatusBadge
                                  status={ticket.status}
                                />

                                {ticket.needsCoordination && (
                                  <span className="rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-700">
                                    Cần điều phối
                                  </span>
                                )}

                                {ticket.status === "CLOSED" &&
                                  ticket.result && (
                                    <RepairOutcomeBadge
                                      outcome={
                                        ticket.result.effectiveOutcome
                                      }
                                    />
                                  )}
                              </div>
                            </td>

                            <td className="whitespace-nowrap px-4 py-4 text-center">
                              <Link
                                href={`/repairs/${ticket.id}`}
                                className="inline-flex items-center justify-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-800"
                              >
                                <Eye size={16} />
                                Xem chi tiết
                              </Link>
                            </td>
                          </tr>
                        )
                      )}

                      {rows.length === 0 && (
                        <tr>
                          <td colSpan={6}>
                            <RepairEmpty />
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-4">
                  <p className="text-xs text-slate-500">
                    {pagination && pagination.total > 0
                      ? `Hiển thị ${
                          (pagination.page - 1) *
                            pagination.limit +
                          1
                        }–${Math.min(
                          pagination.page * pagination.limit,
                          pagination.total
                        )} trong ${pagination.total} phiếu sửa chữa`
                      : "Hiển thị 0 phiếu sửa chữa"}
                  </p>

                  {pagination && (
                    <Pagination
                      currentPage={pagination.page}
                      totalPages={Math.max(
                        1,
                        pagination.totalPages
                      )}
                      onPageChange={setPage}
                    />
                  )}
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}

export default function RepairsPage() {
  return (
    <AssetLayout>
      <RepairListContent />
    </AssetLayout>
  );
}