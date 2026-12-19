"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Eye,
  Printer,
  QrCode,
  RefreshCw,
  ScanLine,
  Search,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import Pagination from "@/components/common/Pagination";
import Preview from "@/components/qr/Preview";
import {
  filterQRAssets,
  getQRAssets,
  getQRErrorMessage,
} from "@/components/qr/qrRepository";
import type { QRAsset, QRFilter } from "@/components/qr/qrTypes";

const PAGE_SIZE = 10;

const initialFilter: QRFilter = {
  keyword: "",
  category: "",
  status: "",
};

const statusLabels: Record<string, string> = {
  IN_STOCK: "Chưa phân bổ",
  IN_USE: "Đang sử dụng",
  RETIRED: "Ngừng sử dụng",
  LOST: "Thất lạc",
};

const statusColors: Record<string, string> = {
  IN_STOCK: "bg-slate-100 text-slate-600",
  IN_USE: "bg-blue-100 text-blue-700",
  RETIRED: "bg-gray-200 text-gray-700",
  LOST: "bg-red-100 text-red-700",
};

function QRManagementContent() {
  const [filter, setFilter] = useState<QRFilter>({
    ...initialFilter,
  });

  const [appliedFilter, setAppliedFilter] = useState<QRFilter>({
    ...initialFilter,
  });

  const [allAssets, setAllAssets] = useState<QRAsset[]>([]);
  const [selectedAsset, setSelectedAsset] = useState<QRAsset | null>(null);
  const [printAsset, setPrintAsset] = useState<QRAsset | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function loadAssets() {
      setLoading(true);
      setError("");

      try {
        const result = await getQRAssets();

        if (!cancelled) {
          setAllAssets(result);
        }
      } catch (err) {
        if (!cancelled) {
          setAllAssets([]);
          setError(getQRErrorMessage(err));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadAssets();

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const groups = useMemo(
    () =>
      [
        ...new Set(
          allAssets.map((asset) => asset.parent_category).filter(Boolean)
        ),
      ].sort((a, b) => a.localeCompare(b, "vi")),
    [allAssets]
  );

  const assets = useMemo(
    () => filterQRAssets(allAssets, appliedFilter),
    [allAssets, appliedFilter]
  );

  const handleClosePrint = useCallback(() => {
    setPrintAsset(null);
  }, []);

  function handleSearch() {
    setPage(1);
    setAppliedFilter({ ...filter });
  }

  function handleReset() {
    setPage(1);
    setFilter({ ...initialFilter });
    setAppliedFilter({ ...initialFilter });
  }

  const totalPages = Math.max(1, Math.ceil(assets.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * PAGE_SIZE;

  const visibleAssets = assets.slice(startIndex, startIndex + PAGE_SIZE);
  const start = assets.length === 0 ? 0 : startIndex + 1;
  const end = Math.min(startIndex + PAGE_SIZE, assets.length);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Quản lý mã QR tài sản
          </h1>

          <p className="mt-1 text-sm text-[#64748B]">
            Tra cứu, xem, tải và in tem QR cố định cho tài sản trong phạm vi
            quản lý.
          </p>
        </div>

        <Link
          href="/qr/scan"
          className="inline-flex h-10 min-w-[170px] items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 text-sm font-medium text-white hover:bg-blue-700"
        >
          <ScanLine size={17} />
          Quét mã QR
        </Link>
      </div>

      <section className="rounded-lg border border-[#E2E8F0] bg-white p-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]"
            />

            <input
              id="qr-keyword"
              aria-label="Tìm kiếm tài sản"
              value={filter.keyword}
              onChange={(event) =>
                setFilter((current) => ({
                  ...current,
                  keyword: event.target.value,
                }))
              }
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  handleSearch();
                }
              }}
              placeholder="Tìm mã, tên hoặc số serial tài sản..."
              className="h-9 w-full rounded-md border border-[#CBD5E1] bg-white pl-9 pr-3 text-sm outline-none focus:border-[#2563EB]"
            />
          </div>

          <select
            id="qr-category"
            aria-label="Nhóm tài sản"
            value={filter.category}
            onChange={(event) =>
              setFilter((current) => ({
                ...current,
                category: event.target.value,
              }))
            }
            className="h-9 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#334155] outline-none focus:border-[#2563EB] lg:w-[220px]"
          >
            <option value="">Tất cả nhóm tài sản</option>

            {groups.map((group) => (
              <option key={group} value={group}>
                {group}
              </option>
            ))}
          </select>

          <select
            id="qr-status"
            aria-label="Trạng thái vòng đời"
            value={filter.status}
            onChange={(event) =>
              setFilter((current) => ({
                ...current,
                status: event.target.value as QRFilter["status"],
              }))
            }
            className="h-9 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#334155] outline-none focus:border-[#2563EB] lg:w-[200px]"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="IN_STOCK">Chưa phân bổ</option>
            <option value="IN_USE">Đang sử dụng</option>
            <option value="RETIRED">Ngừng sử dụng</option>
            <option value="LOST">Thất lạc</option>
          </select>

          <div className="flex shrink-0 items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleReset}
              title="Đặt lại bộ lọc"
              aria-label="Đặt lại bộ lọc"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#CBD5E1] bg-white text-[#475569] hover:bg-slate-50"
            >
              <RefreshCw size={16} />
            </button>

            <button
              type="button"
              onClick={handleSearch}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-[#2563EB] px-4 text-sm font-medium text-white hover:bg-blue-700"
            >
              <Search size={16} />
              Tìm kiếm
            </button>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <h2 className="text-lg font-semibold text-[#0F172A]">
            Danh sách tài sản
          </h2>

          <span className="inline-flex items-center gap-2 text-sm text-[#64748B]">
            <QrCode size={16} />
            {assets.length} tài sản
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[800px] border-collapse text-left text-sm">
            <thead className="bg-[#F1F5F9] text-[#475569]">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Mã / Tên tài sản</th>
                <th className="px-5 py-3.5 font-semibold">Loại thiết bị</th>
                <th className="px-5 py-3.5 font-semibold">
                  Trạng thái vòng đời
                </th>
                <th className="px-5 py-3.5 text-right font-semibold">
                  Thao tác
                </th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-5 py-10 text-center text-[#64748B]"
                  >
                    Đang tải danh sách tài sản...
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td
                    colSpan={4}
                    role="alert"
                    className="px-5 py-10 text-center text-red-600"
                  >
                    <p>{error}</p>
                    <button
                      type="button"
                      onClick={() => setReloadKey((k) => k + 1)}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-3.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                    >
                      <RefreshCw size={13} />
                      Thử lại
                    </button>
                  </td>
                </tr>
              ) : visibleAssets.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-5 py-10 text-center text-[#64748B]"
                  >
                    Không tìm thấy tài sản phù hợp.
                  </td>
                </tr>
              ) : (
                visibleAssets.map((asset) => (
                  <tr
                    key={asset.id}
                    className="border-t border-[#E2E8F0] transition-colors hover:bg-slate-50"
                  >
                    <td className="px-5 py-3.5">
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

                    <td className="px-5 py-3.5 text-[#334155]">
                      {asset.category_name || asset.parent_category}
                    </td>

                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${
                          statusColors[asset.lifecycle_status] ||
                          "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {statusLabels[asset.lifecycle_status] ||
                          asset.lifecycle_status}
                      </span>
                    </td>

                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedAsset(asset)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] px-3 py-2 text-xs font-medium text-[#334155] hover:bg-slate-50"
                        >
                          <Eye size={15} />
                          Xem QR
                        </button>

                        <button
                          type="button"
                          onClick={() => setPrintAsset(asset)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-700 hover:bg-blue-100"
                        >
                          <Printer size={15} />
                          In tem
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] px-4 py-3">
          <p className="text-xs text-[#64748B]">
            Hiển thị {start}–{end} trong {assets.length} tài sản
          </p>

          <Pagination
            ariaLabel="Phân trang danh sách QR"
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </div>
      </section>

      {selectedAsset && (
        <Preview
          asset={selectedAsset}
          onClose={() => setSelectedAsset(null)}
        />
      )}

      {printAsset && (
        <Preview
          asset={printAsset}
          printImmediately
          onClose={handleClosePrint}
        />
      )}
    </div>
  );
}

export default function QRPage() {
  return (
    <AssetLayout>
      <QRManagementContent />
    </AssetLayout>
  );
}
