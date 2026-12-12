"use client";

import {
  categories as defaultCategories,
  conditionLabels,
  lifecycleLabels,
  locations as defaultLocations,
  type Condition,
  type Lifecycle,
} from "./mockData";
import type {
  UICategoryOption,
  UILocationOption,
} from "@/types/asset";

export type AssetFilters = {
  search: string;
  category_id: string;
  location_id: string;
  department_id: string;
  custodian_id: string;
  condition_status: string;
  lifecycle_status: string;
};

type AssetFilterBarProps = {
  filters: AssetFilters;
  onChange: (filters: AssetFilters) => void;
  onSearch?: () => void;
  catalogCategories?: UICategoryOption[];
  catalogLocations?: UILocationOption[];
  catalogDepartments?: Array<{ id: string; name: string }>;
  catalogCustodians?: Array<{ id: string; name: string }>;
};

export const emptyAssetFilters: AssetFilters = {
  search: "",
  category_id: "",
  location_id: "",
  department_id: "",
  custodian_id: "",
  condition_status: "",
  lifecycle_status: "",
};

const departments = [
  { id: "1", name: "Kỹ thuật" },
  { id: "2", name: "Bảo vệ" },
];

const custodians = [
  { id: "1", name: "Test Engineer" },
];

const inputClass =
  "h-10 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#334155] outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100";

const labelClass =
  "mb-1.5 block text-sm font-medium text-[#334155]";

export default function AssetFilterBar({
  filters,
  onChange,
  onSearch,
  catalogCategories,
  catalogLocations,
  catalogDepartments,
  catalogCustodians,
}: AssetFilterBarProps) {
  const categories =
    catalogCategories && catalogCategories.length > 0
      ? catalogCategories
      : defaultCategories;

  const locations =
    catalogLocations && catalogLocations.length > 0
      ? catalogLocations
      : defaultLocations;

  const departmentOptions = catalogDepartments ?? departments;
  const custodianOptions = catalogCustodians ?? custodians;

  // Chỉ cập nhật trường được chọn, giữ lại các bộ lọc khác
  function updateFilter(
    field: keyof AssetFilters,
    value: string
  ) {
    onChange({
      ...filters,
      [field]: value,
    });
  }

  function handleReset() {
    onChange({ ...emptyAssetFilters });
  }

  return (
    <section
      aria-label="Bộ lọc tài sản"
      className="rounded-lg border border-[#E2E8F0] bg-white p-5"
    >
      <div className="mb-4">
        <label
          htmlFor="asset-search"
          className={labelClass}
        >
          Tìm kiếm tài sản
        </label>

        <div className="relative">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-4-4" />
          </svg>

          <input
            id="asset-search"
            type="search"
            value={filters.search}
            onChange={(event) =>
              updateFilter("search", event.target.value)
            }
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                onSearch?.();
              }
            }}
            placeholder="Tìm theo mã, tên tài sản hoặc Serial..."
            className={`${inputClass} pl-10`}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        <div>
          <label
            htmlFor="filter-category"
            className={labelClass}
          >
            Loại thiết bị
          </label>

          <select
            id="filter-category"
            value={filters.category_id}
            onChange={(event) =>
              updateFilter(
                "category_id",
                event.target.value
              )
            }
            className={inputClass}
          >
            <option value="">Tất cả loại thiết bị</option>

            {categories.map((category) => (
              <option
                key={category.id}
                value={String(category.id)}
              >
                {category.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-location"
            className={labelClass}
          >
            Vị trí
          </label>

          <select
            id="filter-location"
            value={filters.location_id}
            onChange={(event) =>
              updateFilter(
                "location_id",
                event.target.value
              )
            }
            className={inputClass}
          >
            <option value="">Tất cả vị trí</option>

            {locations.map((location) => (
              <option
                key={location.id}
                value={String(location.id)}
              >
                {location.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-department"
            className={labelClass}
          >
            Đơn vị quản lý
          </label>

          <select
            id="filter-department"
            value={filters.department_id}
            onChange={(event) =>
              updateFilter(
                "department_id",
                event.target.value
              )
            }
            className={inputClass}
          >
            <option value="">Tất cả đơn vị</option>

            {departmentOptions.map((department) => (
              <option
                key={department.id}
                value={department.id}
              >
                {department.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-custodian"
            className={labelClass}
          >
            Người phụ trách
          </label>

          <select
            id="filter-custodian"
            value={filters.custodian_id}
            onChange={(event) =>
              updateFilter(
                "custodian_id",
                event.target.value
              )
            }
            className={inputClass}
          >
            <option value="">
              Tất cả người phụ trách
            </option>

            {custodianOptions.map((custodian) => (
              <option
                key={custodian.id}
                value={custodian.id}
              >
                {custodian.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-condition"
            className={labelClass}
          >
            Tình trạng kỹ thuật
          </label>

          <select
            id="filter-condition"
            value={filters.condition_status}
            onChange={(event) =>
              updateFilter(
                "condition_status",
                event.target.value
              )
            }
            className={inputClass}
          >
            <option value="">Tất cả tình trạng</option>

            {(
              Object.entries(conditionLabels) as [
                Condition,
                string,
              ][]
            ).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-lifecycle"
            className={labelClass}
          >
            Trạng thái vòng đời
          </label>

          <select
            id="filter-lifecycle"
            value={filters.lifecycle_status}
            onChange={(event) =>
              updateFilter(
                "lifecycle_status",
                event.target.value
              )
            }
            className={inputClass}
          >
            <option value="">
              Tất cả trạng thái vòng đời
            </option>

            {(
              Object.entries(lifecycleLabels) as [
                Lifecycle,
                string,
              ][]
            ).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <button
          type="button"
          onClick={handleReset}
          className="h-10 rounded-md border border-[#CBD5E1] bg-white px-5 text-sm font-medium text-[#334155] hover:bg-slate-50"
        >
          Đặt lại
        </button>

        <button
          type="button"
          onClick={() => onSearch?.()}
          className="h-10 rounded-md bg-[#2563EB] px-6 text-sm font-medium text-white hover:bg-blue-700"
        >
          Tìm kiếm
        </button>
      </div>
    </section>
  );
}
