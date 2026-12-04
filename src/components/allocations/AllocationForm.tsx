
"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import DateTimePicker from "@/components/DateTimePicker";

import type {
  AllocationFormData,
  AllocationTarget,
  AllocationOption,
  AllocationCustodian,
} from "@/components/allocations/mockData";

type AllocationFormProps = {
  departments: AllocationOption[];
  custodians: AllocationCustodian[];
  locations: AllocationOption[];
  onSubmit: (data: AllocationFormData) => void;
  onCancel: () => void;
  isSaving: boolean;
  error: string;
};

type FormErrors = Partial<Record<keyof AllocationFormData, string>>;

const inputClass =
  "h-10 w-full rounded-md border bg-white px-3 text-sm text-[#334155] outline-none disabled:bg-slate-50";

const labelClass =
  "mb-2 block text-sm font-medium text-[#334155]";

function getInputClass(error?: string) {
  return `${inputClass} ${
    error
      ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-100"
      : "border-[#CBD5E1] focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100"
  }`;
}

function FieldError({
  message,
  id,
}: {
  message?: string;
  id: string;
}) {
  if (!message) return null;

  return (
    <p id={id} className="mt-1.5 text-xs text-red-600">
      {message}
    </p>
  );
}

export default function AllocationForm({
  departments,
  custodians,
  locations,
  onSubmit,
  onCancel,
  isSaving,
  error,
}: AllocationFormProps) {
  const [formData, setFormData] = useState<AllocationFormData>({
    target_type: "DEPARTMENT",
    department_id: "",
    custodian_id: "",
    location_id: "",
    planned_at: "",
  });

  const [errors, setErrors] = useState<FormErrors>({});

  const isDepartment = formData.target_type === "DEPARTMENT";

  // Lọc người đại diện theo đơn vị đã chọn
  const filteredCustodians = isDepartment
    ? custodians.filter(
        (item) => item.department_id === formData.department_id
      )
    : custodians;

  function updateField<K extends keyof AllocationFormData>(
    field: K,
    value: AllocationFormData[K]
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

  function handleTargetChange(target: AllocationTarget) {
    setFormData((current) => ({
      ...current,
      target_type: target,
      department_id: "",
      custodian_id: "",
    }));

    setErrors((current) => ({
      ...current,
      department_id: undefined,
      custodian_id: undefined,
    }));
  }

  function handleDepartmentChange(departmentId: string) {
    setFormData((current) => ({
      ...current,
      department_id: departmentId,
      custodian_id: "",
    }));

    setErrors((current) => ({
      ...current,
      department_id: undefined,
      custodian_id: undefined,
    }));
  }

  function validateForm(): FormErrors {
    const nextErrors: FormErrors = {};

    if (
      isDepartment &&
      !departments.some((item) => item.id === formData.department_id)
    ) {
      nextErrors.department_id = "Vui lòng chọn đơn vị tiếp nhận.";
    }

    if (
      !filteredCustodians.some(
        (item) => item.id === formData.custodian_id
      )
    ) {
      nextErrors.custodian_id = isDepartment
        ? "Vui lòng chọn người phụ trách đại diện."
        : "Vui lòng chọn người nhận.";
    }

    if (!locations.some((item) => item.id === formData.location_id)) {
      nextErrors.location_id = "Vui lòng chọn vị trí sử dụng.";
    }

    if (!formData.planned_at) {
      nextErrors.planned_at =
        "Vui lòng chọn thời điểm dự kiến bàn giao.";
    } else if (Number.isNaN(Date.parse(formData.planned_at))) {
      nextErrors.planned_at =
        "Thời điểm dự kiến bàn giao không hợp lệ.";
    }

    return nextErrors;
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSaving) return;

    // Hiển thị lỗi ở tất cả trường chưa hợp lệ
    const nextErrors = validateForm();

    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    onSubmit({
      ...formData,
      department_id: isDepartment ? formData.department_id : "",
    });
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="space-y-6"
    >
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
        <h2 className="border-b border-[#E2E8F0] pb-3 text-lg font-semibold text-[#0F172A]">
          Thông tin phân bổ
        </h2>

        <fieldset disabled={isSaving} className="mt-4 space-y-5">
          <div>
            <p className={labelClass}>
              Hình thức giao{" "}
              <span className="text-red-600">*</span>
            </p>

            <div className="flex flex-wrap items-center gap-x-16 gap-y-3">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-[#334155]">
                <input
                  type="radio"
                  name="target_type"
                  value="DEPARTMENT"
                  checked={isDepartment}
                  onChange={() => handleTargetChange("DEPARTMENT")}
                  className="h-4 w-4 accent-[#2563EB]"
                />

                Cho đơn vị / phòng ban
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-sm text-[#334155]">
                <input
                  type="radio"
                  name="target_type"
                  value="INDIVIDUAL"
                  checked={!isDepartment}
                  onChange={() => handleTargetChange("INDIVIDUAL")}
                  className="h-4 w-4 accent-[#2563EB]"
                />

                Cho cá nhân
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-5 gap-y-5 max-sm:grid-cols-1">
            {isDepartment && (
              <div>
                <label htmlFor="department_id" className={labelClass}>
                  Đơn vị tiếp nhận{" "}
                  <span className="text-red-600">*</span>
                </label>

                <select
                  id="department_id"
                  required
                  aria-invalid={Boolean(errors.department_id)}
                  aria-describedby={
                    errors.department_id
                      ? "department_id-error"
                      : undefined
                  }
                  value={formData.department_id}
                  onChange={(event) =>
                    handleDepartmentChange(event.target.value)
                  }
                  className={getInputClass(errors.department_id)}
                >
                  <option value="">Chọn đơn vị</option>

                  {departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </select>

                <FieldError
                  id="department_id-error"
                  message={errors.department_id}
                />
              </div>
            )}

            <div>
              <label htmlFor="custodian_id" className={labelClass}>
                {isDepartment
                  ? "Người phụ trách đại diện"
                  : "Người nhận"}{" "}
                <span className="text-red-600">*</span>
              </label>

              <select
                id="custodian_id"
                required
                disabled={isDepartment && !formData.department_id}
                aria-invalid={Boolean(errors.custodian_id)}
                aria-describedby={
                  errors.custodian_id
                    ? "custodian_id-error"
                    : undefined
                }
                value={formData.custodian_id}
                onChange={(event) =>
                  updateField("custodian_id", event.target.value)
                }
                className={getInputClass(errors.custodian_id)}
              >
                <option value="">
                  {isDepartment
                    ? "Chọn người đại diện"
                    : "Chọn người nhận"}
                </option>

                {filteredCustodians.map((custodian) => (
                  <option key={custodian.id} value={custodian.id}>
                    {custodian.name}
                  </option>
                ))}
              </select>

              <FieldError
                id="custodian_id-error"
                message={errors.custodian_id}
              />
            </div>

            {!isDepartment && (
              <div className="max-sm:hidden" />
            )}

            <div>
              <label htmlFor="location_id" className={labelClass}>
                Vị trí sử dụng{" "}
                <span className="text-red-600">*</span>
              </label>

              <select
                id="location_id"
                required
                aria-invalid={Boolean(errors.location_id)}
                aria-describedby={
                  errors.location_id
                    ? "location_id-error"
                    : undefined
                }
                value={formData.location_id}
                onChange={(event) =>
                  updateField("location_id", event.target.value)
                }
                className={getInputClass(errors.location_id)}
              >
                <option value="">Chọn vị trí</option>

                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </select>

              <FieldError
                id="location_id-error"
                message={errors.location_id}
              />
            </div>

            <div>
              <label htmlFor="planned_at" className={labelClass}>
                Thời điểm dự kiến bàn giao{" "}
                <span className="text-red-600">*</span>
              </label>

              <DateTimePicker
                id="planned_at"
                value={formData.planned_at}
                disabled={isSaving}
                error={errors.planned_at || ""}
                onChange={(value) =>
                  updateField("planned_at", value)
                }
              />
            </div>
          </div>
        </fieldset>

        <div className="mt-6 flex items-start gap-3 rounded-md border border-blue-100 bg-blue-50 px-4 py-3">
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            className="shrink-0 text-[#2563EB]"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 11v5M12 8h.01" />
          </svg>

          <p className="text-[13px] leading-5 text-[#64748B]">
            Thông tin quản lý tài sản chỉ thay đổi
            sau khi xác nhận tiếp nhận thành công.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600"
          >
            {error}
          </div>
        )}
      </section>

      <div className="flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={isSaving}
          className="inline-flex h-10 min-w-[100px] items-center justify-center rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50 disabled:opacity-50"
        >
          Hủy
        </button>

        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex h-10 min-w-[136px] items-center justify-center rounded-md bg-[#2563EB] px-4 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSaving ? "Đang lưu..." : "Lưu phân bổ"}
        </button>
      </div>
    </form>
  );
}
