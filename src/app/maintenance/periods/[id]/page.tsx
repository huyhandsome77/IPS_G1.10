"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useState,
} from "react";

import Link from "next/link";
import { useParams } from "next/navigation";

import { ArrowLeft, RefreshCw } from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import Pagination from "@/components/common/Pagination";

import {
  fetchMaintenancePeriodDetail,
  fromApiChecklist,
  MaintenanceApiError,
  type MaintenancePeriodDetailDto,
} from "@/lib/api/maintenance";

import {
  formatMaintenanceDate,
  statusLabels,
  statusStyles,
  type MaintenanceStatus,
} from "@/components/maintenance/demoData";

import {
  badge,
  card,
  secondary,
  useAccess,
  Header,
  ReadField,
  RealAssetInformation,
  DueStatusBadge,
  ErrorMessage,
  LoadingPanel,
  formatMaintenanceDateTime,
  errorText,
} from "@/components/maintenance/MaintenanceCommon";

import { ChecklistEditor } from "@/components/maintenance/ChecklistEditor";

const PERIOD_STATUS_LABELS: Record<string, string> = {
  OPEN: "Đang mở",
  COMPLETED: "Hoàn thành",
  NOT_APPLICABLE: "Không áp dụng",
};

function renderWorkStatusBadge(status: string) {
  if (status in statusLabels) {
    const typed = status as MaintenanceStatus;
    return (
      <span className={`${badge} ${statusStyles[typed]}`}>
        {statusLabels[typed]}
      </span>
    );
  }
  return <span className={`${badge} bg-slate-100 text-slate-700`}>{status}</span>;
}

