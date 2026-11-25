
"use client";

import Link from "next/link";
import { useState } from "react";

import {
  conditionLabels,
  lifecycleLabels,
  type Asset,
  type Condition,
  type Lifecycle,
} from "./mockData";

type AssetTableProps = {
  assets: Asset[];
  pageSize?: number;
};

const conditionColors: Record<Condition, string> = {
  UNKNOWN: "bg-slate-100 text-slate-600",
  GOOD: "bg-green-100 text-green-700",
  DEGRADED: "bg-amber-100 text-amber-700",
  BROKEN: "bg-red-100 text-red-700",
};

const lifecycleColors: Record<Lifecycle, string> = {
  IN_STOCK: "bg-slate-100 text-slate-600",
  IN_USE: "bg-blue-100 text-blue-700",
  RETIRED: "bg-gray-200 text-gray-700",
  LOST: "bg-red-100 text-red-700",
};

export default function AssetTable({
  assets,
  pageSize = 10,
}: AssetTableProps) {
  const [page, setPage] = useState(1);

  // Tính số trang dựa trên số tài sản hiện có
  const totalPages = Math.max(
    1,
    Math.ceil(assets.length / pageSize)
  );

  const currentPage = Math.min(page, totalPages);

  // Lấy danh sách tài sản của trang đang xem
  const startIndex = (currentPage - 1) * pageSize;

  const visibleAssets = assets.slice(
    startIndex,
    startIndex + pageSize
  );

  const start = assets.length === 0 ? 0 : startIndex + 1;

  const end = Math.min(
    startIndex + pageSize,
    assets.length
  );

  return (
    <section className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-5">
        <h2 className="text-lg font-semibold text-[#0F172A]">
          Danh sách tài sản
        </h2>

        <span className="text-sm text-[#64748B]">
          {assets.length} tài sản
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[850px] border-collapse text-left text-sm">
          <thead className="bg-[#F1F5F9] text-[#475569]">
            <tr>
              <th className="w-[28%] px-5 py-4 font-semibold">
                Mã / Tên tài sản
              </th>

              <th className="w-[19%] px-5 py-4 font-semibold">
                Loại thiết bị
              </th>

              <th className="w-[20%] px-5 py-4 font-semibold">
                Tình trạng kỹ thuật
              </th>

              <th className="w-[22%] px-5 py-4 font-semibold">
                Trạng thái vòng đời
              </th>

              <th className="w-[11%] px-5 py-4 font-semibold">
                Thao tác
              </th>
            </tr>
          </thead>

          <tbody>
            {visibleAssets.map((asset) => (
              <tr
                key={asset.id}
                className="border-t border-[#E2E8F0] transition-colors hover:bg-slate-50"
              >
                <td className="px-5 py-4">
                  <Link
                    href={`/assets/${encodeURIComponent(asset.id)}`}
                    className="font-semibold text-[#2563EB] hover:underline"
                  >
                    {asset.asset_code}
                  </Link>

                  <p className="mt-1 break-words text-[#334155]">
                    {asset.asset_name}
                  </p>
                </td>

                <td className="px-5 py-4 text-[#334155]">
                  {asset.category_name}
                </td>

                <td className="px-5 py-4">
                  <span
                    className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${
                      conditionColors[asset.condition_status]
                    }`}
                  >
                    {conditionLabels[asset.condition_status]}
                  </span>
                </td>

                <td className="px-5 py-4">
                  <span
                    className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${
                      lifecycleColors[asset.lifecycle_status]
                    }`}
                  >
                    {lifecycleLabels[asset.lifecycle_status]}
                  </span>
                </td>

                <td className="px-5 py-4">
                  <Link
                    href={`/assets/${encodeURIComponent(asset.id)}`}
                    className="whitespace-nowrap font-medium text-[#2563EB] hover:underline"
                  >
                    Xem chi tiết
                  </Link>
                </td>
              </tr>
            ))}

            {visibleAssets.length === 0 && (
              <tr>
                <td
                  colSpan={5}
                  className="px-5 py-12 text-center text-[#64748B]"
                >
                  Không tìm thấy tài sản phù hợp.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex min-h-[76px] flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] px-5 py-4">
        <p className="text-sm text-[#64748B]">
          Hiển thị {start}–{end} trong {assets.length} tài sản
        </p>

        <nav
          aria-label="Phân trang danh sách tài sản"
          className="flex items-center gap-2"
        >
          <button
            type="button"
            onClick={() =>
              setPage((current) =>
                Math.max(1, Math.min(current, totalPages) - 1)
              )
            }
            disabled={currentPage === 1}
            aria-label="Trang trước"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-[#CBD5E1] text-[#64748B] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            ‹
          </button>

          <span
            aria-current="page"
            className="flex h-9 min-w-9 items-center justify-center rounded-md bg-[#2563EB] px-2 text-sm font-medium text-white"
          >
            {currentPage}
          </span>

          <button
            type="button"
            onClick={() =>
              setPage((current) =>
                Math.min(
                  totalPages,
                  Math.min(current, totalPages) + 1
                )
              )
            }
            disabled={currentPage === totalPages}
            aria-label="Trang sau"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-[#CBD5E1] text-[#64748B] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            ›
          </button>
        </nav>
      </div>
    </section>
  );
}
