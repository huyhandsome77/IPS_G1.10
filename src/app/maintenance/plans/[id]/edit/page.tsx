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
  AlertCircle,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import { PlanForm } from "@/components/maintenance/PlanForm";

import {
  fetchMaintenancePlanDetail,
  MaintenanceApiError,
  type MaintenancePlanDetailDto,
} from "@/lib/api/maintenance";

import {
  card,
  secondary,
  useAccess,
  PlanBadge,
  ErrorMessage,
  LoadingPanel,
  errorText,
} from "@/components/maintenance/MaintenanceCommon";

function PlanNotFound() {
  return (
    <section className={card}>
      <div className="flex items-start gap-3">
        <AlertCircle size={20} className="mt-0.5 shrink-0 text-amber-500" />
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            Không tìm thấy kế hoạch bảo trì
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Kế hoạch không tồn tại hoặc nằm ngoài phạm vi truy cập của bạn.
          </p>
          <Link href="/maintenance/plans" className={`${secondary} mt-4`}>
            <ArrowLeft size={16} />
            Quay lại danh sách
          </Link>
        </div>
      </div>
    </section>
  );
}

function PlanUneditable({
  plan,
}: {
  plan: MaintenancePlanDetailDto;
}) {
  const isPaused = plan.status === "PAUSED";
  return (
    <section className={`${card} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold text-slate-900">
          Không thể chỉnh sửa kế hoạch
        </h1>
        <PlanBadge status={plan.status} />
      </div>

      <p className="text-sm font-medium text-slate-800">
        {plan.planCode} - {plan.name}
      </p>

      <p className="text-sm leading-6 text-slate-600">
        {isPaused
          ? "Kế hoạch đang ở trạng thái Tạm dừng. Theo quy tắc hệ thống, bạn cần tiếp tục (Resume) kế hoạch về Đang áp dụng trước khi điều chỉnh."
          : "Kế hoạch bảo trì đã kết thúc. Bạn chỉ có thể xem thông tin và lịch sử của kế hoạch, không thể chỉnh sửa hoặc mở lại."}
      </p>

      <Link
        href={`/maintenance/plans/${encodeURIComponent(plan.id)}`}
        className={secondary}
      >
        <ArrowLeft size={16} />
        Quay lại chi tiết kế hoạch
      </Link>
    </section>
  );
}

function EditPlanScreen() {
  const params = useParams<{ id: string }>();
  const planId = params.id;

  const access = useAccess();
  const canRead = access.hasPermission("maintenance.read");
  const canManage = access.hasPermission("maintenance.plan.manage");
  const canReadAsset = access.hasPermission("asset.read");

  const [refreshTick, setRefreshTick] = useState(0);

  const reload = useCallback(() => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  const shouldLoad = access.isAuthenticated && canRead;
  const loadKey = `${planId}:${canReadAsset}:${refreshTick}`;
  const [state, setState] = useState<{
    key: string;
    plan: MaintenancePlanDetailDto | null;
    notFound: boolean;
    error: string;
  }>({ key: "", plan: null, notFound: false, error: "" });

  const loading = shouldLoad && state.key !== loadKey;
  const plan = state.plan && state.plan.id === planId ? state.plan : null;
  const notFound = state.key === loadKey && state.notFound;
  const error = state.key === loadKey ? state.error : "";

  useEffect(() => {
    if (!shouldLoad) return;

    const controller = new AbortController();
    let active = true;

    fetchMaintenancePlanDetail(
      planId,
      {
        include: canReadAsset ? "asset" : undefined,
        revisionLimit: 1,
        pauseLimit: 1,
        auditLimit: 1,
      },
      controller.signal
    )
      .then((detail) => {
        if (!active) return;
        setState({ key: loadKey, plan: detail, notFound: false, error: "" });
      })
      .catch((caughtError) => {
        if (!active || controller.signal.aborted) return;
        if (
          caughtError instanceof MaintenanceApiError &&
          caughtError.status === 404
        ) {
          setState({ key: loadKey, plan: null, notFound: true, error: "" });
        } else {
          setState({
            key: loadKey,
            plan: null,
            notFound: false,
            error: errorText(caughtError),
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoad, loadKey, planId, canReadAsset]);

  if (!canManage) {
    return (
      <section className={`${card} space-y-4`}>
        <ErrorMessage message="Bạn không có quyền maintenance.plan.manage để điều chỉnh kế hoạch bảo trì." />
        <Link href={`/maintenance/plans/${encodeURIComponent(planId)}`} className={secondary}>
          <ArrowLeft size={16} />
          Quay lại
        </Link>
      </section>
    );
  }

  if (!canRead) {
    return (
      <section className={`${card} space-y-4`}>
        <ErrorMessage message="Tài khoản cần có quyền maintenance.read để tải thông tin hiện tại của kế hoạch trước khi chỉnh sửa." />
        <Link href="/maintenance/plans" className={secondary}>
          <ArrowLeft size={16} />
          Quay lại danh sách
        </Link>
      </section>
    );
  }

  if (loading && !plan) {
    return <LoadingPanel message="Đang tải thông tin kế hoạch bảo trì..." />;
  }

  if (notFound) {
    return <PlanNotFound />;
  }

  if (!plan) {
    return (
      <div className="space-y-4">
        <ErrorMessage message={error || "Không thể tải kế hoạch."} onRetry={reload} />
        <Link href="/maintenance/plans" className={secondary}>
          <ArrowLeft size={16} />
          Quay lại danh sách
        </Link>
      </div>
    );
  }

  if (plan.status !== "ACTIVE") {
    return <PlanUneditable plan={plan} />;
  }

  return (
    <PlanForm
      key={`${plan.id}-${plan.version}`}
      initialPlan={plan}
      onRefreshPlan={reload}
    />
  );
}

export default function EditMaintenancePlanPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-center text-sm text-slate-500">
          Đang tải thông tin kế hoạch bảo trì...
        </div>
      }
    >
      <AssetLayout>
        <EditPlanScreen />
      </AssetLayout>
    </Suspense>
  );
}
