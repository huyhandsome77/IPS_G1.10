
"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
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

const STORAGE_KEY = "g1go24_demo_assets";

// Dữ liệu đơn vị và người phụ trách dùng cho bản demo
const departmentNames: Record<string, string> = {
  "1": "Kỹ thuật",
  "2": "Bảo vệ",
};

const custodianNames: Record<string, string> = {
  "1": "Người phụ trách",
};

// Đăng ký sự kiện để cập nhật dữ liệu khi cần
function subscribeToAssets(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener("pageshow", onStoreChange);

  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener("pageshow", onStoreChange);
  };
}

// Lấy dữ liệu tài sản đã lưu trong phiên trình duyệt
function getAssetsSnapshot(): string | null {
  try {
    return sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

// Giá trị sử dụng khi Next.js render trên server
function getServerSnapshot(): undefined {
  return undefined;
}

// Chuyển dữ liệu đã lưu thành danh sách tài sản
function parseSavedAssets(stored: string | null): Asset[] {
  if (!stored) {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(stored);

    return Array.isArray(parsed)
      ? (parsed as Asset[])
      : [];
  } catch {
    return [];
  }
}

// Kiểm tra các trường lọc đã được xóa hết chưa
function areFiltersEmpty(filters: AssetFilters): boolean {
  return Object.values(filters).every((value) => value === "");
}

export default function AssetsPage() {
  // Đọc dữ liệu demo từ sessionStorage
  const storedAssets = useSyncExternalStore(
    subscribeToAssets,
    getAssetsSnapshot,
    getServerSnapshot
  );

  const isReady = storedAssets !== undefined;

  // Ghép dữ liệu mẫu với các tài sản đã tạo
  const assets = useMemo(() => {
    const assetMap = new Map<string, Asset>();

    initialAssets.forEach((asset) => {
      assetMap.set(asset.id, asset);
    });

    if (storedAssets !== undefined) {
      const savedAssets = parseSavedAssets(storedAssets);

      savedAssets.forEach((asset) => {
        assetMap.set(asset.id, asset);
      });
    }

    return Array.from(assetMap.values());
  }, [storedAssets]);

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
          custodianNames[appliedFilters.custodian_id];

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
  }, [assets, appliedFilters]);

  return (
    <AssetLayout>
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

          <Link
            href="/assets/new"
            className="inline-flex h-11 min-w-[190px] items-center justify-center rounded-lg bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700"
          >
            Ghi nhận tài sản
          </Link>
        </div>

        <AssetFilterBar
          filters={filters}
          onChange={handleFilterChange}
          onSearch={handleSearch}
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
    </AssetLayout>
  );
}
