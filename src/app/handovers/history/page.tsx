"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";

import HandoverHistoryTable from "@/components/handovers/HandoverHistoryTable";

import {
  InfoField,
  formatDateTime,
} from "@/components/handovers/HandoverInfo";

import {
  getAllocations,
  type Allocation,
} from "@/components/allocations/mockData";

import { lifecycleLabels } from "@/components/assets/mockData";

import { fetchAssetDetailById } from "@/lib/api/assets";

import type { UIAsset } from "@/types/asset";

const sectionClass =
  "rounded-lg border border-[#E2E8F0] bg-white p-5";

function HandoverHistoryContent() {
  const searchParams = useSearchParams();

  const assetId = searchParams.get("assetId") || "";

  const [asset, setAsset] = useState<UIAsset | null>(null);
  const [transactions, setTransactions] = useState<Allocation[]>([]);

  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let isMounted = true;

    async function loadHistory() {
      try {
        if (!assetId) {
          throw new Error("Chưa chọn tài sản cần xem lịch sử.");
        }

        const result = await fetchAssetDetailById(assetId);

        if (!isMounted) return;

        if (!result) {
          throw new Error("Không tìm thấy hồ sơ tài sản.");
        }

        const history = getAllocations().filter(
          (item) =>
            item.asset_id === assetId &&
            item.transaction_type === "ALLOCATION"
        );

        setAsset(result);
        setTransactions(history);
        setError("");
      } catch (error) {
        if (!isMounted) return;

        setAsset(null);
        setTransactions([]);

        setError(
          error instanceof Error
            ? error.message
            : "Không thể tải lịch sử phân bổ / bàn giao."
        );
      } finally {
        if (isMounted) {
          setIsReady(true);
        }
      }
    }

    loadHistory();

    return () => {
      isMounted = false;
    };
  }, [assetId, reloadKey]);

  function handleReload() {
    setIsReady(false);
    setError("");
    setReloadKey((current) => current + 1);
  }

  // Chỉ lấy lần phân bổ đã tiếp nhận thành công
  const latestAllocation = transactions
    .filter(
      (item) =>
        item.status === "COMPLETED" &&
        item.receipt_result === "RECEIVED"
    )
    .sort(
      (a, b) =>
        Date.parse(b.completed_at || b.updated_at) -
        Date.parse(a.completed_at || a.updated_at)
    )[0];

  const hasEffectiveAllocation = Boolean(latestAllocation);

  // Mô phỏng trách nhiệm mới mà không sửa hồ sơ tài sản thật
  const currentDepartment = latestAllocation
    ? latestAllocation.department_name
    : asset?.department_name;

  const currentCustodian = latestAllocation
    ? latestAllocation.custodian_name
    : asset?.custodian_name;

  const currentLocation = latestAllocation
    ? latestAllocation.location_name
    : asset?.location_name;

  const currentResponsibility = [
    currentDepartment,
    currentCustodian,
  ]
    .filter(Boolean)
    .join(" / ");

  const currentLifecycle = latestAllocation
    ? "IN_USE"
    : asset?.lifecycle_status;

  const currentStatusLabel =
    currentLifecycle === "IN_USE"
      ? "Đang được giao"
      : currentLifecycle
        ? lifecycleLabels[currentLifecycle]
        : "—";

  const currentEffectiveAt =
    latestAllocation?.received_at ||
    latestAllocation?.completed_at ||
    null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Chi tiết hồ sơ tài sản
          </h1>

          <p className="mt-1 text-sm text-[#64748B]">
            {asset && asset.id === assetId
              ? `${asset.asset_code} – ${asset.asset_name}`
              : "Theo dõi lịch sử phân bổ và bàn giao tài sản."}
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
          Đang tải lịch sử tài sản...
        </div>
      ) : error || !asset ? (
        <div
          role="alert"
          className={`${sectionClass} py-8 text-center`}
        >
          <p className="text-sm text-red-600">
            {error || "Không tìm thấy hồ sơ tài sản."}
          </p>

          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <Link
              href="/assets"
              className="rounded-md border border-[#CBD5E1] px-4 py-2 text-sm font-medium text-[#334155] hover:bg-slate-50"
            >
              Danh sách tài sản
            </Link>

            {assetId && (
              <button
                type="button"
                onClick={handleReload}
                className="rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                Thử lại
              </button>
            )}
          </div>
        </div>
      ) : asset.id !== assetId ? (
        <div
          className={`${sectionClass} py-8 text-center text-sm text-[#64748B]`}
        >
          Đang tải lịch sử tài sản...
        </div>
      ) : (
        <>
          <nav
            aria-label="Thông tin hồ sơ tài sản"
            className="flex flex-wrap items-center gap-x-8 border-b border-[#E2E8F0]"
          >
            <Link
              href={`/assets/${encodeURIComponent(asset.id)}`}
              className="border-b-[3px] border-transparent px-3 pb-3 pt-2 text-sm text-[#64748B] transition-colors hover:text-[#2563EB]"
            >
              Thông tin hồ sơ
            </Link>

            <span
              aria-current="page"
              className="border-b-[3px] border-[#2563EB] px-3 pb-3 pt-2 text-sm font-semibold text-[#2563EB]"
            >
              Lịch sử phân bổ / bàn giao
            </span>
          </nav>

          <section className={sectionClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3">
              <h2 className="text-lg font-semibold text-[#0F172A]">
                Thông tin phân bổ hiện tại
              </h2>

              {hasEffectiveAllocation && (
                <span className="text-xs text-[#64748B]">
                  Dữ liệu mô phỏng
                </span>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-x-5 gap-y-5 max-sm:grid-cols-1">
              <InfoField label="Đơn vị / người phụ trách">
                {currentResponsibility || "Chưa phân bổ"}
              </InfoField>

              <InfoField label="Vị trí sử dụng">
                {currentLocation || "Chưa xác định"}
              </InfoField>

              <div className="flex flex-wrap items-center gap-3">
                <p className="text-[13px] text-[#64748B]">
                  Trạng thái phân bổ
                </p>

                <span
                  className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${
                    currentLifecycle === "IN_USE"
                      ? "bg-blue-100 text-blue-700"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {currentStatusLabel}
                </span>
              </div>

              <InfoField label="Thời điểm hiệu lực">
                {currentEffectiveAt
                  ? formatDateTime(currentEffectiveAt)
                  : currentLifecycle === "IN_STOCK"
                    ? "Chưa có hiệu lực"
                    : "—"}
              </InfoField>
            </div>
          </section>

          <HandoverHistoryTable
            transactions={transactions}
          />
        </>
      )}
    </div>
  );
}

export default function HandoverHistoryPage() {
  return (
    <Suspense
      fallback={
        <div
          className={`${sectionClass} py-8 text-center text-sm text-[#64748B]`}
        >
          Đang tải lịch sử tài sản...
        </div>
      }
    >
      <AssetLayout>
        <HandoverHistoryContent />
      </AssetLayout>
    </Suspense>
  );
}
