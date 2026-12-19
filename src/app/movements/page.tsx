"use client";

import {
  Suspense,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";
import Pagination from "@/components/common/Pagination";
import MovementDocumentsTab from "@/components/movements/MovementDocumentsTab";
import { fetchAssetsList } from "@/lib/api/assets";
import {
  changeAssetLocationApi,
  fetchEligibleForRecovery,
  fetchEligibleForTransfer,
  fetchMovementOptions,
  hasPermission,
  type ApiOptionLocation,
} from "@/lib/api/movements";

import type {
  ConditionStatus,
  LifecycleStatus,
  UIAsset,
} from "@/types/asset";

type MovementFilter = "" | "transfer" | "recall" | "relocate";
type TabType = "assets" | "documents";

const PAGE_SIZE = 10;

const conditionLabels: Record<ConditionStatus, string> = {
  UNKNOWN: "Chưa đánh giá",
  GOOD: "Bình thường",
  DEGRADED: "Cần kiểm tra",
  BROKEN: "Hư hỏng",
};

const conditionColors: Record<ConditionStatus, string> = {
  UNKNOWN: "bg-slate-100 text-slate-600",
  GOOD: "bg-green-100 text-green-700",
  DEGRADED: "bg-amber-100 text-amber-700",
  BROKEN: "bg-red-100 text-red-700",
};

const lifecycleLabels: Record<LifecycleStatus, string> = {
  IN_STOCK: "Chưa phân bổ",
  IN_USE: "Đang sử dụng",
  RETIRED: "Ngừng sử dụng",
  LOST: "Thất lạc",
};

const lifecycleColors: Record<LifecycleStatus, string> = {
  IN_STOCK: "bg-slate-100 text-slate-600",
  IN_USE: "bg-blue-100 text-blue-700",
  RETIRED: "bg-slate-200 text-slate-700",
  LOST: "bg-red-100 text-red-700",
};

const fieldClass =
  "h-9 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-[13px] text-[#334155] outline-none focus:border-[#2563EB]";

function MovementsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const initialTab: TabType =
    searchParams.get("tab") === "documents"
      ? "documents"
      : "assets";

  const [tab, setTab] = useState<TabType>(initialTab);
  const [assets, setAssets] = useState<UIAsset[]>([]);

  const [transferEligibleIds, setTransferEligibleIds] =
    useState<Set<string>>(() => new Set());

  const [recoveryEligibleIds, setRecoveryEligibleIds] =
    useState<Set<string>>(() => new Set());

  const [relocateLocations, setRelocateLocations] = useState<
    ApiOptionLocation[]
  >([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [toast, setToast] = useState("");

  const [keyword, setKeyword] = useState("");
  const [movementFilter, setMovementFilter] =
    useState<MovementFilter>("");
  const [category, setCategory] = useState("");
  const [department, setDepartment] = useState("");
  const [location, setLocation] = useState("");
  const [page, setPage] = useState(1);

  const [relocateAsset, setRelocateAsset] =
    useState<UIAsset | null>(null);
  const [targetLocationId, setTargetLocationId] =
    useState("");
  const [relocateReason, setRelocateReason] =
    useState("");
  const [relocateConfirmed, setRelocateConfirmed] =
    useState(false);
  const [relocateError, setRelocateError] =
    useState("");
  const [isRelocating, setIsRelocating] =
    useState(false);

  useEffect(() => {
    let mounted = true;

    async function loadAll() {
      setLoading(true);
      setError("");

      try {
        const [
          assetsRes,
          transferEligRes,
          recoveryEligRes,
          locOptionsRes,
        ] = await Promise.allSettled([
          fetchAssetsList(),
          fetchEligibleForTransfer({ limit: 100 }),
          fetchEligibleForRecovery({ limit: 100 }),
          fetchMovementOptions<ApiOptionLocation>(
            "LOCATION_CHANGE",
            "locations",
            { limit: 50 }
          ),
        ]);

        if (!mounted) return;

        if (assetsRes.status === "fulfilled") {
          setAssets(assetsRes.value);
        } else {
          throw assetsRes.reason;
        }

        if (transferEligRes.status === "fulfilled") {
          setTransferEligibleIds(
            new Set(
              transferEligRes.value.data.map((a) => a.id)
            )
          );
        }

        if (recoveryEligRes.status === "fulfilled") {
          setRecoveryEligibleIds(
            new Set(
              recoveryEligRes.value.data.map((a) => a.id)
            )
          );
        }

        if (locOptionsRes.status === "fulfilled") {
          setRelocateLocations(locOptionsRes.value);
        }
      } catch (err) {
        if (!mounted) return;

        setError(
          err instanceof Error
            ? err.message
            : "Không thể tải danh sách tài sản biến động."
        );
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    void loadAll();

    return () => {
      mounted = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    if (!toast) return;

    const timer = window.setTimeout(
      () => setToast(""),
      5000
    );

    return () => window.clearTimeout(timer);
  }, [toast]);

  const categories = useMemo(
    () =>
      Array.from(
        new Set(
          assets
            .map((a) => a.category_name)
            .filter(Boolean)
        )
      ).sort(),
    [assets]
  );

  const departments = useMemo(
    () =>
      Array.from(
        new Set(
          assets
            .map((a) => a.department_name)
            .filter(
              (v): v is string => Boolean(v)
            )
        )
      ).sort(),
    [assets]
  );

  const locations = useMemo(
    () =>
      Array.from(
        new Set(
          assets
            .map((a) => a.location_name)
            .filter(
              (v): v is string => Boolean(v)
            )
        )
      ).sort(),
    [assets]
  );

  function canTransfer(asset: UIAsset) {
    return (
      hasPermission("asset.transfer.create") &&
      transferEligibleIds.has(String(asset.id))
    );
  }

  function canRecover(asset: UIAsset) {
    return (
      hasPermission("asset.recovery.create") &&
      recoveryEligibleIds.has(String(asset.id))
    );
  }

  function canRelocate(asset: UIAsset) {
    return (
      hasPermission("asset.relocation.create") &&
      (
        asset.lifecycle_status === "IN_STOCK" ||
        asset.lifecycle_status === "IN_USE"
      )
    );
  }

  const filteredAssets = useMemo(() => {
    const kw = keyword.trim().toLowerCase();

    return assets.filter((asset) => {
      const matchKw =
        !kw ||
        asset.asset_code.toLowerCase().includes(kw) ||
        asset.asset_name.toLowerCase().includes(kw) ||
        (asset.serial_number ?? "")
          .toLowerCase()
          .includes(kw) ||
        (asset.custodian_name ?? "")
          .toLowerCase()
          .includes(kw);

      const matchMovement =
        !movementFilter ||
        (
          movementFilter === "transfer" &&
          canTransfer(asset)
        ) ||
        (
          movementFilter === "recall" &&
          canRecover(asset)
        ) ||
        (
          movementFilter === "relocate" &&
          canRelocate(asset)
        );

      const matchCat =
        !category ||
        asset.category_name === category;

      const matchDept =
        !department ||
        asset.department_name === department;

      const matchLoc =
        !location ||
        asset.location_name === location;

      return (
        matchKw &&
        matchMovement &&
        matchCat &&
        matchDept &&
        matchLoc
      );
    });

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    assets,
    keyword,
    movementFilter,
    category,
    department,
    location,
    transferEligibleIds,
    recoveryEligibleIds,
  ]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredAssets.length / PAGE_SIZE)
  );

  const safePage = Math.min(
    Math.max(1, page),
    totalPages
  );

  const pageItems = filteredAssets.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  const displayStart =
    filteredAssets.length === 0
      ? 0
      : (safePage - 1) * PAGE_SIZE + 1;

  const displayEnd = Math.min(
    safePage * PAGE_SIZE,
    filteredAssets.length
  );

  function openRelocateModal(asset: UIAsset) {
    setRelocateAsset(asset);
    setTargetLocationId("");
    setRelocateReason("");
    setRelocateConfirmed(false);
    setRelocateError("");
  }

  async function handleRelocateSubmit(
    e: FormEvent
  ) {
    e.preventDefault();

    if (!relocateAsset || isRelocating) {
      return;
    }

    if (!targetLocationId) {
      setRelocateError(
        "Vui lòng chọn vị trí mới."
      );
      return;
    }

    if (
      relocateAsset.location_id !== null &&
      String(relocateAsset.location_id) ===
        String(targetLocationId)
    ) {
      setRelocateError(
        "Vị trí mới phải khác vị trí hiện tại của tài sản."
      );
      return;
    }

    if (!relocateReason.trim()) {
      setRelocateError(
        "Vui lòng nhập lý do thay đổi vị trí."
      );
      return;
    }

    if (!relocateConfirmed) {
      setRelocateError(
        "Vui lòng xác nhận đã di chuyển thiết bị thực tế và thông tin cho người phụ trách (nếu có)."
      );
      return;
    }

    setIsRelocating(true);
    setRelocateError("");

    try {
      const ticket = await changeAssetLocationApi(
        relocateAsset.asset_code,
        {
          locationId: targetLocationId,
          reason: relocateReason,
        }
      );

      setRelocateAsset(null);

      setToast(
        `Đã thay đổi vị trí tài sản ${relocateAsset.asset_code} thành công (Phiếu ${ticket.transactionCode}).`
      );

      setReloadKey((k) => k + 1);
    } catch (err) {
      setRelocateError(
        err instanceof Error
          ? err.message
          : "Không thể cập nhật vị trí tài sản."
      );
    } finally {
      setIsRelocating(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Tiêu đề */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Quản lý biến động thiết bị
          </h1>

          <p className="mt-1 text-sm text-[#64748B]">
            Thực hiện điều chuyển, thu hồi, thay đổi vị trí độc lập và theo dõi
            phiếu biến động tài sản.
          </p>
        </div>

        <Link
          href="/assets"
          className="inline-flex h-10 items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
        >
          Hồ sơ tài sản
        </Link>
      </div>

      {/* Tabs */}
      <nav className="flex flex-wrap gap-6 border-b border-[#E2E8F0]">
        <button
          type="button"
          onClick={() => setTab("assets")}
          className={`border-b-[3px] px-2 pb-3 text-sm transition-colors ${
            tab === "assets"
              ? "border-[#2563EB] font-semibold text-[#2563EB]"
              : "border-transparent text-[#64748B] hover:text-[#2563EB]"
          }`}
        >
          Danh sách tài sản biến động
        </button>

        <button
          type="button"
          onClick={() => setTab("documents")}
          className={`border-b-[3px] px-2 pb-3 text-sm transition-colors ${
            tab === "documents"
              ? "border-[#2563EB] font-semibold text-[#2563EB]"
              : "border-transparent text-[#64748B] hover:text-[#2563EB]"
          }`}
        >
          Danh sách phiếu biến động
        </button>
      </nav>

      {tab === "documents" ? (
        <MovementDocumentsTab />
      ) : (
        <>
          {/* Bộ lọc */}
          <section className="rounded-lg border border-[#E2E8F0] bg-white p-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-6">
              <input
                type="text"
                value={keyword}
                onChange={(e) => {
                  setKeyword(e.target.value);
                  setPage(1);
                }}
                placeholder="Tìm mã, tên, serial, người phụ trách..."
                className={`${fieldClass} lg:col-span-2`}
              />

              <select
                value={movementFilter}
                onChange={(e) => {
                  setMovementFilter(
                    e.target.value as MovementFilter
                  );
                  setPage(1);
                }}
                className={fieldClass}
              >
                <option value="">
                  Tất cả nghiệp vụ đủ ĐK
                </option>
                <option value="transfer">
                  Đủ ĐK Điều chuyển
                </option>
                <option value="recall">
                  Đủ ĐK Thu hồi
                </option>
                <option value="relocate">
                  Đủ ĐK Đổi vị trí
                </option>
              </select>

              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setPage(1);
                }}
                className={fieldClass}
              >
                <option value="">
                  Tất cả loại thiết bị
                </option>

                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                value={department}
                onChange={(e) => {
                  setDepartment(e.target.value);
                  setPage(1);
                }}
                className={fieldClass}
              >
                <option value="">
                  Tất cả đơn vị
                </option>

                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>

              <select
                value={location}
                onChange={(e) => {
                  setLocation(e.target.value);
                  setPage(1);
                }}
                className={fieldClass}
              >
                <option value="">
                  Tất cả vị trí
                </option>

                {locations.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>

            {(
              keyword ||
              movementFilter ||
              category ||
              department ||
              location
            ) && (
              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setKeyword("");
                    setMovementFilter("");
                    setCategory("");
                    setDepartment("");
                    setLocation("");
                    setPage(1);
                  }}
                  className="text-xs font-medium text-[#2563EB] hover:underline"
                >
                  Đặt lại bộ lọc
                </button>
              </div>
            )}
          </section>

          {/* Loading / Error */}
          {loading ? (
            <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
              Đang tải danh sách tài sản và điều kiện biến động...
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
                onClick={() =>
                  setReloadKey((k) => k + 1)
                }
                className="mt-4 rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                Thử lại
              </button>
            </div>
          ) : (
            <section className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
              {/* Tiêu đề bảng */}
              <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
                <h2 className="text-base font-semibold text-[#0F172A]">
                  Danh sách thiết bị ({filteredAssets.length})
                </h2>

                <span className="text-xs text-[#64748B]">
                  Đủ ĐK điều chuyển:{" "}
                  {transferEligibleIds.size}
                  {" · "}
                  Đủ ĐK thu hồi:{" "}
                  {recoveryEligibleIds.size}
                </span>
              </div>

              {/* Bảng */}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1040px] border-collapse text-left text-[13px]">
                  <thead className="bg-[#F1F5F9] text-[#334155]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">
                        Mã / Tên tài sản
                      </th>

                      <th className="px-4 py-3 font-semibold">
                        Đơn vị / Phụ trách
                      </th>

                      <th className="px-4 py-3 font-semibold">
                        Vị trí hiện tại
                      </th>

                      <th className="px-4 py-3 font-semibold">
                        Tình trạng
                      </th>

                      <th className="px-4 py-3 font-semibold">
                        Vòng đời
                      </th>

                      <th className="px-4 py-3 text-right font-semibold">
                        Thao tác biến động
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {pageItems.map((asset) => {
                      const transferOk =
                        canTransfer(asset);

                      const recoverOk =
                        canRecover(asset);

                      const relocateOk =
                        canRelocate(asset);

                      return (
                        <tr
                          key={asset.id}
                          className="border-b border-[#E2E8F0] hover:bg-slate-50"
                        >
                          <td className="px-4 py-3.5">
                            <Link
                              href={`/assets/${encodeURIComponent(asset.id)}`}
                              className="font-semibold text-[#2563EB] hover:underline"
                            >
                              {asset.asset_code}
                            </Link>

                            <p className="text-xs text-[#334155]">
                              {asset.asset_name}
                            </p>
                          </td>

                          <td className="px-4 py-3.5 text-[#334155]">
                            <p>
                              {asset.department_name ||
                                "Chưa phân bổ"}
                            </p>

                            <p className="text-xs text-[#64748B]">
                              {asset.custodian_name ||
                                "—"}
                            </p>
                          </td>

                          <td className="px-4 py-3.5 text-[#334155]">
                            {asset.location_name ||
                              "Chưa xác định"}
                          </td>

                          <td className="px-4 py-3.5">
                            <span
                              className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${
                                conditionColors[
                                  asset.condition_status
                                ]
                              }`}
                            >
                              {
                                conditionLabels[
                                  asset.condition_status
                                ]
                              }
                            </span>
                          </td>

                          <td className="px-4 py-3.5">
                            <span
                              className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${
                                lifecycleColors[
                                  asset.lifecycle_status
                                ]
                              }`}
                            >
                              {
                                lifecycleLabels[
                                  asset.lifecycle_status
                                ]
                              }
                            </span>
                          </td>

                          <td className="px-4 py-3.5">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={!transferOk}
                                onClick={() =>
                                  router.push(
                                    `/movements/transfers/new?assetId=${encodeURIComponent(asset.id)}`
                                  )
                                }
                                title={
                                  transferOk
                                    ? "Tạo phiếu điều chuyển"
                                    : "Tài sản không đủ điều kiện điều chuyển (cần IN_USE, không BROKEN, không có giao dịch PENDING)"
                                }
                                className="rounded-md bg-[#2563EB] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                              >
                                Điều chuyển
                              </button>

                              <button
                                type="button"
                                disabled={!recoverOk}
                                onClick={() =>
                                  router.push(
                                    `/movements/recalls/new?assetId=${encodeURIComponent(asset.id)}`
                                  )
                                }
                                title={
                                  recoverOk
                                    ? "Tạo phiếu thu hồi về kho"
                                    : "Tài sản không đủ điều kiện thu hồi (cần IN_USE, không có giao dịch PENDING)"
                                }
                                className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
                              >
                                Thu hồi
                              </button>

                              <button
                                type="button"
                                disabled={!relocateOk}
                                onClick={() =>
                                  openRelocateModal(asset)
                                }
                                title={
                                  relocateOk
                                    ? "Thay đổi vị trí độc lập"
                                    : "Chỉ hỗ trợ đổi vị trí với tài sản IN_STOCK hoặc IN_USE"
                                }
                                className="rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#334155] hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                              >
                                Đổi vị trí
                              </button>

                              <Link
                                href={`/assets/${encodeURIComponent(asset.id)}?tab=allocation-history`}
                                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-[#2563EB] hover:bg-blue-50"
                              >
                                Lịch sử
                              </Link>
                            </div>
                          </td>
                        </tr>
                      );
                    })}

                    {pageItems.length === 0 && (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-14 text-center text-sm text-[#64748B]"
                        >
                          Không tìm thấy tài sản phù hợp bộ lọc.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Phân trang đồng bộ */}
              <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] px-4 py-3">
                <span className="text-xs text-[#64748B]">
                  Hiển thị {displayStart}–{displayEnd} trong{" "}
                  {filteredAssets.length} tài sản
                </span>

                <Pagination
                  ariaLabel="Phân trang danh sách luân chuyển"
                  currentPage={safePage}
                  totalPages={totalPages}
                  onPageChange={setPage}
                />
              </div>
            </section>
          )}
        </>
      )}

      {/* Modal thay đổi vị trí */}
      {relocateAsset && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 p-4">
          <section
            role="dialog"
            aria-modal="true"
            className="w-full max-w-lg rounded-xl bg-white p-5 shadow-xl"
          >
            <div className="mb-4 flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Thay đổi vị trí tài sản
                </h2>

                <p className="mt-1 text-xs text-slate-500">
                  {relocateAsset.asset_code} –{" "}
                  {relocateAsset.asset_name}
                  {" · "}
                  Giữ nguyên đơn vị, người phụ trách và vòng đời.
                </p>
              </div>

              <button
                type="button"
                onClick={() =>
                  setRelocateAsset(null)
                }
                aria-label="Đóng"
                className="text-xl text-slate-400 hover:text-slate-700"
              >
                ×
              </button>
            </div>

            <form
              onSubmit={handleRelocateSubmit}
              className="space-y-4"
            >
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <p>
                  <span className="text-slate-500">
                    Vị trí hiện tại:
                  </span>{" "}
                  <strong>
                    {relocateAsset.location_name ||
                      "Chưa xác định"}
                  </strong>
                </p>

                <p className="mt-1">
                  <span className="text-slate-500">
                    Đơn vị / Phụ trách:
                  </span>{" "}
                  {relocateAsset.department_name ||
                    "—"}
                  {" / "}
                  {relocateAsset.custodian_name ||
                    "—"}
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">
                  Vị trí mới{" "}
                  <span className="text-red-500">
                    *
                  </span>
                </label>

                <select
                  value={targetLocationId}
                  onChange={(e) =>
                    setTargetLocationId(
                      e.target.value
                    )
                  }
                  disabled={isRelocating}
                  className={fieldClass}
                >
                  <option value="">
                    -- Chọn vị trí mới --
                  </option>

                  {relocateLocations
                    .filter(
                      (loc) =>
                        relocateAsset.location_id ===
                          null ||
                        String(loc.id) !==
                          String(
                            relocateAsset.location_id
                          )
                    )
                    .map((loc) => (
                      <option
                        key={loc.id}
                        value={loc.id}
                      >
                        {loc.locationName} (
                        {loc.locationCode})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">
                  Lý do thay đổi vị trí{" "}
                  <span className="text-red-500">
                    *
                  </span>
                </label>

                <textarea
                  rows={3}
                  maxLength={1000}
                  value={relocateReason}
                  onChange={(e) =>
                    setRelocateReason(
                      e.target.value
                    )
                  }
                  disabled={isRelocating}
                  placeholder="Nhập lý do di chuyển vị trí đặt thiết bị..."
                  className="w-full rounded-md border border-[#CBD5E1] bg-white p-3 text-sm text-[#334155] outline-none focus:border-[#2563EB]"
                />
              </div>

              <label className="flex cursor-pointer items-start gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={relocateConfirmed}
                  onChange={(e) =>
                    setRelocateConfirmed(
                      e.target.checked
                    )
                  }
                  disabled={isRelocating}
                  className="mt-0.5 h-4 w-4 accent-[#2563EB]"
                />

                <span>
                  Xác nhận đã di chuyển thiết bị thực tế và thông tin cho người
                  phụ trách (nếu có).
                </span>
              </label>

              {relocateError && (
                <div
                  role="alert"
                  className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
                >
                  {relocateError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isRelocating}
                  onClick={() =>
                    setRelocateAsset(null)
                  }
                  className="h-9 rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
                >
                  Hủy
                </button>

                <button
                  type="submit"
                  disabled={isRelocating}
                  className="h-9 rounded-md bg-[#2563EB] px-4 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {isRelocating
                    ? "Đang lưu..."
                    : "Xác nhận đổi vị trí"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Thông báo thành công */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-50 flex w-[380px] max-w-[calc(100vw-3rem)] items-start gap-3 rounded-lg border border-[#E2E8F0] bg-white p-4 shadow-xl"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-700">
            ✓
          </div>

          <p className="flex-1 text-sm text-[#0F172A]">
            {toast}
          </p>

          <button
            type="button"
            onClick={() => setToast("")}
            className="text-lg leading-none text-slate-400 hover:text-slate-700"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}

export default function MovementsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F7FA] p-8 text-center text-sm text-[#64748B]">
          Đang tải quản lý biến động thiết bị...
        </div>
      }
    >
      <AssetLayout>
        <MovementsContent />
      </AssetLayout>
    </Suspense>
  );
}
