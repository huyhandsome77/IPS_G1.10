
"use client";

import {
  Suspense,
  useEffect,
  useState,
  type FormEvent,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";
import DateTimePicker from "@/components/DateTimePicker";

import { fetchAssetsList } from "@/lib/api/assets";
import type { UIAsset } from "@/types/asset";

import {
  recallStaff,
  recallWarehouses,
  saveRecallPreview,
} from "@/components/movements/recallMockData";

const fieldClass =
  "h-9 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-[13px] text-[#334155] outline-none focus:border-[#2563EB]";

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

const SELECTED_ASSET_KEY = "fr03_selected_recall_asset";

function CreateRecallContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const assetId = searchParams.get("assetId");

  const [asset, setAsset] = useState<UIAsset | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [receiverId, setReceiverId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [plannedAt, setPlannedAt] = useState("");
  const [reason, setReason] = useState("");

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let mounted = true;

    setLoading(true);
    setAsset(null);
    setLoadError("");

    setReceiverId("");
    setWarehouseId("");
    setPlannedAt("");
    setReason("");

    setErrors({});
    setNotice("");

    async function loadSelectedAsset() {
      if (!assetId) {
        if (!mounted) return;

        setLoadError("Không tìm thấy tài sản được chọn.");
        setLoading(false);
        return;
      }

      let selectedAsset: UIAsset | undefined;

      try {
        const storedAsset = sessionStorage.getItem(
          SELECTED_ASSET_KEY
        );

        if (storedAsset) {
          const parsedAsset = JSON.parse(storedAsset) as UIAsset;

          if (String(parsedAsset.id) === assetId) {
            selectedAsset = parsedAsset;
          }
        }
      } catch {
        selectedAsset = undefined;
      }

      if (!selectedAsset) {
        try {
          const assets = await fetchAssetsList();

          selectedAsset = assets.find(
            (item) => String(item.id) === assetId
          );
        } catch (error) {
          if (!mounted) return;

          setLoadError(
            error instanceof Error
              ? error.message
              : "Không thể tải danh sách tài sản."
          );

          setLoading(false);
          return;
        }
      }

      if (!mounted) return;

      if (!selectedAsset) {
        setLoadError(
          `Không tìm thấy hồ sơ tài sản có ID ${assetId}.`
        );

        setLoading(false);
        return;
      }

      setAsset(selectedAsset);
      setLoading(false);
    }

    void loadSelectedAsset();

    return () => {
      mounted = false;
    };
  }, [assetId]);

  function handleBack() {
    router.push("/movements");
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");

    if (!asset) return;

    const nextErrors: Record<string, string> = {};

    if (!receiverId) {
      nextErrors.receiverId =
        "Vui lòng chọn nhân viên QLTS nhận lại.";
    }

    if (!warehouseId) {
      nextErrors.warehouseId =
        "Vui lòng chọn kho lưu giữ.";
    }

    if (!plannedAt) {
      nextErrors.plannedAt =
        "Vui lòng chọn thời điểm dự kiến.";
    }

    if (!reason.trim()) {
      nextErrors.reason =
        "Vui lòng nhập lý do thu hồi.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    try {
      const record = saveRecallPreview({
        asset,
        receiverId,
        warehouseId,
        plannedAt,
        reason,
      });

      setErrors({});
      sessionStorage.removeItem(SELECTED_ASSET_KEY);

      router.push(`/movements/recalls/${record.id}`);
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "Không thể lưu phiếu thu hồi."
      );
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-[28px] font-bold text-[#0F172A]">
          Tạo phiếu thu hồi
        </h1>

        <button
          type="button"
          onClick={handleBack}
          className="h-9 min-w-24 rounded-md border border-slate-300 bg-white px-4 text-sm text-slate-700 hover:bg-slate-50"
        >
          Quay lại
        </button>
      </div>

      {loading && (
        <section className="rounded-lg border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Đang tải thông tin tài sản...
        </section>
      )}

      {!loading && loadError && (
        <section className="rounded-lg border border-slate-200 bg-white p-8 text-center">
          <p role="alert" className="text-sm text-red-600">
            {loadError}
          </p>

          <button
            type="button"
            onClick={handleBack}
            className="mt-4 rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700"
          >
            Quay lại
          </button>
        </section>
      )}

      {!loading && !loadError && asset && (
        <>
          <section className="rounded-lg border border-slate-200 bg-white px-4 py-3">
            <h2 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
              Thông tin tài sản
            </h2>

            <div className="grid grid-cols-1 gap-4 pt-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-xs text-slate-500">Mã tài sản</p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  {asset.asset_code}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">Tên tài sản</p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  {asset.asset_name}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">Loại thiết bị</p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  {asset.category_name}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">
                  Tình trạng kỹ thuật
                </p>

                <span
                  className={`mt-1 inline-flex rounded-full px-3 py-1 text-xs ${
                    conditionColors[asset.condition_status] ||
                    conditionColors.UNKNOWN
                  }`}
                >
                  {conditionLabels[asset.condition_status] ||
                    asset.condition_status}
                </span>
              </div>
            </div>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white px-4 py-3">
            <h2 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
              Thông tin hiện tại
            </h2>

            <div className="grid grid-cols-1 gap-4 pt-3 sm:grid-cols-3">
              <div>
                <p className="text-xs text-slate-500">
                  Đơn vị hiện tại
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  {asset.department_name || "Chưa phân bổ"}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">
                  Người phụ trách
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  {asset.custodian_name ||
                    "Chưa có người phụ trách"}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">
                  Vị trí hiện tại
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  {asset.location_name || "Chưa cập nhật"}
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white px-4 py-3">
            <form onSubmit={handleSubmit}>
              <h2 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
                Thông tin thu hồi
              </h2>

              <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
                <div>
                  <label
                    htmlFor="recallReceiver"
                    className="mb-1.5 block text-[13px] font-medium text-slate-700"
                  >
                    Người nhận lại{" "}
                    <span className="text-red-500">*</span>
                  </label>

                  <select
                    id="recallReceiver"
                    value={receiverId}
                    onChange={(event) => {
                      setReceiverId(event.target.value);
                      setErrors((previous) => ({
                        ...previous,
                        receiverId: "",
                      }));
                    }}
                    className={`${fieldClass} ${
                      errors.receiverId ? "border-red-500" : ""
                    }`}
                  >
                    <option value="">Chọn nhân viên QLTS</option>

                    {recallStaff.map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.name}
                      </option>
                    ))}
                  </select>

                  {errors.receiverId && (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.receiverId}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="recallWarehouse"
                    className="mb-1.5 block text-[13px] font-medium text-slate-700"
                  >
                    Kho lưu giữ{" "}
                    <span className="text-red-500">*</span>
                  </label>

                  <select
                    id="recallWarehouse"
                    value={warehouseId}
                    onChange={(event) => {
                      setWarehouseId(event.target.value);
                      setErrors((previous) => ({
                        ...previous,
                        warehouseId: "",
                      }));
                    }}
                    className={`${fieldClass} ${
                      errors.warehouseId ? "border-red-500" : ""
                    }`}
                  >
                    <option value="">Chọn kho lưu giữ</option>

                    {recallWarehouses.map((warehouse) => (
                      <option
                        key={warehouse.id}
                        value={warehouse.id}
                      >
                        {warehouse.name}
                      </option>
                    ))}
                  </select>

                  {errors.warehouseId && (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.warehouseId}
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
                    Thời điểm dự kiến{" "}
                    <span className="text-red-500">*</span>
                  </label>

                  <DateTimePicker
                    id="recallPlannedAt"
                    value={plannedAt}
                    onChange={(value) => {
                      setPlannedAt(value);
                      setErrors((previous) => ({
                        ...previous,
                        plannedAt: "",
                      }));
                    }}
                    error={errors.plannedAt}
                  />

                  {errors.plannedAt && (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.plannedAt}
                    </p>
                  )}
                </div>

                <div className="md:col-span-2">
                  <label
                    htmlFor="recallReason"
                    className="mb-1.5 block text-[13px] font-medium text-slate-700"
                  >
                    Lý do thu hồi{" "}
                    <span className="text-red-500">*</span>
                  </label>

                  <textarea
                    id="recallReason"
                    value={reason}
                    onChange={(event) => {
                      setReason(event.target.value);
                      setErrors((previous) => ({
                        ...previous,
                        reason: "",
                      }));
                    }}
                    placeholder="Nhập lý do thu hồi..."
                    rows={2}
                    className={`w-full resize-y rounded-md border bg-white px-3 py-2 text-[13px] text-[#334155] outline-none focus:border-[#2563EB] focus:ring-1 focus:ring-blue-100 ${
                      errors.reason
                        ? "border-red-500"
                        : "border-[#CBD5E1]"
                    }`}
                  />

                  {errors.reason && (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.reason}
                    </p>
                  )}
                </div>
              </div>

              {notice && (
                <div
                  role="alert"
                  className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                >
                  {notice}
                </div>
              )}

              <div className="mt-5 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={handleBack}
                  className="h-9 min-w-24 rounded-md border border-slate-300 bg-white px-4 text-sm text-slate-700 hover:bg-slate-50"
                >
                  Hủy
                </button>

                <button
                  type="submit"
                  disabled={!asset}
                  className="h-9 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Lưu phiếu thu hồi
                </button>
              </div>
            </form>
          </section>
        </>
      )}
    </div>
  );
}

export default function CreateRecallPage() {
  return (
    <Suspense
      fallback={
        <div className="p-10 text-center text-sm text-slate-500">
          Đang tải biểu mẫu thu hồi...
        </div>
      }
    >
      <AssetLayout>
        <CreateRecallContent />
      </AssetLayout>
    </Suspense>
  );
}
