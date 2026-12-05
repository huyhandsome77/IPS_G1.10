
"use client";

import type { FormEvent } from "react";

export type HandoverFilters = {
  search: string;
  status: string;
};

export const emptyHandoverFilters: HandoverFilters = {
  search: "",
  status: "",
};

type HandoverFilterBarProps = {
  filters: HandoverFilters;
  onChange: (filters: HandoverFilters) => void;
  onSearch: () => void;
  onReset: () => void;
};

const inputClass =
  "h-9 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#334155] outline-none placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100";

export default function HandoverFilterBar({
  filters,
  onChange,
  onSearch,
  onReset,
}: HandoverFilterBarProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSearch();
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-lg border border-[#E2E8F0] bg-white p-5"
    >
      <div className="grid grid-cols-2 gap-5 max-md:grid-cols-1">
        <input
          type="search"
          aria-label="Tìm theo mã phiếu hoặc mã tài sản"
          placeholder="Tìm theo mã phiếu hoặc mã tài sản"
          value={filters.search}
          onChange={(event) =>
            onChange({
              ...filters,
              search: event.target.value,
            })
          }
          className={inputClass}
        />

        <select
          aria-label="Trạng thái phiếu bàn giao"
          value={filters.status}
          onChange={(event) =>
            onChange({
              ...filters,
              status: event.target.value,
            })
          }
          className={inputClass}
        >
          <option value="">Tất cả trạng thái</option>
          <option value="PENDING">Chờ tiếp nhận</option>
          <option value="RECEIVED">Đã tiếp nhận</option>
          <option value="NOT_RECEIVED">Chưa tiếp nhận</option>
          <option value="CANCELLED">Đã hủy</option>
        </select>
      </div>

      <div className="mt-4 flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onReset}
          className="inline-flex h-8 min-w-[120px] items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#475569] hover:bg-slate-50"
        >
          Đặt lại
        </button>

        <button
          type="submit"
          className="inline-flex h-8 min-w-[112px] items-center justify-center rounded-lg bg-[#2563EB] px-4 text-sm font-medium text-white hover:bg-blue-700"
        >
          Tìm kiếm
        </button>
      </div>
    </form>
  );
}
