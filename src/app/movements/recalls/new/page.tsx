"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";
import DateTimePicker from "@/components/DateTimePicker";
import { fetchAssetDetailById } from "@/lib/api/assets";
import {
  createRecoveryApi,
  fetchMovementOptions,
  type ApiOptionLocation,
  type ApiOptionUser,
} from "@/lib/api/movements";
import type { UIAsset } from "@/types/asset";

const fieldClass =
  "h-10 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#334155] outline-none focus:border-[#2563EB] focus:ring-1 focus:ring-blue-100";

const conditionLabels: Record<string, string> = {
  UNKNOWN: "Chưa đánh giá",
  GOOD: "Bình thường",
  DEGRADED: "Cần kiểm tra",
  BROKEN: "Hư hỏng",
};

const conditionColors: Record<string, string> = {
  UNKNOWN: "bg-slate-100 text-slate-600",
  GOOD: "bg-green-100 text-green-700",
  DEGRADED: "bg-amber-100 text-amber-700",
  BROKEN: "bg-red-100 text-red-700",
};

function CreateRecallContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const assetId = searchParams.get("assetId") || "";

  const [asset, setAsset] = useState<UIAsset | null>(null);
  const [receivers, setReceivers] = useState<ApiOptionUser[]>([]);
  const [warehouses, setWarehouses] = useState<ApiOptionLocation[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const [receiverId, setReceiverId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [plannedAt, setPlannedAt] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let mounted = true;

    async function load() {
      if (!assetId) {
        setLoadError("Chưa chọn tài sản cần thu hồi.");
        setLoading(false);
        return;
      }

      setLoading(true);
      setLoadError("");

      try {
        const [detail, recvOpts, whOpts] = await Promise.all([
          fetchAssetDetailById(assetId),
          fetchMovementOptions<ApiOptionUser>("RECOVERY", "receivers", {
            limit: 50,
          }),
          fetchMovementOptions<ApiOptionLocation>("RECOVERY", "warehouses", {
            limit: 50,
          }),
        ]);

        if (!mounted) return;

        if (!detail) {
          setLoadError("Không tìm thấy hồ sơ tài sản.");
          return;
        }

        setAsset(detail);
        setReceivers(recvOpts);
        setWarehouses(whOpts);
        if (whOpts.length === 1) {
          setWarehouseId(whOpts[0].id);
        }
      } catch (err) {
        if (!mounted) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : "Không thể tải thông tin tài sản và danh mục kho thu hồi."
        );
      } finally {
        if (mounted) setLoading(false);
      }
    }

    void load();
    return () => {
      mounted = false;
    };
  }, [assetId]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!asset || isSaving) return;

    const nextErrors: Record<string, string> = {};
    if (!receiverId) {
      nextErrors.receiverId = "Vui lòng chọn nhân viên QLTS nhận lại.";
    }
    if (!warehouseId) {
      nextErrors.warehouseId = "Vui lòng chọn kho lưu giữ.";
    }
    if (!plannedAt) {
      nextErrors.plannedAt = "Vui lòng chọn thời điểm dự kiến thu hồi.";
    }
    if (!reason.trim()) {
      nextErrors.reason = "Vui lòng nhập lý do thu hồi.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSubmitError("");
    setIsSaving(true);

    try {
      const created = await createRecoveryApi({
        assetId: asset.id,
        departmentId: null,
        locationId: warehouseId,
        expectedReceiverId: receiverId,
        expectedHandoverAt: plannedAt,
        reason,
        note: note.trim() || null,
      });

      router.push(`/movements/recalls/${encodeURIComponent(created.id)}?created=1`);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Không thể tạo phiếu thu hồi."
      );
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Tạo phiếu thu hồi tài sản
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Thu hồi thiết bị đang sử dụng về kho lưu giữ (cho phép thu hồi cả
            thiết bị hư hỏng). Sau khi QLTS nhận lại, thiết bị sẽ về trạng thái
            Chưa phân bổ (IN_STOCK).
          </p>
        </div>

        <Link
          href="/movements"
          className="inline-flex h-10 items-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
        >
          ← Quay lại
        </Link>
      </div>

      {loading ? (
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
          Đang tải thông tin tài sản và danh mục kho...
        </div>
      ) : loadError || !asset ? (
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center">
          <p className="text-sm text-red-600">{loadError}</p>
          <Link
            href="/movements"
            className="mt-4 inline-flex rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Về danh sách biến động
          </Link>
        </div>
      ) : (
        <>
          <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
            <h2 className="border-b border-[#E2E8F0] pb-3 text-base font-semibold text-[#0F172A]">
              Thông tin tài sản thu hồi
            </h2>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-xs text-[#64748B]">Mã / Tên tài sản</p>
                <p className="mt-1 text-sm font-semibold text-[#2563EB]">
                  {asset.asset_code}
                </p>
                <p className="text-xs text-[#334155]">{asset.asset_name}</p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Đơn vị / Phụ trách hiện tại</p>
                <p className="mt-1 text-sm font-medium text-[#334155]">
                  {asset.department_name || "—"}
                </p>
                <p className="text-xs text-[#64748B]">
                  {asset.custodian_name || "—"}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Vị trí hiện tại</p>
                <p className="mt-1 text-sm font-medium text-[#334155]">
                  {asset.location_name || "Chưa xác định"}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Tình trạng kỹ thuật</p>
                <span
                  className={`mt-1 inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
                    conditionColors[asset.condition_status] ||
                    "bg-slate-100 text-slate-600"
                  }`}
                >
                  {conditionLabels[asset.condition_status] ||
                    asset.condition_status}
                </span>
              </div>
            </div>
          </section>

          <form
            onSubmit={handleSubmit}
            className="space-y-5 rounded-lg border border-[#E2E8F0] bg-white p-5"
          >
            <h2 className="border-b border-[#E2E8F0] pb-3 text-base font-semibold text-[#0F172A]">
              Thông tin thu hồi về kho
            </h2>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-[#334155]">
                  Nhân viên QLTS nhận lại <span className="text-red-500">*</span>
                </label>
                <select
                  value={receiverId}
                  onChange={(e) => setReceiverId(e.target.value)}
                  disabled={isSaving}
                  className={fieldClass}
                >
                  <option value="">-- Chọn QLTS nhận lại --</option>
                  {receivers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName}
                    </option>
                  ))}
                </select>
                {errors.receiverId && (
                  <p className="mt-1 text-xs text-red-600">
                    {errors.receiverId}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-[#334155]">
                  Kho lưu giữ (WAREHOUSE) <span className="text-red-500">*</span>
                </label>
                <select
                  value={warehouseId}
                  onChange={(e) => setWarehouseId(e.target.value)}
                  disabled={isSaving}
                  className={fieldClass}
                >
                  <option value="">-- Chọn kho lưu giữ --</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.locationName} ({w.locationCode})
                    </option>
                  ))}
                </select>
                {errors.warehouseId && (
                  <p className="mt-1 text-xs text-red-600">
                    {errors.warehouseId}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-[#334155]">
                  Thời điểm dự kiến thu hồi{" "}
                  <span className="text-red-500">*</span>
                </label>
                <DateTimePicker
                  id="recovery-planned-at"
                  value={plannedAt}
                  onChange={setPlannedAt}
                  disabled={isSaving}
                  error={errors.plannedAt}
                />
                {errors.plannedAt && (
                  <p className="mt-1 text-xs text-red-600">
                    {errors.plannedAt}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-[#334155]">
                  Ghi chú bổ sung (tùy chọn)
                </label>
                <input
                  type="text"
                  maxLength={1000}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  disabled={isSaving}
                  placeholder="Ghi chú kèm theo phiếu thu hồi..."
                  className={fieldClass}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#334155]">
                Lý do thu hồi <span className="text-red-500">*</span>
              </label>
              <textarea
                rows={3}
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={isSaving}
                placeholder="Nhập lý do thu hồi tài sản về kho..."
                className="w-full rounded-md border border-[#CBD5E1] bg-white p-3 text-sm text-[#334155] outline-none focus:border-[#2563EB]"
              />
              {errors.reason && (
                <p className="mt-1 text-xs text-red-600">{errors.reason}</p>
              )}
            </div>

            {submitError && (
              <div
                role="alert"
                className="rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
              >
                {submitError}
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <Link
                href="/movements"
                className="inline-flex h-10 items-center rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
              >
                Hủy
              </Link>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex h-10 items-center rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {isSaving ? "Đang lưu..." : "Lưu phiếu thu hồi"}
              </button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}

export default function CreateRecallPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F7FA] p-8 text-center text-sm text-[#64748B]">
          Đang tải trang tạo phiếu thu hồi...
        </div>
      }
    >
      <AssetLayout>
        <CreateRecallContent />
      </AssetLayout>
    </Suspense>
  );
}
