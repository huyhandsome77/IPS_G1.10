"use client";

import {
  useEffect,
  useState,
  type FormEvent,
} from "react";

import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import DateTimePicker from "@/components/DateTimePicker";

import { fetchAssetsList } from "@/lib/api/assets";
import {
  checklistSignature,
  createMaintenancePlanApi,
  fetchMaintenanceAssets,
  fromApiChecklist,
  MaintenanceApiError,
  toApiChecklist,
  updateMaintenancePlanApi,
  type MaintenancePlanDetailDto,
  type UpdateMaintenancePlanPayload,
} from "@/lib/api/maintenance";

import {
  formatMaintenanceDate,
  intervalUnitLabels,
  type MaintenanceChecklistItem,
  type MaintenanceIntervalUnit,
} from "./demoData";

import {
  maintenanceToday,
  calculateDueDate,
} from "./maintenanceCatalog";

import {
  card,
  input,
  primary,
  secondary,
  useAccess,
  Header,
  Field,
  ReadField,
  RealAssetSelect,
  RealAssetInformation,
  ErrorMessage,
  SuccessMessage,
  errorText,
  type RealAssetOption,
} from "./MaintenanceCommon";

import { ChecklistEditor } from "./ChecklistEditor";

export type PlanFormProps = {
  initialPlan?: MaintenancePlanDetailDto;
  onRefreshPlan?: () => void;
};

