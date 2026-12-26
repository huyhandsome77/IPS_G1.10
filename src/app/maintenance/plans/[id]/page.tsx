"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useState,
} from "react";

import Link from "next/link";
import { useParams } from "next/navigation";

import {
  ArrowLeft,
  Eye,
  Pencil,
  Pause,
  Play,
  RefreshCw,
  Square,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import Pagination from "@/components/common/Pagination";
import DateTimePicker from "@/components/DateTimePicker";

import {
  fetchMaintenancePeriods,
  fetchMaintenancePlanDetail,
  fromApiChecklist,
  MaintenanceApiError,
  type MaintenancePagination,
  type MaintenancePeriodDto,
  type MaintenancePlanDetailDto,
  type MaintenanceQueryWindow,
} from "@/lib/api/maintenance";

import {
  formatMaintenanceDate,
  intervalUnitLabels,
} from "@/components/maintenance/demoData";

import {
  card,
  primary,
  secondary,
  danger,
  badge,
  useAccess,
  Header,
  ReadField,
  RealAssetInformation,
  PlanBadge,
  DueStatusBadge,
  ErrorMessage,
  SuccessMessage,
  LoadingPanel,
  formatMaintenanceDateTime,
  errorText,
} from "@/components/maintenance/MaintenanceCommon";

import { ChecklistEditor } from "@/components/maintenance/ChecklistEditor";

import {
  PlanActionModal,
  isPlanActionAllowed,
  type PlanAction,
} from "@/components/maintenance/PlanActionModal";

const PERIOD_STATUS_LABELS: Record<string, string> = {
  OPEN: "Đang mở",
  COMPLETED: "Hoàn thành",
  NOT_APPLICABLE: "Không áp dụng",
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  CREATE_PLAN: "Tạo kế hoạch",
  CREATE_REVISION: "Tạo phiên bản lịch",
  RENAME_PLAN: "Đổi tên kế hoạch",
  CHANGE_SCHEDULE: "Điều chỉnh chu kỳ / lịch",
  RESCHEDULE_PERIOD: "Cập nhật kỳ tương lai",
  RESCHEDULE_WORK: "Cập nhật công việc tương lai",
  PAUSE_PLAN: "Tạm dừng kế hoạch",
  RESUME_PLAN: "Tiếp tục kế hoạch",
  END_PLAN: "Kết thúc kế hoạch",
  GENERATE_PERIOD: "Sinh kỳ bảo trì",
  GENERATE_WORK: "Sinh công việc bảo trì",
};

function PlanNotFound({ message }: { message?: string }) {
  return (
    <section className={card}>
      <h1 className="text-lg font-semibold text-slate-900">
        Không tìm thấy kế hoạch bảo trì
      </h1>

      <p className="mt-2 text-sm text-slate-500">
        {message ||
          "Kế hoạch không tồn tại hoặc nằm ngoài phạm vi truy cập của bạn."}
      </p>

      <Link href="/maintenance/plans" className={`${secondary} mt-4`}>
        <ArrowLeft size={16} />
        Quay lại danh sách
      </Link>
    </section>
  );
}

function PlanDetailScreen() {
  const params = useParams<{ id: string }>();
  const planId = params.id;

  const access = useAccess();
  const canRead = access.hasPermission("maintenance.read");
  const canManage = access.hasPermission("maintenance.plan.manage");
  const canReadAsset = access.hasPermission("asset.read");

  const [success, setSuccess] = useState("");
  const [action, setAction] = useState<PlanAction | null>(null);

  const [revisionPage, setRevisionPage] = useState(1);
  const [pausePage, setPausePage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);

  const [periodFrom, setPeriodFrom] = useState("");
  const [periodTo, setPeriodTo] = useState("");
  const [appliedWindow, setAppliedWindow] = useState<{ from: string; to: string }>({
    from: "",
    to: "",
  });
  const [windowError, setWindowError] = useState("");
  const [periodPage, setPeriodPage] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  const shouldLoadPlan = access.isAuthenticated && canRead;
  const planKey = `${planId}:${canReadAsset}:${revisionPage}:${pausePage}:${auditPage}:${refreshTick}`;
  const [planState, setPlanState] = useState<{
    key: string;
    data: MaintenancePlanDetailDto | null;
    notFound: boolean;
    error: string;
  }>({ key: "", data: null, notFound: false, error: "" });

  const loading = shouldLoadPlan && planState.key !== planKey;
  const plan = planState.data && planState.data.id === planId ? planState.data : null;
  const notFound = planState.key === planKey && planState.notFound;
  const error = planState.key === planKey ? planState.error : "";

  const shouldLoadPeriods = access.isAuthenticated && canRead && !notFound;
  const periodsKey = `${planId}:${canReadAsset}:${periodPage}:${appliedWindow.from}:${appliedWindow.to}:${refreshTick}`;
  const [periodsState, setPeriodsState] = useState<{
    key: string;
    data: MaintenancePeriodDto[];
    pagination: MaintenancePagination;
    queryWindow: MaintenanceQueryWindow | null;
    error: string;
  }>({
    key: "",
    data: [],
    pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    queryWindow: null,
    error: "",
  });

  const periodsLoading = shouldLoadPeriods && periodsState.key !== periodsKey;
  const periods = periodsState.key === periodsKey ? periodsState.data : [];
  const periodPagination =
    periodsState.key === periodsKey
      ? periodsState.pagination
      : { page: 1, limit: 10, total: 0, totalPages: 0 };
  const periodQueryWindow =
    periodsState.key === periodsKey ? periodsState.queryWindow : null;
  const periodsError = periodsState.key === periodsKey ? periodsState.error : "";

  useEffect(() => {
    if (!shouldLoadPlan) return;

    const controller = new AbortController();
    let active = true;

    fetchMaintenancePlanDetail(
      planId,
      {
        include: canReadAsset ? "asset" : undefined,
        revisionPage,
        revisionLimit: 5,
        pausePage,
        pauseLimit: 5,
        auditPage,
        auditLimit: 10,
      },
      controller.signal
    )
      .then((detail) => {
        if (!active) return;
        setPlanState({ key: planKey, data: detail, notFound: false, error: "" });
      })
      .catch((caughtError) => {
        if (!active || controller.signal.aborted) return;
        if (
          caughtError instanceof MaintenanceApiError &&
          caughtError.status === 404
        ) {
          setPlanState({ key: planKey, data: null, notFound: true, error: "" });
        } else {
          setPlanState((prev) => ({
            key: planKey,
            data: prev.data && prev.data.id === planId ? prev.data : null,
            notFound: false,
            error: errorText(caughtError),
          }));
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoadPlan, planKey, planId, canReadAsset, revisionPage, pausePage, auditPage]);

  useEffect(() => {
    if (!shouldLoadPeriods) return;

    const controller = new AbortController();
    let active = true;

    fetchMaintenancePeriods(
      {
        planId,
        page: periodPage,
        limit: 10,
        from: appliedWindow.from || undefined,
        to: appliedWindow.to || undefined,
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
          pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
          queryWindow: null,
          error: errorText(caughtError),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoadPeriods, periodsKey, planId, periodPage, appliedWindow, canReadAsset]);

  if (!canRead) {
    return (
      <section className={`${card} space-y-4`}>
        <ErrorMessage message="Bạn không có quyền maintenance.read để xem chi tiết kế hoạch bảo trì." />
        <Link href="/maintenance/plans" className={secondary}>
          <ArrowLeft size={16} />
          Quay lại
        </Link>
      </section>
    );
  }

  if (loading && !plan) {
    return <LoadingPanel message="Đang tải chi tiết kế hoạch bảo trì..." />;
  }

  if (notFound) {
    return <PlanNotFound />;
  }

  if (!plan) {
    return (
      <div className="space-y-4">
        <ErrorMessage message={error || "Không thể tải chi tiết kế hoạch."} onRetry={triggerRefresh} />
        <Link href="/maintenance/plans" className={secondary}>
          <ArrowLeft size={16} />
          Quay lại danh sách
        </Link>
      </div>
    );
  }

  const detailHref = `/maintenance/plans/${encodeURIComponent(plan.id)}`;
  const canEdit = canManage && plan.status === "ACTIVE";
  const latestPause = plan.pauses.data[0] ?? null;

  function applyPeriodWindow() {
    const hasFrom = Boolean(periodFrom.trim());
    const hasTo = Boolean(periodTo.trim());
    if (hasFrom !== hasTo) {
      setWindowError("Cần nhập đồng thời cả Từ ngày và Đến ngày (hoặc để trống cả hai).");
      return;
    }
    if (hasFrom && hasTo && periodFrom > periodTo) {
      setWindowError("Từ ngày không được lớn hơn Đến ngày.");
      return;
    }
    setWindowError("");
    setAppliedWindow({ from: periodFrom, to: periodTo });
    setPeriodPage(1);
  }

  return (
    <div className="space-y-5 pb-8">
      <Header
        title="Chi tiết kế hoạch bảo trì"
        description="Thông tin kế hoạch, lịch kỳ bảo trì (đã sinh & dự kiến) và lịch sử thay đổi"
        back="/maintenance/plans"
        actions={
          <button
            type="button"
            className={secondary}
            onClick={triggerRefresh}
            disabled={loading || periodsLoading}
          >
            <RefreshCw size={15} />
            Làm mới
          </button>
        }
      />

      <SuccessMessage message={success} />
      {error && <ErrorMessage message={error} onRetry={triggerRefresh} />}

      {canManage && plan.status !== "ENDED" && (
        <div className="flex flex-wrap justify-end gap-2">
          {canEdit && (
            <Link className={secondary} href={`${detailHref}/edit`}>
              <Pencil size={15} />
              Chỉnh sửa
            </Link>
          )}

          {isPlanActionAllowed(plan.status, "PAUSE") && (
            <button
              type="button"
              onClick={() => {
                setSuccess("");
                setAction("PAUSE");
              }}
              className={secondary}
            >
              <Pause size={16} />
              Tạm dừng
            </button>
          )}

          {isPlanActionAllowed(plan.status, "RESUME") && (
            <button
              type="button"
              onClick={() => {
                setSuccess("");
                setAction("RESUME");
              }}
              className={primary}
            >
              <Play size={15} />
              Tiếp tục
            </button>
          )}

          {isPlanActionAllowed(plan.status, "END") && (
            <button
              type="button"
              onClick={() => {
                setSuccess("");
                setAction("END");
              }}
              className={danger}
            >
              <Square size={15} />
              Kết thúc
            </button>
          )}
        </div>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-5">
        <section className={`${card} space-y-5 xl:col-span-3`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-900">Thông tin chung</h2>
            <div className="flex flex-wrap items-center gap-2">
              <PlanBadge status={plan.status} />
              {plan.dueStatus && <DueStatusBadge status={plan.dueStatus} />}
            </div>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <ReadField label="Mã kế hoạch" value={plan.planCode} />
            <ReadField label="Tên kế hoạch" value={plan.name} />
            <ReadField
              label="Chu kỳ"
              value={`${plan.intervalValue} ${intervalUnitLabels[plan.intervalUnit]}`}
            />
            <ReadField
              label="Ngày bắt đầu áp dụng"
              value={formatMaintenanceDate(plan.anchorDate)}
            />
            <ReadField
              label="Hạn bảo trì tiếp theo / tồn đọng"
              value={
                plan.nextDueDate ? formatMaintenanceDate(plan.nextDueDate) : "—"
              }
            />
            <ReadField
              label="Kỳ tương lai gần nhất"
              value={
                plan.nextFutureDueDate
                  ? formatMaintenanceDate(plan.nextFutureDueDate)
                  : "—"
              }
            />
            <ReadField
              label="Phiên bản / Version"
              value={`Rev ${plan.revisionNo} (v${plan.version})`}
            />
            <ReadField
              label="Ngày tạo (UTC+7)"
              value={formatMaintenanceDateTime(plan.createdAt)}
            />
            <ReadField
              label="Cập nhật gần nhất (UTC+7)"
              value={formatMaintenanceDateTime(plan.updatedAt)}
            />
            {plan.endedAt && (
              <ReadField
                label="Thời điểm kết thúc"
                value={formatMaintenanceDateTime(plan.endedAt)}
              />
            )}
            {plan.endReason && (
              <ReadField label="Lý do kết thúc" value={plan.endReason} />
            )}
            {plan.status === "PAUSED" && latestPause && (
              <ReadField
                label="Tạm dừng gần nhất"
                value={formatMaintenanceDateTime(latestPause.pausedAt)}
              />
            )}
          </div>

          {plan.status === "PAUSED" && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Kế hoạch đang tạm dừng. Không sinh kỳ/công việc mới trong thời gian
              tạm dừng; các kỳ đến hạn/quá hạn trước đó vẫn được theo dõi. Cần Tiếp
              tục (Resume) trước khi điều chỉnh kế hoạch.
            </div>
          )}

          {plan.status === "ENDED" && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
              Kế hoạch đã kết thúc và không thể chỉnh sửa hoặc mở lại.
            </div>
          )}
        </section>

        <div className="space-y-5 xl:col-span-2">
          <section className={`${card} space-y-4`}>
            <h2 className="font-semibold text-slate-900">Tài sản áp dụng</h2>
            <RealAssetInformation
              assetId={plan.assetId}
              projection={plan.asset}
              canReadAsset={canReadAsset}
            />
          </section>

          <ChecklistEditor
            items={fromApiChecklist(plan.checklist)}
            onChange={() => {}}
            disabled
          />
        </div>
      </div>

      {/* Kỳ bảo trì (GET /api/maintenance/periods?planId=...) */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <h2 className="font-semibold text-slate-900">
              Các kỳ bảo trì trong khoảng thời gian
            </h2>
            {periodQueryWindow && periodQueryWindow.from && (
              <p className="mt-0.5 text-xs text-slate-500">
                Cửa sổ truy vấn: {formatMaintenanceDate(periodQueryWindow.from)} →{" "}
                {formatMaintenanceDate(periodQueryWindow.to)} (tối đa 366 ngày)
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div className="w-40">
              <DateTimePicker
                id="plan-periods-from"
                value={periodFrom}
                onChange={setPeriodFrom}
                dateOnly
                clearable
              />
            </div>
            <div className="w-40">
              <DateTimePicker
                id="plan-periods-to"
                value={periodTo}
                onChange={setPeriodTo}
                dateOnly
                clearable
              />
            </div>
            <button type="button" className={primary} onClick={applyPeriodWindow}>
              Lọc kỳ
            </button>
            <button
              type="button"
              className={secondary}
              onClick={() => {
                setPeriodFrom("");
                setPeriodTo("");
                setWindowError("");
                setAppliedWindow({ from: "", to: "" });
                setPeriodPage(1);
              }}
            >
              Mặc định
            </button>
          </div>
        </div>

        {windowError && (
          <div className="px-5 pb-3">
            <ErrorMessage message={windowError} />
          </div>
        )}

        {periodsError && (
          <div className="px-5 pb-3">
            <ErrorMessage message={periodsError} onRetry={triggerRefresh} />
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="border-y border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                {[
                  "Mã kỳ / Loại",
                  "STT kỳ",
                  "Ngày đến hạn",
                  "Trạng thái kỳ",
                  "Tiến độ kỳ hạn",
                  "Công việc",
                  "Thao tác",
                ].map((label) => (
                  <th key={label} scope="col" className="whitespace-nowrap px-4 py-3.5">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {periodsLoading && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-sm text-slate-500">
                    Đang tải danh sách kỳ bảo trì...
                  </td>
                </tr>
              )}

              {!periodsLoading &&
                periods.map((period) => {
                  const rowKey =
                    period.id ??
                    `projected-${period.logicalIdentity.planId}-${period.logicalIdentity.revisionNo}-${period.logicalIdentity.sequenceNo}-${period.logicalIdentity.occurrenceIndex}`;

                  return (
                    <tr key={rowKey} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-4 py-3.5">
                        {period.isProjected || !period.id ? (
                          <span className={`${badge} bg-slate-100 text-slate-600`}>
                            Kỳ dự kiến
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

                      <td className="whitespace-nowrap px-4 py-3.5 text-slate-700">
                        Kỳ #{period.sequenceNo} (Rev {period.revisionNo})
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 font-medium text-slate-800">
                        {formatMaintenanceDate(period.dueDate)}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 text-slate-700">
                        {PERIOD_STATUS_LABELS[period.status] || period.status}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5">
                        <DueStatusBadge status={period.dueStatus} />
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 text-slate-700">
                        {period.workId ? `CV #${period.workId}` : "Chưa sinh việc"}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5">
                        {!period.isProjected && period.id ? (
                          <Link
                            href={`/maintenance/periods/${encodeURIComponent(period.id)}`}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline"
                          >
                            <Eye size={15} />
                            Xem chi tiết kỳ
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-400">Chưa materialize</span>
                        )}
                      </td>
                    </tr>
                  );
                })}

              {!periodsLoading && periods.length === 0 && !periodsError && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-sm text-slate-500">
                    Không có kỳ bảo trì nào trong khoảng thời gian đã chọn.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 p-4">
          <span className="text-xs text-slate-500">
            Tổng {periodPagination.total} kỳ trong cửa sổ truy vấn
          </span>
          <Pagination
            currentPage={periodPagination.page}
            totalPages={Math.max(1, periodPagination.totalPages)}
            onPageChange={setPeriodPage}
          />
        </div>
      </section>

      {/* Lịch sử phiên bản (Revisions) */}
      <section className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">
            Lịch sử phiên bản kế hoạch (Revisions)
          </h2>
          <span className="text-xs text-slate-500">
            {plan.revisions.pagination.total} phiên bản
          </span>
        </div>

        {plan.revisions.data.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">
            Chưa có lịch sử phiên bản.
          </p>
        ) : (
          <div className="space-y-3">
            {plan.revisions.data.map((rev) => (
              <div
                key={rev.id}
                className="space-y-2 rounded-lg border border-slate-200 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800">
                    Phiên bản #{rev.revisionNo} — Chu kỳ {rev.intervalValue}{" "}
                    {intervalUnitLabels[rev.intervalUnit]}
                  </span>
                  <span className="text-xs text-slate-500">
                    {formatMaintenanceDateTime(rev.createdAt)}
                  </span>
                </div>

                <div className="grid gap-3 text-sm sm:grid-cols-3">
                  <ReadField
                    label="Ngày gốc (anchor)"
                    value={formatMaintenanceDate(rev.anchorDate)}
                  />
                  <ReadField
                    label="Hiệu lực từ"
                    value={`${formatMaintenanceDate(rev.effectiveFrom)} (Kỳ #${rev.effectiveSequenceNo})`}
                  />
                  <ReadField label="Lý do" value={rev.reason || "—"} />
                </div>
              </div>
            ))}
          </div>
        )}

        {plan.revisions.pagination.totalPages > 1 && (
          <div className="flex justify-end pt-2">
            <Pagination
              currentPage={plan.revisions.pagination.page}
              totalPages={plan.revisions.pagination.totalPages}
              onPageChange={setRevisionPage}
            />
          </div>
        )}
      </section>

      {/* Lịch sử tạm dừng (Pauses) */}
      <section className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">
            Lịch sử tạm dừng & tiếp tục
          </h2>
          <span className="text-xs text-slate-500">
            {plan.pauses.pagination.total} đợt
          </span>
        </div>

        {plan.pauses.data.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">
            Kế hoạch chưa từng bị tạm dừng.
          </p>
        ) : (
          <div className="space-y-3">
            {plan.pauses.data.map((pause) => (
              <div
                key={pause.id}
                className="grid gap-3 rounded-lg border border-slate-200 p-4 sm:grid-cols-3"
              >
                <ReadField
                  label="Thời điểm tạm dừng"
                  value={formatMaintenanceDateTime(pause.pausedAt)}
                />
                <ReadField
                  label="Hiệu lực đến (Tiếp tục / Kết thúc)"
                  value={
                    pause.effectiveTo
                      ? formatMaintenanceDateTime(pause.effectiveTo)
                      : "Đang tạm dừng"
                  }
                />
                <ReadField label="Lý do" value={pause.reason} />
              </div>
            ))}
          </div>
        )}

        {plan.pauses.pagination.totalPages > 1 && (
          <div className="flex justify-end pt-2">
            <Pagination
              currentPage={plan.pauses.pagination.page}
              totalPages={plan.pauses.pagination.totalPages}
              onPageChange={setPausePage}
            />
          </div>
        )}
      </section>

      {/* Nhật ký thay đổi (Audit) */}
      <section className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">Nhật ký kiểm toán (Audit)</h2>
          <span className="text-xs text-slate-500">
            {plan.audit.pagination.total} bản ghi
          </span>
        </div>

        {plan.audit.data.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">
            Chưa có bản ghi nhật ký.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {plan.audit.data.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-start justify-between gap-3 p-3.5 text-sm"
              >
                <div>
                  <p className="font-medium text-slate-800">
                    {AUDIT_ACTION_LABELS[entry.action] || entry.action}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Đối tượng: {entry.entityType} #{entry.entityId}
                    {entry.actorId ? ` · Người thao tác #${entry.actorId}` : " · Hệ thống"}
                  </p>
                  {entry.reason && (
                    <p className="mt-1 text-xs text-slate-600">Lý do: {entry.reason}</p>
                  )}
                </div>
                <span className="whitespace-nowrap text-xs text-slate-500">
                  {formatMaintenanceDateTime(entry.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}

        {plan.audit.pagination.totalPages > 1 && (
          <div className="flex justify-end pt-2">
            <Pagination
              currentPage={plan.audit.pagination.page}
              totalPages={plan.audit.pagination.totalPages}
              onPageChange={setAuditPage}
            />
          </div>
        )}
      </section>

      {action && (
        <PlanActionModal
          plan={plan}
          action={action}
          canManage={canManage}
          onClose={() => setAction(null)}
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

export default function MaintenancePlanDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-center text-sm text-slate-500">
          Đang tải chi tiết kế hoạch bảo trì...
        </div>
      }
    >
      <AssetLayout>
        <PlanDetailScreen />
      </AssetLayout>
    </Suspense>
  );
}
