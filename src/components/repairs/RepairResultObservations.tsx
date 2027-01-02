"use client";

import type { RepairObservation } from "./demoData";

import {
  repairDispositionLabels,
  repairSourceLabels,
  type RepairDisposition,
  type RepairOutcome,
} from "./repairTypes";

import type { RepairFieldErrors } from "./repairActions";

import {
  RepairField,
  FieldError,
  inputClass,
  formatRepairDateTime,
} from "./RepairCommon";

export type ObservationDraft = {
  disposition: RepairDisposition | "";
  evidence: string;
};

export const emptyObservation: ObservationDraft = {
  disposition: "",
  evidence: "",
};

export function getAllowedDispositions(
  outcome: RepairOutcome | ""
): RepairDisposition[] {
  switch (outcome) {
    case "REPAIRED":
      return ["RESOLVED", "NOT_CONFIRMED"];

    case "NO_FAULT_FOUND":
      return ["NOT_CONFIRMED"];

    case "UNRESOLVED":
      return ["RESOLVED", "NOT_CONFIRMED", "UNRESOLVED"];

    default:
      return [];
  }
}

type Props = {
  observations: RepairObservation[];
  outcome: RepairOutcome | "";
  values: Record<string, ObservationDraft>;
  errors: RepairFieldErrors;
  disabled?: boolean;
  onChange: (
    id: string,
    changes: Partial<ObservationDraft>
  ) => void;
};

export default function RepairResultObservations({
  observations,
  outcome,
  values,
  errors,
  disabled,
  onChange,
}: Props) {
  const active = observations.filter(
    (item) => !item.excluded
  );

  const excluded = observations.filter(
    (item) => item.excluded
  );

  const allowedDispositions =
    getAllowedDispositions(outcome);

  return (
    <div className="space-y-4 border-t border-slate-200 pt-5">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">
          Kết quả các phát hiện
        </h3>

        <p className="mt-1 text-xs text-slate-500">
          Ghi nhận kết quả và căn cứ kiểm tra của các phát hiện còn hiệu lực.
        </p>
      </div>

      <FieldError message={errors.observations} />

      {!active.length && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-500">
          Không còn phát hiện hiệu lực cần ghi nhận kết quả.
        </div>
      )}

      {active.map((item) => {
        const value = values[item.id] || emptyObservation;
        const key = `observation-${item.id}`;

        const dispositionError =
          errors[`${key}-disposition`];

        const evidenceError =
          errors[`${key}-evidence`];

        const hasError =
          errors[key] ||
          dispositionError ||
          evidenceError;

        return (
          <div
            key={item.id}
            className={`space-y-4 rounded-lg border p-4 ${
              hasError ? "border-red-300" : "border-slate-200"
            }`}
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded bg-slate-100 px-2 py-1 text-slate-600">
                  {item.isInitial
                    ? "Phát hiện ban đầu"
                    : "Phát hiện bổ sung"}
                </span>

                <span className="text-slate-500">
                  {repairSourceLabels[item.sourceType]}
                </span>
              </div>

              <p className="whitespace-pre-wrap break-words text-sm font-medium text-slate-800">
                {item.description}
              </p>

              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
                <span>
                  Phát hiện: {formatRepairDateTime(item.detectedAt)}
                </span>

                <span>
                  Người báo: {item.reporterName || "—"}
                </span>
              </div>

              {item.maintenanceWorkCode && (
                <p className="text-xs text-blue-700">
                  Công việc bảo trì: {item.maintenanceWorkCode}
                </p>
              )}
            </div>

            <RepairField
              label="Kết quả phát hiện"
              required
              error={dispositionError}
              htmlFor={`${key}-disposition`}
            >
              <select
                id={`${key}-disposition`}
                className={inputClass(dispositionError)}
                value={value.disposition}
                disabled={disabled || !outcome}
                aria-invalid={Boolean(dispositionError)}
                onChange={(event) =>
                  onChange(item.id, {
                    disposition: event.target.value as
                      | RepairDisposition
                      | "",
                  })
                }
              >
                <option value="">
                  {outcome
                    ? "Chọn kết quả phát hiện"
                    : "Chọn kết quả sửa chữa trước"}
                </option>

                {allowedDispositions.map((disposition) => (
                  <option
                    key={disposition}
                    value={disposition}
                  >
                    {repairDispositionLabels[disposition]}
                  </option>
                ))}
              </select>
            </RepairField>

            <RepairField
              label="Căn cứ đánh giá"
              required
              error={evidenceError}
              htmlFor={`${key}-evidence`}
            >
              <textarea
                id={`${key}-evidence`}
                rows={3}
                className={`${inputClass(evidenceError)} resize-y`}
                value={value.evidence}
                placeholder="Nhập kết quả kiểm tra và căn cứ kết luận..."
                disabled={disabled}
                aria-invalid={Boolean(evidenceError)}
                onChange={(event) =>
                  onChange(item.id, {
                    evidence: event.target.value,
                  })
                }
              />
            </RepairField>

            <FieldError message={errors[key]} />
          </div>
        );
      })}

      {excluded.length > 0 && (
        <div className="space-y-3">
          <h4 className="text-sm font-medium text-slate-600">
            Phát hiện đã loại trừ
          </h4>

          {excluded.map((item) => (
            <div
              key={item.id}
              className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4"
            >
              <span className="rounded bg-red-50 px-2 py-1 text-xs font-medium text-red-700">
                Đã loại trừ
              </span>

              <p className="whitespace-pre-wrap break-words text-sm text-slate-700">
                {item.description}
              </p>

              <p className="text-xs text-slate-500">
                Lý do: {item.exclusionReason || "—"}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}