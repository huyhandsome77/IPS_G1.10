"use client";

import {
  useEffect,
  useState,
  type ReactNode,
} from "react";

import { createPortal } from "react-dom";
import Link from "next/link";

import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  MoreVertical,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import Pagination from "@/components/common/Pagination";

import {
  formatMaintenanceDate,
  intervalUnitLabels,
  dueStatusLabels,
  dueStatusStyles,
  type MaintenanceDueStatus,
} from "@/components/maintenance/demoData";

import {
  findMaintenanceAsset,
  getPlanNextDue,
  maintenanceToday,
  planStatusLabels,
  type MaintenancePlan,
} from "@/components/maintenance/maintenanceCatalog";

import {
  card,
  input,
  primary,
  secondary,
  badge,
  useAccess,
  useCatalog,
  useWorks,
  Header,
  PreviewPanel,
  PlanBadge,
  SuccessMessage,
} from "@/components/maintenance/MaintenanceCommon";

import {
  PlanActionModal,
  isPlanActionAllowed,
  type PlanAction,
} from "@/components/maintenance/PlanActionModal";

const PAGE_SIZE = 5;

type Filters = {
  search: string;
  planId: string;
  status: string;
  interval: string;
};

const EMPTY_FILTERS: Filters = {
  search: "",
  planId: "",
  status: "",
  interval: "",
};

type MenuPosition = {
  planId: string;
  top: number;
  left: number;
};

type SelectedAction = {
  planId: string;
  action: PlanAction;
};

function cycleKey(plan: MaintenancePlan) {
  return `${plan.intervalValue}-${plan.intervalUnit}`;
}

function normalizeSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

function getDeadlineStatus(
  dueDate: string | null,
  today: string
): MaintenanceDueStatus | null {
  if (!dueDate) return null;

  const distance =
    (Date.parse(dueDate) - Date.parse(today)) /
    86400000;

  if (!Number.isFinite(distance)) {
    return null;
  }

  if (distance < 0) return "OVERDUE";
  if (distance === 0) return "DUE";
  if (distance <= 7) return "UPCOMING";

  return "NOT_DUE";
}

function StatCard({
  label,
  value,
  icon,
  color,
  iconColor,
}: {
  label: string;
  value: number;
  icon: ReactNode;
  color: string;
  iconColor: string;
}) {
  return (
    <div
      className={`flex min-h-24 items-center gap-4 rounded-lg p-5 ${color}`}
    >
      <div className={`rounded-lg p-3 ${iconColor}`}>
        {icon}
      </div>

      <div>
        <p className="text-sm font-medium text-slate-700">
          {label}
        </p>

        <p className="mt-1 text-2xl font-bold text-slate-900">
          {value}
        </p>
      </div>
    </div>
  );
}

function PlanActionsMenu({
  plan,
  position,
  canManage,
  onClose,
  onAction,
}: {
  plan: MaintenancePlan;
  position: MenuPosition;
  canManage: boolean;
  onClose: () => void;
  onAction: (action: PlanAction) => void;
}) {
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleKey);
    window.addEventListener("resize", onClose);
    window.addEventListener("scroll", onClose, true);

    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [onClose]);

  const detailHref =
    `/maintenance/plans/${encodeURIComponent(plan.id)}`;

  const canEdit =
    canManage && plan.status !== "ENDED";

  const canAction = (action: PlanAction) =>
    canManage &&
    isPlanActionAllowed(plan.status, action);

  const itemClass =
    "block w-full rounded-md px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50";

  const disabledClass =
    "cursor-not-allowed opacity-40 hover:bg-transparent";

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-40"
        aria-hidden="true"
        onClick={onClose}
      />

      <div
        role="group"
        aria-label={`Thao tác ${plan.planCode}`}
        className="fixed z-50 w-48 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg"
        style={{
          top: position.top,
          left: position.left,
        }}
      >
        <Link
          href={detailHref}
          className={`${itemClass} text-blue-600`}
          onClick={onClose}
        >
          Xem chi tiết
        </Link>

        {canEdit ? (
          <Link
            href={`${detailHref}/edit`}
            className={itemClass}
            onClick={onClose}
          >
            Chỉnh sửa
          </Link>
        ) : (
          <button
            type="button"
            className={`${itemClass} ${disabledClass}`}
            disabled
          >
            Chỉnh sửa
          </button>
        )}

        <button
          type="button"
          disabled={!canAction("PAUSE")}
          className={`${itemClass} ${
            !canAction("PAUSE") ? disabledClass : ""
          }`}
          onClick={() => onAction("PAUSE")}
        >
          Tạm dừng
        </button>

        <button
          type="button"
          disabled={!canAction("RESUME")}
          className={`${itemClass} ${
            !canAction("RESUME") ? disabledClass : ""
          }`}
          onClick={() => onAction("RESUME")}
        >
          Tiếp tục
        </button>

        <button
          type="button"
          disabled={!canAction("END")}
          className={`${itemClass} text-red-600 ${
            !canAction("END")
              ? disabledClass
              : "hover:bg-red-50"
          }`}
          onClick={() => onAction("END")}
        >
          Kết thúc
        </button>
      </div>
    </>,
    document.body
  );
}

