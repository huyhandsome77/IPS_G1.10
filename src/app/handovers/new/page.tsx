
"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";
import HandoverForm from "@/components/handovers/HandoverForm";

import { canSelectAsset } from "@/components/allocations/AllocationTable";
import { lifecycleLabels } from "@/components/assets/mockData";

import {
  getAllocations,
  createHandover,
  handoverUsers,
  hasCompletedAllocation,
  type Allocation,
  type HandoverFormData,
} from "@/components/allocations/mockData";

import { fetchAssetDetailById } from "@/lib/api/assets";

import type { UIAsset } from "@/types/asset";

const sectionClass =
  "rounded-lg border border-[#E2E8F0] bg-white p-5";

const titleClass =
  "border-b border-[#E2E8F0] pb-3 text-lg font-semibold text-[#0F172A]";

const labelClass =
  "mb-2 block text-sm font-medium text-[#334155]";

const infoLabelClass = "text-[13px] text-[#64748B]";

const valueClass = "mt-1 text-sm font-medium text-[#334155]";

const inputClass =
  "h-10 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#334155] outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100";

function NewHandoverContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const allocationId = searchParams.get("allocationId") || "";

  const [drafts, setDrafts] = useState<Allocation[]>([]);
  const [allocation, setAllocation] = useState<Allocation | null>(null);
  const [asset, setAsset] = useState<UIAsset | null>(null);

  const [isReady, setIsReady] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let isMounted = true;

    async function loadAllocation() {
      try {
        const allocations = getAllocations();

        // Chỉ lấy các phiếu chưa thực hiện bàn giao
        const draftAllocations = allocations.filter(
          (item) => item.status === "DRAFT"
        );

        if (!isMounted) return;

        setDrafts(draftAllocations);

        if (!allocationId) {
          setAllocation(null);
          setAsset(null);
          setLoadError("");
          setSaveError("");
          return;
        }

        const result = allocations.find(
          (item) => item.id === allocationId
        );

        if (!result) {
          throw new Error("Không tìm thấy phiếu phân bổ.");
        }

        if (result.status !== "DRAFT") {
          throw new Error(
            "Phiếu phân bổ không còn ở trạng thái chờ bàn giao."
          );
        }

        const assetResult = await fetchAssetDetailById(result.asset_id);

        if (!isMounted) return;

        if (!assetResult) {
          throw new Error("Không tìm thấy hồ sơ tài sản.");
        }

        if (
          !canSelectAsset(assetResult) ||
          hasCompletedAllocation(assetResult.id)
        ) {
          throw new Error(
            "Tài sản không còn đủ điều kiện bàn giao."
          );
        }

        setAllocation(result);
        setAsset(assetResult);
        setLoadError("");
        setSaveError("");
        setIsSaving(false);
      } catch (error) {
        if (!isMounted) return;

        setAllocation(null);
        setAsset(null);

        setLoadError(
          error instanceof Error
            ? error.message
            : "Không thể tải thông tin phân bổ."
        );
      } finally {
        if (isMounted) {
          setIsReady(true);
        }
      }
    }

    loadAllocation();

    return () => {
      isMounted = false;
    };
  }, [allocationId, reloadKey]);

  function handleAllocationChange(id: string) {
    if (id === allocationId) return;

    setIsReady(false);
    setAllocation(null);
    setAsset(null);
    setLoadError("");
    setSaveError("");

    router.replace(
      id
        ? `/handovers/new?allocationId=${encodeURIComponent(id)}`
        : "/handovers/new"
    );
  }

  function handleReload() {
    setIsReady(false);
    setLoadError("");
    setSaveError("");
    setReloadKey((current) => current + 1);
  }

  async function handleSubmit(data: HandoverFormData) {
    if (
      !allocation ||
      !asset ||
      allocation.id !== allocationId ||
      isSaving
    ) {
      return;
    }

    setIsSaving(true);
    setSaveError("");

    try {
      // Kiểm tra lại tài sản trước khi lập phiếu
      const latestAsset = await fetchAssetDetailById(asset.id);

      if (
        !latestAsset ||
        !canSelectAsset(latestAsset) ||
        hasCompletedAllocation(asset.id)
      ) {
        throw new Error(
          "Tài sản không còn đủ điều kiện bàn giao."
        );
      }

      const handover = createHandover(allocation.id, data);

      router.push(
        `/handovers/${encodeURIComponent(handover.id)}`
      );
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "Không thể lưu phiếu bàn giao."
      );

      setIsSaving(false);
    }
  }

  const backUrl = allocationId
    ? `/allocations/${encodeURIComponent(allocationId)}`
    : "/handovers";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Tạo phiếu bàn giao
          </h1>

          <p className="mt-1 text-sm text-[#64748B]">
            Ghi nhận thông tin giao nhận cho tài sản đã chọn.
          </p>
        </div>

        <Link
          href={backUrl}
          className="inline-flex h-10 min-w-[120px] items-center justify-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
        >
          <span aria-hidden="true">←</span>
          Quay lại
        </Link>
      </div>

      {isReady && !allocationId && (
        <section className={sectionClass}>
          <h2 className={titleClass}>
            Chọn phiếu phân bổ
          </h2>

          {drafts.length > 0 ? (
            <div className="mt-4">
              <label
                htmlFor="allocation_id"
                className={labelClass}
              >
                Phiếu phân bổ{" "}
                <span className="text-red-600">*</span>
              </label>

              <select
                id="allocation_id"
                value={allocationId}
                onChange={(event) =>
                  handleAllocationChange(event.target.value)
                }
                className={inputClass}
              >
                <option value="">
                  Chọn phiếu phân bổ
                </option>

                {drafts.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.allocation_code} — {item.custodian_name}
                  </option>
                ))}
              </select>

              <p className="mt-2 text-xs text-[#64748B]">
                Chỉ hiển thị các phiếu đang chờ bàn giao.
              </p>
            </div>
          ) : (
            <div className="py-8 text-center">
              <p className="text-sm text-[#64748B]">
                Chưa có phiếu phân bổ chờ bàn giao.
              </p>

              <Link
                href="/allocations"
                className="mt-4 inline-flex h-10 items-center justify-center rounded-md bg-[#2563EB] px-4 text-sm font-medium text-white hover:bg-blue-700"
              >
                Chọn tài sản phân bổ
              </Link>
            </div>
          )}
        </section>
      )}

      {!isReady ? (
        <div className={`${sectionClass} py-8 text-center text-sm text-[#64748B]`}>
          Đang tải thông tin bàn giao...
        </div>
      ) : loadError ? (
        <div
          role="alert"
          className={`${sectionClass} py-8 text-center`}
        >
          <p className="text-sm text-red-600">
            {loadError}
          </p>

          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <Link
              href="/handovers/new"
              className="rounded-md border border-[#CBD5E1] px-4 py-2 text-sm text-[#334155] hover:bg-slate-50"
            >
              Chọn phiếu khác
            </Link>

            <button
              type="button"
              onClick={handleReload}
              className="rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              Thử lại
            </button>
          </div>
        </div>
      ) : allocation && asset && allocation.id === allocationId ? (
        <>
          <section className={sectionClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3">
              <h2 className="text-lg font-semibold text-[#0F172A]">
                Thông tin tài sản
              </h2>

              <div className="text-right">
                <p className={infoLabelClass}>
                  Mã phân bổ
                </p>

                <Link
                  href={`/allocations/${encodeURIComponent(allocation.id)}`}
                  className="mt-1 inline-block text-[15px] font-semibold text-[#2563EB] hover:underline"
                >
                  {allocation.allocation_code}
                </Link>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-4 gap-5 pb-4 max-lg:grid-cols-2 max-sm:grid-cols-1">
              <div>
                <p className={infoLabelClass}>
                  Mã tài sản
                </p>

                <p className={valueClass}>
                  {asset.asset_code}
                </p>
              </div>

              <div>
                <p className={infoLabelClass}>
                  Tên tài sản
                </p>

                <p className={valueClass}>
                  {asset.asset_name}
                </p>
              </div>

              <div>
                <p className={infoLabelClass}>
                  Loại thiết bị
                </p>

                <p className={valueClass}>
                  {asset.category_name}
                </p>
              </div>

              <div>
                <p className={infoLabelClass}>
                  Trạng thái phụ trách hiện tại
                </p>

                <span className="mt-1 inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-[#64748B]">
                  {lifecycleLabels[asset.lifecycle_status]}
                </span>
              </div>
            </div>
          </section>

          <HandoverForm
            key={`${allocation.id}-${reloadKey}`}
            allocation={allocation}
            asset={asset}
            users={handoverUsers}
            onSubmit={handleSubmit}
            onCancel={() => router.push(backUrl)}
            isSaving={isSaving}
            error={saveError}
          />
        </>
      ) : null}
    </div>
  );
}

export default function NewHandoverPage() {
  return (
    <Suspense
      fallback={
        <div className={`${sectionClass} py-8 text-center text-sm text-[#64748B]`}>
          Đang tải thông tin bàn giao...
        </div>
      }
    >
      <AssetLayout>
        <NewHandoverContent />
      </AssetLayout>
    </Suspense>
  );
}