function PeriodDetailScreen() {
  const params = useParams<{ id: string }>();
  const periodId = params.id;

  const access = useAccess();
  const canRead = access.hasPermission("maintenance.read");
  const canReadAsset = access.hasPermission("asset.read");

  const [workPage, setWorkPage] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  const shouldLoad = access.isAuthenticated && canRead;
  const loadKey = `${periodId}:${canReadAsset}:${workPage}:${refreshTick}`;
  const [state, setState] = useState<{
    key: string;
    period: MaintenancePeriodDetailDto | null;
    notFound: boolean;
    error: string;
  }>({ key: "", period: null, notFound: false, error: "" });

  const loading = shouldLoad && state.key !== loadKey;
  const period = state.period && state.period.id === periodId ? state.period : null;
  const notFound = state.key === loadKey && state.notFound;
  const error = state.key === loadKey ? state.error : "";

  useEffect(() => {
    if (!shouldLoad) return;

    const controller = new AbortController();
    let active = true;

    fetchMaintenancePeriodDetail(
      periodId,
      {
        include: canReadAsset ? "asset" : undefined,
        workPage,
        workLimit: 10,
      },
      controller.signal
    )
      .then((detail) => {
        if (!active) return;
        setState({ key: loadKey, period: detail, notFound: false, error: "" });
      })
      .catch((caughtError) => {
        if (!active || controller.signal.aborted) return;
        if (
          caughtError instanceof MaintenanceApiError &&
          caughtError.status === 404
        ) {
          setState({ key: loadKey, period: null, notFound: true, error: "" });
        } else {
          setState({
            key: loadKey,
            period: null,
            notFound: false,
            error: errorText(caughtError),
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoad, loadKey, periodId, canReadAsset, workPage]);

  if (!canRead) {
    return (
      <section className={`${card} space-y-4`}>
        <ErrorMessage message="Bạn không có quyền maintenance.read để xem chi tiết kỳ bảo trì này." />
        <Link href="/maintenance/periods" className={secondary}>
          <ArrowLeft size={16} />
          Quay lại danh sách kỳ
        </Link>
      </section>
    );
  }

  if (loading && !period) {
    return <LoadingPanel message="Đang tải chi tiết kỳ bảo trì..." />;
  }

  if (notFound) {
    return (
      <section className={card}>
        <h1 className="text-lg font-semibold text-slate-900">
          Không tìm thấy kỳ bảo trì
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          Kỳ bảo trì không tồn tại, chưa được sinh (projected) hoặc nằm ngoài phạm
          vi truy cập của bạn.
        </p>
        <Link href="/maintenance/periods" className={`${secondary} mt-4`}>
          <ArrowLeft size={16} />
          Quay lại danh sách kỳ
        </Link>
      </section>
    );
  }

  if (!period) {
    return (
      <div className="space-y-4">
        <ErrorMessage
          message={error || "Không thể tải chi tiết kỳ bảo trì."}
          onRetry={triggerRefresh}
        />
        <Link href="/maintenance/periods" className={secondary}>
          <ArrowLeft size={16} />
          Quay lại danh sách kỳ
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-8">
      <Header
        title={`Chi tiết kỳ bảo trì ${period.periodCode}`}
        description="Thông tin kỳ định kỳ đã sinh, công việc hiện hành và lịch sử hủy"
        back="/maintenance/periods"
        actions={
          <>
            <Link
              href={`/maintenance/plans/${encodeURIComponent(period.planId)}`}
              className={secondary}
            >
              Xem kế hoạch #{period.planId}
            </Link>
            <button
              type="button"
              className={secondary}
              onClick={triggerRefresh}
              disabled={loading}
            >
              <RefreshCw size={15} />
              Làm mới
            </button>
          </>
        }
      />

      {error && <ErrorMessage message={error} onRetry={triggerRefresh} />}

      <div className="grid items-start gap-5 xl:grid-cols-5">
        <section className={`${card} space-y-5 xl:col-span-3`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-900">Thông tin kỳ bảo trì</h2>
            <DueStatusBadge status={period.dueStatus} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <ReadField label="Mã kỳ" value={period.periodCode} />
            <ReadField
              label="Trạng thái kỳ"
              value={PERIOD_STATUS_LABELS[period.status] || period.status}
            />
            <ReadField
              label="Ngày đến hạn (UTC+7)"
              value={formatMaintenanceDate(period.dueDate)}
            />
            <ReadField
              label="Vị trí trong lịch"
              value={`Kỳ #${period.sequenceNo} · Lần #${period.occurrenceIndex} (Rev ${period.revisionNo})`}
            />
          </div>

          <div className="border-t border-slate-100 pt-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Công việc hiện hành của kỳ
            </h3>

            {period.currentWork ? (
              <div className="mt-3 grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                <ReadField
                  label="Mã công việc"
                  value={
                    <Link
                      href={`/maintenance/works/${encodeURIComponent(period.currentWork.id)}`}
                      className="text-blue-600 hover:underline"
                    >
                      {period.currentWork.workCode}
                    </Link>
                  }
                />
                <ReadField
                  label="Trạng thái"
                  value={renderWorkStatusBadge(period.currentWork.status)}
                />
                <ReadField
                  label="Hạn thực hiện"
                  value={formatMaintenanceDate(period.currentWork.dueDate)}
                />
                <ReadField
                  label="Thời điểm sinh (UTC+7)"
                  value={formatMaintenanceDateTime(period.currentWork.createdAt)}
                />
              </div>
            ) : (
              <p className="mt-2 text-sm text-slate-500">
                Hiện không có công việc chưa hủy nào gắn với kỳ này.
              </p>
            )}
          </div>
        </section>

        <div className="space-y-5 xl:col-span-2">
          <section className={`${card} space-y-4`}>
            <h2 className="font-semibold text-slate-900">Tài sản áp dụng</h2>
            <RealAssetInformation
              assetId={period.assetId}
              projection={period.asset}
              canReadAsset={canReadAsset}
            />
          </section>

          <ChecklistEditor
            items={fromApiChecklist(period.checklist)}
            onChange={() => {}}
            disabled
          />
        </div>
      </div>

      {/* Lịch sử công việc đã hủy */}
      <section className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">
            Lịch sử công việc đã hủy trong kỳ
          </h2>
          <span className="text-xs text-slate-500">
            {period.cancelledWorks.pagination.total} công việc
          </span>
        </div>

        {period.cancelledWorks.data.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">
            Chưa có công việc nào bị hủy trong kỳ này.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {period.cancelledWorks.data.map((work) => (
              <div
                key={work.id}
                className="grid gap-3 p-4 text-sm sm:grid-cols-4"
              >
                <ReadField label="Mã công việc" value={work.workCode} />
                <ReadField
                  label="Trạng thái"
                  value={renderWorkStatusBadge(work.status)}
                />
                <ReadField
                  label="Thời điểm hủy"
                  value={formatMaintenanceDateTime(work.cancelledAt)}
                />
                <ReadField label="Lý do hủy" value={work.cancelReason || "—"} />
              </div>
            ))}
          </div>
        )}

        {period.cancelledWorks.pagination.totalPages > 1 && (
          <div className="flex justify-end pt-2">
            <Pagination
              currentPage={period.cancelledWorks.pagination.page}
              totalPages={period.cancelledWorks.pagination.totalPages}
              onPageChange={setWorkPage}
            />
          </div>
        )}
      </section>
    </div>
  );
}

export default function MaintenancePeriodDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-center text-sm text-slate-500">
          Đang tải chi tiết kỳ bảo trì...
        </div>
      }
    >
      <AssetLayout>
        <PeriodDetailScreen />
      </AssetLayout>
    </Suspense>
  );
}
