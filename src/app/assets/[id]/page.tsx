
"use client";

import {
  Suspense,
  useEffect,
  useState,
} from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";

import { QrCode, Wrench } from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import HandoverHistory from "@/components/handovers/HandoverHistory";
import AssetMaintenanceHistory from "@/components/maintenance/AssetMaintenanceHistory";
import AssetRepairHistory from "@/components/repairs/AssetRepairHistory";
import Preview from "@/components/qr/Preview";
import { hasAllPermissions, hasAnyPermission, hasPermission } from "@/lib/api/auth";

import {
  conditionLabels,
  lifecycleLabels,
  specLabels as defaultSpecLabels,
  categories as defaultCategories,
  type Asset,
  type Condition,
  type Lifecycle,
} from "@/components/assets/mockData";

import {
  fetchAssetCatalogs,
  fetchAssetDetailById,
} from "@/lib/api/assets";
import type { UICategoryOption } from "@/types/asset";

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

function InfoItem({
  label,
  value,
}: {
  label: string;
  value?: string | null;
}) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-xs text-[#94A3B8]">
        {label}
      </p>

      <p className="break-words text-sm font-medium text-[#334155]">
        {value || "Chưa cập nhật"}
      </p>
    </div>
  );
}

function formatDateTime(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Chưa cập nhật";
  }

  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

