
"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";

import HandoverInfo from "@/components/handovers/HandoverInfo";
import ReceiptForm from "@/components/handovers/ReceiptForm";
import ReceiptResult from "@/components/handovers/ReceiptResult";

import {
  getHandoverById,
  confirmReceipt,
  type Handover,
  type ReceiptFormData,
} from "@/components/allocations/mockData";

import { fetchAssetDetailById } from "@/lib/api/assets";

import type { UIAsset } from "@/types/asset";

const sectionClass =
  "rounded-lg border border-[#E2E8F0] bg-white p-5";

function HandoverDetailContent() {
  const params = useParams<{ id: string }>();
  const handoverId = params.id;

  const [handover, setHandover] = useState<Handover | null>(null);
  const [asset, setAsset] = useState<UIAsset | null>(null);

  const [isReady, setIsReady] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let isMounted = true;

    async function loadHandover() {
      try {
        const result = getHandoverById(handoverId);

        if (!result) {
          throw new Error("Không tìm thấy phiếu bàn giao.");
        }

        const assetResult = await fetchAssetDetailById(
          result.asset_id
        );

        if (!isMounted) return;

        if (!assetResult) {
          throw new Error("Không tìm thấy hồ sơ tài sản.");
        }

        setHandover(result);
        setAsset(assetResult);
        setLoadError("");
        setSaveError("");
      } catch (error) {
        if (!isMounted) return;

        setHandover(null);
        setAsset(null);

        setLoadError(
          error instanceof Error
            ? error.message
            : "Không thể tải thông tin phiếu bàn giao."
        );
      } finally {
        if (isMounted) {
          setIsReady(true);
          setIsSaving(false);
        }
      }
    }

    loadHandover();

    return () => {
      isMounted = false;
    };
  }, [handoverId, reloadKey]);

  function handleReload() {
    setIsReady(false);
    setLoadError("");
    setSaveError("");
    setReloadKey((current) => current + 1);
  }

  function handleSubmit(data: ReceiptFormData) {
    if (
      !handover ||
      !asset ||
      handover.id !== handoverId ||
      handover.status !== "PENDING" ||
      handover.receipt_result !== null ||
      isSaving
    ) {
      return;
    }

    setIsSaving(true);
    setSaveError("");

    try {
      // Cập nhật giao dịch demo, chờ tích hợp API
      const updatedHandover = confirmReceipt(
        handover.id,
        data
      );

      setHandover(updatedHandover);
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "Không thể xác nhận kết quả tiếp nhận."
      );
    } finally {
      setIsSaving(false);
    }
  }

  const canConfirm =
    handover?.status === "PENDING" &&
    handover.receipt_result === null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Chi tiết phiếu bàn giao
          </h1>

          <p className="mt-1 text-sm text-[#64748B]">
            {canConfirm
              ? "Đối chiếu tài sản và xác nhận kết quả tiếp nhận."
              : "Xem kết quả bàn giao và thông tin tiếp nhận tài sản."}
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
          Đang tải thông tin phiếu bàn giao...
        </div>
      ) : loadError || !handover || !asset ? (
        <div
          role="alert"
          className={`${sectionClass} py-8 text-center`}
        >
          <p className="text-sm text-red-600">
            {loadError || "Không tìm thấy phiếu bàn giao."}
          </p>

          <button
            type="button"
            onClick={handleReload}
            className="mt-4 rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Thử lại
          </button>
        </div>
      ) : handover.id !== handoverId ? (
        <div
          className={`${sectionClass} py-8 text-center text-sm text-[#64748B]`}
        >
          Đang tải thông tin phiếu bàn giao...
        </div>
      ) : (
        <>
          <HandoverInfo
            handover={handover}
            asset={asset}
          />

          {canConfirm ? (
            <ReceiptForm
              key={`${handover.id}-${reloadKey}`}
              onSubmit={handleSubmit}
              isSaving={isSaving}
              error={saveError}
            />
          ) : (
            <ReceiptResult handover={handover} />
          )}

          <div className="flex justify-end">
            <Link
              href={`/assets/${encodeURIComponent(asset.id)}?tab=allocation-history`}
              className="inline-flex h-10 items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
            >
              Xem lịch sử tài sản
            </Link>
          </div>
        </>
      )}
    </div>
  );
}

export default function HandoverDetailPage() {
  return (
    <Suspense
      fallback={
        <div
          className={`${sectionClass} py-8 text-center text-sm text-[#64748B]`}
        >
          Đang tải thông tin phiếu bàn giao...
        </div>
      }
    >
      <AssetLayout>
        <HandoverDetailContent />
      </AssetLayout>
    </Suspense>
  );
}