type FormValues = {
  assetId: string;
  name: string;
  anchorDate: string;
  intervalValue: number;
  intervalUnit: MaintenanceIntervalUnit;
  checklist: MaintenanceChecklistItem[];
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

function getInitialValues(
  initialPlan?: MaintenancePlanDetailDto,
  presetAssetId?: string
): FormValues {
  return {
    assetId: initialPlan?.assetId || presetAssetId || "",
    name: initialPlan?.name || "",
    anchorDate: initialPlan?.anchorDate || maintenanceToday(),
    intervalValue: initialPlan?.intervalValue || 1,
    intervalUnit: initialPlan?.intervalUnit || "MONTH",
    checklist: initialPlan ? fromApiChecklist(initialPlan.checklist) : [],
  };
}

function fieldClassName(hasError: boolean) {
  if (!hasError) return input;
  return input
    .replace("border-slate-300", "border-red-500")
    .replace("focus:border-blue-500", "focus:border-red-500")
    .replace("focus:ring-blue-100", "focus:ring-red-100");
}

function FieldError({ message, id }: { message?: string; id?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1 text-xs font-medium text-red-600">
      {message}
    </p>
  );
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return false;
  return date.toISOString().slice(0, 10) === value;
}

export function PlanForm({
  initialPlan,
  onRefreshPlan,
}: PlanFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const presetAssetId = !initialPlan ? searchParams.get("assetId") ?? "" : "";

  const access = useAccess();
  const canManage = access.hasPermission("maintenance.plan.manage");
  const canReadMaintenance = access.hasPermission("maintenance.read");
  const canReadAsset = access.hasPermission("asset.read");

  const isEditing = Boolean(initialPlan);
  const allowed =
    canManage &&
    (!isEditing || initialPlan?.status === "ACTIVE");

  const [values, setValues] = useState<FormValues>(() =>
    getInitialValues(initialPlan, presetAssetId)
  );
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isConflict, setIsConflict] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);

  const shouldLoadAssets = !isEditing && canManage && (canReadMaintenance || canReadAsset);
  const assetLoadKey = `${shouldLoadAssets}:${canReadMaintenance}:${canReadAsset}`;
  const [assetLoadState, setAssetLoadState] = useState<{
    key: string;
    options: RealAssetOption[];
    error: string;
  }>(() => ({
    key: isEditing ? "editing" : "",
    options: initialPlan
      ? [
          {
            id: initialPlan.assetId,
            code: initialPlan.asset?.assetCode || `#${initialPlan.assetId}`,
            name: initialPlan.asset?.assetName || "Tài sản áp dụng",
          },
        ]
      : [],
    error: "",
  }));

  const loadingAssets = shouldLoadAssets && assetLoadState.key !== assetLoadKey;
  const assetOptions = isEditing
    ? initialPlan
      ? [
          {
            id: initialPlan.assetId,
            code: initialPlan.asset?.assetCode || `#${initialPlan.assetId}`,
            name: initialPlan.asset?.assetName || "Tài sản áp dụng",
          },
        ]
      : []
    : assetLoadState.key === assetLoadKey
      ? assetLoadState.options
      : [];
  const assetLoadError =
    shouldLoadAssets && assetLoadState.key === assetLoadKey
      ? assetLoadState.error
      : "";

  useEffect(() => {
    if (!shouldLoadAssets) return;

    const controller = new AbortController();
    let active = true;

    async function loadEligibleAssets() {
      try {
        if (canReadMaintenance) {
          const response = await fetchMaintenanceAssets(
            {
              page: 1,
              limit: 100,
              include: canReadAsset ? "asset" : undefined,
            },
            controller.signal
          );

          if (!active) return;

          const options: RealAssetOption[] = response.data.map((row) => {
            const hasOpenPlan =
              row.planStatus === "ACTIVE" || row.planStatus === "PAUSED";
            return {
              id: row.assetId,
              code: row.asset?.assetCode || `TS-${row.assetId}`,
              name: row.asset?.assetName || `Tài sản #${row.assetId}`,
              disabled: hasOpenPlan,
              disabledReason: hasOpenPlan
                ? "Đã có kế hoạch đang mở"
                : undefined,
            };
          });
          setAssetLoadState({ key: assetLoadKey, options, error: "" });
        } else if (canReadAsset) {
          const assets = await fetchAssetsList();
          if (!active) return;
          const options = assets
            .filter((asset) => asset.lifecycle_status !== "RETIRED")
            .map((asset) => ({
              id: asset.id,
              code: asset.asset_code,
              name: asset.asset_name,
            }));
          setAssetLoadState({ key: assetLoadKey, options, error: "" });
        }
      } catch (caughtError) {
        if (!active || controller.signal.aborted) return;
        setAssetLoadState({
          key: assetLoadKey,
          options: [],
          error: errorText(caughtError),
        });
      }
    }

    void loadEligibleAssets();

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoadAssets, assetLoadKey, canReadMaintenance, canReadAsset]);

  const disabled = !allowed || saving;
  const back = initialPlan
    ? `/maintenance/plans/${encodeURIComponent(initialPlan.id)}`
    : "/maintenance/plans";

  let firstDue: string | null = null;
  try {
    if (
      isValidDate(values.anchorDate) &&
      Number.isSafeInteger(values.intervalValue) &&
      values.intervalValue >= 1 &&
      values.intervalValue <= 1000 &&
      Object.prototype.hasOwnProperty.call(intervalUnitLabels, values.intervalUnit)
    ) {
      const computed = calculateDueDate(
        values.anchorDate,
        values.intervalValue,
        values.intervalUnit
      );
      if (computed && isValidDate(computed)) {
        firstDue = computed;
      }
    }
  } catch {
    firstDue = null;
  }

  function updateField<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setValues((previous) => ({ ...previous, [key]: value }));
    setError("");
    setSuccess("");
    setIsConflict(false);
  }

  function validate(): PlanFormErrors {
    const errors: PlanFormErrors = {};

    if (!values.assetId) {
      errors.assetId = "Vui lòng chọn tài sản áp dụng.";
    }

    const normalizedName = values.name.trim();
    if (!normalizedName) {
      errors.name = "Vui lòng nhập tên kế hoạch.";
    } else if (normalizedName.length > 200) {
      errors.name = "Tên kế hoạch không được vượt quá 200 ký tự.";
    }

    if (!values.anchorDate) {
      errors.anchorDate = "Vui lòng chọn ngày bắt đầu áp dụng.";
    } else if (!isValidDate(values.anchorDate)) {
      errors.anchorDate = "Ngày bắt đầu áp dụng không hợp lệ.";
    }

    if (
      !Number.isSafeInteger(values.intervalValue) ||
      values.intervalValue < 1 ||
      values.intervalValue > 1000
    ) {
      errors.intervalValue = "Chu kỳ bảo trì phải là số nguyên từ 1 đến 1000.";
    }

    if (
      !Object.prototype.hasOwnProperty.call(intervalUnitLabels, values.intervalUnit)
    ) {
      errors.intervalUnit = "Vui lòng chọn đơn vị chu kỳ hợp lệ.";
    }

    if (
      !errors.anchorDate &&
      !errors.intervalValue &&
      !errors.intervalUnit &&
      !firstDue
    ) {
      errors.intervalValue = "Không thể xác định ngày hạn của kỳ đầu tiên.";
    }

    if (values.checklist.length === 0) {
      errors.checklist = "Vui lòng thêm ít nhất một hạng mục bảo trì.";
    } else if (values.checklist.length > 100) {
      errors.checklist = "Checklist không được vượt quá 100 hạng mục.";
    } else if (values.checklist.some((item) => !item.name.trim())) {
      errors.checklist = "Nội dung hạng mục bảo trì không được để trống.";
    }

    if (isEditing) {
      const trimmedReason = reason.trim();
      if (!trimmedReason) {
        errors.reason = "Vui lòng nhập lý do điều chỉnh kế hoạch.";
      } else if (trimmedReason.length > 2000) {
        errors.reason = "Lý do điều chỉnh không được vượt quá 2000 ký tự.";
      }
    }

    return errors;
  }

  const fieldErrors: PlanFormErrors = submitted ? validate() : {};

  function buildUpdateDiff(): UpdateMaintenancePlanPayload | null {
    if (!initialPlan) return null;

    const apiChecklist = toApiChecklist(values.checklist);
    const trimmedName = values.name.trim();

    const diff: UpdateMaintenancePlanPayload = {
      reason: reason.trim(),
      expectedVersion: initialPlan.version,
      expectedRevisionNo: initialPlan.revisionNo,
    };

    let hasChanges = false;
    if (trimmedName !== initialPlan.name) {
      diff.name = trimmedName;
      hasChanges = true;
    }
    if (values.anchorDate !== initialPlan.anchorDate) {
      diff.anchorDate = values.anchorDate;
      hasChanges = true;
    }
    if (values.intervalValue !== initialPlan.intervalValue) {
      diff.intervalValue = values.intervalValue;
      hasChanges = true;
    }
    if (values.intervalUnit !== initialPlan.intervalUnit) {
      diff.intervalUnit = values.intervalUnit;
      hasChanges = true;
    }
    if (
      checklistSignature(apiChecklist) !==
      checklistSignature(initialPlan.checklist)
    ) {
      diff.checklist = apiChecklist;
      hasChanges = true;
    }

    return hasChanges ? diff : null;
  }

  function focusFirstError(form: HTMLFormElement, errors: PlanFormErrors) {
    const firstField = Object.keys(errors)[0];
    if (!firstField) return;

    requestAnimationFrame(() => {
      const container = form.querySelector<HTMLElement>(
        `[data-plan-field="${firstField}"]`
      );
      if (!container) return;
      container.scrollIntoView({ behavior: "smooth", block: "center" });
      const control = container.querySelector<HTMLElement>(
        "input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)"
      );
      control?.focus({ preventScroll: true });
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!allowed || saving) return;

    const form = event.currentTarget;
    setSubmitted(true);
    setError("");
    setSuccess("");
    setIsConflict(false);

    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      focusFirstError(form, validationErrors);
      return;
    }

    if (isEditing) {
      const diff = buildUpdateDiff();
      if (!diff) {
        setError(
          "Chưa có nội dung kế hoạch nào được thay đổi. Vui lòng điều chỉnh thông tin trước khi lưu."
        );
        return;
      }

      setSaving(true);
      try {
        const updated = await updateMaintenancePlanApi(initialPlan!.id, diff);
        if (canReadMaintenance) {
          router.replace(`/maintenance/plans/${encodeURIComponent(updated.id)}`);
        } else {
          setSuccess(`Cập nhật kế hoạch ${updated.planCode} thành công.`);
        }
      } catch (caughtError) {
        if (
          caughtError instanceof MaintenanceApiError &&
          caughtError.code === "REVISION_CONFLICT"
        ) {
          setIsConflict(true);
        }
        setError(errorText(caughtError));
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    try {
      const created = await createMaintenancePlanApi({
        assetId: values.assetId,
        name: values.name.trim(),
        anchorDate: values.anchorDate,
        intervalValue: values.intervalValue,
        intervalUnit: values.intervalUnit,
        checklist: toApiChecklist(values.checklist),
      });

      if (canReadMaintenance) {
        router.replace(`/maintenance/plans/${encodeURIComponent(created.id)}`);
      } else {
        setSuccess(
          `Đã tạo thành công kế hoạch ${created.planCode} (${created.name}).`
        );
      }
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
            ? "Điều chỉnh kế hoạch đang áp dụng, giữ nguyên lịch sử các kỳ đã chốt"
            : "Thiết lập kế hoạch bảo trì định kỳ cho tài sản"
        }
        actions={
          <button
            type="button"
            className={secondary}
            disabled={saving}
            onClick={() => router.replace(back)}
          >
            <ArrowLeft size={16} />
            Quay lại
          </button>
        }
      />

      <SuccessMessage message={success} />

      {!canManage && (
        <ErrorMessage message="Tài khoản hiện tại không có quyền maintenance.plan.manage để lập hoặc điều chỉnh kế hoạch bảo trì." />
      )}

      {isEditing && initialPlan && initialPlan.status !== "ACTIVE" && (
        <ErrorMessage
          message={
            initialPlan.status === "PAUSED"
              ? "Kế hoạch đang ở trạng thái Tạm dừng. Vui lòng tiếp tục (Resume) kế hoạch về Đang áp dụng trước khi điều chỉnh."
              : "Kế hoạch đã kết thúc và không thể chỉnh sửa."
          }
        />
      )}

      {assetLoadError && (
        <ErrorMessage message={`Không thể tải danh sách tài sản: ${assetLoadError}`} />
      )}

      <form noValidate onSubmit={submit} className="space-y-5">
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <section className={`${card} space-y-5`}>
            <h2 className="font-semibold text-slate-900">
              Thông tin kế hoạch
            </h2>

            <div data-plan-field="assetId">
              <Field label="Tài sản áp dụng" required>
                <div
                  className={
                    fieldErrors.assetId
                      ? "[&_select]:!border-red-500 [&_select:focus]:!ring-red-100"
                      : ""
                  }
                >
                  <RealAssetSelect
                    value={values.assetId}
                    options={assetOptions}
                    loading={loadingAssets}
                    disabled={isEditing || disabled}
                    onChange={(assetId) => updateField("assetId", assetId)}
                  />
                </div>

                <FieldError message={fieldErrors.assetId} />
              </Field>
            </div>

            {values.assetId && (
              <RealAssetInformation
                assetId={values.assetId}
                projection={initialPlan?.asset ?? null}
                canReadAsset={canReadAsset}
              />
            )}

            {isEditing && (
              <p className="text-xs text-slate-500">
                Không thể thay đổi tài sản áp dụng của kế hoạch đã được tạo.
              </p>
            )}

            <div data-plan-field="name">
              <Field label="Tên kế hoạch" required>
                <input
                  className={fieldClassName(Boolean(fieldErrors.name))}
                  value={values.name}
                  maxLength={200}
                  required
                  disabled={disabled}
                  aria-invalid={Boolean(fieldErrors.name)}
                  aria-describedby={fieldErrors.name ? "plan-name-error" : undefined}
                  placeholder="VD: Bảo trì camera định kỳ 3 tháng"
                  onChange={(event) => updateField("name", event.target.value)}
                />

                <FieldError id="plan-name-error" message={fieldErrors.name} />
              </Field>
            </div>

            <div data-plan-field="anchorDate">
              <Field label="Ngày bắt đầu áp dụng" required>
                <DateTimePicker
                  id="plan-anchor-date"
                  value={values.anchorDate}
                  onChange={(value) => updateField("anchorDate", value)}
                  disabled={disabled}
                  error={fieldErrors.anchorDate}
                  dateOnly
                  clearable
                />
              </Field>
            </div>

            <Field label="Chu kỳ bảo trì" required>
              <div className="grid grid-cols-2 gap-3">
                <div data-plan-field="intervalValue">
                  <input
                    type="number"
                    className={fieldClassName(Boolean(fieldErrors.intervalValue))}
                    min={1}
                    max={1000}
                    step={1}
                    required
                    disabled={disabled}
                    value={values.intervalValue || ""}
                    aria-label="Giá trị chu kỳ bảo trì"
                    aria-invalid={Boolean(fieldErrors.intervalValue)}
                    aria-describedby={
                      fieldErrors.intervalValue
                        ? "plan-interval-value-error"
                        : undefined
                    }
                    onChange={(event) =>
                      updateField("intervalValue", Number(event.target.value))
                    }
                  />
                </div>

                <div data-plan-field="intervalUnit">
                  <select
                    className={fieldClassName(Boolean(fieldErrors.intervalUnit))}
                    value={values.intervalUnit}
                    disabled={disabled}
                    aria-label="Đơn vị chu kỳ bảo trì"
                    aria-invalid={Boolean(fieldErrors.intervalUnit)}
                    aria-describedby={
                      fieldErrors.intervalUnit
                        ? "plan-interval-unit-error"
                        : undefined
                    }
                    onChange={(event) =>
                      updateField(
                        "intervalUnit",
                        event.target.value as MaintenanceIntervalUnit
                      )
                    }
                  >
                    {Object.entries(intervalUnitLabels).map(([value, label]) => (
                      <option key={value} value={value}>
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
                label="Ngày hạn kỳ đầu tiên dự kiến theo lịch gốc"
                value={firstDue ? formatMaintenanceDate(firstDue) : "—"}
              />

              <p className="mt-2 text-xs text-blue-700">
                Kỳ đầu tiên được tính từ ngày bắt đầu cộng 1 chu kỳ (không ở quá khứ
                khi tạo mới) và không bị dời theo ngày hoàn thành thực tế.
              </p>
            </div>

            <ReadField
              label={isEditing ? "Người điều chỉnh" : "Người tạo"}
              value={access.actor}
            />
          </section>

          <div data-plan-field="checklist" className="space-y-2">
            <div
              className={
                fieldErrors.checklist ? "rounded-xl ring-1 ring-red-500" : ""
              }
            >
              <ChecklistEditor
                items={values.checklist}
                disabled={disabled}
                onChange={(checklist) => updateField("checklist", checklist)}
              />
            </div>

            <FieldError message={fieldErrors.checklist} />
          </div>
        </div>

        {isEditing && (
          <section className={card} data-plan-field="reason">
            <Field label="Lý do điều chỉnh" required>
              <textarea
                className={fieldClassName(Boolean(fieldErrors.reason))}
                rows={3}
                maxLength={2000}
                required
                disabled={disabled}
                value={reason}
                aria-invalid={Boolean(fieldErrors.reason)}
                aria-describedby={fieldErrors.reason ? "plan-reason-error" : undefined}
                placeholder="Nhập lý do chỉnh sửa kế hoạch..."
                onChange={(event) => {
                  setReason(event.target.value);
                  setError("");
                }}
              />

              <FieldError id="plan-reason-error" message={fieldErrors.reason} />
            </Field>

            <p className="mt-3 text-xs text-slate-500">
              Không thay đổi ngày hạn và hạng mục của các kỳ đã đến hạn, đang thực
              hiện hoặc đã hoàn thành.
            </p>
          </section>
        )}

        {submitted && Object.keys(fieldErrors).length > 0 && (
          <ErrorMessage message="Vui lòng kiểm tra và bổ sung các thông tin chưa hợp lệ." />
        )}

        <ErrorMessage
          message={error}
          onRetry={isConflict && onRefreshPlan ? onRefreshPlan : undefined}
        />

        <div className="flex justify-end gap-3">
          <button
            type="button"
            className={secondary}
            disabled={saving}
            onClick={() => router.replace(back)}
          >
            Hủy
          </button>

          <button className={primary} type="submit" disabled={disabled}>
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
