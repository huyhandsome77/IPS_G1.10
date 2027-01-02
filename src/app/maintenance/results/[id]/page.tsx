"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, RefreshCw } from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";

import {
  fetchMaintenanceResultDetail,
  MaintenanceApiError,
  type MaintenanceResultHistoryDto,
} from "@/lib/api/maintenance";

import { kindLabels } from "@/components/maintenance/demoData";
import {
  badge,
  card,
  ErrorMessage,
  formatMaintenanceDateTime,
  Header,
  LoadingPanel,
  ReadField,
  RealAssetInformation,
  secondary,
  errorText,
  useAccess,
} from "@/components/maintenance/MaintenanceCommon";

const OUTCOME_LABELS: Record<string, string> = {
  PASSED: "Đạt yêu cầu",
  FOLLOW_UP: "Cần theo dõi / bổ sung",
  REPAIR_REQUIRED: "Phát hiện hư hỏng (chờ tiếp nhận sửa chữa FR-07)",
};

const OUTCOME_STYLES: Record<string, string> = {
  PASSED: "bg-emerald-50 text-emerald-700",
  FOLLOW_UP: "bg-amber-50 text-amber-700",
  REPAIR_REQUIRED: "bg-rose-50 text-rose-700",
};

function ResultDetailScreen() {
  const params = useParams<{ id: string }>();
  const resultId = params.id;

  const access = useAccess();
  const canRead = access.hasPermission("maintenance.work.read");
  const canReadAsset = access.hasPermission("asset.read");
  const canReadRepair = access.hasPermission("repair.read");
  const canCreateRepair = access.hasPermission("repair.create");

  const [refreshTick, setRefreshTick] = useState(0);
  const triggerRefresh = useCallback(() => setRefreshTick((t) => t + 1), []);

  const shouldLoad = access.isAuthenticated && canRead;
  const loadKey = `${resultId}:${refreshTick}`;
  const [state, setState] = useState<{
    key: string;
    data: MaintenanceResultHistoryDto | null;
    notFound: boolean;
    error: string;
  }>({ key: "", data: null, notFound: false, error: "" });

  const loading = shouldLoad && state.key !== loadKey;
  const result = state.data && state.data.id === resultId ? state.data : null;
  const notFound = state.key === loadKey && state.notFound;
  const error = state.key === loadKey ? state.error : "";

  useEffect(() => {
    if (!shouldLoad) return;

    const controller = new AbortController();
    let active = true;

    fetchMaintenanceResultDetail(resultId, controller.signal)
      .then((detail) => {
        if (!active) return;
        setState({ key: loadKey, data: detail, notFound: false, error: "" });
      })
      .catch((caughtError) => {
        if (!active || controller.signal.aborted) return;
        if (
          caughtError instanceof MaintenanceApiError &&
          caughtError.status === 404
        ) {
          setState({ key: loadKey, data: null, notFound: true, error: "" });
        } else {
          setState({
            key: loadKey,
            data: null,
            notFound: false,
            error: errorText(caughtError),
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoad, loadKey, resultId]);

  if (!canRead) {
    return (
      <section className={`${card} space-y-4`}>
        <ErrorMessage message="Bạn không có quyền maintenance.work.read để xem chi tiết bản ghi kết quả bảo trì này." />
        <Link href="/maintenance" className={secondary}>
          <ArrowLeft size={16} />
          Quay lại
        </Link>
      </section>
    );
  }

  if (loading && !result) {
    return <LoadingPanel message="Đang tải chi tiết kết quả bảo trì..." />;
  }

  if (notFound) {
    return (
      <section className={card}>
        <h1 className="text-lg font-semibold text-slate-900">
          Không tìm thấy kết quả bảo trì
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          Bản ghi không tồn tại hoặc nằm ngoài phạm vi truy cập của tài khoản hiện tại.
        </p>
        <Link href="/maintenance" className={`${secondary} mt-4`}>
          <ArrowLeft size={16} />
          Quay lại công việc bảo trì
        </Link>
      </section>
    );
  }

  if (!result) {
    return (
      <div className="space-y-4">
        <ErrorMessage message={error || "Không thể tải kết quả."} onRetry={triggerRefresh} />
        <Link href="/maintenance" className={secondary}>
          <ArrowLeft size={16} />
          Quay lại
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-8">
      <Header
        title={`Kết quả bảo trì ${result.resultCode}`}
        description="Bản ghi kết quả bất biến gắn với công việc bảo trì và hồ sơ tài sản"
        back={`/maintenance/works/${encodeURIComponent(result.workId)}`}
        actions={
          <button
            type="button"
            className={secondary}
            onClick={triggerRefresh}
            disabled={loading}
          >
            <RefreshCw size={15} />
            Làm mới
          </button>
        }
      />

      <div className="grid items-start gap-5 xl:grid-cols-5">
        <section className={`${card} space-y-5 xl:col-span-3`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-900">Thông tin kết quả</h2>
            <span
              className={`${badge} ${
                OUTCOME_STYLES[result.outcome] || "bg-slate-100 text-slate-700"
              }`}
            >
              {OUTCOME_LABELS[result.outcome] || result.outcome}
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <ReadField label="Mã kết quả" value={result.resultCode} />
            <ReadField
              label="Công việc liên quan"
              value={
                <Link
                  href={`/maintenance/works/${encodeURIComponent(result.workId)}`}
                  className="text-blue-600 hover:underline"
                >
                  {result.workCode}
                </Link>
              }
            />
            <ReadField label="Loại bảo trì" value={kindLabels[result.source]} />
            <ReadField
              label="Kỳ định kỳ"
              value={
                result.periodId ? (
                  <Link
                    href={`/maintenance/periods/${encodeURIComponent(result.periodId)}`}
                    className="text-blue-600 hover:underline"
                  >
                    {result.periodCode || `Kỳ #${result.periodId}`}
                  </Link>
                ) : (
                  "—"
                )
              }
            />
            <ReadField label="Người thực hiện" value={result.performedByName} />
            <ReadField
              label="Thời điểm thực hiện (UTC+7)"
              value={formatMaintenanceDateTime(result.performedAt)}
            />
            <ReadField
              label="Tình trạng kỹ thuật sau"
              value={result.conditionAfter}
            />
            <ReadField
              label="Thời điểm ghi nhận"
              value={formatMaintenanceDateTime(result.createdAt)}
            />
          </div>

          <ReadField label="Nội dung thực hiện" value={result.content} />

          {result.outstanding && (
            <ReadField
              label="Nội dung tồn tại / cần bổ sung"
              value={result.outstanding}
            />
          )}

          {result.defectDescription && (
            <div className="space-y-2 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              <p className="font-semibold">
                Phát hiện hư hỏng (chuyển tiếp sửa chữa FR-07)
              </p>
              <p>{result.defectDescription}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                {canCreateRepair && (
                  <Link
                    href={`/repairs/new?assetId=${encodeURIComponent(result.assetId)}&description=${encodeURIComponent(result.defectDescription)}`}
                    className="inline-flex items-center rounded-md bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700"
                  >
                    Lập phiếu sửa chữa (FR-07)
                  </Link>
                )}
                {canReadRepair && (
                  <Link
                    href={`/assets/${encodeURIComponent(result.assetId)}?tab=repair-history`}
                    className="inline-flex items-center rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                  >
                    Xem lịch sử sửa chữa thiết bị →
                  </Link>
                )}
              </div>
            </div>
          )}

          {result.conditionEvidence && (
            <ReadField
              label="Căn cứ tình trạng kỹ thuật"
              value={result.conditionEvidence}
            />
          )}
        </section>

        <div className="space-y-5 xl:col-span-2">
          <section className={`${card} space-y-4`}>
            <h2 className="font-semibold text-slate-900">Tài sản liên quan</h2>
            <RealAssetInformation
              assetId={result.assetId}
              canReadAsset={canReadAsset}
            />
          </section>

          {result.items.length > 0 && (
            <section className={`${card} space-y-3`}>
              <h2 className="font-semibold text-slate-900">
                Chi tiết hạng mục đã ghi nhận ({result.items.length})
              </h2>
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {result.items.map((item) => {
                  const snap = result.checklistSnapshot.find((c) => c.key === item.key);
                  return (
                    <div key={item.key} className="space-y-1 p-3 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-800">
                          {snap?.label || item.key}
                        </span>
                        <span
                          className={`${badge} ${
                            item.completed
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {item.completed ? "Hoàn tất" : "Chưa xong"}
                        </span>
                      </div>
                      {item.measurement !== undefined && (
                        <p className="text-xs text-slate-600">
                          Chỉ số đo: <strong>{String(item.measurement)}</strong>
                        </p>
                      )}
                      {item.note && (
                        <p className="text-xs text-slate-500">Ghi chú: {item.note}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

export default function MaintenanceResultDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-center text-sm text-slate-500">
          Đang tải chi tiết kết quả bảo trì...
        </div>
      }
    >
      <AssetLayout>
        <ResultDetailScreen />
      </AssetLayout>
    </Suspense>
  );
}