function AssetDetailContent({ assetId }: { assetId: string }) {
  const searchParams = useSearchParams();
  const activeTab = searchParams.get("tab");
  const isHistoryTab = activeTab === "allocation-history";
  const isMaintenanceHistoryTab = activeTab === "maintenance-history";
  const isRepairHistoryTab = activeTab === "repair-history";
  const detailUrl = `/assets/${encodeURIComponent(assetId)}`;

  const [asset, setAsset] = useState<Asset | null>(null);
  const [catalogCategories, setCatalogCategories] = useState<
    UICategoryOption[]
  >([]);
  const [specLabels, setSpecLabels] = useState<
    Record<string, string>
  >(defaultSpecLabels);
  const [isReady, setIsReady] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);

  const canManageQr = hasAllPermissions(["asset.read", "asset.qr.read"]);
  const canViewMaintenanceHistory = hasAnyPermission([
    "maintenance.read",
    "maintenance.work.read",
  ]);
  const canViewRepairHistory = hasPermission("repair.read");
  const canCreateRepair = hasPermission("repair.create");

  useEffect(() => {
    let isMounted = true;

    async function loadDetail() {
      try {
        const [detail, catalogs] = await Promise.all([
          fetchAssetDetailById(assetId),
          fetchAssetCatalogs().catch(() => null),
        ]);

        if (!isMounted) return;

        setAsset(detail);

        if (catalogs) {
          setCatalogCategories(catalogs.categories);
          setSpecLabels((prev) => ({
            ...prev,
            ...catalogs.specLabels,
          }));
        }
      } catch {
        if (!isMounted) return;
        setAsset(null);
      } finally {
        if (isMounted) {
          setIsReady(true);
        }
      }
    }

    loadDetail();

    return () => {
      isMounted = false;
    };
  }, [assetId]);

  // Khởi tạo thông báo nếu vừa chuyển từ trang ghi nhận
  const [showSuccess, setShowSuccess] = useState(
    () => searchParams.get("created") === "1"
  );

  useEffect(() => {
    if (!showSuccess || !asset) {
      return;
    }

    // Xóa tham số created khỏi URL để tránh hiện lại khi tải trang
    const url = new URL(window.location.href);

    if (url.searchParams.get("created") === "1") {
      url.searchParams.delete("created");

      window.history.replaceState(
        window.history.state,
        "",
        url.pathname + url.search + url.hash
      );
    }

    const timeout = window.setTimeout(() => {
      setShowSuccess(false);
    }, 5000);

    return () => window.clearTimeout(timeout);
  }, [showSuccess, asset]);

  const categoriesToUse =
    catalogCategories.length > 0
      ? catalogCategories
      : defaultCategories;

  const category = categoriesToUse.find(
    (item) => item.id === asset?.category_id
  );

  const specificationKeys = category
    ? [
        ...category.specs,
        ...Object.keys(asset?.specifications ?? {}).filter(
          (key) =>
            !category.specs.includes(key) &&
            !category.specs
              .map((s) => s.toLowerCase())
              .includes(key.toLowerCase())
        ),
      ]
    : Object.keys(asset?.specifications ?? {});

  return (
    <>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-bold text-[#0F172A]">
              Chi tiết hồ sơ tài sản
            </h1>

            <p className="mt-1 text-sm text-[#64748B]">
              Xem thông tin chi tiết tài sản trong hệ thống
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isReady &&
              asset &&
              canCreateRepair &&
              asset.lifecycle_status !== "RETIRED" && (
                <Link
                  href={`/repairs/new?assetId=${encodeURIComponent(asset.id)}`}
                  className="inline-flex h-10 items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-4 text-sm font-medium text-amber-800 hover:bg-amber-100"
                >
                  <Wrench size={16} />
                  Báo hỏng / Sửa chữa
                </Link>
              )}

            {isReady && asset && canManageQr && (
              <button
                type="button"
                onClick={() => setShowQrModal(true)}
                className="inline-flex h-10 items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-4 text-sm font-medium text-blue-700 hover:bg-blue-100"
              >
                <QrCode size={16} />
                Xem / In QR
              </button>
            )}

            <Link
              href="/assets"
              className="inline-flex h-10 items-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-4 text-sm text-[#334155] hover:bg-slate-50"
            >
              <span aria-hidden="true">←</span>
              Quay lại
            </Link>
          </div>
        </div>

        {isReady && asset && (
          <nav
            aria-label="Chi tiết hồ sơ tài sản"
            className="flex flex-wrap gap-8 border-b border-[#E2E8F0]"
          >
            <Link
              href={detailUrl}
              scroll={false}
              aria-current={
                !isHistoryTab &&
                !isMaintenanceHistoryTab &&
                !isRepairHistoryTab
                  ? "page"
                  : undefined
              }
              className={`border-b-[3px] px-3 pb-3 text-sm ${
                !isHistoryTab &&
                !isMaintenanceHistoryTab &&
                !isRepairHistoryTab
                  ? "border-[#2563EB] font-semibold text-[#2563EB]"
                  : "border-transparent text-[#64748B] hover:text-[#2563EB]"
              }`}
            >
              Thông tin hồ sơ
            </Link>

            <Link
              href={`${detailUrl}?tab=allocation-history`}
              scroll={false}
              aria-current={isHistoryTab ? "page" : undefined}
              className={`border-b-[3px] px-3 pb-3 text-sm ${
                isHistoryTab
                  ? "border-[#2563EB] font-semibold text-[#2563EB]"
                  : "border-transparent text-[#64748B] hover:text-[#2563EB]"
              }`}
            >
              Lịch sử phân bổ &amp; biến động
            </Link>

            {canViewMaintenanceHistory && (
              <Link
                href={`${detailUrl}?tab=maintenance-history`}
                scroll={false}
                aria-current={isMaintenanceHistoryTab ? "page" : undefined}
                className={`border-b-[3px] px-3 pb-3 text-sm ${
                  isMaintenanceHistoryTab
                    ? "border-[#2563EB] font-semibold text-[#2563EB]"
                    : "border-transparent text-[#64748B] hover:text-[#2563EB]"
                }`}
              >
                Lịch sử bảo trì
              </Link>
            )}

            {canViewRepairHistory && (
              <Link
                href={`${detailUrl}?tab=repair-history`}
                scroll={false}
                aria-current={isRepairHistoryTab ? "page" : undefined}
                className={`border-b-[3px] px-3 pb-3 text-sm ${
                  isRepairHistoryTab
                    ? "border-[#2563EB] font-semibold text-[#2563EB]"
                    : "border-transparent text-[#64748B] hover:text-[#2563EB]"
                }`}
              >
                Lịch sử sửa chữa
              </Link>
            )}
          </nav>
        )}

        {!isReady ? (
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-[#64748B]">
            Đang tải hồ sơ tài sản...
          </div>
        ) : !asset ? (
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center">
            <h2 className="text-lg font-semibold text-[#0F172A]">
              Không tìm thấy hồ sơ tài sản
            </h2>

            <p className="mt-2 text-sm text-[#64748B]">
              Tài sản không tồn tại hoặc đã bị xóa khỏi hệ thống.
            </p>

            <Link
              href="/assets"
              className="mt-5 inline-flex rounded-md bg-[#2563EB] px-5 py-2.5 text-sm text-white hover:bg-blue-700"
            >
              Về danh sách tài sản
            </Link>
          </div>
        ) : isHistoryTab ? (
          <HandoverHistory key={asset.id} asset={asset} />
        ) : isMaintenanceHistoryTab ? (
          <AssetMaintenanceHistory key={asset.id} assetId={asset.id} />
        ) : isRepairHistoryTab ? (
          <AssetRepairHistory
            key={asset.id}
            assetId={asset.id}
            assetRetired={asset.lifecycle_status === "RETIRED"}
          />
        ) : (
          <>
            <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
              <h2 className="mb-4 border-b border-[#E2E8F0] pb-3 text-lg font-semibold">
                Thông tin chung
              </h2>

              <div className="grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
                <InfoItem
                  label="Mã tài sản"
                  value={asset.asset_code}
                />

                <InfoItem
                  label="Tên tài sản"
                  value={asset.asset_name}
                />

                <InfoItem
                  label="Nhóm tài sản"
                  value={asset.parent_category}
                />

                <InfoItem
                  label="Loại thiết bị"
                  value={asset.category_name}
                />

                <InfoItem
                  label="Model"
                  value={asset.model_name}
                />

                <InfoItem
                  label="Nhà sản xuất"
                  value={asset.manufacturer}
                />

                <InfoItem
                  label="Số serial"
                  value={asset.serial_number}
                />

                <InfoItem
                  label="Vị trí ban đầu"
                  value={asset.location_name || "Chưa xác định"}
                />

                <InfoItem
                  label="Đơn vị quản lý"
                  value={asset.department_name}
                />

                <InfoItem
                  label="Người phụ trách"
                  value={asset.custodian_name}
                />

                <div>
                  <p className="mb-1 text-xs text-[#94A3B8]">
                    Tình trạng kỹ thuật
                  </p>

                  <span
                    className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${
                      conditionColors[asset.condition_status]
                    }`}
                  >
                    {conditionLabels[asset.condition_status]}
                  </span>
                </div>

                <div>
                  <p className="mb-1 text-xs text-[#94A3B8]">
                    Trạng thái vòng đời
                  </p>

                  <span
                    className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${
                      lifecycleColors[asset.lifecycle_status]
                    }`}
                  >
                    {lifecycleLabels[asset.lifecycle_status]}
                  </span>
                </div>
              </div>
            </section>

            <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
              <h2 className="mb-4 border-b border-[#E2E8F0] pb-3 text-lg font-semibold">
                Thông số kỹ thuật
              </h2>

              {specificationKeys.length === 0 ? (
                <p className="text-sm text-[#64748B]">
                  Chưa có thông số kỹ thuật.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
                  {specificationKeys.map((key) => (
                    <InfoItem
                      key={key}
                      label={specLabels[key] ?? key}
                      value={asset.specifications[key]}
                    />
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
              <h2 className="mb-4 border-b border-[#E2E8F0] pb-3 text-lg font-semibold">
                Thông tin ghi nhận
              </h2>

              <div className="grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
                <InfoItem
                  label="Người ghi nhận"
                  value={asset.created_by}
                />

                <InfoItem
                  label="Thời điểm ghi nhận"
                  value={formatDateTime(asset.created_at)}
                />
              </div>
            </section>
          </>
        )}
      </div>

      {showSuccess && asset && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-50 flex w-[360px] max-w-[calc(100vw-3rem)] items-start gap-3 rounded-lg border border-[#E2E8F0] bg-white p-4 shadow-xl"
        >
          <div
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-700"
          >
            ✓
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[#0F172A]">
              Ghi nhận tài sản thành công
            </p>

            <p className="mt-1 text-xs text-[#64748B]">
              Hồ sơ {asset.asset_code} đã được lưu và tự động liên kết mã QR.
            </p>
          </div>

          <button
            type="button"
            aria-label="Đóng thông báo"
            onClick={() => setShowSuccess(false)}
            className="text-lg leading-none text-[#64748B] hover:text-[#0F172A]"
          >
            ×
          </button>
        </div>
      )}

      {showQrModal && asset && (
        <Preview asset={asset} onClose={() => setShowQrModal(false)} />
      )}
    </>
  );
}

function AssetDetailPageContent() {
  const params = useParams<{ id: string }>();

  return (
    <AssetLayout>
      <AssetDetailContent
        key={params.id}
        assetId={params.id}
      />
    </AssetLayout>
  );
}

export default function AssetDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F7FA] p-8 text-center text-sm text-[#64748B]">
          Đang tải chi tiết hồ sơ tài sản...
        </div>
      }
    >
      <AssetDetailPageContent />
    </Suspense>
  );
}
