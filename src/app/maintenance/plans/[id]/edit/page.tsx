"use client";

import { Suspense } from "react";

import Link from "next/link";
import { useParams } from "next/navigation";

import {
  ArrowLeft,
  AlertCircle,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";

import {
  PlanForm,
} from "@/components/maintenance/PlanForm";

import {
  card,
  secondary,
  useCatalog,
  PlanBadge,
} from "@/components/maintenance/MaintenanceCommon";

function PlanNotFound() {
  return (
    <section className={card}>
      <div className="flex items-start gap-3">
        <AlertCircle
          size={20}
          className="mt-0.5 shrink-0 text-amber-500"
        />

        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            Không tìm thấy kế hoạch bảo trì
          </h1>

          <p className="mt-2 text-sm text-slate-500">
            Kế hoạch không tồn tại hoặc chưa có dữ liệu.
          </p>

          <Link
            href="/maintenance/plans"
            className={`${secondary} mt-4`}
          >
            <ArrowLeft size={16} />
            Quay lại danh sách
          </Link>
        </div>
      </div>
    </section>
  );
}

function PlanEnded({
  planId,
  planCode,
  planName,
}: {
  planId: string;
  planCode: string;
  planName: string;
}) {
  return (
    <section className={`${card} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold text-slate-900">
          Không thể chỉnh sửa kế hoạch
        </h1>

        <PlanBadge status="ENDED" />
      </div>

      <p className="text-sm font-medium text-slate-800">
        {planCode} - {planName}
      </p>

      <p className="text-sm leading-6 text-slate-600">
        Kế hoạch bảo trì đã kết thúc.
        Bạn chỉ có thể xem thông tin và lịch sử
        của kế hoạch, không thể chỉnh sửa
        hoặc mở lại.
      </p>

      <Link
        href={`/maintenance/plans/${encodeURIComponent(planId)}`}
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

  const { plans } = useCatalog();

  const plan = plans.find(
    (item) => item.id === params.id
  );

  if (!plan) {
    return <PlanNotFound />;
  }

  if (plan.status === "ENDED") {
    return (
      <PlanEnded
        planId={plan.id}
        planCode={plan.planCode}
        planName={plan.name}
      />
    );
  }

  return (
    <PlanForm
      key={plan.id}
      initialPlan={plan}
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