
"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";
import AllocationForm from "@/components/allocations/AllocationForm";

import { canSelectAsset } from "@/components/allocations/AllocationTable";
import { lifecycleLabels } from "@/components/assets/mockData";
import { fetchAssetDetailById } from "@/lib/api/assets";

import {
  allocationDepartments,
  allocationCustodians,
  allocationLocations,
  createAllocation,
  type AllocationFormData,
} from "@/components/allocations/mockData";

import type { UIAsset } from "@/types/asset";

function NewAllocationContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const assetId = searchParams.get("assetId");

  const [asset, setAsset] = useState<UIAsset | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let isMounted = true;

    async function loadAsset() {
      try {
        if (!assetId) {
          throw new Error("Chưa chọn tài sản cần phân bổ.");
        }

        const result = await fetchAssetDetailById(assetId);

        if (!isMounted) return;

        if (!result) {
          throw new Error("Không tìm thấy hồ sơ tài sản.");
        }

        if (!canSelectAsset(result)) {
          throw new Error("Tài sản không đủ điều kiện phân bổ.");
        }

        setAsset(result);
        setLoadError("");
      } catch (error) {
        if (!isMounted) return;

        setAsset(null);

        setLoadError(
          error instanceof Error
            ? error.message
            : "Không thể tải thông tin tài sản."
        );
      } finally {
        if (isMounted) {
          setIsReady(true);
        }
      }
    }

    loadAsset();

    return () => {
      isMounted = false;
    };
  }, [assetId, reloadKey]);

  function handleReload() {
    setIsReady(false);
    setLoadError("");
    setSaveError("");
    setReloadKey((current) => current + 1);
  }

  function handleCancel() {
    router.push("/allocations");
  }

  function handleSubmit(data: AllocationFormData) {
    if (!asset || asset.id !== assetId || isSaving) {
      return;
    }

    setIsSaving(true);
    setSaveError("");

    try {
      // Kiểm tra lại điều kiện trước khi lưu phiếu
      if (!canSelectAsset(asset)) {
        throw new Error("Tài sản không còn đủ điều kiện phân bổ.");
      }

      const allocation = createAllocation(asset.id, data);

      router.push(
        `/allocations/${encodeURIComponent(allocation.id)}`
      );
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "Không thể lưu phiếu phân bổ."
      );

      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Tạo phân bổ tài sản
          </h1>

          <p className="mt-1 text-sm text-[#64748B]">
            Xác định bên nhận, vị trí sử dụng
            và thời điểm dự kiến bàn giao.
          </p>
        </div>

        <Link
          href="/allocations"
          className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
        >
          <span aria-hidden="true">←</span>
          Quay lại
        </Link>
      </div>

      {!isReady ? (
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
          Đang tải thông tin tài sản...
        </div>
      ) : loadError || !asset ? (
        <div
          role="alert"
          className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center"
        >
          <p className="text-sm text-red-600">
            {loadError || "Không tìm thấy hồ sơ tài sản."}
          </p>

          <div className="mt-4 flex justify-center gap-3">
            <Link
              href="/allocations"
              className="rounded-md border border-[#CBD5E1] px-4 py-2 text-sm text-[#334155]"
            >
              Quay lại
            </Link>

            {assetId && (
              <button
                type="button"
                onClick={handleReload}
                className="rounded-md bg-[#2563EB] px-4 py-2 text-sm text-white"
              >
                Thử lại
              </button>
            )}
          </div>
        </div>
      ) : asset.id !== assetId ? (
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
          Đang tải thông tin tài sản...
        </div>
      ) : (
        <>
          <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
            <h2 className="border-b border-[#E2E8F0] pb-3 text-lg font-semibold text-[#0F172A]">
              Thông tin tài sản
            </h2>

            <div className="mt-4 grid grid-cols-4 gap-5 pb-4 max-lg:grid-cols-2 max-sm:grid-cols-1">
              <div>
                <p className="text-[13px] text-[#64748B]">
                  Mã tài sản
                </p>

                <p className="mt-1 text-sm font-medium text-[#334155]">
                  {asset.asset_code}
                </p>
              </div>

              <div>
                <p className="text-[13px] text-[#64748B]">
                  Tên tài sản
                </p>

                <p className="mt-1 text-sm font-medium text-[#334155]">
                  {asset.asset_name}
                </p>
              </div>

              <div>
                <p className="text-[13px] text-[#64748B]">
                  Loại thiết bị
                </p>

                <p className="mt-1 text-sm font-medium text-[#334155]">
                  {asset.category_name}
                </p>
              </div>

              <div>
                <p className="text-[13px] text-[#64748B]">
                  Trạng thái phân bổ hiện tại
                </p>

                <span className="mt-1 inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">
                  {lifecycleLabels[asset.lifecycle_status]}
                </span>
              </div>
            </div>
          </section>

          <AllocationForm
            key={asset.id}
            departments={allocationDepartments}
            custodians={allocationCustodians}
            locations={allocationLocations}
            onSubmit={handleSubmit}
            onCancel={handleCancel}
            isSaving={isSaving}
            error={saveError}
          />
        </>
      )}
    </div>
  );
}

export default function NewAllocationPage() {
  return (
    <AssetLayout>
      <Suspense
        fallback={
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
            Đang tải thông tin tài sản...
          </div>
        }
      >
        <NewAllocationContent />
      </Suspense>
    </AssetLayout>
  );
}
