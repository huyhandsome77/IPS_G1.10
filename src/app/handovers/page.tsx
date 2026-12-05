
"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";

import AssetLayout from "@/components/assets/AssetLayout";

import HandoverFilterBar, {
  emptyHandoverFilters,
  type HandoverFilters,
} from "@/components/handovers/HandoverFilterBar";

import HandoverTable, {
  type HandoverRow,
} from "@/components/handovers/HandoverTable";

import {
  getHandovers,
  getHandoverCode,
} from "@/components/allocations/mockData";

import { fetchAssetsList } from "@/lib/api/assets";

function HandoversContent() {
  const [rows, setRows] = useState<HandoverRow[]>([]);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [filters, setFilters] = useState<HandoverFilters>({
    ...emptyHandoverFilters,
  });

  const [appliedFilters, setAppliedFilters] =
    useState<HandoverFilters>({
      ...emptyHandoverFilters,
    });

  const [tableKey, setTableKey] = useState(0);

  useEffect(() => {
    let isMounted = true;

    async function loadHandovers() {
      try {
        const assets = await fetchAssetsList();
        const handovers = getHandovers();

        const assetMap = new Map(
          assets.map((asset) => [asset.id, asset])
        );

        // Ghép phiếu demo với thông tin tài sản từ API
        const result = handovers.map((handover) => ({
          handover,
          asset: assetMap.get(handover.asset_id),
        }));

        if (!isMounted) return;

        setRows(result);
        setError("");
      } catch {
        if (!isMounted) return;

        setRows([]);
        setError(
          "Không thể tải danh sách phiếu bàn giao. Vui lòng thử lại."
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

  function handleSearch() {
    setAppliedFilters({ ...filters });
    setTableKey((current) => current + 1);
  }

  function handleReset() {
    setFilters({ ...emptyHandoverFilters });
    setAppliedFilters({ ...emptyHandoverFilters });
    setTableKey((current) => current + 1);
  }

  function handleReload() {
    setIsReady(false);
    setError("");
    setReloadKey((current) => current + 1);
  }

  const keyword = appliedFilters.search.trim().toLowerCase();

  const filteredRows = rows.filter(({ handover, asset }) => {
    const matchesSearch =
      !keyword ||
      getHandoverCode(handover).toLowerCase().includes(keyword) ||
      handover.allocation_code.toLowerCase().includes(keyword) ||
      (asset?.asset_code ?? "").toLowerCase().includes(keyword);

    let matchesStatus = true;

    switch (appliedFilters.status) {
      case "PENDING":
        matchesStatus = handover.status === "PENDING";
        break;

      case "RECEIVED":
        matchesStatus = handover.receipt_result === "RECEIVED";
        break;

      case "NOT_RECEIVED":
        matchesStatus = handover.receipt_result === "NOT_RECEIVED";
        break;

      case "CANCELLED":
        matchesStatus =
          handover.status === "CANCELLED" &&
          handover.receipt_result !== "NOT_RECEIVED";
        break;
    }

    return matchesSearch && matchesStatus;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Phiếu bàn giao tài sản
          </h1>

          <p className="mt-1 text-sm text-[#64748B]">
            Quản lý phiếu bàn giao và theo dõi kết quả tiếp nhận.
          </p>
        </div>

        <Link
          href="/handovers/new"
          className="inline-flex h-11 min-w-[190px] items-center justify-center rounded-lg bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700"
        >
          Tạo phiếu bàn giao
        </Link>
      </div>

      <HandoverFilterBar
        filters={filters}
        onChange={setFilters}
        onSearch={handleSearch}
        onReset={handleReset}
      />

      <HandoverTable
        key={tableKey}
        rows={filteredRows}
        totalCount={rows.length}
        pageSize={10}
        isReady={isReady}
        error={error}
        onReload={handleReload}
      />
    </div>
  );
}

export default function HandoversPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
          Đang tải danh sách phiếu bàn giao...
        </div>
      }
    >
      <AssetLayout>
        <HandoversContent />
      </AssetLayout>
    </Suspense>
  );
}
