"use client";

import Link from "next/link";
import { useState } from "react";

import {
  getHandoverCode,
  getTransactionStatusLabel,
  type Handover,
  type TransactionStatus,
} from "@/components/allocations/mockData";

import type { UIAsset } from "@/types/asset";

export type HandoverRow = {
  handover: Handover;
  asset: UIAsset | undefined;
};

type HandoverTableProps = {
  rows: HandoverRow[];
  totalCount: number;
  pageSize?: number;
  isReady: boolean;
  error: string;
  onReload: () => void;
};

const statusColors: Record<TransactionStatus, string> = {
  DRAFT: "bg-amber-100 text-amber-700",
  PENDING: "bg-amber-100 text-amber-700",
  COMPLETED: "bg-green-100 text-green-700",
  CANCELLED: "bg-red-100 text-red-700",
};

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export default function HandoverTable({
  rows,
  totalCount,
  pageSize = 10,
  isReady,
  error,
  onReload,
}: HandoverTableProps) {
  const [page, setPage] = useState(1);

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, totalPages);

  const startIndex = (currentPage - 1) * pageSize;
  const visibleRows = rows.slice(startIndex, startIndex + pageSize);

  const start = rows.length === 0 ? 0 : startIndex + 1;
  const end = Math.min(startIndex + pageSize, rows.length);

  return (
    <section className="flex min-h-[569px] flex-col overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <h2 className="text-base font-medium text-[#0F172A]">
          Danh sách phiếu bàn giao
        </h2>

        <span className="text-[13px] text-[#64748B]">
          Tổng cộng {totalCount} phiếu
        </span>
      </div>

      {!isReady ? (
        <div className="flex flex-1 items-center justify-center p-8 text-sm text-[#64748B]">
          Đang tải danh sách phiếu bàn giao...
        </div>
      ) : error ? (
        <div
          role="alert"
          className="flex flex-1 flex-col items-center justify-center p-8 text-center"
        >
          <p className="text-sm text-red-600">
            {error}
          </p>

          <button
            type="button"
            onClick={onReload}
            className="mt-4 rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Thử lại
          </button>
        </div>
      ) : (
        <>
          <div className="flex-1 overflow-x-auto">
            <table className="w-full min-w-[1000px] border-collapse text-left text-sm">
              <thead className="bg-[#F1F5F9] text-[#475569]">
                <tr>
                  <th className="w-[12%] px-5 py-3 font-semibold">
                    Mã phiếu
                  </th>

                  <th className="w-[16%] px-5 py-3 font-semibold">
                    Tài sản
                  </th>

                  <th className="w-[12%] px-5 py-3 font-semibold">
                    Bên giao
                  </th>

                  <th className="w-[13%] px-5 py-3 font-semibold">
                    Bên nhận
                  </th>

                  <th className="w-[12%] px-5 py-3 font-semibold">
                    Ngày lập
                  </th>

                  <th className="w-[19%] px-5 py-3 font-semibold">
                    Trạng thái
                  </th>

                  <th className="w-[16%] px-5 py-3 font-semibold">
                    Thao tác
                  </th>
                </tr>
              </thead>

              <tbody>
                {visibleRows.map(({ handover, asset }) => {
                  const detailUrl =
                    `/handovers/${encodeURIComponent(handover.id)}`;

                  const isPending = handover.status === "PENDING";

                  return (
                    <tr
                      key={handover.id}
                      className="border-b border-[#E2E8F0] transition-colors hover:bg-slate-50"
                    >
                      <td className="px-5 py-3">
                        <Link
                          href={detailUrl}
                          className="whitespace-nowrap font-semibold text-[#2563EB] hover:underline"
                        >
                          {getHandoverCode(handover)}
                        </Link>
                      </td>

                      <td className="px-5 py-3 text-[#334155]">
                        {asset ? (
                          <>
                            <Link
                              href={`/assets/${encodeURIComponent(asset.id)}`}
                              className="font-medium text-[#334155] hover:text-[#2563EB] hover:underline"
                            >
                              {asset.asset_code}
                            </Link>

                            <p className="mt-1 break-words text-xs text-[#64748B]">
                              {asset.asset_name}
                            </p>
                          </>
                        ) : (
                          <span className="text-[#64748B]">
                            Không tìm thấy tài sản
                          </span>
                        )}
                      </td>

                      <td className="px-5 py-3 text-[#334155]">
                        {handover.handover_by_name || "—"}
                      </td>

                      <td className="px-5 py-3 text-[#334155]">
                        {handover.target_type === "DEPARTMENT" ? (
                          <>
                            <p>
                              {handover.department_name || "—"}
                            </p>

                            <p className="mt-1 text-xs text-[#64748B]">
                              {handover.custodian_name || "—"}
                            </p>
                          </>
                        ) : (
                          handover.custodian_name || "—"
                        )}
                      </td>

                      <td className="whitespace-nowrap px-5 py-3 text-[#334155]">
                        {formatDate(
                          handover.handover_at || handover.created_at
                        )}
                      </td>

                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${
                            handover.receipt_result === "NOT_RECEIVED"
                              ? "bg-red-100 text-red-700"
                              : statusColors[handover.status]
                          }`}
                        >
                          {getTransactionStatusLabel(handover)}
                        </span>
                      </td>

                      <td className="px-5 py-3">
                        <Link
                          href={detailUrl}
                          className={`inline-flex h-8 min-w-[120px] items-center justify-center whitespace-nowrap rounded-md px-3 text-sm font-medium ${
                            isPending
                              ? "bg-[#2563EB] text-white hover:bg-blue-700"
                              : "border border-[#CBD5E1] bg-white text-[#334155] hover:bg-slate-50"
                          }`}
                        >
                          {isPending ? "Xác nhận" : "Xem chi tiết"}
                        </Link>
                      </td>
                    </tr>
                  );
                })}

                {visibleRows.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-5 py-16 text-center text-sm text-[#64748B]"
                    >
                      {totalCount === 0
                        ? "Chưa có phiếu bàn giao nào."
                        : "Không tìm thấy phiếu bàn giao phù hợp."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex min-h-[60px] flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] px-5 py-3">
            <p className="text-sm text-[#64748B]">
              Hiển thị {start}–{end} trong {rows.length} phiếu
            </p>

            <nav
              aria-label="Phân trang danh sách phiếu bàn giao"
              className="flex items-center gap-1.5"
            >
              <button
                type="button"
                aria-label="Trang trước"
                disabled={currentPage === 1}
                onClick={() =>
                  setPage(Math.max(1, currentPage - 1))
                }
                className="flex h-8 w-8 items-center justify-center rounded-md border border-[#CBD5E1] text-[#64748B] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                ‹
              </button>

              <span
                aria-current="page"
                className="flex h-8 min-w-8 items-center justify-center rounded-md bg-[#2563EB] px-2 text-sm font-medium text-white"
              >
                {currentPage}
              </span>

              <button
                type="button"
                aria-label="Trang sau"
                disabled={currentPage === totalPages}
                onClick={() =>
                  setPage(Math.min(totalPages, currentPage + 1))
                }
                className="flex h-8 w-8 items-center justify-center rounded-md border border-[#CBD5E1] text-[#64748B] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                ›
              </button>
            </nav>
          </div>
        </>
      )}
    </section>
  );
}
