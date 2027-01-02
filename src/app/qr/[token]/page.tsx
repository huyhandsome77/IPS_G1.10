"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  LockKeyhole,
  QrCode,
  RefreshCw,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import ManualLookupModal from "@/components/qr/ManualLookupModal";
import {
  QRRepositoryError,
  lookupAssetCode,
  lookupQRToken,
} from "@/components/qr/qrRepository";
import type { QRAsset } from "@/components/qr/qrTypes";
import { hasPermission } from "@/lib/api/auth";

type LookupStatus =
  | "loading"
  | "success"
  | "invalid"
  | "forbidden"
  | "error";

const lifecycleLabels: Record<string, string> = {
  IN_STOCK: "Chưa phân bổ",
  IN_USE: "Đang sử dụng",
  RETIRED: "Ngừng sử dụng",
  LOST: "Thất lạc",
};

const lifecycleColors: Record<string, string> = {
  IN_STOCK: "bg-slate-100 text-slate-600",
  IN_USE: "bg-blue-100 text-blue-700",
  RETIRED: "bg-gray-200 text-gray-700",
  LOST: "bg-red-100 text-red-700",
};

function QRResultContent() {
  const params = useParams();
  const searchParams = useSearchParams();

  const token = typeof params.token === "string" ? params.token : "";
  const assetCode = searchParams.get("assetCode") ?? "";
  const isManualLookup = token === "manual";

  const [asset, setAsset] = useState<QRAsset | null>(null);
  const [status, setStatus] = useState<LookupStatus>("loading");
  const [errorMessage, setErrorMessage] = useState("");
  const [isManualOpen, setIsManualOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const canReadAssets = hasPermission("asset.read");
  const canCreateRepair = hasPermission("repair.create");
  const canReadRepair = hasPermission("repair.read");
  const safeHomeHref = canReadAssets ? "/assets" : "/permissions";
  const scanOrHomeHref = canReadAssets ? "/qr/scan" : "/permissions";

  // Quét QR (PA1): Bước 1 GET /api/qr/{token} -> Bước 2 GET /api/assets/{assetId}
  // Tra cứu thủ công (05.5.1): GET /api/assets?assetCode=...
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadAsset() {
      setStatus("loading");
      setAsset(null);
      setErrorMessage("");

      try {
        const result = isManualLookup
          ? await lookupAssetCode(assetCode, controller.signal)
          : await lookupQRToken(token, controller.signal);

        if (!active) return;

        setAsset(result);
        setStatus("success");
      } catch (error) {
        if (!active) return;
        if (error instanceof Error && error.name === "AbortError") return;

        if (error instanceof QRRepositoryError) {
          if (error.status === 403) {
            setStatus("forbidden");
            setErrorMessage(
              "Tài khoản của bạn không có quyền tra cứu hoặc xem hồ sơ tài sản này."
            );
          } else if (error.status === 400 || error.status === 404) {
            setStatus("invalid");
            setErrorMessage(error.message);
          } else {
            setStatus("error");
            setErrorMessage(error.message);
          }
        } else {
          setStatus("error");
          setErrorMessage("Không thể tra cứu tài sản. Vui lòng thử lại.");
        }
      }
    }

    void loadAsset();

    return () => {
      active = false;
      controller.abort();
    };
  }, [token, assetCode, isManualLookup, reloadKey]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            {status === "success" ? "Thông tin tài sản" : "Quét QR"}
          </h1>

          {status === "success" && (
            <p className="mt-1 text-sm text-[#64748B]">
              Kết quả tra cứu tài sản bằng{" "}
              {isManualLookup ? "mã tài sản" : "mã QR"} (chế độ chỉ đọc)
            </p>
          )}
        </div>

        <Link
          href={scanOrHomeHref}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
        >
          <ArrowLeft size={16} />
          Quay lại
        </Link>
      </div>

      {/* Đang tra cứu */}
      {status === "loading" && (
        <div className="flex min-h-[350px] flex-col items-center justify-center rounded-lg border border-[#E2E8F0] bg-white">
          <Loader2 size={36} className="animate-spin text-[#2563EB]" />
          <p className="mt-4 text-sm text-[#64748B]">
            Đang xác thực quyền và tra cứu thông tin tài sản...
          </p>
        </div>
      )}

      {/* Màn hình trung gian 05.4 - Theo BA-02 & BA-04 */}
      {status === "success" && asset && (
        <>
          <div className="flex items-center gap-3 rounded-lg bg-green-100 px-4 py-3 text-sm font-medium text-green-700">
            <CheckCircle2 size={22} />
            Tra cứu thành công
          </div>

          <section className="rounded-lg border border-[#E2E8F0] bg-white p-6 md:p-10">
            <div className="grid items-center gap-8 lg:grid-cols-[minmax(220px,1fr)_minmax(300px,1.2fr)_auto]">
              <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg bg-slate-100">
                {asset.image_url ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={asset.image_url}
                      alt={asset.asset_name}
                      className="h-full w-full object-cover"
                    />
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-3 text-slate-400">
                    <QrCode size={64} strokeWidth={1.2} />
                    <span className="font-mono text-xs font-medium text-slate-500">
                      {asset.asset_code}
                    </span>
                  </div>
                )}
              </div>

              <div className="divide-y divide-[#E2E8F0]">
                <div className="grid grid-cols-[140px_1fr] gap-4 py-4">
                  <span className="text-sm font-medium text-[#334155]">
                    Mã tài sản:
                  </span>
                  <span className="text-sm font-semibold text-[#0F172A]">
                    {asset.asset_code}
                  </span>
                </div>

                <div className="grid grid-cols-[140px_1fr] gap-4 py-4">
                  <span className="text-sm font-medium text-[#334155]">
                    Tên tài sản:
                  </span>
                  <span className="text-sm text-[#0F172A]">
                    {asset.asset_name}
                  </span>
                </div>

                <div className="grid grid-cols-[140px_1fr] gap-4 py-4">
                  <span className="text-sm font-medium text-[#334155]">
                    Nhóm tài sản:
                  </span>
                  <span className="text-sm text-[#0F172A]">
                    {asset.parent_category || asset.category_name || "Chưa xác định"}
                  </span>
                </div>

                {(asset.department_name || asset.location_name) && (
                  <div className="grid grid-cols-[140px_1fr] gap-4 py-4">
                    <span className="text-sm font-medium text-[#334155]">
                      Đơn vị / Vị trí:
                    </span>
                    <span className="text-sm text-[#0F172A]">
                      {[asset.department_name, asset.location_name]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-[140px_1fr] items-center gap-4 py-4">
                  <span className="text-sm font-medium text-[#334155]">
                    Trạng thái:
                  </span>

                  <div>
                    <span
                      className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${
                        lifecycleColors[asset.lifecycle_status] ??
                        "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {lifecycleLabels[asset.lifecycle_status] ??
                        asset.lifecycle_status}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2.5">
                <Link
                  href={`/assets/${encodeURIComponent(asset.id)}`}
                  className="inline-flex h-11 min-w-[180px] items-center justify-center rounded-lg bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700"
                >
                  Xem hồ sơ tài sản
                </Link>

                {canCreateRepair && asset.lifecycle_status !== "RETIRED" && (
                  <Link
                    href={`/repairs/new?assetId=${encodeURIComponent(asset.id)}`}
                    className="inline-flex h-10 min-w-[180px] items-center justify-center rounded-lg border border-amber-300 bg-amber-50 px-5 text-sm font-medium text-amber-800 hover:bg-amber-100"
                  >
                    Báo hỏng / Lập sửa chữa
                  </Link>
                )}

                {canReadRepair && (
                  <Link
                    href={`/assets/${encodeURIComponent(asset.id)}?tab=repair-history`}
                    className="inline-flex h-10 min-w-[180px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-5 text-sm font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Lịch sử sửa chữa
                  </Link>
                )}

                <Link
                  href="/qr/scan"
                  className="inline-flex h-10 min-w-[180px] items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-5 text-sm font-medium text-[#334155] hover:bg-slate-50"
                >
                  Quét mã khác
                </Link>
              </div>
            </div>
          </section>
        </>
      )}

      {/* Màn hình 05.5: QR không hợp lệ / không tồn tại / ngoài phạm vi (400 / 404) */}
      {status === "invalid" && (
        <section className="rounded-lg border border-[#E2E8F0] bg-white p-6 md:p-12">
          <div className="mx-auto flex min-h-[400px] max-w-[750px] flex-col items-center justify-center rounded-lg bg-red-50 px-6 py-10 text-center">
            <AlertCircle size={48} className="text-red-600" />

            <h2 className="mt-4 text-lg font-semibold text-red-700">
              Không tra cứu được tài sản
            </h2>

            <p className="mt-5 max-w-[500px] text-sm text-red-600">
              {errorMessage}
            </p>

            <div className="mt-10 flex flex-wrap justify-center gap-3">
              {canReadAssets && (
                <>
                  <Link
                    href="/qr/scan"
                    className="rounded-lg border border-[#2563EB] bg-white px-5 py-2.5 text-sm font-medium text-[#2563EB] hover:bg-blue-50"
                  >
                    Quét lại
                  </Link>

                  <button
                    type="button"
                    onClick={() => setIsManualOpen(true)}
                    className="rounded-lg border border-[#2563EB] bg-white px-5 py-2.5 text-sm font-medium text-[#2563EB] hover:bg-blue-50"
                  >
                    Nhập mã tài sản để tra cứu
                  </button>
                </>
              )}

              {!canReadAssets && (
                <Link
                  href={safeHomeHref}
                  className="rounded-lg border border-[#2563EB] bg-white px-5 py-2.5 text-sm font-medium text-[#2563EB] hover:bg-blue-50"
                >
                  Quay lại
                </Link>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Màn hình 05.6: Không có quyền truy cập (403 — ẩn hoàn toàn dữ liệu hồ sơ) */}
      {status === "forbidden" && (
        <section className="rounded-lg border border-[#E2E8F0] bg-white p-6 md:p-12">
          <div className="mx-auto flex min-h-[400px] max-w-[750px] flex-col items-center justify-center rounded-lg bg-blue-50 px-6 py-10 text-center">
            <LockKeyhole size={64} className="text-blue-500" />

            <h2 className="mt-6 text-lg font-semibold text-[#0F172A]">
              Bạn không có quyền truy cập
            </h2>

            <p className="mt-5 max-w-[480px] text-sm text-[#64748B]">
              {errorMessage}
            </p>

            <Link
              href={safeHomeHref}
              className="mt-12 inline-flex items-center gap-2 rounded-lg border border-[#2563EB] bg-white px-6 py-2.5 text-sm font-medium text-[#2563EB] hover:bg-blue-50"
            >
              <ArrowLeft size={16} />
              {canReadAssets ? "Về Hồ sơ tài sản" : "Về trang quản trị"}
            </Link>
          </div>
        </section>
      )}

      {/* Lỗi hệ thống / mạng / 429 / 500 / 503 */}
      {status === "error" && (
        <div
          role="alert"
          className="flex flex-col items-center gap-4 rounded-lg border border-red-200 bg-red-50 p-8 text-center text-sm text-red-700"
        >
          <AlertCircle size={36} className="text-red-600" />
          <p className="max-w-[480px]">{errorMessage}</p>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="inline-flex items-center gap-2 rounded-lg border border-red-300 bg-white px-5 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
          >
            <RefreshCw size={15} />
            Thử lại
          </button>
        </div>
      )}

      <ManualLookupModal
        open={isManualOpen}
        onClose={() => setIsManualOpen(false)}
      />
    </div>
  );
}

export default function QRResultPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F5F7FB] text-sm text-[#64748B]">
          Đang tải thông tin tài sản...
        </div>
      }
    >
      <AssetLayout>
        <QRResultContent />
      </AssetLayout>
    </Suspense>
  );
}
