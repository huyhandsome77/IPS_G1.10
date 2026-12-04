"use client";

export type AllocationFilters = {
  search: string;
  category_id: string;
  location_id: string;
  department_id: string;
  custodian_id: string;
  eligibility: string;
};

type FilterOption = {
  value: string;
  label: string;
};

type AllocationFilterBarProps = {
  filters: AllocationFilters;
  onChange: (filters: AllocationFilters) => void;
  onSearch: () => void;
  categories: FilterOption[];
  locations: FilterOption[];
  departments: FilterOption[];
  custodians: FilterOption[];
};

export const emptyAllocationFilters: AllocationFilters = {
  search: "",
  category_id: "",
  location_id: "",
  department_id: "",
  custodian_id: "",
  eligibility: "",
};

const inputClass =
  "h-8 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#334155] outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100";

export default function AllocationFilterBar({
  filters,
  onChange,
  onSearch,
  categories,
  locations,
  departments,
  custodians,
}: AllocationFilterBarProps) {
  function updateFilter(
    field: keyof AllocationFilters,
    value: string
  ) {
    onChange({
      ...filters,
      [field]: value,
    });
  }

  function handleReset() {
    onChange({ ...emptyAllocationFilters });
  }

  return (
    <section
      aria-label="Bộ lọc tài sản phân bổ"
      className="rounded-lg border border-[#E2E8F0] bg-white p-5"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSearch();
        }}
      >
        <div className="grid grid-cols-3 gap-x-4 gap-y-3 max-lg:grid-cols-2 max-sm:grid-cols-1">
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
              type="text"
              aria-label="Tìm kiếm tài sản"
              placeholder="Tìm theo mã, tên hoặc serial"
              value={filters.search}
              onChange={(event) =>
                updateFilter("search", event.target.value)
              }
              className={`${inputClass} pl-9`}
            />
          </div>

          <select
            aria-label="Loại thiết bị"
            value={filters.category_id}
            onChange={(event) =>
              updateFilter("category_id", event.target.value)
            }
            className={inputClass}
          >
            <option value="">Tất cả loại thiết bị</option>

            {categories.map((category) => (
              <option
                key={category.value}
                value={category.value}
              >
                {category.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Vị trí"
            value={filters.location_id}
            onChange={(event) =>
              updateFilter("location_id", event.target.value)
            }
            className={inputClass}
          >
            <option value="">Tất cả vị trí</option>

            {locations.map((location) => (
              <option
                key={location.value}
                value={location.value}
              >
                {location.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Đơn vị"
            value={filters.department_id}
            onChange={(event) =>
              updateFilter("department_id", event.target.value)
            }
            className={inputClass}
          >
            <option value="">Tất cả đơn vị</option>

            {departments.map((department) => (
              <option
                key={department.value}
                value={department.value}
              >
                {department.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Người phụ trách"
            value={filters.custodian_id}
            onChange={(event) =>
              updateFilter("custodian_id", event.target.value)
            }
            className={inputClass}
          >
            <option value="">Tất cả người phụ trách</option>

            {custodians.map((custodian) => (
              <option
                key={custodian.value}
                value={custodian.value}
              >
                {custodian.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Điều kiện phân bổ"
            value={filters.eligibility}
            onChange={(event) =>
              updateFilter("eligibility", event.target.value)
            }
            className={inputClass}
          >
            <option value="">Tất cả tài sản</option>
            <option value="eligible">
              Có thể chọn phân bổ
            </option>
            <option value="ineligible">
              Không đủ điều kiện
            </option>
          </select>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex h-8 min-w-[120px] items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
            >
              Đặt lại
            </button>

            <button
              type="submit"
              className="inline-flex h-8 min-w-[112px] items-center justify-center rounded-md bg-[#2563EB] px-4 text-sm font-medium text-white hover:bg-blue-700"
            >
              Tìm kiếm
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}