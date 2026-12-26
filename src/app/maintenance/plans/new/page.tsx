"use client";

import { Suspense } from "react";

import AssetLayout from "@/components/assets/AssetLayout";

import {
  PlanForm,
} from "@/components/maintenance/PlanForm";

export default function NewMaintenancePlanPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-center text-sm text-slate-500">
          Đang tải biểu mẫu kế hoạch bảo trì...
        </div>
      }
    >
      <AssetLayout>
        <PlanForm />
      </AssetLayout>
    </Suspense>
  );
}