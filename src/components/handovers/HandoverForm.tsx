
"use client";

import { useState } from "react";
import type { FormEvent } from "react";

import DateTimePicker from "@/components/DateTimePicker";

import { conditionLabels } from "@/components/assets/mockData";

import type {
  Allocation,
  AllocationOption,
  HandoverFormData,
} from "@/components/allocations/mockData";

import type { UIAsset } from "@/types/asset";

type HandoverFormProps = {
  allocation: Allocation;
  asset: UIAsset;
  users: AllocationOption[];
  onSubmit: (data: HandoverFormData) => void;
  onCancel: () => void;
  isSaving: boolean;
  error: string;
};

type FormErrors = Partial<Record<keyof HandoverFormData, string>>;

const sectionClass =
  "rounded-lg border border-[#E2E8F0] bg-white p-5";

const titleClass =
  "border-b border-[#E2E8F0] pb-3 text-lg font-semibold text-[#0F172A]";

const labelClass =
  "mb-2 block text-sm font-medium text-[#334155]";

const inputClass =
  "h-10 w-full rounded-md border bg-white px-3 text-sm text-[#334155] outline-none";

const readOnlyClass =
  "flex min-h-10 items-center rounded-md border border-[#CBD5E1] bg-slate-50 px-3 py-2 text-sm text-[#334155]";

function getInputClass(error?: string) {
  return `${inputClass} ${
    error
      ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-100"
      : "border-[#CBD5E1] focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100"
  }`;
}

function ReadOnlyField({
  label,
  value,
  required = false,
}: {
  label: string;
  value: string;
  required?: boolean;
}) {
  return (
    <div>
      <p className={labelClass}>
        {label}

        {required && (
          <span className="ml-1 text-red-600">*</span>
        )}
      </p>

      <div className={readOnlyClass}>
        {value || "—"}
      </div>
    </div>
  );
}

export default function HandoverForm({
  allocation,
  asset,
  users,
  onSubmit,
  onCancel,
  isSaving,
  error,
}: HandoverFormProps) {
  const [formData, setFormData] = useState<HandoverFormData>({
    handover_by: "",
    expected_handover_at: allocation.planned_at,
  });

  const [errors, setErrors] = useState<FormErrors>({});

  function updateField<K extends keyof HandoverFormData>(
    field: K,
    value: HandoverFormData[K]
  ) {
    setFormData((current) => ({
      ...current,
      [field]: value,
    }));

    setErrors((current) => ({
      ...current,
      [field]: undefined,
    }));
  }

  function validateForm(): FormErrors {
    const nextErrors: FormErrors = {};

    if (
      !users.some((item) => item.id === formData.handover_by)
    ) {
      nextErrors.handover_by = "Vui lòng chọn người giao.";
    }

    if (!formData.expected_handover_at) {
      nextErrors.expected_handover_at =
        "Vui lòng chọn thời điểm dự kiến bàn giao.";
    } else if (
      Number.isNaN(Date.parse(formData.expected_handover_at))
    ) {
      nextErrors.expected_handover_at =
        "Thời điểm dự kiến bàn giao không hợp lệ.";
    }

    return nextErrors;
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSaving) return;

    const nextErrors = validateForm();

    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    onSubmit(formData);
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="space-y-5"
    >
      <section className={sectionClass}>
        <h2 className={titleClass}>
          Thông tin bàn giao
        </h2>

        <fieldset
          disabled={isSaving}
          className="mt-4 grid grid-cols-2 gap-x-5 gap-y-5 max-sm:grid-cols-1"
        >
          <div>
            <label
              htmlFor="handover_by"
              className={labelClass}
            >
              Người giao{" "}
              <span className="text-red-600">*</span>
            </label>

            <select
              id="handover_by"
              required
              aria-invalid={Boolean(errors.handover_by)}
              aria-describedby={
                errors.handover_by
                  ? "handover_by-error"
                  : undefined
              }
              value={formData.handover_by}
              onChange={(event) =>
                updateField("handover_by", event.target.value)
              }
              className={getInputClass(errors.handover_by)}
            >
              <option value="">
                Chọn người giao
              </option>

              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name}
                </option>
              ))}
            </select>

            {errors.handover_by && (
              <p
                id="handover_by-error"
                className="mt-1.5 text-xs text-red-600"
              >
                {errors.handover_by}
              </p>
            )}
          </div>

          {/* Giữ nguyên thông tin bên nhận theo phiếu phân bổ */}
          <ReadOnlyField
            label="Người nhận"
            value={allocation.custodian_name}
            required
          />

          <ReadOnlyField
            label="Đơn vị giao (theo nghiệp vụ)"
            value={asset.department_name || "Chưa xác định"}
          />

          <ReadOnlyField
            label="Đơn vị nhận (theo nghiệp vụ)"
            value={
              allocation.target_type === "DEPARTMENT"
                ? allocation.department_name
                : "Không áp dụng"
            }
          />

          <ReadOnlyField
            label="Vị trí nhận dự kiến"
            value={allocation.location_name}
            required
          />

          <div>
            <label
              htmlFor="expected_handover_at"
              className={labelClass}
            >
              Thời điểm dự kiến{" "}
              <span className="text-red-600">*</span>
            </label>

            <DateTimePicker
              id="expected_handover_at"
              value={formData.expected_handover_at}
              disabled={isSaving}
              error={errors.expected_handover_at || ""}
              onChange={(value) =>
                updateField("expected_handover_at", value)
              }
            />
          </div>

          <ReadOnlyField
            label="Tình trạng thực tế khi giao"
            value={conditionLabels[asset.condition_status]}
          />

          <ReadOnlyField
            label="Vị trí giao hiện tại"
            value={asset.location_name || "Chưa xác định"}
          />
        </fieldset>

        {error && (
          <div
            role="alert"
            className="mt-5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600"
          >
            {error}
          </div>
        )}
      </section>

      <div className="flex items-center justify-end gap-3">
        <button
          type="button"
          disabled={isSaving}
          onClick={onCancel}
          className="inline-flex h-10 min-w-[100px] items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50 disabled:opacity-50"
        >
          Hủy
        </button>

        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex h-10 min-w-[136px] items-center justify-center rounded-lg bg-[#2563EB] px-4 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSaving ? "Đang lưu..." : "Lưu phiếu bàn giao"}
        </button>
      </div>
    </form>
  );
}
