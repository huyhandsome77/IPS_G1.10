"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import AssetLayout from "@/components/assets/AssetLayout";
import AllocationTable, {
  canSelectAsset,
} from "@/components/allocations/AllocationTable";

import { fetchAssetsList } from "@/lib/api/assets";
import { fetchEligibleAssets } from "@/lib/api/allocations";

import type { UIAsset } from "@/types/asset";

function AllocationsContent() {
  const [assets, setAssets] = useState<UIAsset[]>([]);
  const [eligibleAssetIds, setEligibleAssetIds] = useState<Set<string>>(
    () => new Set()
  );
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [search, setSearch] = useState("");
  const [eligibleOnly, setEligibleOnly] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function loadAssets() {
      try {
        const [data, eligibleResult] = await Promise.all([
          fetchAssetsList(),
          fetchEligibleAssets({ limit: 100 }),
        ]);

        if (!isMounted) return;

        setAssets(data);
        setEligibleAssetIds(
          new Set(eligibleResult.data.map((item) => item.id))
        );
        setError("");
      } catch (err) {
        if (!isMounted) return;

        setError(
          err instanceof Error
            ? err.message
            : "Không thể tải danh sách tài sản từ máy chủ."
        );
      } finally {
        if (isMounted) {
          setIsReady(true);
        }
      }
    }

    loadAssets();

    return () => {
      isMounted = false;
    };
  }, [reloadKey]);

  const keyword = search.trim().toLowerCase();

  const filteredAssets = assets.filter((asset) => {
    const matchKeyword =
      !keyword ||
      asset.asset_code.toLowerCase().includes(keyword) ||
      asset.asset_name.toLowerCase().includes(keyword) ||
      (asset.serial_number ?? "").toLowerCase().includes(keyword);

    const matchEligible =
      !eligibleOnly || canSelectAsset(asset, eligibleAssetIds);

    return matchKeyword && matchEligible;
  });

  function handleReset() {
    setSearch("");
    setEligibleOnly(false);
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
              Chọn tài sản phân bổ
            </h1>

            <p className="mt-1 text-sm text-[#64748B]">
              Chọn tài sản đủ điều kiện để tạo phân bổ.
            </p>
          </div>

          <Link
            href="/handovers"
            className="inline-flex h-10 items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
          >
            Danh sách phiếu bàn giao
          </Link>
        </div>

        <section className="rounded-lg border border-[#E2E8F0] bg-white px-5 py-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,480px)_auto] lg:items-center lg:justify-between">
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
                aria-label="Tìm theo mã tài sản, tên tài sản hoặc số serial"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Tìm theo mã tài sản, tên tài sản hoặc số serial..."
                className="h-10 w-full rounded-md border border-[#CBD5E1] bg-white pl-9 pr-3 text-sm text-[#0F172A] outline-none placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-[#334155]">
                <input
                  type="checkbox"
                  checked={eligibleOnly}
                  onChange={(event) =>
                    setEligibleOnly(event.target.checked)
                  }
                  className="h-4 w-4 rounded border-[#CBD5E1] accent-[#2563EB]"
                />

                Chỉ hiển thị tài sản đủ điều kiện phân bổ
              </label>

              {(search || eligibleOnly) && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="text-sm font-medium text-[#2563EB] hover:underline"
                >
                  Đặt lại
                </button>
              )}
            </div>
          </div>
        </section>

        {!isReady ? (
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
            Đang tải danh sách tài sản...
          </div>
        ) : error ? (
          <div
            role="alert"
            className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center"
          >
            <p className="text-sm text-red-600">{error}</p>

            <button
              type="button"
              onClick={handleReload}
              className="mt-4 rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              Thử lại
            </button>
          </div>
        ) : (
          <AllocationTable
            key={`${keyword}-${eligibleOnly}`}
            assets={filteredAssets}
            eligibleAssetIds={eligibleAssetIds}
          />
        )}
    </div>
  );
}

export default function AllocationsPage() {
  return (
    <AssetLayout>
      <AllocationsContent />
    </AssetLayout>
  );
}
