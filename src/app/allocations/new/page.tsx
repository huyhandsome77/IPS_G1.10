"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";
import AllocationForm from "@/components/allocations/AllocationForm";
import { canSelectAsset } from "@/components/allocations/AllocationTable";

import {
  conditionLabels,
  lifecycleLabels,
  type Condition,
  type Lifecycle,
} from "@/components/assets/mockData";

import type {
  AllocationCustodian,
  AllocationFormData,
  AllocationOption,
} from "@/components/allocations/mockData";

import { fetchAssetDetailById } from "@/lib/api/assets";
import {
  createAllocationApi,
  fetchAllocationOptions,
  fetchEligibleAssets,
} from "@/lib/api/allocations";

import type { UIAsset } from "@/types/asset";

const conditionColors: Record<Condition, string> = {
  UNKNOWN: "bg-slate-100 text-slate-600",
  GOOD: "bg-green-100 text-green-700",
  DEGRADED: "bg-amber-100 text-amber-700",
  BROKEN: "bg-red-100 text-red-700",
};

const lifecycleColors: Record<Lifecycle, string> = {
  IN_STOCK: "bg-slate-100 text-slate-600",
  IN_USE: "bg-blue-100 text-blue-700",
  RETIRED: "bg-gray-200 text-gray-700",
  LOST: "bg-red-100 text-red-700",
};

function NewAllocationContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const assetId = searchParams.get("assetId") || "";

  const [asset, setAsset] = useState<UIAsset | null>(null);
  const [eligibleAssetIds, setEligibleAssetIds] = useState<Set<string>>(
    () => new Set()
  );
  const [departments, setDepartments] = useState<AllocationOption[]>([]);
  const [custodians, setCustodians] = useState<AllocationCustodian[]>([]);
  const [locations, setLocations] = useState<AllocationOption[]>([]);

  const [isReady, setIsReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function loadAssetAndOptions() {
      if (!assetId) {
        setAsset(null);
        setLoadError("");
        setIsReady(true);
        return;
      }

      setIsReady(false);
      setLoadError("");

      try {
        const [detail, eligibleResult, options] = await Promise.all([
          fetchAssetDetailById(assetId),
          fetchEligibleAssets({ limit: 100 }),
          fetchAllocationOptions(),
        ]);

        if (!isMounted) return;

        setAsset(detail);
        setEligibleAssetIds(
          new Set(eligibleResult.data.map((item) => item.id))
        );
        setDepartments(options.departments);
        setCustodians(options.custodians);
        setLocations(options.locations);
      } catch (err) {
        if (!isMounted) return;

        setAsset(null);
        setLoadError(
          err instanceof Error
            ? err.message
            : "Không thể tải thông tin tài sản và danh mục phân bổ."
        );
      } finally {
        if (isMounted) {
          setIsReady(true);
        }
      }
    }

    loadAssetAndOptions();

    return () => {
      isMounted = false;
    };
  }, [assetId]);

  const isEligible = asset ? canSelectAsset(asset, eligibleAssetIds) : false;

  async function handleSave(data: AllocationFormData) {
    if (!asset || isSaving) return;

    if (!canSelectAsset(asset, eligibleAssetIds)) {
      setSubmitError("Tài sản không đủ điều kiện để tạo phân bổ.");
      return;
    }

    setIsSaving(true);
    setSubmitError("");

    try {
      const created = await createAllocationApi(asset.id, data);
      router.push(`/allocations/${encodeURIComponent(created.id)}?created=1`);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Không thể lưu phân bổ. Vui lòng thử lại."
      );
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Tạo phân bổ
          </h1>

          <p className="mt-1 text-sm text-[#64748B]">
            Nhập thông tin phân bổ tài sản cho đơn vị hoặc cá nhân.
          </p>
        </div>

        <Link
          href="/allocations"
          className="inline-flex h-10 items-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
        >
          <span aria-hidden="true">←</span>
          Quay lại
        </Link>
      </div>

      {!isReady ? (
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
          Đang tải thông tin tài sản...
        </div>
      ) : !assetId ? (
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center">
          <h2 className="text-lg font-semibold text-[#0F172A]">
            Chưa chọn tài sản phân bổ
          </h2>

          <p className="mt-2 text-sm text-[#64748B]">
            Vui lòng chọn một tài sản đủ điều kiện từ danh sách trước khi tạo phân bổ.
          </p>

          <Link
            href="/allocations"
            className="mt-5 inline-flex rounded-md bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
          >
            Về trang chọn tài sản
          </Link>
        </div>
      ) : loadError || !asset ? (
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center">
          <h2 className="text-lg font-semibold text-[#0F172A]">
            Không tìm thấy tài sản
          </h2>

          <p className="mt-2 text-sm text-[#64748B]">
            {loadError || "Tài sản không tồn tại hoặc đã bị xóa khỏi hệ thống."}
          </p>

          <Link
            href="/allocations"
            className="mt-5 inline-flex rounded-md bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
          >
            Về trang chọn tài sản
          </Link>
        </div>
      ) : !isEligible ? (
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center">
          <h2 className="text-lg font-semibold text-[#0F172A]">
            Tài sản không đủ điều kiện phân bổ
          </h2>

          <p className="mt-2 text-sm text-[#64748B]">
            Tài sản {asset.asset_code} hiện không ở trạng thái sẵn sàng hoặc đang thuộc phiếu phân bổ/bàn giao khác.
          </p>

          <Link
            href="/allocations"
            className="mt-5 inline-flex rounded-md bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
          >
            Chọn tài sản khác
          </Link>
        </div>
      ) : (
        <>
          <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
            <h2 className="border-b border-[#E2E8F0] pb-3 text-lg font-semibold text-[#0F172A]">
              Tài sản đã chọn
            </h2>

            <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="mb-1 text-xs text-[#64748B]">Mã tài sản</p>
                <p className="text-sm font-semibold text-[#2563EB]">
                  {asset.asset_code}
                </p>
              </div>

              <div>
                <p className="mb-1 text-xs text-[#64748B]">Tên tài sản</p>
                <p className="text-sm font-semibold text-[#334155]">
                  {asset.asset_name}
                </p>
              </div>

              <div>
                <p className="mb-1 text-xs text-[#64748B]">
                  Tình trạng kỹ thuật
                </p>
                <span
                  className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${
                    conditionColors[asset.condition_status]
                  }`}
                >
                  {conditionLabels[asset.condition_status]}
                </span>
              </div>

              <div>
                <p className="mb-1 text-xs text-[#64748B]">
                  Trạng thái vòng đời
                </p>
                <span
                  className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${
                    lifecycleColors[asset.lifecycle_status]
                  }`}
                >
                  {lifecycleLabels[asset.lifecycle_status]}
                </span>
              </div>
            </div>
          </section>

          <AllocationForm
            departments={departments}
            custodians={custodians}
            locations={locations}
            onSubmit={handleSave}
            onCancel={() => router.push("/allocations")}
            isSaving={isSaving}
            error={submitError}
          />
        </>
      )}
    </div>
  );
}

export default function NewAllocationPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F7FA] p-8 text-center text-sm text-[#64748B]">
          Đang tải trang tạo phân bổ...
        </div>
      }
    >
      <AssetLayout>
        <NewAllocationContent />
      </AssetLayout>
    </Suspense>
  );
}
