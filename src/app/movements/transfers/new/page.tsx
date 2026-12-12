
"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import AssetLayout from "@/components/assets/AssetLayout";
import DateTimePicker from "@/components/DateTimePicker";
import { initialAssets } from "@/components/assets/mockData";
import { fetchAssetDetailById } from "@/lib/api/assets";
import type { UIAsset } from "@/types/asset";

import {
  transferDepartments,
  transferPeople,
  transferLocations,
  saveTransferPreview,
  type TransferMode,
} from "@/components/movements/transferDetailMockData";

const fieldClass =
  "h-9 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-[13px] text-[#334155] outline-none focus:border-[#2563EB] focus:ring-1 focus:ring-blue-100";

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

export default function CreateTransferPage() {
  const router = useRouter();

  const [asset, setAsset] = useState<UIAsset | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [mode, setMode] = useState<TransferMode>("department");

  const [departmentId, setDepartmentId] = useState("");
  const [receiverId, setReceiverId] = useState("");
  const [individualId, setIndividualId] = useState("");
  const [locationId, setLocationId] = useState("");

  const [plannedAt, setPlannedAt] = useState("");
  const [reason, setReason] = useState("");

  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let mounted = true;

    async function loadAsset() {
      const assetId = new URLSearchParams(
        window.location.search
      ).get("assetId");

      if (!assetId) {
        if (mounted) {
          setError("Không tìm thấy tài sản được chọn.");
          setLoading(false);
        }
        return;
      }

      try {
        const result = await fetchAssetDetailById(assetId);

        if (!mounted) return;

        if (result) {
          setAsset(result);
          return;
        }

        const fallback = initialAssets.find(
          (item) => item.id === assetId
        );

        if (fallback) {
          setAsset(fallback);
        } else {
          setError("Không tìm thấy hồ sơ tài sản.");
        }
      } catch {
        if (!mounted) return;

        const fallback = initialAssets.find(
          (item) => item.id === assetId
        );

        if (fallback) {
          setAsset(fallback);
        } else {
          setError("Không thể tải thông tin tài sản.");
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }

    loadAsset();

    return () => {
      mounted = false;
    };
  }, []);

  const filteredPeople = transferPeople.filter(
    (person) => person.departmentId === departmentId
  );

  function handleModeChange(value: TransferMode) {
    setMode(value);
    setDepartmentId("");
    setReceiverId("");
    setIndividualId("");
    setErrors({});
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");

    if (!asset) return;

    const nextErrors: Record<string, string> = {};

    if (mode === "department") {
      if (!departmentId) {
        nextErrors.departmentId = "Vui lòng chọn đơn vị tiếp nhận.";
      }

      if (!receiverId) {
        nextErrors.receiverId = "Vui lòng chọn người đại diện.";
      }
    } else if (!individualId) {
      nextErrors.individualId = "Vui lòng chọn cá nhân tiếp nhận.";
    }

    if (!locationId) {
      nextErrors.locationId = "Vui lòng chọn vị trí đích.";
    }

    if (!plannedAt) {
      nextErrors.plannedAt = "Vui lòng chọn thời điểm dự kiến.";
    }

    if (!reason.trim()) {
      nextErrors.reason = "Vui lòng nhập lý do điều chuyển.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    try {
      const record = saveTransferPreview({
        asset,
        mode,
        departmentId,
        receiverId,
        individualId,
        locationId,
        plannedAt,
        reason,
      });

      router.push(`/movements/transfers/${record.id}`);
    } catch (error) {
        console.error("Lỗi lưu phiếu điều chuyển:", error);

      setNotice(
        error instanceof Error
          ? error.message
          : "Không thể lưu phiếu điều chuyển."
      );
    }
  }

  function handleCancel() {
    router.push("/movements");
  }

  return (
    <AssetLayout>
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Tạo phiếu điều chuyển
          </h1>

          <button
            type="button"
            onClick={handleCancel}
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

        {!loading && error && (
          <section className="rounded-lg border border-slate-200 bg-white p-8 text-center">
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>

            <button
              type="button"
              onClick={handleCancel}
              className="mt-4 rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700"
            >
              Quay lại danh sách
            </button>
          </section>
        )}

        {!loading && !error && asset && (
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
                      conditionColors[asset.condition_status]
                    }`}
                  >
                    {conditionLabels[asset.condition_status]}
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
                  <p className="text-xs text-slate-500">Đơn vị hiện tại</p>
                  <p className="mt-1 text-sm font-medium text-slate-900">
                    {asset.department_name || "Chưa phân bổ"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-slate-500">Người phụ trách</p>
                  <p className="mt-1 text-sm font-medium text-slate-900">
                    {asset.custodian_name || "Chưa có người phụ trách"}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-slate-500">Vị trí hiện tại</p>
                  <p className="mt-1 text-sm font-medium text-slate-900">
                    {asset.location_name || "Chưa cập nhật"}
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-lg border border-slate-200 bg-white px-4 py-3">
              <form onSubmit={handleSubmit}>
                <h2 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
                  Thông tin điều chuyển
                </h2>

                <div className="mt-3">
                  <label className="block text-[13px] font-medium text-slate-700">
                    Hình thức điều chuyển{" "}
                    <span className="text-red-500">*</span>
                  </label>

                  <div className="mt-2 flex flex-wrap gap-6">
                    {([
                      ["department", "Cho đơn vị / phòng ban"],
                      ["individual", "Cho cá nhân"],
                    ] as const).map(([value, label]) => (
                      <label
                        key={value}
                        className="flex cursor-pointer items-center gap-2"
                      >
                        <input
                          type="radio"
                          name="transferMode"
                          value={value}
                          checked={mode === value}
                          onChange={() => handleModeChange(value)}
                          className="h-4 w-4 accent-[#2563EB]"
                        />

                        <span
                          className={`text-[13px] ${
                            mode === value
                              ? "font-medium text-[#2563EB]"
                              : "text-slate-500"
                          }`}
                        >
                          {label}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 md:grid-cols-2">
                  {mode === "department" ? (
                    <>
                      <div>
                        <label
                          htmlFor="department"
                          className="mb-1.5 block text-[13px] font-medium text-slate-700"
                        >
                          Đơn vị tiếp nhận{" "}
                          <span className="text-red-500">*</span>
                        </label>

                        <select
                          id="department"
                          value={departmentId}
                          onChange={(event) => {
                            setDepartmentId(event.target.value);
                            setReceiverId("");
                            setErrors((previous) => ({
                              ...previous,
                              departmentId: "",
                              receiverId: "",
                            }));
                          }}
                          className={`${fieldClass} ${
                            errors.departmentId ? "border-red-500" : ""
                          }`}
                        >
                          <option value="">Chọn đơn vị</option>
                          {transferDepartments.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                            </option>
                          ))}
                        </select>

                        {errors.departmentId && (
                          <p className="mt-1 text-xs text-red-500">
                            {errors.departmentId}
                          </p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="receiver"
                          className="mb-1.5 block text-[13px] font-medium text-slate-700"
                        >
                          Người đại diện tiếp nhận{" "}
                          <span className="text-red-500">*</span>
                        </label>

                        <select
                          id="receiver"
                          value={receiverId}
                          onChange={(event) => {
                            setReceiverId(event.target.value);
                            setErrors((previous) => ({
                              ...previous,
                              receiverId: "",
                            }));
                          }}
                          disabled={!departmentId}
                          className={`${fieldClass} ${
                            errors.receiverId ? "border-red-500" : ""
                          } disabled:cursor-not-allowed disabled:bg-slate-50`}
                        >
                          <option value="">
                            {departmentId
                              ? "Chọn người đại diện"
                              : "Chọn đơn vị trước"}
                          </option>

                          {filteredPeople.map((person) => (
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
                    </>
                  ) : (
                    <div>
                      <label
                        htmlFor="individual"
                        className="mb-1.5 block text-[13px] font-medium text-slate-700"
                      >
                        Cá nhân tiếp nhận{" "}
                        <span className="text-red-500">*</span>
                      </label>

                      <select
                        id="individual"
                        value={individualId}
                        onChange={(event) => {
                          setIndividualId(event.target.value);
                          setErrors((previous) => ({
                            ...previous,
                            individualId: "",
                          }));
                        }}
                        className={`${fieldClass} ${
                          errors.individualId ? "border-red-500" : ""
                        }`}
                      >
                        <option value="">Chọn cá nhân tiếp nhận</option>

                        {transferPeople.map((person) => (
                          <option key={person.id} value={person.id}>
                            {person.name} - {person.departmentName}
                          </option>
                        ))}
                      </select>

                      {errors.individualId && (
                        <p className="mt-1 text-xs text-red-500">
                          {errors.individualId}
                        </p>
                      )}
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="destinationLocation"
                      className="mb-1.5 block text-[13px] font-medium text-slate-700"
                    >
                      Vị trí đích{" "}
                      <span className="text-red-500">*</span>
                    </label>

                    <select
                      id="destinationLocation"
                      value={locationId}
                      onChange={(event) => {
                        setLocationId(event.target.value);
                        setErrors((previous) => ({
                          ...previous,
                          locationId: "",
                        }));
                      }}
                      className={`${fieldClass} ${
                        errors.locationId ? "border-red-500" : ""
                      }`}
                    >
                      <option value="">Chọn vị trí đích</option>

                      {transferLocations.map((location) => (
                        <option key={location.id} value={location.id}>
                          {location.name}
                        </option>
                      ))}
                    </select>

                    {errors.locationId && (
                      <p className="mt-1 text-xs text-red-500">
                        {errors.locationId}
                      </p>
                    )}

                    <p className="mt-1 text-[11px] text-amber-600">
                      Dữ liệu preview từ MockData.
                    </p>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
                      Thời điểm dự kiến{" "}
                      <span className="text-red-500">*</span>
                    </label>

                    <DateTimePicker
                      id="plannedAt"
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
                      htmlFor="reason"
                      className="mb-1.5 block text-[13px] font-medium text-slate-700"
                    >
                      Lý do điều chuyển{" "}
                      <span className="text-red-500">*</span>
                    </label>

                    <textarea
                      id="reason"
                      value={reason}
                      onChange={(event) => {
                        setReason(event.target.value);
                        setErrors((previous) => ({
                          ...previous,
                          reason: "",
                        }));
                      }}
                      placeholder="Nhập lý do điều chuyển..."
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
                    onClick={handleCancel}
                    className="h-9 min-w-24 rounded-md border border-slate-300 bg-white px-4 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    Hủy
                  </button>

                  <button
                    type="submit"
                    className="h-9 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700"
                  >
                    Lưu phiếu điều chuyển
                  </button>
                </div>
              </form>
            </section>
          </>
        )}
      </div>
    </AssetLayout>
  );
}
