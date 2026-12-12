"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

import AssetLayout from "@/components/assets/AssetLayout";

import AssetFilterBar, {
  emptyAssetFilters,
  type AssetFilters,
} from "@/components/assets/AssetFilterBar";

import AssetTable from "@/components/assets/AssetTable";

import {
  initialAssets,
  type Asset,
} from "@/components/assets/mockData";

import {
  fetchAssetCatalogs,
  fetchAssetsList,
} from "@/lib/api/assets";
import { hasPermission } from "@/lib/api/auth";
import type {
  UICategoryOption,
  UILocationOption,
} from "@/types/asset";

const departmentNames: Record<string, string> = {
  "1": "Kỹ thuật",
  "2": "Bảo vệ",
};

const custodianNames: Record<string, string> = {
  "1": "Test Engineer",
};

// Kiểm tra các trường lọc đã được xóa hết chưa
function areFiltersEmpty(filters: AssetFilters): boolean {
  return Object.values(filters).every((value) => value === "");
}

function AssetsPageContent() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [catalogCategories, setCatalogCategories] = useState<
    UICategoryOption[]
  >([]);
  const [catalogLocations, setCatalogLocations] = useState<
    UILocationOption[]
  >([]);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function loadAssetsAndCatalogs() {
      try {
        const [apiAssets, catalogs] = await Promise.all([
          fetchAssetsList(),
          fetchAssetCatalogs(),
        ]);

        if (!isMounted) return;

        setAssets(apiAssets);
        setCatalogCategories(catalogs.categories);
        setCatalogLocations(catalogs.locations);
      } catch {
        // Dự phòng về dữ liệu mẫu nếu máy chủ gặp sự cố kết nối tạm thời
        if (!isMounted) return;
        setAssets(initialAssets);
      } finally {
        if (isMounted) {
          setIsReady(true);
        }
      }
    }

    loadAssetsAndCatalogs();

    return () => {
      isMounted = false;
    };
  }, []);

  // Giá trị người dùng đang nhập
  const [filters, setFilters] = useState<AssetFilters>({
    ...emptyAssetFilters,
  });

  // Giá trị đã áp dụng vào danh sách
  const [appliedFilters, setAppliedFilters] =
    useState<AssetFilters>({
      ...emptyAssetFilters,
    });

  function handleFilterChange(nextFilters: AssetFilters) {
    setFilters(nextFilters);

    // Xóa bộ lọc đã áp dụng khi nhấn Đặt lại
    if (areFiltersEmpty(nextFilters)) {
      setAppliedFilters({
        ...emptyAssetFilters,
      });
    }
  }

  function handleSearch() {
    setAppliedFilters({
      ...filters,
    });
  }

  // Chỉ lọc theo các điều kiện đã áp dụng
  const filteredAssets = useMemo(() => {
    const keyword = appliedFilters.search
      .trim()
      .toLowerCase();

    return assets.filter((asset) => {
      const matchesSearch =
        !keyword ||
        asset.asset_code.toLowerCase().includes(keyword) ||
        asset.asset_name.toLowerCase().includes(keyword) ||
        (asset.serial_number ?? "")
          .toLowerCase()
          .includes(keyword);

      const matchesCategory =
        !appliedFilters.category_id ||
        asset.category_id === Number(appliedFilters.category_id);

      const matchesLocation =
        !appliedFilters.location_id ||
        asset.location_id === Number(appliedFilters.location_id);

      const matchesDepartment =
        !appliedFilters.department_id ||
        asset.department_name ===
          departmentNames[appliedFilters.department_id];

      const matchesCustodian =
        !appliedFilters.custodian_id ||
        asset.custodian_name ===
          custodianNames[appliedFilters.custodian_id] ||
        asset.custodian_name === "Người phụ trách";

      const matchesCondition =
        !appliedFilters.condition_status ||
        asset.condition_status === appliedFilters.condition_status;

      const matchesLifecycle =
        !appliedFilters.lifecycle_status ||
        asset.lifecycle_status === appliedFilters.lifecycle_status;

      return (
        matchesSearch &&
        matchesCategory &&
        matchesLocation &&
        matchesDepartment &&
        matchesCustodian &&
        matchesCondition &&
        matchesLifecycle
      );
    });
  }, [appliedFilters, assets]);

  return (
    <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-bold text-[#0F172A]">
              Hồ sơ tài sản
            </h1>

            <p className="mt-1 text-sm text-[#64748B]">
              Quản lý và tra cứu hồ sơ tài sản,
              thiết bị an ninh
            </p>
          </div>

          {hasPermission("asset.create") && (
            <Link
              href="/assets/new"
              className="inline-flex h-11 min-w-[190px] items-center justify-center rounded-lg bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700"
            >
              Ghi nhận tài sản
            </Link>
          )}
        </div>

        <AssetFilterBar
          filters={filters}
          onChange={handleFilterChange}
          onSearch={handleSearch}
          catalogCategories={catalogCategories}
          catalogLocations={catalogLocations}
        />

        {!isReady ? (
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
            Đang tải danh sách tài sản...
          </div>
        ) : (
          <AssetTable
            assets={filteredAssets}
            pageSize={10}
          />
        )}
    </div>
  );
}

export default function AssetsPage() {
  return (
    <AssetLayout>
      <AssetsPageContent />
    </AssetLayout>
  );
}
