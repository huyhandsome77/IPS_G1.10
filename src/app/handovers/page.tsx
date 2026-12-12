"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import AssetLayout from "@/components/assets/AssetLayout";
import HandoverTable, {
  type HandoverRow,
} from "@/components/handovers/HandoverTable";

import {
  getHandoverCode,
  type Handover,
  type TransactionStatus,
} from "@/components/allocations/mockData";

import { fetchAssetsList } from "@/lib/api/assets";
import { fetchHandovers } from "@/lib/api/allocations";
import { hasPermission } from "@/lib/api/auth";

import type { UIAsset } from "@/types/asset";

function HandoversContent() {
  const [handovers, setHandovers] = useState<Handover[]>([]);
  const [assets, setAssets] = useState<UIAsset[]>([]);

  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<TransactionStatus | "">("");

  useEffect(() => {
    let isMounted = true;

    async function loadHandovers() {
      try {
        const [handoverList, assetList] = await Promise.all([
          fetchHandovers({ limit: 100 }),
          fetchAssetsList(),
        ]);

        if (!isMounted) return;

        setHandovers(handoverList);
        setAssets(assetList);
        setError("");
      } catch (err) {
        if (!isMounted) return;

        setError(
          err instanceof Error
            ? err.message
            : "Không thể tải danh sách phiếu bàn giao từ máy chủ."
        );
      } finally {
        if (isMounted) {
          setIsReady(true);
        }
      }
    }

    loadHandovers();

    return () => {
      isMounted = false;
    };
  }, [reloadKey]);

  const assetMap = new Map(assets.map((asset) => [asset.id, asset]));

  const rows: HandoverRow[] = handovers.map((handover) => ({
    handover,
    asset: assetMap.get(handover.asset_id),
  }));

  const keyword = search.trim().toLowerCase();

  const filteredRows = rows.filter(({ handover, asset }) => {
    const matchKeyword =
      !keyword ||
      getHandoverCode(handover).toLowerCase().includes(keyword) ||
      (handover.transaction_code ?? handover.allocation_code).toLowerCase().includes(keyword) ||
      (asset?.asset_code ?? "").toLowerCase().includes(keyword) ||
      (asset?.asset_name ?? "").toLowerCase().includes(keyword) ||
      (handover.handover_by_name ?? "").toLowerCase().includes(keyword) ||
      handover.custodian_name.toLowerCase().includes(keyword) ||
      handover.department_name.toLowerCase().includes(keyword);

    const matchStatus = !status || handover.status === status;

    return matchKeyword && matchStatus;
  });

  function handleReset() {
    setSearch("");
    setStatus("");
  }

  function handleReload() {
    setIsReady(false);
    setError("");
    setReloadKey((current) => current + 1);
  }

  return (
    <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-bold text-[#0F172A]">
              Danh sách phiếu bàn giao
            </h1>

            <p className="mt-1 text-sm text-[#64748B]">
              Theo dõi các phiếu bàn giao tài sản và trạng thái xác nhận tiếp nhận.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/allocations"
              className="inline-flex h-10 items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
            >
              Chọn tài sản phân bổ
            </Link>

            {hasPermission("asset.handover.create") && (
              <Link
                href="/handovers/new"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-[#2563EB] px-4 text-sm font-medium text-white hover:bg-blue-700"
              >
                <span aria-hidden="true">+</span>
                Tạo phiếu bàn giao
              </Link>
            )}
          </div>
        </div>

        <section className="rounded-lg border border-[#E2E8F0] bg-white px-5 py-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,480px)_minmax(180px,220px)_auto] md:items-center">
            <div className="relative">
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#64748B"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>

              <input
                type="text"
                aria-label="Tìm theo mã phiếu, mã tài sản, bên giao hoặc bên nhận"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Tìm theo mã phiếu, mã tài sản, bên giao hoặc bên nhận..."
                className="h-10 w-full rounded-md border border-[#CBD5E1] bg-white pl-9 pr-3 text-sm text-[#0F172A] outline-none placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <select
              aria-label="Lọc theo trạng thái phiếu bàn giao"
              value={status}
              onChange={(event) =>
                setStatus(event.target.value as TransactionStatus | "")
              }
              className="h-10 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#334155] outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="PENDING">Chờ xác nhận tiếp nhận</option>
              <option value="COMPLETED">Đã tiếp nhận</option>
              <option value="CANCELLED">Chưa tiếp nhận / Đã hủy</option>
            </select>

            {(search || status) && (
              <button
                type="button"
                onClick={handleReset}
                className="justify-self-start text-sm font-medium text-[#2563EB] hover:underline"
              >
                Đặt lại
              </button>
            )}
          </div>
        </section>

        <HandoverTable
          key={`${keyword}-${status}`}
          rows={filteredRows}
          totalCount={handovers.length}
          isReady={isReady}
          error={error}
          onReload={handleReload}
        />
    </div>
  );
}

export default function HandoversPage() {
  return (
    <AssetLayout>
      <HandoversContent />
    </AssetLayout>
  );
}
