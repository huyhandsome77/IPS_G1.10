
"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";


import { lifecycleLabels } from "@/components/assets/mockData";

import {
  getAllocationById,
  getTransactionStatusLabel,
  type Allocation,
  type TransactionStatus,
} from "@/components/allocations/mockData";

import { fetchAssetDetailById } from "@/lib/api/assets";

import type { UIAsset } from "@/types/asset";

function formatDateTime(value: string | null) {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

const statusColors: Record<TransactionStatus, string> = {
  DRAFT: "bg-amber-100 text-amber-700",
  PENDING: "bg-blue-100 text-blue-700",
  COMPLETED: "bg-green-100 text-green-700",
  CANCELLED: "bg-red-100 text-red-700",
};

const sectionClass =
  "rounded-lg border border-[#E2E8F0] bg-white p-5";

const titleClass =
  "border-b border-[#E2E8F0] pb-3 text-lg font-semibold text-[#0F172A]";

const labelClass = "text-[13px] text-[#64748B]";

const valueClass = "mt-1 text-sm font-medium text-[#334155]";

function AllocationDetailContent() {
  const params = useParams<{ id: string }>();
  const allocationId = params.id;

  const [allocation, setAllocation] = useState<Allocation | null>(null);
  const [asset, setAsset] = useState<UIAsset | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let isMounted = true;

    async function loadAllocation() {
      try {
        const result = getAllocationById(allocationId);

        if (!result) {
          throw new Error("Không tìm thấy phiếu phân bổ.");
        }

        const assetResult = await fetchAssetDetailById(result.asset_id);

        if (!isMounted) return;

        if (!assetResult) {
          throw new Error("Không tìm thấy hồ sơ tài sản.");
        }

        setAllocation(result);
        setAsset(assetResult);
        setError("");
      } catch (error) {
        if (!isMounted) return;

        setAllocation(null);
        setAsset(null);

        setError(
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

  function handleReload() {
    setIsReady(false);
    setError("");
    setReloadKey((current) => current + 1);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Chi tiết phân bổ
          </h1>

          <p className="mt-1 text-sm text-[#64748B]">
            Theo dõi thông tin phân bổ dự kiến
            và trách nhiệm hiện tại.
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
        <div
          className={`${sectionClass} py-8 text-center text-sm text-[#64748B]`}
        >
          Đang tải thông tin phân bổ...
        </div>
      ) : error || !allocation || !asset ? (
        <div
          role="alert"
          className={`${sectionClass} py-8 text-center`}
        >
          <p className="text-sm text-red-600">
            {error || "Không tìm thấy phiếu phân bổ."}
          </p>

          <button
            type="button"
            onClick={handleReload}
            className="mt-4 rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Thử lại
          </button>
        </div>
      ) : allocation.id !== allocationId ? (
        <div
          className={`${sectionClass} py-8 text-center text-sm text-[#64748B]`}
        >
          Đang tải thông tin phân bổ...
        </div>
      ) : (
        <>
          <section className={sectionClass}>
            <div className="flex flex-wrap items-center justify-between gap-5">
              <div className="flex flex-wrap items-start gap-x-20 gap-y-4">
                <div>
                  <p className={labelClass}>
                    Trạng thái phân bổ
                  </p>

                  <span
                    className={`mt-2 inline-flex rounded-full px-3 py-1 text-xs font-medium ${
                      allocation.receipt_result === "NOT_RECEIVED"
                        ? "bg-red-100 text-red-700"
                        : statusColors[allocation.status]
                    }`}
                  >
                    {getTransactionStatusLabel(allocation)}
                  </span>
                </div>

                <div>
                  <p className={labelClass}>
                    Mã phân bổ
                  </p>

                  <p className="mt-1 text-xl font-semibold text-[#0F172A]">
                    {allocation.allocation_code}
                  </p>
                </div>
              </div>

              {allocation.status === "DRAFT" && (
                <Link
                  href={`/handovers/new?allocationId=${encodeURIComponent(allocation.id)}`}
                  className="inline-flex h-11 items-center justify-center rounded-md bg-[#2563EB] px-6 text-sm font-medium text-white hover:bg-blue-700"
                >
                  Lập phiếu bàn giao
                </Link>
              )}
            </div>
          </section>

          <section className={sectionClass}>
            <h2 className={titleClass}>
              Thông tin tài sản
            </h2>

            <div className="mt-4 grid grid-cols-4 gap-5 pb-4 max-lg:grid-cols-2 max-sm:grid-cols-1">
              <div>
                <p className={labelClass}>
                  Mã tài sản
                </p>

                <p className={valueClass}>
                  {asset.asset_code}
                </p>
              </div>

              <div>
                <p className={labelClass}>
                  Tên tài sản
                </p>

                <p className={valueClass}>
                  {asset.asset_name}
                </p>
              </div>

              <div>
                <p className={labelClass}>
                  Loại thiết bị
                </p>

                <p className={valueClass}>
                  {asset.category_name}
                </p>
              </div>

              <div>
                <p className={labelClass}>
                  Trạng thái phân bổ hiện tại
                </p>

                <span
                  className={`mt-1 inline-flex rounded-full px-3 py-1 text-xs ${
                    asset.lifecycle_status === "IN_USE"
                      ? "bg-blue-100 text-blue-700"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {lifecycleLabels[asset.lifecycle_status]}
                </span>
              </div>
            </div>
          </section>

          <section className={sectionClass}>
            <h2 className={titleClass}>
              Thông tin phân bổ
            </h2>

            <div className="mt-4 grid grid-cols-2 gap-6 max-md:grid-cols-1">
              {/* Trách nhiệm hiện tại lấy từ hồ sơ tài sản */}
              <div className="space-y-5">
                <h3 className="text-[13px] font-semibold text-[#64748B]">
                  TRÁCH NHIỆM HIỆN TẠI
                </h3>

                <div>
                  <p className={labelClass}>
                    Đơn vị / người phụ trách
                  </p>

                  <p className={valueClass}>
                    {[asset.department_name, asset.custodian_name]
                      .filter(Boolean)
                      .join(" / ") || "Chưa phân bổ"}
                  </p>
                </div>

                <div>
                  <p className={labelClass}>
                    Vị trí hiện tại
                  </p>

                  <p className={valueClass}>
                    {asset.location_name || "Chưa xác định"}
                  </p>
                </div>

                <div>
                  <p className={labelClass}>
                    Thời điểm bắt đầu phụ trách
                  </p>

                  <p className={valueClass}>
                    {asset.lifecycle_status === "IN_STOCK" &&
                    asset.custodian_id === null
                      ? "Chưa có hiệu lực"
                      : "—"}
                  </p>
                </div>
              </div>

              {/* Thông tin bên nhận theo phiếu phân bổ */}
              <div className="space-y-5">
                <h3 className="text-[13px] font-semibold text-[#2563EB]">
                  BÊN NHẬN DỰ KIẾN
                </h3>

                {allocation.target_type === "DEPARTMENT" && (
                  <div>
                    <p className={labelClass}>
                      Đơn vị tiếp nhận
                    </p>

                    <p className={valueClass}>
                      {allocation.department_name || "—"}
                    </p>
                  </div>
                )}

                <div>
                  <p className={labelClass}>
                    {allocation.target_type === "DEPARTMENT"
                      ? "Người phụ trách đại diện"
                      : "Người nhận"}
                  </p>

                  <p className={valueClass}>
                    {allocation.custodian_name || "—"}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
                  <div>
                    <p className={labelClass}>
                      Vị trí sử dụng dự kiến
                    </p>

                    <p className={valueClass}>
                      {allocation.location_name || "—"}
                    </p>
                  </div>

                  <div>
                    <p className={labelClass}>
                      Thời điểm dự kiến bàn giao
                    </p>

                    <p className={valueClass}>
                      {formatDateTime(allocation.planned_at)}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-lg border border-[#E2E8F0] bg-white px-5 py-3">
            <div className="flex items-start gap-3 rounded-md border border-blue-100 bg-blue-50 px-4 py-3">
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                className="shrink-0 text-[#2563EB]"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M12 11v5M12 8h.01" />
              </svg>

              <p className="text-[13px] leading-5 text-[#64748B]">
                Thông tin dự kiến chỉ trở thành
                thông tin hiện tại khi xác nhận
                tiếp nhận hợp lệ.
              </p>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export default function AllocationDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
          Đang tải thông tin phân bổ...
        </div>
      }
    >
      <AssetLayout>
        <AllocationDetailContent />
      </AssetLayout>
    </Suspense>
  );
}
