"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";
import DateTimePicker from "@/components/DateTimePicker";
import { fetchAssetDetailById } from "@/lib/api/assets";
import {
  createTransferApi,
  fetchMovementOptions,
  type ApiOptionDepartment,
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

type TransferMode = "department" | "individual";

function CreateTransferContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const assetId = searchParams.get("assetId") || "";

  const [asset, setAsset] = useState<UIAsset | null>(null);
  const [departments, setDepartments] = useState<ApiOptionDepartment[]>([]);
  const [receivers, setReceivers] = useState<ApiOptionUser[]>([]);
  const [locations, setLocations] = useState<ApiOptionLocation[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const [mode, setMode] = useState<TransferMode>("department");
  const [departmentId, setDepartmentId] = useState("");
  const [custodianId, setCustodianId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [plannedAt, setPlannedAt] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let mounted = true;

    async function load() {
      if (!assetId) {
        setLoadError("Chưa chọn tài sản cần điều chuyển.");
        setLoading(false);
        return;
      }

      setLoading(true);
      setLoadError("");

      try {
        const [detail, deptOpts, recvOpts, locOpts] = await Promise.all([
          fetchAssetDetailById(assetId),
          fetchMovementOptions<ApiOptionDepartment>("TRANSFER", "departments", {
            limit: 50,
          }),
          fetchMovementOptions<ApiOptionUser>("TRANSFER", "receivers", {
            limit: 50,
          }),
          fetchMovementOptions<ApiOptionLocation>("TRANSFER", "locations", {
            limit: 50,
          }),
        ]);

        if (!mounted) return;

        if (!detail) {
          setLoadError("Không tìm thấy hồ sơ tài sản.");
          return;
        }

        setAsset(detail);
        setDepartments(deptOpts);
        setReceivers(recvOpts);
        setLocations(locOpts);
        if (detail.location_id !== null) {
          setLocationId(String(detail.location_id));
        }
      } catch (err) {
        if (!mounted) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : "Không thể tải thông tin tài sản và danh mục điều chuyển."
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

  const filteredReceivers =
    mode === "department" && departmentId
      ? receivers.filter(
          (u) => !u.departmentId || String(u.departmentId) === departmentId
        )
      : receivers;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!asset || isSaving) return;

    const nextErrors: Record<string, string> = {};
    if (mode === "department" && !departmentId) {
      nextErrors.departmentId = "Vui lòng chọn đơn vị tiếp nhận.";
    }
    if (!custodianId) {
      nextErrors.custodianId = "Vui lòng chọn người phụ trách mới.";
    }
    if (!locationId) {
      nextErrors.locationId = "Vui lòng chọn vị trí đích.";
    }
    if (!reason.trim()) {
      nextErrors.reason = "Vui lòng nhập lý do điều chuyển.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSubmitError("");
    setIsSaving(true);

    try {
      const created = await createTransferApi({
        assetId: asset.id,
        departmentId: mode === "department" ? departmentId : null,
        custodianId,
        locationId,
        expectedHandoverAt: plannedAt || null,
        reason,
        note: note.trim() || null,
      });

      router.push(`/movements/transfers/${encodeURIComponent(created.id)}?created=1`);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Không thể tạo phiếu điều chuyển."
      );
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Tạo phiếu điều chuyển tài sản
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Lập phiếu điều chuyển (trạng thái Chờ bàn giao); trách nhiệm quản lý
            chỉ thay đổi sau khi người nhận xác nhận tiếp nhận.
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
          Đang tải thông tin tài sản và danh mục điều chuyển...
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
              Thông tin tài sản hiện tại (Bên nguồn)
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

            {(asset.condition_status === "DEGRADED" ||
              asset.condition_status === "UNKNOWN") && (
              <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Lưu ý: Tài sản đang ở tình trạng{" "}
                <strong>{conditionLabels[asset.condition_status]}</strong>. Ở
                bước ghi nhận bàn giao (Deliver), hệ thống sẽ yêu cầu xác nhận
                kết quả kiểm tra thực tế đủ điều kiện điều chuyển.
              </div>
            )}
          </section>

          <form
            onSubmit={handleSubmit}
            className="space-y-5 rounded-lg border border-[#E2E8F0] bg-white p-5"
          >
            <h2 className="border-b border-[#E2E8F0] pb-3 text-base font-semibold text-[#0F172A]">
              Thông tin đích điều chuyển
            </h2>

            <div className="flex flex-wrap gap-6">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-[#334155]">
                <input
                  type="radio"
                  name="transferMode"
                  checked={mode === "department"}
                  onChange={() => {
                    setMode("department");
                    setErrors({});
                  }}
                  className="accent-[#2563EB]"
                />
                Giao cho đơn vị / phòng ban
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-sm text-[#334155]">
                <input
                  type="radio"
                  name="transferMode"
                  checked={mode === "individual"}
                  onChange={() => {
                    setMode("individual");
                    setDepartmentId("");
                    setErrors({});
                  }}
                  className="accent-[#2563EB]"
                />
                Giao trực tiếp cho cá nhân
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {mode === "department" && (
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-[#334155]">
                    Đơn vị tiếp nhận <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={departmentId}
                    onChange={(e) => {
                      setDepartmentId(e.target.value);
                      setCustodianId("");
                    }}
                    disabled={isSaving}
                    className={fieldClass}
                  >
                    <option value="">-- Chọn đơn vị --</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.departmentName} ({d.departmentCode})
                      </option>
                    ))}
                  </select>
                  {errors.departmentId && (
                    <p className="mt-1 text-xs text-red-600">
                      {errors.departmentId}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-sm font-medium text-[#334155]">
                  Người phụ trách / Người nhận chỉ định{" "}
                  <span className="text-red-500">*</span>
                </label>
                <select
                  value={custodianId}
                  onChange={(e) => setCustodianId(e.target.value)}
                  disabled={isSaving}
                  className={fieldClass}
                >
                  <option value="">-- Chọn người nhận --</option>
                  {filteredReceivers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName}
                    </option>
                  ))}
                </select>
                {errors.custodianId && (
                  <p className="mt-1 text-xs text-red-600">
                    {errors.custodianId}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-[#334155]">
                  Vị trí đích <span className="text-red-500">*</span>
                </label>
                <select
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                  disabled={isSaving}
                  className={fieldClass}
                >
                  <option value="">-- Chọn vị trí đích --</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.locationName} ({l.locationCode})
                    </option>
                  ))}
                </select>
                {errors.locationId && (
                  <p className="mt-1 text-xs text-red-600">
                    {errors.locationId}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-[#334155]">
                  Thời điểm dự kiến bàn giao (tùy chọn khi nháp)
                </label>
                <DateTimePicker
                  id="transfer-planned-at"
                  value={plannedAt}
                  onChange={setPlannedAt}
                  disabled={isSaving}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#334155]">
                Lý do điều chuyển <span className="text-red-500">*</span>
              </label>
              <textarea
                rows={3}
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={isSaving}
                placeholder="Nhập lý do điều chuyển thiết bị..."
                className="w-full rounded-md border border-[#CBD5E1] bg-white p-3 text-sm text-[#334155] outline-none focus:border-[#2563EB]"
              />
              {errors.reason && (
                <p className="mt-1 text-xs text-red-600">{errors.reason}</p>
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
                placeholder="Ghi chú kèm theo phiếu điều chuyển..."
                className={fieldClass}
              />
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
                {isSaving ? "Đang lưu..." : "Lưu phiếu điều chuyển"}
              </button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}

export default function CreateTransferPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F7FA] p-8 text-center text-sm text-[#64748B]">
          Đang tải trang tạo phiếu điều chuyển...
        </div>
      }
    >
      <AssetLayout>
        <CreateTransferContent />
      </AssetLayout>
    </Suspense>
  );
}
