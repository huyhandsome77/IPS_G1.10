"use client";

import {
  useCallback,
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
  Plus,
  RefreshCw,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import Pagination from "@/components/common/Pagination";

import {
  fetchMaintenanceAssets,
  fetchMaintenancePlans,
  fetchMaintenanceProgress,
  type MaintenanceAssetDueStatus,
  type MaintenanceAssetScheduleDto,
  type MaintenancePagination,
  type MaintenancePlanReadDto,
  type MaintenancePlanStatus,
  type MaintenanceProgressDto,
} from "@/lib/api/maintenance";

import {
  formatMaintenanceDate,
  intervalUnitLabels,
} from "@/components/maintenance/demoData";

import { planStatusLabels } from "@/components/maintenance/maintenanceCatalog";

import {
  card,
  input,
  primary,
  secondary,
  useAccess,
  Header,
  MaintenanceNavTabs,
  PlanBadge,
  DueStatusBadge,
  ErrorMessage,
  SuccessMessage,
  LoadingPanel,
  errorText,
} from "@/components/maintenance/MaintenanceCommon";

import {
  PlanActionModal,
  isPlanActionAllowed,
  type PlanAction,
} from "@/components/maintenance/PlanActionModal";

const PAGE_SIZE = 10;

type ViewTab = "plans" | "assets";

type PlanFilters = {
  q: string;
  status: "" | MaintenancePlanStatus;
};

type AssetFilters = {
  q: string;
  dueStatus: "" | MaintenanceAssetDueStatus;
};

type MenuPosition = {
  planId: string;
  top: number;
  left: number;
};

type SelectedAction = {
  plan: MaintenancePlanReadDto;
  action: PlanAction;
};

const EMPTY_PLAN_FILTERS: PlanFilters = { q: "", status: "" };
const EMPTY_ASSET_FILTERS: AssetFilters = { q: "", dueStatus: "" };

const EMPTY_PAGINATION: MaintenancePagination = {
  page: 1,
  limit: PAGE_SIZE,
  total: 0,
  totalPages: 0,
};

function StatCard({
  label,
  value,
  hint,
  icon,
  color,
  iconColor,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: ReactNode;
  color: string;
  iconColor: string;
}) {
  return (
    <div className={`flex min-h-24 items-center gap-4 rounded-lg p-5 ${color}`}>
      <div className={`rounded-lg p-3 ${iconColor}`}>{icon}</div>

      <div>
        <p className="text-sm font-medium text-slate-700">{label}</p>
        <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{value}</p>
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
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
  plan: MaintenancePlanReadDto;
  position: MenuPosition;
  canManage: boolean;
  onClose: () => void;
  onAction: (action: PlanAction) => void;
}) {
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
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

  const detailHref = `/maintenance/plans/${encodeURIComponent(plan.id)}`;
  const canEdit = canManage && plan.status === "ACTIVE";
  const canRun = (action: PlanAction) =>
    canManage && isPlanActionAllowed(plan.status, action);

  const itemClass =
    "block w-full rounded-md px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50";
  const disabledClass = "cursor-not-allowed opacity-40 hover:bg-transparent";

  return createPortal(
    <>
      <div className="fixed inset-0 z-40" aria-hidden="true" onClick={onClose} />

      <div
        role="group"
        aria-label={`Thao tác ${plan.planCode}`}
        className="fixed z-50 w-48 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg"
        style={{ top: position.top, left: position.left }}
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
            title={
              plan.status === "PAUSED"
                ? "Cần tiếp tục kế hoạch trước khi chỉnh sửa"
                : undefined
            }
          >
            Chỉnh sửa
          </button>
        )}

        <button
          type="button"
          disabled={!canRun("PAUSE")}
          className={`${itemClass} ${!canRun("PAUSE") ? disabledClass : ""}`}
          onClick={() => onAction("PAUSE")}
        >
          Tạm dừng
        </button>

        <button
          type="button"
          disabled={!canRun("RESUME")}
          className={`${itemClass} ${!canRun("RESUME") ? disabledClass : ""}`}
          onClick={() => onAction("RESUME")}
        >
          Tiếp tục
        </button>

        <button
          type="button"
          disabled={!canRun("END")}
          className={`${itemClass} text-red-600 ${
            !canRun("END") ? disabledClass : "hover:bg-red-50"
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
  const canRead = access.hasPermission("maintenance.read");
  const canManage = access.hasPermission("maintenance.plan.manage");
  const canReadProgress = access.hasPermission("maintenance.progress.read");
  const canReadAsset = access.hasPermission("asset.read");

  const [viewTab, setViewTab] = useState<ViewTab>("plans");

  const [planFilters, setPlanFilters] = useState<PlanFilters>(EMPTY_PLAN_FILTERS);
  const [appliedPlanFilters, setAppliedPlanFilters] = useState<PlanFilters>(EMPTY_PLAN_FILTERS);
  const [planPage, setPlanPage] = useState(1);

  const [assetFilters, setAssetFilters] = useState<AssetFilters>(EMPTY_ASSET_FILTERS);
  const [appliedAssetFilters, setAppliedAssetFilters] = useState<AssetFilters>(EMPTY_ASSET_FILTERS);
  const [assetPage, setAssetPage] = useState(1);

  const [refreshTick, setRefreshTick] = useState(0);
  const [menu, setMenu] = useState<MenuPosition | null>(null);
  const [selectedAction, setSelectedAction] = useState<SelectedAction | null>(null);
  const [success, setSuccess] = useState("");

  const triggerRefresh = useCallback(() => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  const shouldLoadProgress = access.isAuthenticated && canReadProgress;
  const progressKey = `${shouldLoadProgress}:${refreshTick}`;
  const [progressState, setProgressState] = useState<{
    key: string;
    data: MaintenanceProgressDto | null;
    error: string;
  }>({ key: "", data: null, error: "" });

  const progress =
    shouldLoadProgress && progressState.key === progressKey
      ? progressState.data
      : null;
  const progressError =
    shouldLoadProgress && progressState.key === progressKey
      ? progressState.error
      : "";

  const shouldLoadPlans = access.isAuthenticated && canRead && viewTab === "plans";
  const plansKey = `${shouldLoadPlans}:${planPage}:${appliedPlanFilters.q}:${appliedPlanFilters.status}:${canReadAsset}:${refreshTick}`;
  const [plansState, setPlansState] = useState<{
    key: string;
    data: MaintenancePlanReadDto[];
    pagination: MaintenancePagination;
    error: string;
  }>({ key: "", data: [], pagination: EMPTY_PAGINATION, error: "" });

  const plansLoading = shouldLoadPlans && plansState.key !== plansKey;
  const plans = plansState.key === plansKey ? plansState.data : [];
  const planPagination =
    plansState.key === plansKey ? plansState.pagination : EMPTY_PAGINATION;
  const plansError = plansState.key === plansKey ? plansState.error : "";

  const shouldLoadAssets = access.isAuthenticated && canRead && viewTab === "assets";
  const assetsKey = `${shouldLoadAssets}:${assetPage}:${appliedAssetFilters.q}:${appliedAssetFilters.dueStatus}:${canReadAsset}:${refreshTick}`;
  const [assetsState, setAssetsState] = useState<{
    key: string;
    data: MaintenanceAssetScheduleDto[];
    pagination: MaintenancePagination;
    error: string;
  }>({ key: "", data: [], pagination: EMPTY_PAGINATION, error: "" });

  const assetsLoading = shouldLoadAssets && assetsState.key !== assetsKey;
  const assetRows = assetsState.key === assetsKey ? assetsState.data : [];
  const assetPagination =
    assetsState.key === assetsKey ? assetsState.pagination : EMPTY_PAGINATION;
  const assetsError = assetsState.key === assetsKey ? assetsState.error : "";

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
    if (!shouldLoadPlans) return;

    const controller = new AbortController();
    let active = true;

    fetchMaintenancePlans(
      {
        page: planPage,
        limit: PAGE_SIZE,
        q: appliedPlanFilters.q || undefined,
        status: appliedPlanFilters.status || undefined,
        include: canReadAsset ? "asset" : undefined,
      },
      controller.signal
    )
      .then((res) => {
        if (!active) return;
        setPlansState({
          key: plansKey,
          data: res.data,
          pagination: res.pagination,
          error: "",
        });
      })
      .catch((caughtError) => {
        if (!active || controller.signal.aborted) return;
        setPlansState({
          key: plansKey,
          data: [],
          pagination: EMPTY_PAGINATION,
          error: errorText(caughtError),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoadPlans, plansKey, planPage, appliedPlanFilters, canReadAsset]);

  useEffect(() => {
    if (!shouldLoadAssets) return;

    const controller = new AbortController();
    let active = true;

    fetchMaintenanceAssets(
      {
        page: assetPage,
        limit: PAGE_SIZE,
        q: appliedAssetFilters.q || undefined,
        dueStatus: appliedAssetFilters.dueStatus || undefined,
        include: canReadAsset ? "asset" : undefined,
      },
      controller.signal
    )
      .then((res) => {
        if (!active) return;
        setAssetsState({
          key: assetsKey,
          data: res.data,
          pagination: res.pagination,
          error: "",
        });
      })
      .catch((caughtError) => {
        if (!active || controller.signal.aborted) return;
        setAssetsState({
          key: assetsKey,
          data: [],
          pagination: EMPTY_PAGINATION,
          error: errorText(caughtError),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoadAssets, assetsKey, assetPage, appliedAssetFilters, canReadAsset]);

  const menuPlan = menu ? plans.find((plan) => plan.id === menu.planId) : undefined;

  function openAction(plan: MaintenancePlanReadDto, action: PlanAction) {
    setMenu(null);
    if (!canManage || !isPlanActionAllowed(plan.status, action)) return;
    setSuccess("");
    setSelectedAction({ plan, action });
  }

  return (
    <div className="space-y-5 pb-8">
      <Header
        title="Kế hoạch bảo trì"
        description="Quản lý kế hoạch bảo trì định kỳ và theo dõi tình trạng lịch bảo trì theo từng tài sản"
        actions={
          <>
            <button
              type="button"
              className={secondary}
              onClick={triggerRefresh}
              disabled={plansLoading || assetsLoading}
            >
              <RefreshCw size={15} />
              Làm mới
            </button>

            {canManage && (
              <Link href="/maintenance/plans/new" className={primary}>
                <Plus size={16} />
                Tạo kế hoạch
              </Link>
            )}
          </>
        }
      />

      <MaintenanceNavTabs active="plans" />

      <SuccessMessage message={success} />

      {!canRead && (
        <ErrorMessage
          message={
            canManage
              ? "Tài khoản hiện có quyền lập/điều chỉnh kế hoạch nhưng chưa có quyền maintenance.read để xem danh sách kế hoạch."
              : "Tài khoản hiện tại không có quyền maintenance.read để truy cập danh sách kế hoạch bảo trì."
          }
        />
      )}

      {canReadProgress && progressError && (
        <ErrorMessage message={progressError} onRetry={triggerRefresh} />
      )}

      {canReadProgress && progress && (
        <div className="space-y-2">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Kỳ theo kế hoạch"
              value={progress.planned}
              hint={`${formatMaintenanceDate(progress.queryWindow.from)} – ${formatMaintenanceDate(progress.queryWindow.to)}`}
              icon={<CalendarDays size={22} />}
              color="bg-blue-50"
              iconColor="bg-blue-100 text-blue-600"
            />

            <StatCard
              label="Đã hoàn thành"
              value={progress.completed}
              hint={`Tỷ lệ: ${progress.completionRate}%`}
              icon={<CheckCircle2 size={22} />}
              color="bg-emerald-50"
              iconColor="bg-emerald-100 text-emerald-600"
            />

            <StatCard
              label="Sắp hạn & Đến hạn"
              value={progress.statusCounts.UPCOMING + progress.statusCounts.DUE}
              hint={`Sắp hạn: ${progress.statusCounts.UPCOMING} · Đến hạn: ${progress.statusCounts.DUE}`}
              icon={<CalendarClock size={22} />}
              color="bg-amber-50"
              iconColor="bg-amber-100 text-amber-600"
            />

            <StatCard
              label="Kỳ quá hạn"
              value={progress.statusCounts.OVERDUE}
              hint={`Chưa đến hạn: ${progress.statusCounts.NOT_DUE}`}
              icon={<AlertTriangle size={22} />}
              color="bg-rose-50"
              iconColor="bg-rose-100 text-red-600"
            />
          </div>
        </div>
      )}

      {canRead && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setViewTab("plans");
              setMenu(null);
            }}
            className={viewTab === "plans" ? primary : secondary}
          >
            Danh sách kế hoạch ({planPagination.total})
          </button>

          <button
            type="button"
            onClick={() => {
              setViewTab("assets");
              setMenu(null);
            }}
            className={viewTab === "assets" ? primary : secondary}
          >
            Tình trạng lịch theo tài sản (gồm Chưa có kế hoạch)
          </button>
        </div>
      )}

      {canRead && viewTab === "plans" && (
        <>
          <form
            className={`${card} space-y-4`}
            onSubmit={(event) => {
              event.preventDefault();
              setAppliedPlanFilters({
                q: planFilters.q.trim(),
                status: planFilters.status,
              });
              setPlanPage(1);
              setMenu(null);
            }}
          >
            <div className="grid gap-3 md:grid-cols-4">
              <input
                className={`${input} md:col-span-2`}
                aria-label="Tìm kiếm kế hoạch"
                maxLength={100}
                placeholder="Tìm theo mã kế hoạch hoặc tên kế hoạch..."
                value={planFilters.q}
                onChange={(event) =>
                  setPlanFilters((prev) => ({ ...prev, q: event.target.value }))
                }
              />

              <select
                className={input}
                aria-label="Trạng thái kế hoạch"
                value={planFilters.status}
                onChange={(event) =>
                  setPlanFilters((prev) => ({
                    ...prev,
                    status: event.target.value as "" | MaintenancePlanStatus,
                  }))
                }
              >
                <option value="">Tất cả trạng thái</option>
                {Object.entries(planStatusLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  className={secondary}
                  onClick={() => {
                    setPlanFilters(EMPTY_PLAN_FILTERS);
                    setAppliedPlanFilters(EMPTY_PLAN_FILTERS);
                    setPlanPage(1);
                    setMenu(null);
                  }}
                >
                  Đặt lại
                </button>

                <button type="submit" className={primary}>
                  Tìm kiếm
                </button>
              </div>
            </div>
          </form>

          {plansError && (
            <ErrorMessage message={plansError} onRetry={triggerRefresh} />
          )}

          {plansLoading ? (
            <LoadingPanel message="Đang tải danh sách kế hoạch bảo trì..." />
          ) : (
            <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                <h2 className="text-lg font-semibold text-slate-900">
                  Danh sách kế hoạch bảo trì
                </h2>

                <span className="text-xs text-slate-500">
                  Tổng: {planPagination.total} kế hoạch
                </span>
              </div>

              <div className="overflow-x-auto px-5">
                <table className="w-full min-w-[920px] text-left text-sm">
                  <thead className="border-y border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      {[
                        "Mã kế hoạch",
                        "Tên kế hoạch",
                        "Tài sản",
                        "Chu kỳ",
                        "Ngày bắt đầu",
                        "Hạn tiếp theo",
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
                    {plans.map((plan) => (
                      <tr key={plan.id} className="hover:bg-slate-50">
                        <td className="whitespace-nowrap px-3 py-4 font-medium text-blue-600">
                          <Link
                            href={`/maintenance/plans/${encodeURIComponent(plan.id)}`}
                            className="hover:underline"
                          >
                            {plan.planCode}
                          </Link>
                        </td>

                        <td className="px-3 py-4 font-medium text-slate-800">
                          {plan.name}
                        </td>

                        <td className="px-3 py-4 text-slate-700">
                          {plan.asset ? (
                            <div>
                              <p className="font-medium text-slate-800">
                                {plan.asset.assetCode}
                              </p>
                              <p className="text-xs text-slate-500">
                                {plan.asset.assetName}
                              </p>
                            </div>
                          ) : (
                            <span className="text-slate-500">#{plan.assetId}</span>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4">
                          {plan.intervalValue} {intervalUnitLabels[plan.intervalUnit]}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4">
                          {formatMaintenanceDate(plan.anchorDate)}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4">
                          <div className="flex flex-col items-start gap-1">
                            <span>
                              {plan.nextDueDate
                                ? formatMaintenanceDate(plan.nextDueDate)
                                : "—"}
                            </span>
                            {plan.dueStatus && (
                              <DueStatusBadge status={plan.dueStatus} />
                            )}
                          </div>
                        </td>

                        <td className="px-3 py-4">
                          <div className="flex flex-col items-start gap-1">
                            <PlanBadge status={plan.status} />
                            {plan.hasOutstandingObligations && (
                              <span className="text-[11px] font-medium text-rose-600">
                                Còn kỳ tồn đọng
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
                              aria-expanded={menu?.planId === plan.id}
                              onClick={(event) => {
                                if (menu?.planId === plan.id) {
                                  setMenu(null);
                                  return;
                                }

                                const rect = event.currentTarget.getBoundingClientRect();
                                const menuHeight = 225;
                                const fitsBelow =
                                  rect.bottom + menuHeight < window.innerHeight - 8;

                                setMenu({
                                  planId: plan.id,
                                  top: fitsBelow
                                    ? rect.bottom + 4
                                    : Math.max(8, rect.top - menuHeight - 4),
                                  left: Math.max(
                                    8,
                                    Math.min(rect.right - 192, window.innerWidth - 200)
                                  ),
                                });
                              }}
                            >
                              <MoreVertical size={19} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}

                    {plans.length === 0 && !plansError && (
                      <tr>
                        <td
                          colSpan={8}
                          className="p-12 text-center text-sm text-slate-500"
                        >
                          Chưa có kế hoạch bảo trì phù hợp trong phạm vi hiện tại.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 p-5">
                <span className="text-sm text-slate-500">
                  Trang {planPagination.totalPages > 0 ? planPagination.page : 0} /{" "}
                  {planPagination.totalPages} · Tổng {planPagination.total} kế hoạch
                </span>

                <Pagination
                  currentPage={planPagination.page}
                  totalPages={Math.max(1, planPagination.totalPages)}
                  onPageChange={(value) => {
                    setPlanPage(value);
                    setMenu(null);
                  }}
                />
              </div>
            </section>
          )}
        </>
      )}

      {canRead && viewTab === "assets" && (
        <>
          <form
            className={`${card} space-y-4`}
            onSubmit={(event) => {
              event.preventDefault();
              setAppliedAssetFilters({
                q: assetFilters.q.trim(),
                dueStatus: assetFilters.dueStatus,
              });
              setAssetPage(1);
            }}
          >
            <div className="grid gap-3 md:grid-cols-4">
              <input
                className={`${input} md:col-span-2`}
                aria-label="Tìm tài sản"
                maxLength={100}
                placeholder="Tìm theo mã hoặc tên tài sản (yêu cầu quyền asset.read)..."
                value={assetFilters.q}
                onChange={(event) =>
                  setAssetFilters((prev) => ({ ...prev, q: event.target.value }))
                }
              />

              <select
                className={input}
                aria-label="Lọc theo tình trạng lịch bảo trì"
                value={assetFilters.dueStatus}
                onChange={(event) =>
                  setAssetFilters((prev) => ({
                    ...prev,
                    dueStatus: event.target.value as "" | MaintenanceAssetDueStatus,
                  }))
                }
              >
                <option value="">Tất cả tình trạng lịch</option>
                <option value="NO_PLAN">Chưa có kế hoạch (NO_PLAN)</option>
                <option value="OVERDUE">Quá hạn</option>
                <option value="DUE">Đến hạn</option>
                <option value="UPCOMING">Sắp đến hạn</option>
                <option value="NOT_DUE">Chưa đến hạn</option>
                <option value="COMPLETED">Hoàn thành kỳ</option>
                <option value="NOT_APPLICABLE">Không áp dụng</option>
              </select>

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  className={secondary}
                  onClick={() => {
                    setAssetFilters(EMPTY_ASSET_FILTERS);
                    setAppliedAssetFilters(EMPTY_ASSET_FILTERS);
                    setAssetPage(1);
                  }}
                >
                  Đặt lại
                </button>

                <button type="submit" className={primary}>
                  Lọc tài sản
                </button>
              </div>
            </div>
          </form>

          {assetsError && (
            <ErrorMessage message={assetsError} onRetry={triggerRefresh} />
          )}

          {assetsLoading ? (
            <LoadingPanel message="Đang tải danh sách tình trạng lịch theo tài sản..." />
          ) : (
            <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                <h2 className="text-lg font-semibold text-slate-900">
                  Tình trạng lịch bảo trì theo tài sản
                </h2>
                <span className="text-xs text-slate-500">
                  Tổng: {assetPagination.total} tài sản
                </span>
              </div>

              <div className="overflow-x-auto px-5">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead className="border-y border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      {[
                        "Tài sản",
                        "Trạng thái kế hoạch",
                        "Tình trạng kỳ hạn",
                        "Hạn tồn đọng / tiếp theo",
                        "Kỳ tương lai gần nhất",
                        "Thao tác",
                      ].map((label) => (
                        <th key={label} className="whitespace-nowrap px-3 py-4" scope="col">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100">
                    {assetRows.map((row) => (
                      <tr key={row.assetId} className="hover:bg-slate-50">
                        <td className="px-3 py-4">
                          {row.asset ? (
                            <div>
                              <p className="font-medium text-slate-800">
                                {row.asset.assetCode}
                              </p>
                              <p className="text-xs text-slate-500">
                                {row.asset.assetName}
                              </p>
                            </div>
                          ) : (
                            <span className="text-slate-600">Tài sản #{row.assetId}</span>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4">
                          {row.planStatus === "NO_PLAN" ? (
                            <span className="inline-flex rounded-md bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700">
                              Chưa có kế hoạch
                            </span>
                          ) : row.planStatus === "ACTIVE" ||
                            row.planStatus === "PAUSED" ||
                            row.planStatus === "ENDED" ? (
                            <PlanBadge status={row.planStatus} />
                          ) : (
                            <span>{row.planStatus}</span>
                          )}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4">
                          <DueStatusBadge status={row.dueStatus} />
                        </td>

                        <td className="whitespace-nowrap px-3 py-4 text-slate-700">
                          {row.nextDueDate
                            ? formatMaintenanceDate(row.nextDueDate)
                            : "—"}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4 text-slate-700">
                          {row.nextFutureDueDate
                            ? formatMaintenanceDate(row.nextFutureDueDate)
                            : "—"}
                        </td>

                        <td className="whitespace-nowrap px-3 py-4">
                          {row.planId ? (
                            <Link
                              href={`/maintenance/plans/${encodeURIComponent(row.planId)}`}
                              className="text-xs font-medium text-blue-600 hover:underline"
                            >
                              Xem kế hoạch
                            </Link>
                          ) : canManage ? (
                            <Link
                              href={`/maintenance/plans/new?assetId=${encodeURIComponent(row.assetId)}`}
                              className="text-xs font-medium text-blue-600 hover:underline"
                            >
                              + Lập kế hoạch
                            </Link>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}

                    {assetRows.length === 0 && !assetsError && (
                      <tr>
                        <td
                          colSpan={6}
                          className="p-12 text-center text-sm text-slate-500"
                        >
                          Không tìm thấy tài sản phù hợp trong phạm vi hiện tại.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 p-5">
                <span className="text-sm text-slate-500">
                  Trang {assetPagination.totalPages > 0 ? assetPagination.page : 0} /{" "}
                  {assetPagination.totalPages} · Tổng {assetPagination.total} tài sản
                </span>

                <Pagination
                  currentPage={assetPagination.page}
                  totalPages={Math.max(1, assetPagination.totalPages)}
                  onPageChange={(value) => setAssetPage(value)}
                />
              </div>
            </section>
          )}
        </>
      )}

      {menu && menuPlan && (
        <PlanActionsMenu
          plan={menuPlan}
          position={menu}
          canManage={canManage}
          onClose={() => setMenu(null)}
          onAction={(action) => openAction(menuPlan, action)}
        />
      )}

      {selectedAction && (
        <PlanActionModal
          plan={selectedAction.plan}
          action={selectedAction.action}
          canManage={canManage}
          onClose={() => setSelectedAction(null)}
          onConflictRefresh={triggerRefresh}
          onSuccess={(message) => {
            setSuccess(message);
            triggerRefresh();
          }}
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
