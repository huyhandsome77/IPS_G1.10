"use client";

import {
  useState,
  type FormEvent,
} from "react";

import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import DateTimePicker from "@/components/DateTimePicker";

import {
  formatMaintenanceDate,
  intervalUnitLabels,
  type MaintenanceIntervalUnit,
} from "./demoData";

import {
  maintenanceToday,
  calculateDueDate,
  createMaintenancePlan,
  updateMaintenancePlan,
  type MaintenancePlan,
  type PlanInput,
} from "./maintenanceCatalog";

import {
  card,
  input,
  primary,
  secondary,
  useAccess,
  useCatalog,
  Header,
  PreviewPanel,
  Field,
  ReadField,
  AssetSelect,
  AssetInformation,
  ErrorMessage,
  errorText,
} from "./MaintenanceCommon";

import { ChecklistEditor } from "./ChecklistEditor";

export type PlanFormProps = {
  initialPlan?: MaintenancePlan;
};

type PlanFormErrors = Partial<
  Record<
    | "assetId"
    | "name"
    | "anchorDate"
    | "intervalValue"
    | "intervalUnit"
    | "checklist"
    | "reason",
    string
  >
>;

// Khởi tạo dữ liệu biểu mẫu
function getInitialValues(
  initialPlan?: MaintenancePlan
): PlanInput {
  return {
    assetId: initialPlan?.assetId || "",
    name: initialPlan?.name || "",
    anchorDate:
      initialPlan?.anchorDate || maintenanceToday(),
    intervalValue: initialPlan?.intervalValue || 1,
    intervalUnit: initialPlan?.intervalUnit || "MONTH",
    checklist:
      initialPlan?.checklist.map((item) => ({
        ...item,
      })) || [],
  };
}

// Hiển thị trạng thái lỗi của trường nhập liệu
function fieldClassName(hasError: boolean) {
  if (!hasError) return input;

  return input
    .replace(
      "border-slate-300",
      "border-red-500"
    )
    .replace(
      "focus:border-blue-500",
      "focus:border-red-500"
    )
    .replace(
      "focus:ring-blue-100",
      "focus:ring-red-100"
    );
}

function FieldError({
  message,
  id,
}: {
  message?: string;
  id?: string;
}) {
  if (!message) return null;

  return (
    <p
      id={id}
      role="alert"
      className="mt-1 text-xs font-medium text-red-600"
    >
      {message}
    </p>
  );
}

// Chuẩn hóa dữ liệu kế hoạch
function normalizePlanInput(
  values: PlanInput
): PlanInput {
  return {
    ...values,
    name: values.name.trim(),
    checklist: values.checklist.map((item) => ({
      ...item,
      name: item.name.trim(),
    })),
  };
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  if (Number.isNaN(date.getTime())) {
    return false;
  }

  return date.toISOString().slice(0, 10) === value;
}

