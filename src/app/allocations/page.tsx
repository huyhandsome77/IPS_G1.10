"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

import AssetLayout from "@/components/assets/AssetLayout";

import AllocationFilterBar, {
  emptyAllocationFilters,
  type AllocationFilters,
} from "@/components/allocations/AllocationFilterBar";

import AllocationTable, {
  canSelectAsset,
} from "@/components/allocations/AllocationTable";

import { fetchAssetsList } from "@/lib/api/assets";

import type { UIAsset } from "@/types/asset";

function areFiltersEmpty(filters: AllocationFilters): boolean {
  return Object.values(filters).every((value) => value === "");
}

// Lấy danh mục bộ lọc từ dữ liệu tài sản
function getFilterOptions(
  assets: UIAsset[],
  idField: keyof UIAsset,
  nameField: keyof UIAsset
) {
  const options = new Map<string, string>();

  assets.forEach((asset) => {
    const id = asset[idField];
    const name = asset[nameField];

    if (
      id !== null &&
      id !== undefined &&
      typeof name === "string" &&
      name.trim()
    ) {
      options.set(String(id), name);
    }
  });

  return Array.from(options, ([value, label]) => ({
    value,
    label,
  })).sort((a, b) => a.label.localeCompare(b.label, "vi"));
}

export default function AllocationsPage() {
  const [assets, setAssets] = useState<UIAsset[]>([]);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [filters, setFilters] = useState<AllocationFilters>({
    ...emptyAllocationFilters,
  });

  const [appliedFilters, setAppliedFilters] =
    useState<AllocationFilters>({
      ...emptyAllocationFilters,
    });

  const [tableKey, setTableKey] = useState(0);

  useEffect(() => {
    let isMounted = true;

    async function loadAssets() {
      try {
        const apiAssets = await fetchAssetsList();

        if (!isMounted) return;

        setAssets(apiAssets);
        setError("");
      } catch {
        if (!isMounted) return;

        setAssets([]);
        setError(
          "Không thể tải danh sách tài sản. Vui lòng thử lại."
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

  function handleFilterChange(nextFilters: AllocationFilters) {
    setFilters(nextFilters);

    // Đặt lại danh sách và phân trang khi xóa bộ lọc
    if (areFiltersEmpty(nextFilters)) {
      setAppliedFilters({ ...emptyAllocationFilters });
      setTableKey((current) => current + 1);
    }
  }

  function handleSearch() {
    setAppliedFilters({ ...filters });
    setTableKey((current) => current + 1);
  }

  function handleReload() {
    setIsReady(false);
    setError("");
    setReloadKey((current) => current + 1);
  }

  const categories = useMemo(
    () => getFilterOptions(assets, "category_id", "category_name"),
    [assets]
  );

  const locations = useMemo(
    () => getFilterOptions(assets, "location_id", "location_name"),
    [assets]
  );

  const departments = useMemo(
    () => getFilterOptions(assets, "department_id", "department_name"),
    [assets]
  );

  const custodians = useMemo(
    () => getFilterOptions(assets, "custodian_id", "custodian_name"),
    [assets]
  );

  const keyword = appliedFilters.search.trim().toLowerCase();

  // Dùng chung điều kiện phân bổ với nút thao tác trong bảng
  const filteredAssets = assets.filter((asset) => {
    const matchesSearch =
      !keyword ||
      asset.asset_code.toLowerCase().includes(keyword) ||
      asset.asset_name.toLowerCase().includes(keyword) ||
      (asset.serial_number ?? "").toLowerCase().includes(keyword);

    const matchesCategory =
      !appliedFilters.category_id ||
      String(asset.category_id) === appliedFilters.category_id;

    const matchesLocation =
      !appliedFilters.location_id ||
      String(asset.location_id) === appliedFilters.location_id;

    const matchesDepartment =
      !appliedFilters.department_id ||
      String(asset.department_id) === appliedFilters.department_id;

    const matchesCustodian =
      !appliedFilters.custodian_id ||
      String(asset.custodian_id) === appliedFilters.custodian_id;

    if (
      !matchesSearch ||
      !matchesCategory ||
      !matchesLocation ||
      !matchesDepartment ||
      !matchesCustodian
    ) {
      return false;
    }

    if (!appliedFilters.eligibility) {
      return true;
    }

    const isEligible = canSelectAsset(asset);

    return appliedFilters.eligibility === "eligible"
      ? isEligible
      : !isEligible;
  });

  return (
    <AssetLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-bold text-[#0F172A]">
              Chọn tài sản phân bổ
            </h1>

            <p className="mt-1 text-sm text-[#64748B]">
              Chọn một hồ sơ tài sản đủ điều kiện để
              bắt đầu phân bổ.
            </p>
          </div>

          <Link
            href="/handovers"
            className="inline-flex h-10 items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-3 text-sm font-medium text-[#334155] hover:bg-slate-50"
          >
            Danh sách phiếu bàn giao
          </Link>
        </div>

        <AllocationFilterBar
          filters={filters}
          onChange={handleFilterChange}
          onSearch={handleSearch}
          categories={categories}
          locations={locations}
          departments={departments}
          custodians={custodians}
        />

        {!isReady ? (
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
            Đang tải danh sách tài sản...
          </div>
        ) : error ? (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-white p-8 text-center"
          >
            <p className="text-sm text-red-600">
              {error}
            </p>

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
            key={tableKey}
            assets={filteredAssets}
            pageSize={10}
          />
        )}
      </div>
    </AssetLayout>
  );
}
