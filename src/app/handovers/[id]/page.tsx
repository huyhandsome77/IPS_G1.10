"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";
import ReceiptForm from "@/components/handovers/ReceiptForm";
import ReceiptResultSection from "@/components/handovers/ReceiptResult";

import {
  InfoField,
  Notice,
  StatusBadge,
  formatDateTime,
} from "@/components/handovers/HandoverInfo";

import {
  conditionLabels,
  lifecycleLabels,
  type Condition,
  type Lifecycle,
} from "@/components/assets/mockData";

import {
  getHandoverCode,
  type Handover,
  type ReceiptFormData,
} from "@/components/allocations/mockData";

import { getStoredAuthSession } from "@/lib/api/auth";
import { fetchAssetDetailById } from "@/lib/api/assets";
import {
  confirmReceiptApi,
  fetchHandoverById,
} from "@/lib/api/allocations";

import type { UIAsset } from "@/types/asset";

const sectionClass = "rounded-lg border border-[#E2E8F0] bg-white p-5";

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

function HandoverDetailContent({ id }: { id: string }) {
  const searchParams = useSearchParams();

  const [handover, setHandover] = useState<Handover | null>(null);
  const [asset, setAsset] = useState<UIAsset | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState(() =>
    searchParams.get("created") === "1"
      ? "Tạo phiếu bàn giao thành công"
      : ""
  );

  useEffect(() => {
    let isMounted = true;

    async function loadDetail() {
      try {
        const found = await fetchHandoverById(id);

        if (!isMounted) return;

        setHandover(found);

        if (!found) {
          setAsset(null);
          return;
        }

        const detail = await fetchAssetDetailById(found.asset_id).catch(
          () => null
        );

        if (!isMounted) return;

        setAsset(detail);
        setLoadError("");
      } catch (err) {
        if (!isMounted) return;

        setHandover(null);
        setAsset(null);
        setLoadError(
          err instanceof Error
            ? err.message
            : "Không thể tải chi tiết phiếu bàn giao."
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
    if (!toastMessage || !handover) return;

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
      setToastMessage("");
    }, 5000);

    return () => window.clearTimeout(timeout);
  }, [toastMessage, handover]);

  async function handleConfirmReceipt(data: ReceiptFormData) {
    if (!handover || isSaving) return;

    setIsSaving(true);
    setSubmitError("");

    try {
      const updated = await confirmReceiptApi(handover.id, data);
      setHandover(updated);

      const refreshedAsset = await fetchAssetDetailById(updated.asset_id).catch(
        () => null
      );
      if (refreshedAsset) {
        setAsset(refreshedAsset);
      }

      setToastMessage(
        updated.receipt_result === "RECEIVED"
          ? "Xác nhận đã tiếp nhận tài sản thành công"
          : "Đã ghi nhận kết quả chưa tiếp nhận tài sản"
      );
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Không thể xác nhận tiếp nhận. Vui lòng thử lại."
      );
    } finally {
      setIsSaving(false);
    }
  }

  const currentUser = getStoredAuthSession()?.user ?? null;
  const isPending = handover?.status === "PENDING";
  const isDesignatedRecipient = Boolean(
    currentUser && handover && currentUser.id === handover.custodian_id
  );

  return (
    <>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-bold text-[#0F172A]">
              Chi tiết phiếu bàn giao
            </h1>

            <p className="mt-1 text-sm text-[#64748B]">
              {handover
                ? `Mã phiếu ${getHandoverCode(handover)} · Theo dõi thông tin giao nhận và xác nhận tiếp nhận.`
                : "Xem thông tin chi tiết phiếu bàn giao tài sản."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {asset && (
              <Link
                href={`/handovers/history?assetId=${encodeURIComponent(asset.id)}`}
                className="inline-flex h-10 items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
              >
                Xem lịch sử tài sản
              </Link>
            )}

            <Link
              href="/handovers"
              className="inline-flex h-10 min-w-[120px] items-center justify-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
            >
              <span aria-hidden="true">←</span>
              Quay lại
            </Link>
          </div>
        </div>

        {!isReady ? (
          <div
            className={`${sectionClass} py-8 text-center text-sm text-[#64748B]`}
          >
            Đang tải chi tiết phiếu bàn giao...
          </div>
        ) : loadError || !handover ? (
          <div className={`${sectionClass} py-8 text-center`}>
            <h2 className="text-lg font-semibold text-[#0F172A]">
              Không tìm thấy phiếu bàn giao
            </h2>

            <p className="mt-2 text-sm text-[#64748B]">
              {loadError || "Phiếu bàn giao không tồn tại hoặc không thuộc phạm vi truy cập."}
            </p>

            <Link
              href="/handovers"
              className="mt-5 inline-flex rounded-md bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
            >
              Về danh sách phiếu bàn giao
            </Link>
          </div>
        ) : (
          <>
            <section className={sectionClass}>
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
                <div>
                  <p className="text-xs text-[#64748B]">Mã phiếu bàn giao</p>
                  <h2 className="mt-1 text-lg font-bold text-[#0F172A]">
                    {getHandoverCode(handover)}
                  </h2>
                </div>

                <StatusBadge handover={handover} />
              </div>

              <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
                <InfoField label="Người giao">
                  {handover.handover_by_name || "—"}
                </InfoField>

                <InfoField label="Người nhận được chỉ định">
                  {handover.custodian_name || "—"}
                </InfoField>

                <InfoField label="Đơn vị tiếp nhận">
                  {handover.target_type === "DEPARTMENT"
                    ? handover.department_name || "—"
                    : "Không áp dụng (Phân bổ cá nhân)"}
                </InfoField>

                <InfoField label="Vị trí nhận dự kiến">
                  {handover.location_name || "—"}
                </InfoField>

                <InfoField label="Thời điểm dự kiến bàn giao">
                  {formatDateTime(
                    handover.expected_handover_at || handover.planned_at
                  )}
                </InfoField>

                <InfoField label="Người lập phiếu">
                  {handover.created_by || "—"}
                </InfoField>
              </div>
            </section>

            <section className={sectionClass}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3">
                <h2 className="text-lg font-semibold text-[#0F172A]">
                  Thông tin tài sản bàn giao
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
                  <InfoField label="Mã tài sản">
                    <span className="font-semibold text-[#2563EB]">
                      {asset.asset_code}
                    </span>
                  </InfoField>

                  <InfoField label="Tên tài sản">{asset.asset_name}</InfoField>

                  <InfoField label="Tình trạng kỹ thuật">
                    <span
                      className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${
                        conditionColors[asset.condition_status]
                      }`}
                    >
                      {conditionLabels[asset.condition_status]}
                    </span>
                  </InfoField>

                  <InfoField label="Trạng thái vòng đời">
                    <span
                      className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${
                        lifecycleColors[asset.lifecycle_status]
                      }`}
                    >
                      {lifecycleLabels[asset.lifecycle_status]}
                    </span>
                  </InfoField>
                </div>
              ) : (
                <p className="text-sm text-[#64748B]">
                  Không tìm thấy thông tin tài sản tương ứng.
                </p>
              )}
            </section>

            {isPending ? (
              <div className="space-y-4">
                {!isDesignatedRecipient && (
                  <Notice>
                    Tài khoản hiện tại ({currentUser?.fullName || "—"}) không phải người nhận được chỉ định ({handover.custodian_name || "—"}). Theo quy tắc RBAC của hệ thống, chỉ người nhận được chỉ định mới có thể xác nhận tiếp nhận phiếu này.
                  </Notice>
                )}

                <ReceiptForm
                  onSubmit={handleConfirmReceipt}
                  isSaving={isSaving}
                  error={submitError}
                />
              </div>
            ) : (
              <ReceiptResultSection handover={handover} />
            )}
          </>
        )}
      </div>

      {toastMessage && handover && (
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
              {toastMessage}
            </p>

            <p className="mt-1 text-xs text-[#64748B]">
              Phiếu {getHandoverCode(handover)} đã được cập nhật trong hệ thống.
            </p>
          </div>

          <button
            type="button"
            aria-label="Đóng thông báo"
            onClick={() => setToastMessage("")}
            className="text-lg leading-none text-[#64748B] hover:text-[#0F172A]"
          >
            ×
          </button>
        </div>
      )}
    </>
  );
}

function HandoverDetailPageContent() {
  const params = useParams<{ id: string }>();

  return (
    <AssetLayout>
      <HandoverDetailContent key={params.id} id={params.id} />
    </AssetLayout>
  );
}

export default function HandoverDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F7FA] p-8 text-center text-sm text-[#64748B]">
          Đang tải chi tiết phiếu bàn giao...
        </div>
      }
    >
      <HandoverDetailPageContent />
    </Suspense>
  );
}