export function PlanForm({
  initialPlan,
}: PlanFormProps) {
  const router = useRouter();

  const access = useAccess();

  const { plans } = useCatalog();

  const isEditing = Boolean(initialPlan);

  const allowed =
    access.can("maintenance.plan.manage") &&
    initialPlan?.status !== "ENDED";

  // Trạng thái biểu mẫu
  const [values, setValues] = useState<PlanInput>(
    () => getInitialValues(initialPlan)
  );

  const [reason, setReason] = useState("");

  const [error, setError] = useState("");

  const [submitted, setSubmitted] = useState(false);

  const [saving, setSaving] = useState(false);

  const [formVersion, setFormVersion] = useState(0);

  const unavailable = plans
    .filter(
      (plan) =>
        plan.status !== "ENDED" &&
        plan.id !== initialPlan?.id
    )
    .map((plan) => plan.assetId);

  const disabled = !allowed || saving;

  const back = initialPlan
    ? `/maintenance/plans/${initialPlan.id}`
    : "/maintenance/plans";

  // Đặt lại biểu mẫu và trạng thái kiểm tra dữ liệu
  function resetForm() {
    setValues(getInitialValues(initialPlan));
    setReason("");
    setError("");
    setSubmitted(false);
    setFormVersion((previous) => previous + 1);
  }

  function handleCancel() {
    if (saving) return;

    resetForm();

    router.replace(back);
  }

  // Tính ngày hạn kỳ đầu tiên theo lịch gốc
  let firstDue: string | null = null;

  try {
    if (
      isValidDate(values.anchorDate) &&
      Number.isSafeInteger(values.intervalValue) &&
      values.intervalValue > 0 &&
      Object.prototype.hasOwnProperty.call(
        intervalUnitLabels,
        values.intervalUnit
      )
    ) {
      firstDue = calculateDueDate(
        values.anchorDate,
        values.intervalValue,
        values.intervalUnit
      );

      if (firstDue && !isValidDate(firstDue)) {
        firstDue = null;
      }
    }
  } catch {
    firstDue = null;
  }

  function updateField<K extends keyof PlanInput>(
    key: K,
    value: PlanInput[K]
  ) {
    setValues((previous) => ({
      ...previous,
      [key]: value,
    }));

    setError("");
  }

  // Kiểm tra dữ liệu kế hoạch
  function validate(): PlanFormErrors {
    const errors: PlanFormErrors = {};

    if (!values.assetId) {
      errors.assetId =
        "Vui lòng chọn tài sản áp dụng.";
    } else if (
      !isEditing &&
      unavailable.includes(values.assetId)
    ) {
      errors.assetId =
        "Tài sản đã có kế hoạch bảo trì chưa kết thúc.";
    }

    const normalizedName = values.name.trim();

    if (!normalizedName) {
      errors.name =
        "Vui lòng nhập tên kế hoạch.";
    } else if (normalizedName.length > 200) {
      errors.name =
        "Tên kế hoạch không được vượt quá 200 ký tự.";
    }

    if (!values.anchorDate) {
      errors.anchorDate =
        "Vui lòng chọn ngày bắt đầu áp dụng.";
    } else if (!isValidDate(values.anchorDate)) {
      errors.anchorDate =
        "Ngày bắt đầu áp dụng không hợp lệ.";
    }

    if (
      !Number.isSafeInteger(values.intervalValue) ||
      values.intervalValue < 1
    ) {
      errors.intervalValue =
        "Chu kỳ bảo trì phải là số nguyên lớn hơn 0.";
    }

    if (
      !Object.prototype.hasOwnProperty.call(
        intervalUnitLabels,
        values.intervalUnit
      )
    ) {
      errors.intervalUnit =
        "Vui lòng chọn đơn vị chu kỳ hợp lệ.";
    }

    if (
      !errors.anchorDate &&
      !errors.intervalValue &&
      !errors.intervalUnit &&
      !firstDue
    ) {
      errors.intervalValue =
        "Không thể xác định ngày hạn của kỳ đầu tiên.";
    }

    if (values.checklist.length === 0) {
      errors.checklist =
        "Vui lòng thêm ít nhất một hạng mục bảo trì.";
    } else if (
      values.checklist.some(
        (item) => !item.name.trim()
      )
    ) {
      errors.checklist =
        "Nội dung hạng mục bảo trì không được để trống.";
    }

    if (isEditing && !reason.trim()) {
      errors.reason =
        "Vui lòng nhập lý do điều chỉnh kế hoạch.";
    }

    return errors;
  }

  const fieldErrors: PlanFormErrors = submitted
    ? validate()
    : {};

  // Kiểm tra nội dung thay đổi khi chỉnh sửa
  function hasPlanChanges(): boolean {
    if (!initialPlan) return true;

    const original = normalizePlanInput(
      getInitialValues(initialPlan)
    );

    const current = normalizePlanInput(values);

    return (
      original.assetId !== current.assetId ||
      original.name !== current.name ||
      original.anchorDate !== current.anchorDate ||
      original.intervalValue !== current.intervalValue ||
      original.intervalUnit !== current.intervalUnit ||
      JSON.stringify(original.checklist) !==
        JSON.stringify(current.checklist)
    );
  }

  function focusFirstError(
    form: HTMLFormElement,
    errors: PlanFormErrors
  ) {
    const firstField = Object.keys(errors)[0];

    if (!firstField) return;

    requestAnimationFrame(() => {
      const container = form.querySelector<HTMLElement>(
        `[data-plan-field="${firstField}"]`
      );

      if (!container) return;

      container.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });

      const control =
        container.querySelector<HTMLElement>(
          "input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)"
        );

      control?.focus({
        preventScroll: true,
      });
    });
  }

  // Lưu kế hoạch bảo trì
  async function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!allowed || saving) return;

    const form = event.currentTarget;

    setSubmitted(true);
    setError("");

    const validationErrors = validate();

    if (Object.keys(validationErrors).length > 0) {
      focusFirstError(form, validationErrors);
      return;
    }

    if (isEditing && !hasPlanChanges()) {
      setError(
        "Chưa có nội dung kế hoạch nào được thay đổi. Vui lòng điều chỉnh thông tin trước khi lưu."
      );
      return;
    }

    setSaving(true);

    try {
      const payload = normalizePlanInput(values);

      const plan = initialPlan
        ? await updateMaintenancePlan(
            initialPlan.id,
            payload,
            reason.trim(),
            access.actor,
            initialPlan.revisionNo
          )
        : await createMaintenancePlan(
            payload,
            access.actor
          );

      resetForm();

      router.replace(`/maintenance/plans/${plan.id}`);
    } catch (caughtError) {
      setError(errorText(caughtError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5 pb-8">
      <Header
        title={
          isEditing
            ? "Chỉnh sửa kế hoạch bảo trì"
            : "Tạo kế hoạch bảo trì"
        }
        description={
          isEditing
            ? "Điều chỉnh kế hoạch, giữ nguyên lịch sử các kỳ đã chốt"
            : "Thiết lập kế hoạch bảo trì định kỳ cho tài sản"
        }
        actions={
          <button
            type="button"
            className={secondary}
            disabled={saving}
            onClick={handleCancel}
          >
            <ArrowLeft size={16} />
            Quay lại
          </button>
        }
      />

      <PreviewPanel access={access} />

      <form
        key={formVersion}
        noValidate
        onSubmit={submit}
        className="space-y-5"
      >
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <section className={`${card} space-y-5`}>
            <h2 className="font-semibold text-slate-900">
              Thông tin kế hoạch
            </h2>

            <div data-plan-field="assetId">
              <Field
                label="Tài sản áp dụng"
                required
              >
                <div
                  className={
                    fieldErrors.assetId
                      ? "[&_select]:!border-red-500 [&_select:focus]:!ring-red-100"
                      : ""
                  }
                >
                  <AssetSelect
                    value={values.assetId}
                    unavailable={unavailable}
                    disabled={isEditing || disabled}
                    onChange={(assetId) =>
                      updateField("assetId", assetId)
                    }
                  />
                </div>

                <FieldError
                  message={fieldErrors.assetId}
                />
              </Field>
            </div>

            <AssetInformation
              assetId={values.assetId}
            />

            {isEditing && (
              <p className="text-xs text-slate-500">
                Không thể thay đổi tài sản áp dụng
                của kế hoạch đã được tạo.
              </p>
            )}

            <div data-plan-field="name">
              <Field
                label="Tên kế hoạch"
                required
              >
                <input
                  className={fieldClassName(
                    Boolean(fieldErrors.name)
                  )}
                  value={values.name}
                  maxLength={200}
                  required
                  disabled={disabled}
                  aria-invalid={Boolean(
                    fieldErrors.name
                  )}
                  aria-describedby={
                    fieldErrors.name
                      ? "plan-name-error"
                      : undefined
                  }
                  placeholder="Nhập tên kế hoạch..."
                  onChange={(event) =>
                    updateField(
                      "name",
                      event.target.value
                    )
                  }
                />

                <FieldError
                  id="plan-name-error"
                  message={fieldErrors.name}
                />
              </Field>
            </div>

            <div data-plan-field="anchorDate">
              <Field
                label="Ngày bắt đầu áp dụng"
                required
              >
                <DateTimePicker
                  id="plan-anchor-date"
                  value={values.anchorDate}
                  onChange={(value) =>
                    updateField("anchorDate", value)
                  }
                  disabled={disabled}
                  error={fieldErrors.anchorDate}
                  dateOnly
                  clearable
                />
              </Field>
            </div>

            <Field
              label="Chu kỳ bảo trì"
              required
            >
              <div className="grid grid-cols-2 gap-3">
                <div data-plan-field="intervalValue">
                  <input
                    type="number"
                    className={fieldClassName(
                      Boolean(fieldErrors.intervalValue)
                    )}
                    min={1}
                    step={1}
                    required
                    disabled={disabled}
                    value={values.intervalValue || ""}
                    aria-label="Giá trị chu kỳ bảo trì"
                    aria-invalid={Boolean(
                      fieldErrors.intervalValue
                    )}
                    aria-describedby={
                      fieldErrors.intervalValue
                        ? "plan-interval-value-error"
                        : undefined
                    }
                    onChange={(event) =>
                      updateField(
                        "intervalValue",
                        Number(event.target.value)
                      )
                    }
                  />
                </div>

                <div data-plan-field="intervalUnit">
                  <select
                    className={fieldClassName(
                      Boolean(fieldErrors.intervalUnit)
                    )}
                    value={values.intervalUnit}
                    disabled={disabled}
                    aria-label="Đơn vị chu kỳ bảo trì"
                    aria-invalid={Boolean(
                      fieldErrors.intervalUnit
                    )}
                    aria-describedby={
                      fieldErrors.intervalUnit
                        ? "plan-interval-unit-error"
                        : undefined
                    }
                    onChange={(event) =>
                      updateField(
                        "intervalUnit",
                        event.target
                          .value as MaintenanceIntervalUnit
                      )
                    }
                  >
                    {Object.entries(
                      intervalUnitLabels
                    ).map(([value, label]) => (
                      <option
                        key={value}
                        value={value}
                      >
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <FieldError
                id="plan-interval-value-error"
                message={fieldErrors.intervalValue}
              />

              <FieldError
                id="plan-interval-unit-error"
                message={fieldErrors.intervalUnit}
              />
            </Field>

            <div className="rounded-lg border border-blue-100 bg-blue-50 p-4">
              <ReadField
                label="Ngày hạn của kỳ đầu tiên theo lịch gốc"
                value={
                  firstDue
                    ? formatMaintenanceDate(firstDue)
                    : "—"
                }
              />

              <p className="mt-2 text-xs text-blue-700">
                Lịch được tính từ ngày bắt đầu áp dụng,
                không thay đổi theo ngày hoàn thành
                thực tế.
              </p>
            </div>

            <ReadField
              label={
                isEditing
                  ? "Người điều chỉnh"
                  : "Người tạo"
              }
              value={access.actor}
            />
          </section>

          <div
            data-plan-field="checklist"
            className="space-y-2"
          >
            <div
              className={
                fieldErrors.checklist
                  ? "rounded-xl ring-1 ring-red-500"
                  : ""
              }
            >
              <ChecklistEditor
                items={values.checklist}
                disabled={disabled}
                onChange={(checklist) =>
                  updateField("checklist", checklist)
                }
              />
            </div>

            <FieldError
              message={fieldErrors.checklist}
            />
          </div>
        </div>

        {isEditing && (
          <section
            className={card}
            data-plan-field="reason"
          >
            <Field
              label="Lý do điều chỉnh"
              required
            >
              <textarea
                className={fieldClassName(
                  Boolean(fieldErrors.reason)
                )}
                rows={3}
                required
                disabled={disabled}
                value={reason}
                aria-invalid={Boolean(
                  fieldErrors.reason
                )}
                aria-describedby={
                  fieldErrors.reason
                    ? "plan-reason-error"
                    : undefined
                }
                placeholder="Nhập lý do chỉnh sửa kế hoạch..."
                onChange={(event) => {
                  setReason(event.target.value);
                  setError("");
                }}
              />

              <FieldError
                id="plan-reason-error"
                message={fieldErrors.reason}
              />
            </Field>

            <p className="mt-3 text-xs text-slate-500">
              Không thay đổi ngày hạn và hạng mục
              của các kỳ đã đến hạn, đang thực hiện
              hoặc đã hoàn thành.
            </p>
          </section>
        )}

        {submitted &&
          Object.keys(fieldErrors).length > 0 && (
            <ErrorMessage
              message="Vui lòng kiểm tra và bổ sung các thông tin chưa hợp lệ."
            />
          )}

        <ErrorMessage message={error} />

        {!allowed && (
          <p className="text-right text-sm text-slate-500">
            Không có quyền thực hiện hoặc kế hoạch
            đã kết thúc.
          </p>
        )}

        <div className="flex justify-end gap-3">
          <button
            type="button"
            className={secondary}
            disabled={saving}
            onClick={handleCancel}
          >
            Hủy
          </button>

          <button
            className={primary}
            type="submit"
            disabled={disabled}
          >
            {saving
              ? "Đang lưu..."
              : isEditing
                ? "Lưu thay đổi"
                : "Lưu kế hoạch"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default PlanForm;