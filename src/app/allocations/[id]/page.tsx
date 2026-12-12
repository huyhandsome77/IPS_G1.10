"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";

import {
  conditionLabels,
  lifecycleLabels,
  type Condition,
  type Lifecycle,
} from "@/components/assets/mockData";

import {
  allocationTargetLabels,
  getTransactionStatusLabel,
  type Allocation,
  type TransactionStatus,
} from "@/components/allocations/mockData";

import { fetchAssetDetailById } from "@/lib/api/assets";
import { fetchAllocationById } from "@/lib/api/allocations";
import { hasPermission } from "@/lib/api/auth";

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

const statusColors: Record<TransactionStatus, string> = {
  DRAFT: "bg-amber-100 text-amber-700",
  PENDING: "bg-amber-100 text-amber-700",
  COMPLETED: "bg-green-100 text-green-700",
  CANCELLED: "bg-red-100 text-red-700",
};

function InfoField({
  label,
  value,
}: {
  label: string;
  value?: string | null;
}) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-xs text-[#64748B]">{label}</p>
      <p className="break-words text-sm font-medium text-[#334155]">
        {value || "—"}
      </p>
    </div>
  );
}

function formatDateTime(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

function AllocationDetailContent({ id }: { id: string }) {
  const searchParams = useSearchParams();

  const [allocation, setAllocation] = useState<Allocation | null>(null);
  const [asset, setAsset] = useState<UIAsset | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState("");
  const [showSuccess, setShowSuccess] = useState(
    () => searchParams.get("created") === "1"
  );

  useEffect(() => {
    let isMounted = true;

    async function loadDetail() {
      try {
        const found = await fetchAllocationById(id);

        if (!isMounted) return;

        setAllocation(found);

        if (!found) {
          setAsset(null);
          return;
        }

        const detail = await fetchAssetDetailById(found.asset_id).catch(
          () => null
        );

        if (!isMounted) return;

        setAsset(detail);
        setError("");
      } catch (err) {
        if (!isMounted) return;

        setAllocation(null);
        setAsset(null);
        setError(
          err instanceof Error
            ? err.message
            : "Không thể tải chi tiết phân bổ."
        );
      } finally {
        if (isMounted) {
          setIsReady(true);
        }
      }
    }

    loadDetail();

    return () => {
      isMounted = false;
    };
  }, [id]);

  useEffect(() => {
    if (!showSuccess || !allocation) return;

    const url = new URL(window.location.href);

    if (url.searchParams.get("created") === "1") {
      url.searchParams.delete("created");

      window.history.replaceState(
        window.history.state,
        "",
        url.pathname + url.search + url.hash
      );
    }

    const timeout = window.setTimeout(() => {
      setShowSuccess(false);
    }, 5000);

    return () => window.clearTimeout(timeout);
  }, [showSuccess, allocation]);

  const isDepartment = allocation?.target_type === "DEPARTMENT";

  return (
    <>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-bold text-[#0F172A]">
              Chi tiết phân bổ
            </h1>

            <p className="mt-1 text-sm text-[#64748B]">
              Xem thông tin phân bổ và thực hiện bàn giao tài sản.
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
            Đang tải chi tiết phân bổ...
          </div>
        ) : error || !allocation ? (
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center">
            <h2 className="text-lg font-semibold text-[#0F172A]">
              Không tìm thấy phiếu phân bổ
            </h2>

            <p className="mt-2 text-sm text-[#64748B]">
              {error || "Phiếu phân bổ không tồn tại hoặc đã bị xóa."}
            </p>

            <Link
              href="/allocations"
              className="mt-5 inline-flex rounded-md bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
            >
              Về trang chọn tài sản
            </Link>
          </div>
        ) : (
          <>
            <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
                <div>
                  <p className="text-xs text-[#64748B]">Mã giao dịch</p>

                  <h2 className="mt-1 text-lg font-bold text-[#0F172A]">
                    {allocation.transaction_code}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${
                      allocation.receipt_result === "NOT_RECEIVED"
                        ? "bg-red-100 text-red-700"
                        : statusColors[allocation.status]
                    }`}
                  >
                    {getTransactionStatusLabel(allocation)}
                  </span>

                  {allocation.status === "DRAFT" ? (
                    hasPermission("asset.handover.create") && (
                      <Link
                        href={`/handovers/new?allocationId=${encodeURIComponent(allocation.id)}`}
                        className="inline-flex h-10 items-center justify-center rounded-md bg-[#2563EB] px-4 text-sm font-medium text-white hover:bg-blue-700"
                      >
                        Tạo phiếu bàn giao
                      </Link>
                    )
                  ) : (
                    <Link
                      href={`/handovers/${encodeURIComponent(allocation.id)}`}
                      className="inline-flex h-10 items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
                    >
                      Xem phiếu bàn giao
                    </Link>
                  )}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
                <InfoField
                  label="Hình thức giao"
                  value={allocationTargetLabels[allocation.target_type]}
                />

                {isDepartment && (
                  <InfoField
                    label="Đơn vị tiếp nhận"
                    value={allocation.department_name}
                  />
                )}

                <InfoField
                  label={
                    isDepartment ? "Người phụ trách đại diện" : "Người nhận"
                  }
                  value={allocation.custodian_name}
                />

                <InfoField
                  label="Vị trí sử dụng"
                  value={allocation.location_name}
                />

                <InfoField
                  label="Thời điểm dự kiến bàn giao"
                  value={formatDateTime(allocation.planned_at)}
                />

                <InfoField
                  label="Người tạo"
                  value={allocation.created_by}
                />

                <InfoField
                  label="Thời điểm tạo"
                  value={formatDateTime(allocation.created_at)}
                />
              </div>
            </section>

            <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3">
                <h2 className="text-lg font-semibold text-[#0F172A]">
                  Thông tin tài sản
                </h2>

                {asset && (
                  <Link
                    href={`/assets/${encodeURIComponent(asset.id)}`}
                    className="text-sm font-medium text-[#2563EB] hover:underline"
                  >
                    Xem hồ sơ tài sản
                  </Link>
                )}
              </div>

              {asset ? (
                <div className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
                  <InfoField label="Mã tài sản" value={asset.asset_code} />
                  <InfoField label="Tên tài sản" value={asset.asset_name} />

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
              ) : (
                <p className="text-sm text-[#64748B]">
                  Không tìm thấy thông tin tài sản tương ứng.
                </p>
              )}
            </section>
          </>
        )}
      </div>

      {showSuccess && allocation && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-50 flex w-[360px] max-w-[calc(100vw-3rem)] items-start gap-3 rounded-lg border border-[#E2E8F0] bg-white p-4 shadow-xl"
        >
          <div
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-700"
          >
            ✓
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[#0F172A]">
              Tạo phân bổ thành công
            </p>

            <p className="mt-1 text-xs text-[#64748B]">
              Phiếu {allocation.transaction_code} đã được lưu.
            </p>
          </div>

          <button
            type="button"
            aria-label="Đóng thông báo"
            onClick={() => setShowSuccess(false)}
            className="text-lg leading-none text-[#64748B] hover:text-[#0F172A]"
          >
            ×
          </button>
        </div>
      )}
    </>
  );
}

function AllocationDetailPageContent() {
  const params = useParams<{ id: string }>();

  return (
    <AssetLayout>
      <AllocationDetailContent key={params.id} id={params.id} />
    </AssetLayout>
  );
}

export default function AllocationDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F7FA] p-8 text-center text-sm text-[#64748B]">
          Đang tải chi tiết phân bổ...
        </div>
      }
    >
      <AllocationDetailPageContent />
    </Suspense>
  );
}
