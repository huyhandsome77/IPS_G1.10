"use client";

import {
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

import Link from "next/link";

import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Eye,
  Plus,
  Search,
  Users,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import Pagination from "@/components/common/Pagination";
import DateTimePicker from "@/components/DateTimePicker";

import {
  getStoredAuthSession,
  subscribeAuthSession,
  hasAllPermissions,
  type AuthSession,
} from "@/lib/api/auth";

import {
  statusLabels,
  statusStyles,
  dueStatusLabels,
  dueStatusStyles,
  kindLabels,
  previewRoleOptions,
  formatMaintenanceDate,
  type MaintenancePreviewRole,
  type MaintenanceWork,
} from "@/components/maintenance/demoData";

import {
  maintenancePreviewEnabled,
} from "@/components/maintenance/previewStore";

import {
  getMaintenanceAllWorks,
  getServerMaintenanceWorks,
  subscribeMaintenanceCatalog,
} from "@/components/maintenance/maintenanceCatalog";

import { MaintenanceNavTabs } from "@/components/maintenance/MaintenanceCommon";

const PAGE_SIZE = 10;

const getServerAuthSnapshot =
  (): AuthSession | null => null;

const EMPTY_WORKS: MaintenanceWork[] = [];

const inputClass =
  "h-10 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-slate-700 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

const primaryButton =
  "inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-md bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-700";

const secondaryButton =
  "inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50";

const badgeClass =
  "inline-flex whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium";

type Filters = {
  search: string;
  kind: string;
  status: string;
  dueStatus: string;
  assignee: string;
  from: string;
  to: string;
};

const INITIAL_FILTERS: Filters = {
  search: "",
  kind: "",
  status: "",
  dueStatus: "",
  assignee: "",
  from: "",
  to: "",
};

function MaintenanceList() {
  const session = useSyncExternalStore(
    subscribeAuthSession,
    getStoredAuthSession,
    getServerAuthSnapshot
  );

  const availableWorks = useSyncExternalStore(
    subscribeMaintenanceCatalog,
    getMaintenanceAllWorks,
    getServerMaintenanceWorks
  );

  const [previewRole, setPreviewRole] =
    useState<MaintenancePreviewRole>("SESSION");

  const [filters, setFilters] =
    useState<Filters>(INITIAL_FILTERS);

  const [applied, setApplied] =
    useState<Filters>(INITIAL_FILTERS);

  const [page, setPage] = useState(1);

  const [showPreviewData, setShowPreviewData] =
    useState(true);

  const [filterError, setFilterError] =
    useState("");

  const isPreview =
    maintenancePreviewEnabled &&
    previewRole !== "SESSION";

  const hasActualCreatePermission =
    Array.isArray(session?.permissions) &&
    hasAllPermissions(
      [
        "maintenance.read",
        "maintenance.inspection.create",
        "maintenance.work.create",
      ],
      session.permissions
    );

  const canPreviewCreate =
    previewRole === "NVKT_ASSIGNED" ||
    previewRole === "NVKT_OTHER";

  const canCreateWork = isPreview
    ? showPreviewData && canPreviewCreate
    : hasActualCreatePermission;

  const works =
    maintenancePreviewEnabled && showPreviewData
      ? availableWorks
      : EMPTY_WORKS;

  const assignees = useMemo(() => {
    return Array.from(
      new Set(
        works.flatMap((work) =>
          work.assignee ? [work.assignee] : []
        )
      )
    ).sort((a, b) =>
      a.localeCompare(b, "vi")
    );
  }, [works]);

  const counts = useMemo(() => {
    const overduePeriods = new Set(
      works
        .filter(
          (work) =>
            work.kind === "PERIODIC" &&
            work.periodId &&
            work.dueStatus === "OVERDUE"
        )
        .map((work) => work.periodId)
    );

    return {
      total: works.length,

      unassigned: works.filter(
        (work) =>
          work.status === "UNASSIGNED"
      ).length,

      inProgress: works.filter(
        (work) =>
          work.status === "IN_PROGRESS"
      ).length,

      overdue: overduePeriods.size,

      completed: works.filter(
        (work) =>
          work.status === "COMPLETED"
      ).length,
    };
  }, [works]);

  const filtered = useMemo(() => {
    const keyword = applied.search
      .trim()
      .toLocaleLowerCase("vi");

    return works.filter((work) => {
      const searchable = [
        work.code,
        work.asset?.code,
        work.asset?.name,
        work.description,
        work.assignee,
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("vi");

      const matchesSearch =
        !keyword ||
        searchable.includes(keyword);

      const matchesKind =
        !applied.kind ||
        work.kind === applied.kind;

      const matchesStatus =
        !applied.status ||
        work.status === applied.status;

      const matchesDueStatus =
        !applied.dueStatus ||
        (
          applied.dueStatus === "NO_DATA"
            ? work.dueStatus === null
            : work.dueStatus === applied.dueStatus
        );

      const matchesAssignee =
        !applied.assignee ||
        (
          applied.assignee === "UNASSIGNED"
            ? work.assignedTo === null
            : work.assignee === applied.assignee
        );

      const matchesFrom =
        !applied.from ||
        work.dueDate >= applied.from;

      const matchesTo =
        !applied.to ||
        work.dueDate <= applied.to;

      return (
        matchesSearch &&
        matchesKind &&
        matchesStatus &&
        matchesDueStatus &&
        matchesAssignee &&
        matchesFrom &&
        matchesTo
      );
    });
  }, [works, applied]);

  const totalPages = Math.max(
    1,
    Math.ceil(filtered.length / PAGE_SIZE)
  );

  const safePage = Math.min(
    page,
    totalPages
  );

  const visible = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  function updateFilter(
    field: keyof Filters,
    value: string
  ) {
    if (
      field === "from" &&
      value &&
      filters.to &&
      value > filters.to
    ) {
      setFilterError(
        "Từ ngày không được lớn hơn đến ngày."
      );

      return;
    }

    if (
      field === "to" &&
      value &&
      filters.from &&
      value < filters.from
    ) {
      setFilterError(
        "Đến ngày không được nhỏ hơn từ ngày."
      );

      return;
    }

    setFilters((previous) => ({
      ...previous,
      [field]: value,
    }));

    setFilterError("");
  }

  function applyFilters() {
    if (
      filters.from &&
      filters.to &&
      filters.from > filters.to
    ) {
      setFilterError(
        "Ngày bắt đầu không được lớn hơn ngày kết thúc."
      );

      return;
    }

    setApplied({
      ...filters,
      search: filters.search.trim(),
    });

    setFilterError("");
    setPage(1);
  }

  function resetFilters() {
    setFilters(INITIAL_FILTERS);
    setApplied(INITIAL_FILTERS);
    setFilterError("");
    setPage(1);
  }

  function togglePreviewData() {
    setShowPreviewData(
      (current) => !current
    );

    setPreviewRole("SESSION");
    resetFilters();
  }

  const stats = [
    {
      label: "Tổng công việc",
      value: counts.total,
      icon: ClipboardList,
      color: "bg-slate-50 text-slate-700",
    },
    {
      label: "Chưa phân công",
      value: counts.unassigned,
      icon: Users,
      color: "bg-amber-50 text-amber-700",
    },
    {
      label: "Đang thực hiện",
      value: counts.inProgress,
      icon: CalendarClock,
      color: "bg-blue-50 text-blue-700",
    },
    {
      label: "Kỳ quá hạn",
      value: counts.overdue,
      icon: AlertTriangle,
      color: "bg-rose-50 text-rose-700",
    },
    {
      label: "Hoàn thành",
      value: counts.completed,
      icon: CheckCircle2,
      color: "bg-emerald-50 text-emerald-700",
    },
  ];

  return (
    <div className="space-y-5 pb-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Công việc bảo trì
        </h1>

        <p className="mt-1 text-sm text-slate-500">
          Theo dõi phân công, hạn xử lý và kết quả bảo trì
        </p>
      </div>

      <MaintenanceNavTabs active="works" />

      {maintenancePreviewEnabled && (
        <section className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-amber-900">
              <strong>
                Chế độ xem trước FE (Công việc):
              </strong>{" "}
              Danh sách công việc đang chờ API Backend G1GO-103. Các tab{" "}
              <Link href="/maintenance/plans" className="font-semibold underline">
                Kế hoạch
              </Link>{" "}
              và{" "}
              <Link href="/maintenance/periods" className="font-semibold underline">
                Kỳ hạn &amp; Tiến độ
              </Link>{" "}
              đã kết nối dữ liệu thật.
            </p>

            <button
              type="button"
              onClick={togglePreviewData}
              className="text-sm font-semibold text-amber-900 underline"
            >
              {showPreviewData
                ? "Ẩn dữ liệu kiểm thử"
                : "Hiện dữ liệu kiểm thử"}
            </button>
          </div>

          {showPreviewData && (
            <label className="flex flex-wrap items-center gap-3 text-sm text-amber-900">
              <span>
                Kiểm thử vai trò:
              </span>

              <select
                value={previewRole}
                onChange={(event) =>
                  setPreviewRole(
                    event.target.value as MaintenancePreviewRole
                  )
                }
                className={`${inputClass} max-w-[320px]`}
              >
                {previewRoleOptions.map(
                  (option) => (
                    <option
                      key={option.value}
                      value={option.value}
                    >
                      {option.label}
                    </option>
                  )
                )}
              </select>
            </label>
          )}
        </section>
      )}

      {!maintenancePreviewEnabled && (
        <div
          role="status"
          className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600"
        >
          Chưa có kết nối tới nguồn dữ liệu bảo trì.
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {stats.map(
          ({
            label,
            value,
            icon: Icon,
            color,
          }) => (
            <div
              key={label}
              className={`flex items-center gap-3 rounded-lg p-4 ${color}`}
            >
              <Icon
                size={23}
                aria-hidden="true"
              />

              <div>
                <p className="text-xs font-medium">
                  {label}
                </p>

                <p className="mt-1 text-2xl font-bold tabular-nums">
                  {maintenancePreviewEnabled
                    ? value
                    : "—"}
                </p>
              </div>
            </div>
          )
        )}
      </div>

      <form
        className="rounded-lg border border-slate-200 bg-white p-4"
        onSubmit={(event) => {
          event.preventDefault();
          applyFilters();
        }}
      >
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <label className="space-y-1.5">
            <span className="text-xs font-medium text-slate-600">
              Tìm kiếm
            </span>

            <input
              className={inputClass}
              placeholder="Mã công việc, tài sản..."
              value={filters.search}
              onChange={(event) =>
                updateFilter(
                  "search",
                  event.target.value
                )
              }
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-medium text-slate-600">
              Loại công việc
            </span>

            <select
              className={inputClass}
              value={filters.kind}
              onChange={(event) =>
                updateFilter(
                  "kind",
                  event.target.value
                )
              }
            >
              <option value="">
                Tất cả loại
              </option>

              {Object.entries(kindLabels).map(
                ([value, label]) => (
                  <option
                    key={value}
                    value={value}
                  >
                    {label}
                  </option>
                )
              )}
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-medium text-slate-600">
              Trạng thái công việc
            </span>

            <select
              className={inputClass}
              value={filters.status}
              onChange={(event) =>
                updateFilter(
                  "status",
                  event.target.value
                )
              }
            >
              <option value="">
                Tất cả trạng thái
              </option>

              {Object.entries(statusLabels).map(
                ([value, label]) => (
                  <option
                    key={value}
                    value={value}
                  >
                    {label}
                  </option>
                )
              )}
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-medium text-slate-600">
              Tiến độ kỳ hạn
            </span>

            <select
              className={inputClass}
              value={filters.dueStatus}
              onChange={(event) =>
                updateFilter(
                  "dueStatus",
                  event.target.value
                )
              }
            >
              <option value="">
                Tất cả tiến độ
              </option>

              {Object.entries(dueStatusLabels).map(
                ([value, label]) => (
                  <option
                    key={value}
                    value={value}
                  >
                    {label}
                  </option>
                )
              )}

              <option value="NO_DATA">
                Không có thông tin kỳ
              </option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-medium text-slate-600">
              Người thực hiện
            </span>

            <select
              className={inputClass}
              value={filters.assignee}
              onChange={(event) =>
                updateFilter(
                  "assignee",
                  event.target.value
                )
              }
            >
              <option value="">
                Tất cả nhân viên
              </option>

              <option value="UNASSIGNED">
                Chưa phân công
              </option>

              {assignees.map((assignee) => (
                <option
                  key={assignee}
                  value={assignee}
                >
                  {assignee}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-1.5">
            <label
              htmlFor="maintenance-from"
              className="block text-xs font-medium text-slate-600"
            >
              Hạn bảo trì từ ngày
            </label>

            <DateTimePicker
              id="maintenance-from"
              value={filters.from}
              onChange={(value) =>
                updateFilter("from", value)
              }
              maxDate={
                filters.to || undefined
              }
              dateOnly
              clearable
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="maintenance-to"
              className="block text-xs font-medium text-slate-600"
            >
              Hạn bảo trì đến ngày
            </label>

            <DateTimePicker
              id="maintenance-to"
              value={filters.to}
              onChange={(value) =>
                updateFilter("to", value)
              }
              minDate={
                filters.from || undefined
              }
              dateOnly
              clearable
            />
          </div>

          <div className="flex items-end justify-end gap-2">
            <button
              type="button"
              onClick={resetFilters}
              className={secondaryButton}
            >
              Đặt lại
            </button>

            <button
              type="submit"
              className={primaryButton}
            >
              <Search
                size={15}
                aria-hidden="true"
              />

              Tìm kiếm
            </button>
          </div>
        </div>

        {filterError && (
          <p
            role="alert"
            className="mt-3 text-sm text-red-600"
          >
            {filterError}
          </p>
        )}
      </form>

      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
          <h2 className="text-lg font-semibold text-slate-900">
            Danh sách công việc
          </h2>

          {canCreateWork && (
            <Link
              href="/maintenance/works/new"
              className={primaryButton}
            >
              <Plus
                size={16}
                aria-hidden="true"
              />

              Tạo công việc phát sinh
            </Link>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                {[
                  "Mã công việc",
                  "Tài sản / Nội dung",
                  "Hạn bảo trì",
                  "Người thực hiện",
                  "Trạng thái công việc",
                  "Tiến độ kỳ hạn",
                  "Thao tác",
                ].map((heading) => (
                  <th
                    key={heading}
                    scope="col"
                    className="whitespace-nowrap px-4 py-3 font-semibold"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {visible.map((work) => (
                <tr
                  key={work.id}
                  className="hover:bg-slate-50"
                >
                  <td className="whitespace-nowrap px-4 py-4 font-medium text-slate-800">
                    {work.code}
                  </td>

                  <td className="px-4 py-4">
                    <p className="font-medium text-slate-800">
                      {work.asset?.name ??
                        "Chưa có thông tin tài sản"}
                    </p>

                    <p className="mt-1 text-xs text-slate-500">
                      {work.asset?.code ?? "—"}
                    </p>

                    <p className="mt-1 text-sm text-slate-700">
                      {work.description}
                    </p>

                    <p className="mt-1 text-xs text-slate-400">
                      {kindLabels[work.kind]}
                    </p>
                  </td>

                  <td className="whitespace-nowrap px-4 py-4 text-slate-700">
                    {formatMaintenanceDate(
                      work.dueDate
                    )}
                  </td>

                  <td className="px-4 py-4 text-slate-700">
                    {work.assignee ??
                      "Chưa phân công"}
                  </td>

                  <td className="px-4 py-4">
                    <span
                      className={`${badgeClass} ${
                        statusStyles[work.status]
                      }`}
                    >
                      {statusLabels[work.status]}
                    </span>
                  </td>

                  <td className="px-4 py-4">
                    {work.dueStatus ? (
                      <span
                        className={`${badgeClass} ${
                          dueStatusStyles[
                            work.dueStatus
                          ]
                        }`}
                      >
                        {
                          dueStatusLabels[
                            work.dueStatus
                          ]
                        }
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">
                        {work.kind === "CONDITION"
                          ? "Không gắn kỳ"
                          : "Chưa có dữ liệu"}
                      </span>
                    )}
                  </td>

                  <td className="px-4 py-4">
                    <Link
                      href={`/maintenance/works/${encodeURIComponent(
                        work.id
                      )}`}
                      aria-label={`Xem chi tiết ${work.code}`}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue-50"
                    >
                      <Eye
                        size={16}
                        aria-hidden="true"
                      />

                      Xem chi tiết
                    </Link>
                  </td>
                </tr>
              ))}

              {visible.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-12 text-center"
                  >
                    <ClipboardList
                      size={32}
                      aria-hidden="true"
                      className="mx-auto mb-3 text-slate-300"
                    />

                    <p className="text-sm text-slate-600">
                      {!maintenancePreviewEnabled
                        ? "Chưa có dữ liệu công việc bảo trì."
                        : !showPreviewData
                          ? "Dữ liệu kiểm thử đang được ẩn."
                          : "Không có công việc phù hợp."}
                    </p>

                    {maintenancePreviewEnabled &&
                      showPreviewData && (
                        <button
                          type="button"
                          onClick={resetFilters}
                          className="mt-2 text-sm font-medium text-blue-600 hover:underline"
                        >
                          Đặt lại bộ lọc
                        </button>
                      )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3">
          <span className="text-xs text-slate-500">
            Hiển thị{" "}
            {filtered.length
              ? `${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(
                  safePage * PAGE_SIZE,
                  filtered.length
                )}`
              : "0"}
            {" trong "}
            {filtered.length} công việc
          </span>

          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </div>
      </section>
    </div>
  );
}

export default function MaintenancePage() {
  return (
    <AssetLayout>
      <MaintenanceList />
    </AssetLayout>
  );
}