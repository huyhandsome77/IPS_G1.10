"use client";

import {
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import {
  Info,
  Loader2,
  RefreshCw,
  ArrowLeft,
} from "lucide-react";

import DateTimePicker from "@/components/DateTimePicker";

import {
  repairOutcomeLabels,
  repairConditionLabels,
  type RepairOutcome,
  type RepairCondition,
  type RepairDisposition,
} from "./repairTypes";

import {
  validateRepairResult,
  getRepairErrorMessage,
  getRepairFieldErrors,
  getVietnamCalendarDate,
  type RecordRepairResultInput,
  type RepairFieldErrors,
} from "./repairActions";

import {
  repairService,
  type RepairContext,
} from "./repairService";

import {
  card,
  primary,
  secondary,
  inputClass,
  formatRepairDateTime,
  RepairField,
  FieldError,
  RepairErrorMessage,
} from "./RepairCommon";

import RepairResultObservations, {
  emptyObservation,
  getAllowedDispositions,
  type ObservationDraft,
} from "./RepairResultObservations";

type RepairDetail = Awaited<
  ReturnType<typeof repairService.detail>
>;

type ConditionSelection = RepairCondition | "KEEP" | "";

type FormValues = {
  content: string;
  outcome: RepairOutcome | "";
  hasRepairActivity: boolean;
  functionalCheckPassed: boolean;
  conditionAfter: ConditionSelection;
  assessedAt: string;
  assessmentEvidence: string;
  assessmentReason: string;
  notes: string;
};

type Props = {
  detail: RepairDetail;
  access: RepairContext;
  loading: boolean;
  saving: boolean;
  loadError: string;
  onSavingChange: (value: boolean) => void;
  onDirty: () => void;
  onCancel: () => void;
  onReload: () => void;
  onSaved: (id: string) => void;
};

const initialValues: FormValues = {
  content: "",
  outcome: "",
  hasRepairActivity: false,
  functionalCheckPassed: false,
  conditionAfter: "",
  assessedAt: "",
  assessmentEvidence: "",
  assessmentReason: "",
  notes: "",
};

const outcomeDescriptions: Record<RepairOutcome, string> = {
  REPAIRED:
    "Đã thực hiện khắc phục, kiểm tra chức năng đạt và không còn phát hiện chưa được xử lý.",

  NO_FAULT_FOUND:
    "Đã kiểm tra đủ phạm vi, không phát hiện lỗi và không thực hiện hoạt động khắc phục.",

  UNRESOLVED:
    "Đợt sửa chữa thực sự kết thúc nhưng vẫn còn tồn tại hoặc chưa đủ căn cứ xác nhận khắc phục.",
};

function getAllowedConditions(
  outcome: RepairOutcome | ""
): RepairCondition[] {
  if (outcome === "UNRESOLVED") {
    return ["DEGRADED", "BROKEN"];
  }

  if (
    outcome === "REPAIRED" ||
    outcome === "NO_FAULT_FOUND"
  ) {
    return ["GOOD", "DEGRADED"];
  }

  return [];
}

function normalizeDateTime(value: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
    ? `${value}:00+07:00`
    : value;
}

function getContentPlaceholder(
  outcome: RepairOutcome | ""
) {
  switch (outcome) {
    case "REPAIRED":
      return "Mô tả hoạt động khắc phục và kết quả kiểm tra chức năng...";

    case "NO_FAULT_FOUND":
      return "Mô tả phạm vi, điều kiện kiểm tra, kết quả và khuyến nghị theo dõi...";

    case "UNRESOLVED":
      return "Mô tả công việc đã thực hiện, tồn tại, lý do kết thúc và hướng xử lý tiếp theo...";

    default:
      return "Nhập nội dung đã thực hiện...";
  }
}

function ResultCheckbox({
  checked,
  onChange,
  error,
  required,
  children,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  error?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={checked}
          aria-invalid={Boolean(error)}
          className={`mt-0.5 h-4 w-4 shrink-0 accent-blue-600 ${
            error ? "outline outline-1 outline-red-500" : ""
          }`}
          onChange={(event) => onChange(event.target.checked)}
        />

        <span>
          {children}

          {required && (
            <span className="ml-1 text-red-500">*</span>
          )}
        </span>
      </label>

      <FieldError message={error} />
    </div>
  );
}

export default function RepairResultForm({
  detail,
  access,
  loading,
  saving,
  loadError,
  onSavingChange,
  onDirty,
  onCancel,
  onReload,
  onSaved,
}: Props) {
  const { ticket, asset, allowedActions, blockReasons } =
    detail;

  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const savingRef = useRef(false);

  const [values, setValues] = useState<FormValues>({
    ...initialValues,
  });

  const [observations, setObservations] =
    useState<Record<string, ObservationDraft>>({});

  const [noFaultConfirmed, setNoFaultConfirmed] =
    useState(false);

  const [unresolvedConfirmed, setUnresolvedConfirmed] =
    useState(false);

  const [errors, setErrors] =
    useState<RepairFieldErrors>({});

  const [errorMessage, setErrorMessage] = useState("");

  const canRecord =
    allowedActions.includes("RECORD_RESULT") &&
    Boolean(asset);

  const busy = loading || saving;

  const allowedConditions =
    getAllowedConditions(values.outcome);

  const allowedDispositions =
    getAllowedDispositions(values.outcome);

  const activeObservations =
    ticket.observations.filter((item) => !item.excluded);

  function clearErrors(...fields: string[]) {
    setErrors((current) => {
      const next = { ...current };

      fields.forEach((field) => delete next[field]);

      return next;
    });

    setErrorMessage("");
  }

  function updateField<K extends keyof FormValues>(
    field: K,
    value: FormValues[K]
  ) {
    setValues((current) => ({
      ...current,
      [field]: value,
    }));

    onDirty();
    clearErrors(field);
  }

  function updateOutcome(outcome: RepairOutcome | "") {
    const conditions = getAllowedConditions(outcome);
    const dispositions = getAllowedDispositions(outcome);

    setValues((current) => {
      const condition = current.conditionAfter;

      const valid =
        condition === "KEEP"
          ? outcome === "UNRESOLVED"
          : condition !== "" &&
            conditions.includes(condition);

      return {
        ...current,
        outcome,
        conditionAfter: valid ? condition : "",
      };
    });

    setObservations((current) => {
      const next = { ...current };

      Object.keys(next).forEach((id) => {
        const item = next[id];

        if (
          item.disposition &&
          !dispositions.includes(item.disposition)
        ) {
          next[id] = {
            ...item,
            disposition: "",
          };
        }
      });

      return next;
    });

    setNoFaultConfirmed(false);
    setUnresolvedConfirmed(false);
    setErrors({});
    setErrorMessage("");
    onDirty();
  }

  function updateCondition(condition: ConditionSelection) {
    setValues((current) => ({
      ...current,
      conditionAfter: condition,
    }));

    onDirty();

    clearErrors(
      "conditionAfter",
      "assessmentMode",
      "assessedAt",
      "assessmentEvidence",
      "assessmentReason"
    );
  }

  function updateObservation(
    id: string,
    changes: Partial<ObservationDraft>
  ) {
    setObservations((current) => ({
      ...current,
      [id]: {
        ...(current[id] || emptyObservation),
        ...changes,
      },
    }));

    onDirty();

    clearErrors(
      "observations",
      `observation-${id}`,
      `observation-${id}-disposition`,
      `observation-${id}-evidence`
    );
  }

  function createPayload(): RecordRepairResultInput | null {
    if (!asset) return null;

    return {
      expectedAssetVersion: asset.version,
      content: values.content.trim(),
      outcome: values.outcome as RepairOutcome,
      hasRepairActivity: values.hasRepairActivity,
      functionalCheckPassed: values.functionalCheckPassed,

      observationDispositions: activeObservations.map(
        (item) => {
          const value =
            observations[item.id] || emptyObservation;

          return {
            observationId: item.id,
            disposition: value.disposition as RepairDisposition,
            evidence: value.evidence.trim(),
          };
        }
      ),

      assessment:
        values.conditionAfter === "KEEP"
          ? {
              mode: "KEEP",
              reason: values.assessmentReason.trim(),
            }
          : {
              mode: "NEW",
              conditionAfter:
                values.conditionAfter as RepairCondition,
              assessedAt: normalizeDateTime(values.assessedAt),
              evidence: values.assessmentEvidence.trim(),
            },

      notes: values.notes.trim(),
    };
  }

  function validate(payload: RecordRepairResultInput) {
    if (!asset) {
      return {
        form: "Không tìm thấy tài sản.",
      } as RepairFieldErrors;
    }

    const next = validateRepairResult(ticket, asset, payload);

    if (!values.outcome) {
      next.outcome = "Vui lòng chọn kết quả sửa chữa.";
    }

    if (!values.conditionAfter) {
      next.conditionAfter =
        "Vui lòng chọn tình trạng kỹ thuật sau xử lý.";

      delete next.assessedAt;
      delete next.assessmentEvidence;
    }

    if (
      values.outcome === "NO_FAULT_FOUND" &&
      !noFaultConfirmed
    ) {
      next.noFaultConfirmed =
        "Cần xác nhận đã kiểm tra đủ phạm vi và không phát hiện lỗi.";
    }

    if (
      values.outcome === "UNRESOLVED" &&
      !unresolvedConfirmed
    ) {
      next.unresolvedConfirmed =
        "Cần xác nhận đợt sửa chữa thực sự kết thúc.";
    }

    activeObservations.forEach((item) => {
      const value =
        observations[item.id] || emptyObservation;

      const key = `observation-${item.id}`;

      if (!value.disposition) {
        next[`${key}-disposition`] =
          "Vui lòng chọn kết quả phát hiện.";
      } else if (
        !allowedDispositions.includes(value.disposition)
      ) {
        next[`${key}-disposition`] =
          "Kết quả phát hiện không phù hợp với kết luận.";
      }

      if (!value.evidence.trim()) {
        next[`${key}-evidence`] =
          "Vui lòng nhập căn cứ đánh giá.";
      }

      if (
        next[`${key}-disposition`] ||
        next[`${key}-evidence`]
      ) {
        delete next[key];
      }
    });

    return next;
  }

  function scrollToError() {
    requestAnimationFrame(() => {
      const element =
        formRef.current?.querySelector<HTMLElement>(
          '[aria-invalid="true"]:not(:disabled)'
        );

      if (element) {
        element.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });

        element.focus({ preventScroll: true });
      } else {
        errorRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (
      savingRef.current ||
      busy ||
      loadError ||
      !canRecord
    ) {
      return;
    }

    const payload = createPayload();

    if (!payload) return;

    const nextErrors = validate(payload);

    setErrors(nextErrors);
    setErrorMessage("");

    if (Object.keys(nextErrors).length) {
      setErrorMessage(
        "Vui lòng kiểm tra lại các thông tin được đánh dấu."
      );

      scrollToError();
      return;
    }

    savingRef.current = true;
    onSavingChange(true);

    try {
      const updated = await repairService.execute(
        ticket.id,
        ticket.version,
        {
          action: "RECORD_RESULT",
          values: payload,
        }
      );

      onSaved(updated.id);
    } catch (error) {
      setErrors(getRepairFieldErrors(error));
      setErrorMessage(getRepairErrorMessage(error));

      savingRef.current = false;
      onSavingChange(false);

      scrollToError();
    }
  }

  function renderTextarea(
    field:
      | "content"
      | "assessmentEvidence"
      | "assessmentReason"
      | "notes",
    label: string,
    placeholder: string,
    required = true,
    rows = 3,
    maxLength = 2000
  ) {
    return (
      <RepairField
        label={label}
        required={required}
        error={errors[field]}
        htmlFor={`repair-result-${field}`}
      >
        <textarea
          id={`repair-result-${field}`}
          rows={rows}
          maxLength={maxLength}
          className={`${inputClass(errors[field])} resize-y`}
          value={values[field]}
          placeholder={placeholder}
          aria-invalid={Boolean(errors[field])}
          onChange={(event) =>
            updateField(field, event.target.value)
          }
        />

        <p className="text-right text-xs text-slate-400">
          {values[field].length}/{maxLength}
        </p>
      </RepairField>
    );
  }

  if (!canRecord || !asset) {
    return (
      <section className={`${card} space-y-4`}>
        <RepairErrorMessage
          message="Bạn không có quyền hoặc trạng thái phiếu không cho phép ghi nhận kết quả."
        />

        {blockReasons.length > 0 && (
          <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            {blockReasons.map((reason, index) => (
              <p key={index}>{reason}</p>
            ))}
          </div>
        )}

        <button
          type="button"
          className={secondary}
          onClick={onCancel}
        >
          <ArrowLeft size={16} />
          Về chi tiết phiếu
        </button>
      </section>
    );
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      className="space-y-5"
    >
      <div ref={errorRef} className="space-y-3">
        <RepairErrorMessage message={errorMessage} />

        {errorMessage && (
          <button
            type="button"
            disabled={busy}
            className="inline-flex items-center gap-2 text-sm text-blue-600 hover:underline disabled:opacity-50"
            onClick={() => {
              setErrorMessage("");
              setErrors({});
              onReload();
            }}
          >
            <RefreshCw size={15} />
            Tải lại thông tin phiếu
          </button>
        )}
      </div>

      <section className={card}>
        <h2 className="mb-5 border-b border-slate-100 pb-4 text-base font-semibold text-slate-900">
          Thông tin kết quả
        </h2>

        <fieldset
          disabled={busy || Boolean(loadError)}
          className="min-w-0 space-y-6"
        >
          <div className="grid gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Mã tài sản", asset.code],
              ["Tên thiết bị", asset.name],
              [
                "Người thực hiện",
                access.users.find(
                  (user) => user.id === ticket.assigneeId
                )?.name || "—",
              ],
              [
                "Tình trạng kỹ thuật hiện tại",
                repairConditionLabels[asset.condition],
              ],
            ].map(([label, value]) => (
              <div key={label}>
                <p className="text-xs text-slate-500">{label}</p>
                <p className="mt-1 text-sm font-medium text-slate-800">
                  {value}
                </p>
              </div>
            ))}
          </div>

          {renderTextarea(
            "content",
            "Nội dung xử lý",
            getContentPlaceholder(values.outcome),
            true,
            5,
            4000
          )}

          <RepairField
            label="Kết quả sửa chữa"
            required
            error={errors.outcome}
            htmlFor="repair-result-outcome"
          >
            <select
              id="repair-result-outcome"
              className={inputClass(errors.outcome)}
              value={values.outcome}
              aria-invalid={Boolean(errors.outcome)}
              onChange={(event) =>
                updateOutcome(
                  event.target.value as RepairOutcome | ""
                )
              }
            >
              <option value="">Chọn kết quả</option>

              {Object.entries(repairOutcomeLabels).map(
                ([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                )
              )}
            </select>
          </RepairField>

          {values.outcome && (
            <div className="space-y-4 rounded-lg border border-blue-200 bg-blue-50 p-4">
              <div className="flex items-start gap-2 text-sm text-blue-700">
                <Info size={18} className="shrink-0" />
                {outcomeDescriptions[values.outcome]}
              </div>

              {values.outcome === "UNRESOLVED" && (
                <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                  Nếu chỉ đang chờ linh kiện hoặc điều kiện
                  kiểm tra, sử dụng Tạm dừng, không kết thúc
                  phiếu thay cho tạm dừng.
                </p>
              )}

              <ResultCheckbox
                checked={values.hasRepairActivity}
                required={values.outcome === "REPAIRED"}
                error={errors.hasRepairActivity}
                onChange={(checked) =>
                  updateField("hasRepairActivity", checked)
                }
              >
                Đã thực hiện hoạt động khắc phục
              </ResultCheckbox>

              <ResultCheckbox
                checked={values.functionalCheckPassed}
                required={values.outcome === "REPAIRED"}
                error={errors.functionalCheckPassed}
                onChange={(checked) =>
                  updateField("functionalCheckPassed", checked)
                }
              >
                Kiểm tra chức năng đạt
              </ResultCheckbox>

              {values.outcome === "NO_FAULT_FOUND" && (
                <ResultCheckbox
                  checked={noFaultConfirmed}
                  required
                  error={errors.noFaultConfirmed}
                  onChange={(checked) => {
                    setNoFaultConfirmed(checked);
                    onDirty();
                    clearErrors("noFaultConfirmed");
                  }}
                >
                  Xác nhận đã kiểm tra đủ phạm vi, điều kiện
                  cần thiết và không phát hiện lỗi.
                </ResultCheckbox>
              )}

              {values.outcome === "UNRESOLVED" && (
                <ResultCheckbox
                  checked={unresolvedConfirmed}
                  required
                  error={errors.unresolvedConfirmed}
                  onChange={(checked) => {
                    setUnresolvedConfirmed(checked);
                    onDirty();
                    clearErrors("unresolvedConfirmed");
                  }}
                >
                  Xác nhận đợt sửa chữa thực sự kết thúc,
                  đã ghi tồn tại, lý do và hướng xử lý.
                </ResultCheckbox>
              )}
            </div>
          )}

          <RepairResultObservations
            observations={ticket.observations}
            outcome={values.outcome}
            values={observations}
            errors={errors}
            disabled={busy}
            onChange={updateObservation}
          />

          <div className="space-y-4 border-t border-slate-200 pt-5">
            <h3 className="text-sm font-semibold text-slate-900">
              Đánh giá tình trạng kỹ thuật
            </h3>

            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
              <p>
                Tình trạng hiện hành:{" "}
                <strong>
                  {repairConditionLabels[asset.condition]}
                </strong>
              </p>

              <p>
                Thời điểm đánh giá gần nhất:{" "}
                {formatRepairDateTime(asset.assessedAt)}
              </p>

              <p className="text-xs text-slate-500">
                Tình trạng kỹ thuật chỉ được cập nhật khi
                xác nhận kết quả thành công.
              </p>
            </div>

            <RepairField
              label="Tình trạng kỹ thuật sau xử lý"
              required
              error={
                errors.conditionAfter || errors.assessmentMode
              }
              htmlFor="repair-result-condition"
            >
              <select
                id="repair-result-condition"
                className={inputClass(
                  errors.conditionAfter || errors.assessmentMode
                )}
                value={values.conditionAfter}
                disabled={!values.outcome}
                aria-invalid={Boolean(
                  errors.conditionAfter || errors.assessmentMode
                )}
                onChange={(event) =>
                  updateCondition(
                    event.target.value as ConditionSelection
                  )
                }
              >
                <option value="">
                  {values.outcome
                    ? "Chọn tình trạng"
                    : "Chọn kết quả sửa chữa trước"}
                </option>

                {allowedConditions.map((condition) => (
                  <option key={condition} value={condition}>
                    {repairConditionLabels[condition]}
                  </option>
                ))}

                {values.outcome === "UNRESOLVED" && (
                  <option value="KEEP">
                    Giữ nguyên tình trạng hiện hành
                  </option>
                )}
              </select>
            </RepairField>

            {values.conditionAfter === "KEEP" && (
              <>
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                  Chỉ giữ tình trạng hiện hành khi chưa đủ
                  căn cứ đánh giá lại. Không tạo đánh giá kỹ thuật mới cho tài sản.
                </div>

                {renderTextarea(
                  "assessmentReason",
                  "Lý do giữ nguyên tình trạng",
                  "Nhập lý do chưa đủ căn cứ đánh giá lại...",
                  true,
                  4
                )}
              </>
            )}

            {values.conditionAfter &&
              values.conditionAfter !== "KEEP" && (
                <>
                  {values.outcome === "REPAIRED" &&
                    values.conditionAfter === "DEGRADED" && (
                      <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                        Chỉ chọn Cần kiểm tra khi phần sửa chữa đã đạt nhưng còn nhu cầu theo dõi không phải lỗi chưa khắc phục.
                      </p>
                    )}

                  <RepairField
                    label="Thời điểm đánh giá"
                    required
                    error={errors.assessedAt}
                  >
                    <DateTimePicker
                      id="repair-result-assessed-at"
                      value={values.assessedAt}
                      onChange={(value) =>
                        updateField("assessedAt", value)
                      }
                      minDate={
                        asset.assessedAt
                          ? getVietnamCalendarDate(asset.assessedAt)
                          : undefined
                      }
                      disableFuture
                      clearable
                      placement="top"
                      disabled={busy || Boolean(loadError)}
                      error={errors.assessedAt}
                    />

                    <p className="text-xs text-slate-500">
                      Phải mới hơn lần đánh giá hiện hành và không được ở tương lai.
                    </p>
                  </RepairField>

                  {renderTextarea(
                    "assessmentEvidence",
                    "Căn cứ đánh giá tình trạng kỹ thuật",
                    "Nhập căn cứ kiểm tra và lý do lựa chọn tình trạng kỹ thuật...",
                    true,
                    4
                  )}
                </>
              )}
          </div>

          {renderTextarea(
            "notes",
            "Ghi chú",
            "Nhập ghi chú nếu có...",
            false
          )}

          <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
            <Info
              size={18}
              className="shrink-0 text-blue-600"
            />

            <div className="space-y-1">
              <p className="font-medium text-slate-700">
                Xác nhận kết quả sẽ kết thúc phiếu sửa chữa.
              </p>

              <p>
                Phiếu đã kết thúc không thể mở lại. Nếu phát sinh sự cố mới hoặc cần kiểm tra lại,
                thực hiện theo quy trình lập đợt sửa chữa mới.
              </p>
            </div>
          </div>
        </fieldset>
      </section>

      <div className="flex flex-wrap justify-end gap-3">
        <button
          type="button"
          className={secondary}
          disabled={saving}
          onClick={onCancel}
        >
          Hủy
        </button>

        <button
          type="submit"
          className={primary}
          disabled={busy || !canRecord || Boolean(loadError)}
        >
          {saving && (
            <Loader2 size={16} className="animate-spin" />
          )}

          {saving ? "Đang xác nhận..." : "Xác nhận kết quả"}
        </button>
      </div>
    </form>
  );
}