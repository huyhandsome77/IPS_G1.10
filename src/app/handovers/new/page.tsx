"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";
import HandoverForm from "@/components/handovers/HandoverForm";
import { InfoField } from "@/components/handovers/HandoverInfo";

import {
  conditionLabels,
  lifecycleLabels,
} from "@/components/assets/mockData";

import {
  allocationTargetLabels,
  type Allocation,
  type AllocationOption,
  type HandoverFormData,
} from "@/components/allocations/mockData";

import { fetchAssetsList } from "@/lib/api/assets";
import {
  createHandoverApi,
  fetchAllocationById,
  fetchAllocationOptions,
  fetchAllocations,
} from "@/lib/api/allocations";

import type { UIAsset } from "@/types/asset";

const sectionClass = "rounded-lg border border-[#E2E8F0] bg-white p-5";
const titleClass =
  "border-b border-[#E2E8F0] pb-3 text-lg font-semibold text-[#0F172A]";

function NewHandoverContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const initialAllocationId = searchParams.get("allocationId") || "";

  const [allocations, setAllocations] = useState<Allocation[]>([]);
  const [requestedAllocation, setRequestedAllocation] =
    useState<Allocation | null>(null);
  const [assets, setAssets] = useState<UIAsset[]>([]);
  const [users, setUsers] = useState<AllocationOption[]>([]);
  const [selectedId, setSelectedId] = useState(initialAllocationId);

  const [isReady, setIsReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let isMounted = true;

    async function loadData() {
      try {
        const [draftAllocations, assetList, options, requested] =
          await Promise.all([
            fetchAllocations({ status: "DRAFT", limit: 100 }),
            fetchAssetsList(),
            fetchAllocationOptions(),
            initialAllocationId
              ? fetchAllocationById(initialAllocationId).catch(() => null)
              : Promise.resolve(null),
          ]);

        if (!isMounted) return;

        setAllocations(draftAllocations);
        setRequestedAllocation(requested);
        setAssets(assetList);
        setUsers(options.users);
        setSelectedId(
          initialAllocationId || draftAllocations[0]?.id || ""
        );
        setLoadError("");
      } catch (err) {
        if (!isMounted) return;

        setLoadError(
          err instanceof Error
            ? err.message
            : "Không thể tải danh sách phân bổ và nhân sự bàn giao."
        );
      } finally {
        if (isMounted) {
          setIsReady(true);
        }
      }
    }

    loadData();

    return () => {
      isMounted = false;
    };
  }, [initialAllocationId, reloadKey]);

  const assetMap = new Map(assets.map((asset) => [asset.id, asset]));

  const selectedAllocation =
    allocations.find((item) => item.id === selectedId) ?? null;

  const selectedAsset = selectedAllocation
    ? assetMap.get(selectedAllocation.asset_id) ?? null
    : null;

  function handleReload() {
    setIsReady(false);
    setLoadError("");
    setReloadKey((current) => current + 1);
  }

  async function handleSave(data: HandoverFormData) {
    if (!selectedAllocation || isSaving) return;

    setIsSaving(true);
    setSubmitError("");

    try {
      const created = await createHandoverApi(selectedAllocation.id, data);
      router.push(`/handovers/${encodeURIComponent(created.id)}?created=1`);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Không thể tạo phiếu bàn giao. Vui lòng thử lại."
      );
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Tạo phiếu bàn giao
          </h1>

          <p className="mt-1 text-sm text-[#64748B]">
            Lập phiếu bàn giao cho tài sản đã được phân bổ.
          </p>
        </div>

        <Link
          href="/handovers"
          className="inline-flex h-10 min-w-[120px] items-center justify-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
        >
          <span aria-hidden="true">←</span>
          Quay lại
        </Link>
      </div>

      {!isReady ? (
        <div
          className={`${sectionClass} py-8 text-center text-sm text-[#64748B]`}
        >
          Đang tải danh sách phân bổ chờ bàn giao...
        </div>
      ) : loadError ? (
        <div role="alert" className={`${sectionClass} py-8 text-center`}>
          <p className="text-sm text-red-600">{loadError}</p>

          <button
            type="button"
            onClick={handleReload}
            className="mt-4 rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Thử lại
          </button>
        </div>
      ) : initialAllocationId &&
        requestedAllocation &&
        requestedAllocation.status !== "DRAFT" ? (
        <div className={`${sectionClass} py-8 text-center`}>
          <h2 className="text-lg font-semibold text-[#0F172A]">
            Phiếu phân bổ đã được bàn giao
          </h2>

          <p className="mt-2 text-sm text-[#64748B]">
            Phiếu {requestedAllocation.transaction_code} không còn ở trạng thái chờ bàn giao.
          </p>

          <Link
            href={`/handovers/${encodeURIComponent(requestedAllocation.id)}`}
            className="mt-5 inline-flex rounded-md bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
          >
            Xem phiếu bàn giao
          </Link>
        </div>
      ) : allocations.length === 0 ? (
        <div className={`${sectionClass} py-8 text-center`}>
          <h2 className="text-lg font-semibold text-[#0F172A]">
            Chưa có phân bổ chờ bàn giao
          </h2>

          <p className="mt-2 text-sm text-[#64748B]">
            Hãy tạo phân bổ tài sản trước khi lập phiếu bàn giao.
          </p>

          <Link
            href="/allocations"
            className="mt-5 inline-flex rounded-md bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
          >
            Chọn tài sản phân bổ
          </Link>
        </div>
      ) : (
        <>
          <section className={sectionClass}>
            <h2 className={titleClass}>Chọn phân bổ chờ bàn giao</h2>

            <div className="mt-4">
              <label
                htmlFor="allocation_id"
                className="mb-2 block text-sm font-medium text-[#334155]"
              >
                Phiếu phân bổ <span className="text-red-600">*</span>
              </label>

              <select
                id="allocation_id"
                value={selectedId}
                onChange={(event) => {
                  setSelectedId(event.target.value);
                  setSubmitError("");
                }}
                className="h-10 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#334155] outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100"
              >
                {allocations.map((allocation) => {
                  const asset = assetMap.get(allocation.asset_id);
                  const target =
                    allocation.target_type === "DEPARTMENT"
                      ? `${allocation.department_name} (${allocation.custodian_name})`
                      : allocation.custodian_name;

                  return (
                    <option key={allocation.id} value={allocation.id}>
                      {allocation.transaction_code} ·{" "}
                      {asset
                        ? `${asset.asset_code} - ${asset.asset_name}`
                        : `Tài sản #${allocation.asset_id}`}{" "}
                      · {target}
                    </option>
                  );
                })}
              </select>
            </div>
          </section>

          {selectedAllocation && selectedAsset ? (
            <>
              <section className={sectionClass}>
                <h2 className={titleClass}>Thông tin tài sản bàn giao</h2>

                <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
                  <InfoField label="Mã tài sản">
                    <span className="font-semibold text-[#2563EB]">
                      {selectedAsset.asset_code}
                    </span>
                  </InfoField>

                  <InfoField label="Tên tài sản">
                    {selectedAsset.asset_name}
                  </InfoField>

                  <InfoField label="Hình thức phân bổ">
                    {allocationTargetLabels[selectedAllocation.target_type]}
                  </InfoField>

                  <InfoField label="Tình trạng kỹ thuật">
                    <span
                      className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${
                        selectedAsset.condition_status === "GOOD"
                          ? "bg-green-100 text-green-700"
                          : selectedAsset.condition_status === "DEGRADED"
                            ? "bg-amber-100 text-amber-700"
                            : selectedAsset.condition_status === "BROKEN"
                              ? "bg-red-100 text-red-700"
                              : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {conditionLabels[selectedAsset.condition_status]}
                    </span>
                  </InfoField>

                  <InfoField label="Trạng thái vòng đời">
                    <span
                      className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${
                        selectedAsset.lifecycle_status === "IN_USE"
                          ? "bg-blue-100 text-blue-700"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {lifecycleLabels[selectedAsset.lifecycle_status]}
                    </span>
                  </InfoField>
                </div>
              </section>

              <HandoverForm
                key={selectedAllocation.id}
                allocation={selectedAllocation}
                asset={selectedAsset}
                users={users}
                onSubmit={handleSave}
                onCancel={() => router.push("/handovers")}
                isSaving={isSaving}
                error={submitError}
              />
            </>
          ) : (
            <div className={`${sectionClass} py-8 text-center`}>
              <p className="text-sm text-[#64748B]">
                Không tìm thấy thông tin tài sản tương ứng với phiếu phân bổ đã chọn.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function NewHandoverPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F7FA] p-8 text-center text-sm text-[#64748B]">
          Đang tải trang tạo phiếu bàn giao...
        </div>
      }
    >
      <AssetLayout>
        <NewHandoverContent />
      </AssetLayout>
    </Suspense>
  );
}
