
"use client";

import { useState } from "react";
import type { FormEvent } from "react";

import { Notice } from "@/components/handovers/HandoverInfo";

import {
  allocationConditionLabels,
  type ReceiptResult,
  type ReceiptFormData,
  type AllocationCondition,
} from "@/components/allocations/mockData";

type ReceiptFormProps = {
  onSubmit: (data: ReceiptFormData) => void;
  isSaving: boolean;
  error: string;
};

type FormErrors = Partial<Record<keyof ReceiptFormData, string>>;

const labelClass =
  "mb-2 block text-sm font-medium text-[#334155]";

const inputClass =
  "w-full rounded-md border bg-white px-3 text-sm text-[#334155] outline-none placeholder:text-[#94A3B8]";

function getInputClass(error?: string) {
  return `${inputClass} ${
    error
      ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-100"
      : "border-[#CBD5E1] focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100"
  }`;
}

export default function ReceiptForm({
  onSubmit,
  isSaving,
  error,
}: ReceiptFormProps) {
  const [formData, setFormData] = useState<ReceiptFormData>({
    result: "RECEIVED",
    condition_after: "",
    note: "",
  });

  const [errors, setErrors] = useState<FormErrors>({});

  const isReceived = formData.result === "RECEIVED";

  function updateField<K extends keyof ReceiptFormData>(
    field: K,
    value: ReceiptFormData[K]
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

  function handleResultChange(result: ReceiptResult) {
    setFormData((current) => ({
      ...current,
      result,
      condition_after: "",
      note: "",
    }));

    setErrors({});
  }

  function validateForm(): FormErrors {
    const nextErrors: FormErrors = {};

    if (isReceived && !formData.condition_after) {
      nextErrors.condition_after =
        "Vui lòng chọn tình trạng thực tế khi nhận.";
    }

    if (!isReceived && !formData.note.trim()) {
      nextErrors.note =
        "Vui lòng nhập lý do chưa tiếp nhận.";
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

    onSubmit({
      ...formData,
      note: formData.note.trim(),
    });
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="rounded-lg border border-[#E2E8F0] bg-white p-5"
    >
      <h2 className="border-b border-[#E2E8F0] pb-3 text-lg font-semibold text-[#0F172A]">
        Xác nhận tiếp nhận
      </h2>

      <div className="mt-4">
        <Notice>
          Chỉ người nhận được chỉ định hoặc người có quyền
          thay thế mới được xác nhận.
        </Notice>
      </div>

      <fieldset
        disabled={isSaving}
        className="mt-5 grid grid-cols-2 gap-x-5 gap-y-5 max-md:grid-cols-1"
      >
        <div>
          <label
            htmlFor="condition_after"
            className={labelClass}
          >
            Tình trạng thực tế khi nhận{" "}

            {isReceived && (
              <span className="text-red-600">*</span>
            )}
          </label>

          <select
            id="condition_after"
            required={isReceived}
            disabled={!isReceived || isSaving}
            aria-invalid={Boolean(errors.condition_after)}
            aria-describedby={
              errors.condition_after
                ? "condition_after-error"
                : undefined
            }
            value={formData.condition_after}
            onChange={(event) =>
              updateField(
                "condition_after",
                event.target.value as AllocationCondition | ""
              )
            }
            className={`${getInputClass(
              errors.condition_after
            )} h-10 disabled:bg-slate-50`}
          >
            <option value="">
              Ghi nhận tình trạng quan sát
            </option>

            {Object.entries(allocationConditionLabels).map(
              ([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              )
            )}
          </select>

          {errors.condition_after && (
            <p
              id="condition_after-error"
              className="mt-1.5 text-xs text-red-600"
            >
              {errors.condition_after}
            </p>
          )}
        </div>

        <div>
          <p className={labelClass}>
            Kết quả tiếp nhận{" "}
            <span className="text-red-600">*</span>
          </p>

          <div className="flex min-h-10 flex-wrap items-center gap-x-8 gap-y-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-[#334155]">
              <input
                type="radio"
                name="receipt_result"
                value="RECEIVED"
                checked={isReceived}
                onChange={() =>
                  handleResultChange("RECEIVED")
                }
                className="h-4 w-4 accent-[#2563EB]"
              />

              Đã tiếp nhận
            </label>

            <label className="flex cursor-pointer items-center gap-2 text-sm text-[#334155]">
              <input
                type="radio"
                name="receipt_result"
                value="NOT_RECEIVED"
                checked={!isReceived}
                onChange={() =>
                  handleResultChange("NOT_RECEIVED")
                }
                className="h-4 w-4 accent-[#2563EB]"
              />

              Chưa tiếp nhận
            </label>
          </div>

          <p className="mt-1 text-xs leading-5 text-[#64748B]">
            Nếu chưa tiếp nhận: bắt buộc nhập lý do,
            không chuyển trách nhiệm.
          </p>
        </div>

        {/* Chỉ yêu cầu lý do khi chưa tiếp nhận */}
        {!isReceived && (
          <div className="col-span-full">
            <label
              htmlFor="receipt_note"
              className={labelClass}
            >
              Lý do chưa tiếp nhận{" "}
              <span className="text-red-600">*</span>
            </label>

            <textarea
              id="receipt_note"
              required
              rows={3}
              aria-invalid={Boolean(errors.note)}
              aria-describedby={
                errors.note
                  ? "receipt_note-error"
                  : undefined
              }
              value={formData.note}
              onChange={(event) =>
                updateField("note", event.target.value)
              }
              placeholder="Nhập lý do chưa tiếp nhận tài sản..."
              className={`${getInputClass(
                errors.note
              )} min-h-[80px] resize-y py-3`}
            />

            {errors.note && (
              <p
                id="receipt_note-error"
                className="mt-1.5 text-xs text-red-600"
              >
                {errors.note}
              </p>
            )}
          </div>
        )}
      </fieldset>

      {error && (
        <div
          role="alert"
          className="mt-5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600"
        >
          {error}
        </div>
      )}

      <div className="mt-6 flex justify-end">
        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex h-11 min-w-[190px] items-center justify-center rounded-lg bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSaving
            ? "Đang xác nhận..."
            : "Xác nhận kết quả"}
        </button>
      </div>
    </form>
  );
}