function MaintenancePlansList() {
  const access = useAccess();
  const { plans } = useCatalog();
  const works = useWorks();
  const today = maintenanceToday();

  const [filters, setFilters] =
    useState<Filters>(EMPTY_FILTERS);

  const [applied, setApplied] =
    useState<Filters>(EMPTY_FILTERS);

  const [page, setPage] = useState(1);

  const [menu, setMenu] =
    useState<MenuPosition | null>(null);

  const [selectedAction, setSelectedAction] =
    useState<SelectedAction | null>(null);

  const [success, setSuccess] = useState("");

  const canManage =
    access.can("maintenance.plan.manage");

  const planRows = plans.map((plan) => {
    const asset = findMaintenanceAsset(plan.assetId);

    const planWorks = works.filter(
      (work) => work.planCode === plan.planCode
    );

    const nextDue = getPlanNextDue(plan, planWorks);

    const deadlineStatus = getDeadlineStatus(
      nextDue,
      today
    );

    return {
      plan,
      asset,
      nextDue,
      deadlineStatus,
    };
  });

  const counts = {
    total: plans.length,

    paused: plans.filter(
      (plan) => plan.status === "PAUSED"
    ).length,

    ended: plans.filter(
      (plan) => plan.status === "ENDED"
    ).length,

    active: plans.filter(
      (plan) => plan.status === "ACTIVE"
    ).length,
  };

  const cycles = Array.from(
    new Map(
      plans.map((plan) => [
        cycleKey(plan),
        `${plan.intervalValue} ${
          intervalUnitLabels[plan.intervalUnit]
        }`,
      ])
    ).entries()
  );

  const keyword = normalizeSearch(applied.search);

  const filtered = planRows.filter((row) => {
    const { plan, asset, deadlineStatus } = row;

    const searchable = normalizeSearch(
      [
        plan.planCode,
        plan.name,
        asset?.code,
        asset?.name,
      ]
        .filter(Boolean)
        .join(" ")
    );

    const matchesSearch =
      !keyword || searchable.includes(keyword);

    const matchesPlan =
      !applied.planId ||
      plan.id === applied.planId;

    const matchesStatus =
      !applied.status ||
      plan.status === applied.status ||
      (
        plan.status === "ACTIVE" &&
        deadlineStatus === applied.status
      );

    const matchesInterval =
      !applied.interval ||
      cycleKey(plan) === applied.interval;

    return (
      matchesSearch &&
      matchesPlan &&
      matchesStatus &&
      matchesInterval
    );
  });

  const totalPages = Math.max(
    1,
    Math.ceil(filtered.length / PAGE_SIZE)
  );

  const currentPage = Math.min(page, totalPages);

  const firstIndex =
    (currentPage - 1) * PAGE_SIZE;

  const visible = filtered.slice(
    firstIndex,
    firstIndex + PAGE_SIZE
  );

  const menuPlan = menu
    ? plans.find((plan) => plan.id === menu.planId)
    : undefined;

  const actionPlan = selectedAction
    ? plans.find(
        (plan) => plan.id === selectedAction.planId
      )
    : undefined;

  function updateFilter(
    key: keyof Filters,
    value: string
  ) {
    setFilters((previous) => ({
      ...previous,
      [key]: value,
    }));
  }

  function resetFilters() {
    setFilters(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    setPage(1);
    setMenu(null);
  }

  function openAction(
    plan: MaintenancePlan,
    action: PlanAction
  ) {
    setMenu(null);

    if (!canManage) return;

    if (!isPlanActionAllowed(plan.status, action)) {
      return;
    }

    setSuccess("");

    setSelectedAction({
      planId: plan.id,
      action,
    });
  }

  return (
    <div className="space-y-5 pb-8">
      <Header
        title="Kế hoạch bảo trì"
        description="Quản lý, theo dõi và điều chỉnh kế hoạch bảo trì định kỳ theo từng tài sản"
      />

      <nav
        aria-label="Chức năng bảo trì"
        className="flex border-b border-slate-200 text-sm font-medium"
      >
        <Link
          href="/maintenance"
          className="px-4 py-3 text-slate-500 hover:text-blue-700"
        >
          Công việc
        </Link>

        <Link
          href="/maintenance/plans"
          aria-current="page"
          className="border-b-2 border-blue-600 px-4 py-3 text-blue-700"
        >
          Kế hoạch
        </Link>
      </nav>

      <PreviewPanel access={access} />

      <SuccessMessage message={success} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Tổng kế hoạch"
          value={counts.total}
          icon={<AlertTriangle size={22} />}
          color="bg-rose-50"
          iconColor="bg-rose-100 text-red-600"
        />

        <StatCard
          label="Tạm dừng"
          value={counts.paused}
          icon={<CalendarClock size={22} />}
          color="bg-amber-50"
          iconColor="bg-amber-100 text-amber-600"
        />

        <StatCard
          label="Đã kết thúc"
          value={counts.ended}
          icon={<CalendarDays size={22} />}
          color="bg-blue-50"
          iconColor="bg-blue-100 text-blue-600"
        />

        <StatCard
          label="Đang áp dụng"
          value={counts.active}
          icon={<CheckCircle2 size={22} />}
          color="bg-emerald-50"
          iconColor="bg-emerald-100 text-emerald-600"
        />
      </div>

      <form
        className={`${card} space-y-4`}
        onSubmit={(event) => {
          event.preventDefault();
          setApplied({ ...filters });
          setPage(1);
          setMenu(null);
        }}
      >
        <div className="grid gap-3 md:grid-cols-3">
          <input
            className={input}
            aria-label="Tìm kiếm kế hoạch"
            placeholder="Tìm theo mã kế hoạch, tên kế hoạch..."
            value={filters.search}
            onChange={(event) =>
              updateFilter("search", event.target.value)
            }
          />

          <select
            className={input}
            aria-label="Chọn kế hoạch"
            value={filters.planId}
            onChange={(event) =>
              updateFilter("planId", event.target.value)
            }
          >
            <option value="">
              Tất cả kế hoạch
            </option>

            {plans.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.planCode} - {plan.name}
              </option>
            ))}
          </select>

          <select
            className={input}
            aria-label="Trạng thái kế hoạch"
            value={filters.status}
            onChange={(event) =>
              updateFilter("status", event.target.value)
            }
          >
            <option value="">
              Tất cả trạng thái
            </option>

            <optgroup label="Trạng thái kế hoạch">
              {Object.entries(planStatusLabels).map(
                ([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                )
              )}
            </optgroup>

            <optgroup label="Tiến độ kỳ bảo trì">
              <option value="NOT_DUE">
                Chưa đến hạn
              </option>

              <option value="UPCOMING">
                Sắp đến hạn
              </option>

              <option value="DUE">
                Đến hạn
              </option>

              <option value="OVERDUE">
                Quá hạn
              </option>
            </optgroup>
          </select>

          <select
            className={input}
            aria-label="Chu kỳ bảo trì"
            value={filters.interval}
            onChange={(event) =>
              updateFilter("interval", event.target.value)
            }
          >
            <option value="">
              Tất cả chu kỳ
            </option>

            {cycles.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap justify-end gap-2 md:col-span-2">
            <button
              type="button"
              className={`${secondary} min-w-24`}
              onClick={resetFilters}
            >
              Đặt lại
            </button>

            <button
              type="submit"
              className={`${primary} min-w-36`}
            >
              Tìm kiếm
            </button>
          </div>
        </div>
      </form>

      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h2 className="text-lg font-semibold text-slate-900">
            Danh sách kế hoạch bảo trì
          </h2>

          {canManage && (
            <Link
              href="/maintenance/plans/new"
              className={`${primary} min-w-44`}
            >
              Tạo kế hoạch
            </Link>
          )}
        </div>

        <div className="overflow-x-auto px-5">
          <table className="w-full min-w-[850px] text-left text-sm">
            <thead className="border-y border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                {[
                  "Mã kế hoạch",
                  "Tên kế hoạch",
                  "Mã tài sản",
                  "Chu kỳ",
                  "Ngày bắt đầu",
                  "Trạng thái",
                  "Thao tác",
                ].map((label) => (
                  <th
                    key={label}
                    className={`whitespace-nowrap px-3 py-4 ${
                      label === "Thao tác"
                        ? "w-24 text-center align-middle"
                        : "text-left"
                    }`}
                    scope="col"
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {visible.map(
                ({
                  plan,
                  asset,
                  nextDue,
                  deadlineStatus,
                }) => (
                  <tr
                    key={plan.id}
                    className="hover:bg-slate-50"
                  >
                    <td className="whitespace-nowrap px-3 py-4 font-medium text-slate-800">
                      {plan.planCode}
                    </td>

                    <td className="px-3 py-4 font-medium text-slate-800">
                      {plan.name}
                    </td>

                    <td className="whitespace-nowrap px-3 py-4">
                      {asset?.code || "—"}
                    </td>

                    <td className="whitespace-nowrap px-3 py-4">
                      {plan.intervalValue}{" "}
                      {
                        intervalUnitLabels[
                          plan.intervalUnit
                        ]
                      }
                    </td>

                    <td className="whitespace-nowrap px-3 py-4">
                      {formatMaintenanceDate(
                        plan.anchorDate
                      )}
                    </td>

                    <td className="px-3 py-4">
                      <div className="flex flex-col items-start gap-1">
                        <PlanBadge status={plan.status} />

                        {plan.status === "ACTIVE" &&
                          deadlineStatus &&
                          deadlineStatus !== "NOT_DUE" && (
                            <span
                              className={`${badge} ${
                                dueStatusStyles[
                                  deadlineStatus
                                ]
                              }`}
                              title={`Hạn bảo trì: ${
                                formatMaintenanceDate(
                                  nextDue
                                )
                              }`}
                            >
                              {
                                dueStatusLabels[
                                  deadlineStatus
                                ]
                              }
                            </span>
                          )}
                      </div>
                    </td>

                    <td className="w-24 px-3 py-4 text-center align-middle">
                      <div className="flex items-center justify-center">
                        <button
                          type="button"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-blue-50 hover:text-blue-600"
                          aria-label={`Thao tác ${plan.planCode}`}
                          aria-expanded={
                            menu?.planId === plan.id
                          }
                          onClick={(event) => {
                            if (menu?.planId === plan.id) {
                              setMenu(null);
                              return;
                            }

                            const rect =
                              event.currentTarget.getBoundingClientRect();

                            const menuHeight = 225;

                            const fitsBelow =
                              rect.bottom + menuHeight <
                              window.innerHeight - 8;

                            // Tránh menu bị tràn khỏi màn hình
                            setMenu({
                              planId: plan.id,

                              top: fitsBelow
                                ? rect.bottom + 4
                                : Math.max(
                                    8,
                                    rect.top - menuHeight - 4
                                  ),

                              left: Math.max(
                                8,
                                Math.min(
                                  rect.right - 192,
                                  window.innerWidth - 200
                                )
                              ),
                            });
                          }}
                        >
                          <MoreVertical size={19} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              )}

              {visible.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="p-12 text-center text-sm text-slate-500"
                  >
                    {plans.length === 0
                      ? "Chưa có kế hoạch bảo trì."
                      : "Không tìm thấy kế hoạch phù hợp."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 p-5">
          <span className="text-sm text-slate-500">
            Hiển thị{" "}
            {filtered.length > 0
              ? firstIndex + 1
              : 0}
            –
            {Math.min(
              firstIndex + PAGE_SIZE,
              filtered.length
            )}{" "}
            trong {filtered.length} kế hoạch
          </span>

          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={(value) => {
              setPage(value);
              setMenu(null);
            }}
          />
        </div>
      </section>

      {menu && menuPlan && (
        <PlanActionsMenu
          plan={menuPlan}
          position={menu}
          canManage={canManage}
          onClose={() => setMenu(null)}
          onAction={(action) =>
            openAction(menuPlan, action)
          }
        />
      )}

      {selectedAction && actionPlan && (
        <PlanActionModal
          key={`${actionPlan.id}-${selectedAction.action}`}
          plan={actionPlan}
          action={selectedAction.action}
          actor={access.actor}
          canManage={canManage}
          onClose={() => setSelectedAction(null)}
          onSuccess={(message) => setSuccess(message)}
        />
      )}
    </div>
  );
}

export default function MaintenancePlansPage() {
  return (
    <AssetLayout>
      <MaintenancePlansList />
    </AssetLayout>
  );
}