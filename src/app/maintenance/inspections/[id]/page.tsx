"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, RefreshCw } from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";

import {
  fetchMaintenanceInspectionDetail,
  MaintenanceApiError,
  type MaintenanceInspectionDto,
} from "@/lib/api/maintenance";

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

const FINDING_LABELS: Record<string, string> = {
  MAINTENANCE_NEEDED: "Cần bảo dưỡng (tạo việc phát sinh)",
  REPAIR_NEEDED: "Phát hiện hư hỏng — chờ tiếp nhận sửa chữa FR-07",
  NO_ACTION: "Bình thường — không cần xử lý",
};

const FINDING_STYLES: Record<string, string> = {
  MAINTENANCE_NEEDED: "bg-amber-50 text-amber-700",
  REPAIR_NEEDED: "bg-rose-50 text-rose-700",
  NO_ACTION: "bg-emerald-50 text-emerald-700",
};

function InspectionDetailScreen() {
  const params = useParams<{ id: string }>();
  const inspectionId = params.id;

  const access = useAccess();
  const canRead = access.hasPermission("maintenance.work.read");
  const canReadAsset = access.hasPermission("asset.read");
  const canReadRepair = access.hasPermission("repair.read");
  const canCreateRepair = access.hasPermission("repair.create");

  const [refreshTick, setRefreshTick] = useState(0);
  const triggerRefresh = useCallback(() => setRefreshTick((t) => t + 1), []);

  const shouldLoad = access.isAuthenticated && canRead;
  const loadKey = `${inspectionId}:${refreshTick}`;
  const [state, setState] = useState<{
    key: string;
    data: MaintenanceInspectionDto | null;
    notFound: boolean;
    error: string;
  }>({ key: "", data: null, notFound: false, error: "" });

  const loading = shouldLoad && state.key !== loadKey;
  const inspection =
    state.data && state.data.id === inspectionId ? state.data : null;
  const notFound = state.key === loadKey && state.notFound;
  const error = state.key === loadKey ? state.error : "";

  useEffect(() => {
    if (!shouldLoad) return;

    const controller = new AbortController();
    let active = true;

    fetchMaintenanceInspectionDetail(inspectionId, controller.signal)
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
  }, [shouldLoad, loadKey, inspectionId]);

  if (!canRead) {
    return (
      <section className={`${card} space-y-4`}>
        <ErrorMessage message="Bạn không có quyền maintenance.work.read để xem chi tiết bản ghi kiểm tra tình trạng này." />
        <Link href="/maintenance" className={secondary}>
          <ArrowLeft size={16} />
          Quay lại
        </Link>
      </section>
    );
  }

  if (loading && !inspection) {
    return <LoadingPanel message="Đang tải chi tiết kiểm tra tình trạng..." />;
  }

  if (notFound) {
    return (
      <section className={card}>
        <h1 className="text-lg font-semibold text-slate-900">
          Không tìm thấy bản ghi kiểm tra tình trạng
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

  if (!inspection) {
    return (
      <div className="space-y-4">
        <ErrorMessage
          message={error || "Không thể tải bản ghi kiểm tra."}
          onRetry={triggerRefresh}
        />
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
        title={`Kiểm tra tình trạng #${inspection.id}`}
        description="Thông tin quan sát thực tế và kết luận kiểm tra thiết bị"
        back="/maintenance"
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
            <h2 className="font-semibold text-slate-900">Thông tin kiểm tra</h2>
            <span
              className={`${badge} ${
                FINDING_STYLES[inspection.finding] || "bg-slate-100 text-slate-700"
              }`}
            >
              {FINDING_LABELS[inspection.finding] || inspection.finding}
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <ReadField label="Mã kiểm tra" value={`#${inspection.id}`} />
            <ReadField
              label="Thời điểm quan sát (UTC+7)"
              value={formatMaintenanceDateTime(inspection.observedAt)}
            />
            <ReadField label="Người ghi nhận" value={`Người dùng #${inspection.createdBy}`} />
            <ReadField
              label="Thời điểm lưu"
              value={formatMaintenanceDateTime(inspection.createdAt)}
            />
          </div>

          <ReadField label="Nội dung quan sát" value={inspection.observation} />

          {inspection.finding === "REPAIR_NEEDED" && (
            <div className="space-y-2 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              <p>
                Phát hiện hư hỏng cần sửa chữa (FR-07) — Trạng thái liên kết tự động:{" "}
                <strong>{inspection.repairHandoffStatus || "UNAVAILABLE"}</strong>.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {canCreateRepair && (
                  <Link
                    href={`/repairs/new?assetId=${encodeURIComponent(inspection.assetId)}&description=${encodeURIComponent(inspection.observation)}`}
                    className="inline-flex items-center rounded-md bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700"
                  >
                    Lập phiếu sửa chữa (FR-07)
                  </Link>
                )}
                {canReadRepair && (
                  <Link
                    href={`/assets/${encodeURIComponent(inspection.assetId)}?tab=repair-history`}
                    className="inline-flex items-center rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                  >
                    Xem lịch sử sửa chữa thiết bị →
                  </Link>
                )}
              </div>
            </div>
          )}
        </section>

        <section className={`${card} space-y-4 xl:col-span-2`}>
          <h2 className="font-semibold text-slate-900">Tài sản kiểm tra</h2>
          <RealAssetInformation
            assetId={inspection.assetId}
            canReadAsset={canReadAsset}
          />
        </section>
      </div>
    </div>
  );
}

export default function MaintenanceInspectionDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-center text-sm text-slate-500">
          Đang tải chi tiết kiểm tra tình trạng...
        </div>
      }
    >
      <AssetLayout>
        <InspectionDetailScreen />
      </AssetLayout>
    </Suspense>
  );
}
