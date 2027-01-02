
"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import Link from "next/link";
import { useParams } from "next/navigation";

import {
  AlertCircle,
  ArrowLeft,
  ClipboardList,
  Clock3,
  Loader2,
  X,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import DateTimePicker from "@/components/DateTimePicker";

import {
  repairConditionLabels,
  repairSourceLabels,
  repairDispositionLabels,
  isOpenRepair,
} from "@/components/repairs/repairTypes";

import {
  getRepairErrorMessage,
  getRepairFieldErrors,
  getVietnamCalendarDate,
  type RepairAction,
  type RepairActionInput,
} from "@/components/repairs/repairActions";

import {
  repairService,
  type RepairContext,
} from "@/components/repairs/repairService";
import { isCanonicalRepairId } from "@/lib/api/repairs";

import type {
  RepairTicket,
} from "@/components/repairs/demoData";

import {
  card,
  primary,
  secondary,
  danger,
  inputClass,
  formatRepairDate,
  formatRepairDateTime,
  useRepairAccess,
  RepairHeader,
  RepairField,
  FieldError,
  RepairStatusBadge,
  RepairPriorityBadge,
  RepairOutcomeBadge,
  RepairPreviewPanel,
  RepairErrorMessage,
  RepairSuccessMessage,
  RepairLoading,
} from "@/components/repairs/RepairCommon";

type RepairDetail = Awaited<
  ReturnType<typeof repairService.detail>
>;

type ModalAction = Exclude<
  RepairAction,
  "EDIT" | "RECORD_RESULT"
>;

type ActionDialogState = {
  action: ModalAction;
  ticket: RepairTicket;
  observationId?: string;
};

const actionLabels: Record<ModalAction, string> = {
  ASSIGN: "Phân công",
  CHANGE_ASSIGNEE: "Đổi người thực hiện",
  CLAIM_START: "Nhận và bắt đầu",
  START: "Bắt đầu xử lý",
  PAUSE: "Tạm dừng",
  HANDOVER_PAUSE: "Tạm dừng bàn giao",
  RESUME: "Tiếp tục xử lý",
  RESET_START: "Đưa về chờ xử lý",
  CANCEL: "Hủy phiếu",
  UPDATE_REVIEW_DATE: "Cập nhật ngày xem lại",
  ADD_OBSERVATION: "Bổ sung phát hiện",
  EXCLUDE_OBSERVATION: "Loại trừ phát hiện",
};

const actionMessages: Record<ModalAction, string> = {
  ASSIGN: "Phân công người thực hiện thành công.",
  CHANGE_ASSIGNEE: "Đổi người thực hiện thành công.",
  CLAIM_START: "Đã nhận và bắt đầu sửa chữa.",
  START: "Đã bắt đầu xử lý sửa chữa.",
  PAUSE: "Đã tạm dừng xử lý sửa chữa.",
  HANDOVER_PAUSE: "Đã tạm dừng để điều phối bàn giao.",
  RESUME: "Đã tiếp tục xử lý sửa chữa.",
  RESET_START: "Đã đưa phiếu về trạng thái chờ xử lý.",
  CANCEL: "Đã hủy phiếu sửa chữa.",
  UPDATE_REVIEW_DATE: "Đã cập nhật ngày xem lại.",
  ADD_OBSERVATION: "Đã bổ sung phát hiện.",
  EXCLUDE_OBSERVATION: "Đã loại trừ phát hiện.",
};

function formatAuditDescription(
  action: string,
  description: string
): string {
  if (action === "EDIT") {
    return description.replace(
      /(Thời điểm phát hiện: )(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})) → (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))/g,
      (_, label, before, after) =>
        `${label}${formatRepairDateTime(before)} → ${formatRepairDateTime(after)}`
    );
  }

  if (action === "UPDATE_REVIEW_DATE") {
    return description.replace(
      /^(Ngày xem lại: )(\d{4}-\d{2}-\d{2}|Chưa thiết lập) → (\d{4}-\d{2}-\d{2}|Không thiết lập)/,
      (_, label, before, after) => {
        const format = (value: string) =>
          /^\d{4}-\d{2}-\d{2}$/.test(value)
            ? formatRepairDate(value)
            : value;

        return `${label}${format(before)} → ${format(after)}`;
      }
    );
  }

  return description;
}

function InfoItem({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-xs text-slate-500">
        {label}
      </dt>

      <dd className="break-words text-sm font-medium text-slate-800">
        {children || "—"}
      </dd>
    </div>
  );
}

function SectionTitle({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
      <h2 className="text-base font-semibold text-slate-900">
        {children}
      </h2>

      {action}
    </div>
  );
}

function getUserName(
  access: RepairContext,
  userId: string | null
) {
  if (!userId) return "—";

  return (
    access.users.find(
      (user) => user.id === userId
    )?.name || `Người dùng #${userId}`
  );
}

function normalizeDateTime(value: string) {
  if (
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
  ) {
    return `${value}:00+07:00`;
  }

  return value;
}

function RepairActionDialog({
  state,
  access,
  onClose,
  onSuccess,
}: {
  state: ActionDialogState;
  access: RepairContext;
  onClose: () => void;
  onSuccess: (
    message: string,
    version: string
  ) => void;
}) {
  const { action, ticket, observationId } = state;

  const dialogRef = useRef<HTMLDialogElement>(null);
  const savingRef = useRef(false);

  const [values, setValues] = useState({
    assigneeId: "",
    reason: "",
    remainingWork: "",
    reviewDate:
      action === "UPDATE_REVIEW_DATE"
        ? ticket.reviewDate || ""
        : "",
    handoverCheck: "",
    verificationEvidence: "",
    coordinationNote: "",
    description: "",
    detectedAt: new Date().toISOString(),
    reporterName: "",
    duplicateOfId: "",
  });

  const [
    technicalActivityDeclared,
    setTechnicalActivityDeclared,
  ] = useState(ticket.technicalActivityDeclared);

  const [
    noTechnicalActivity,
    setNoTechnicalActivity,
  ] = useState(false);

  const [
    acknowledgeMaintenanceSource,
    setAcknowledgeMaintenanceSource,
  ] = useState(false);

  const [errors, setErrors] = useState<
    Record<string, string>
  >({});

  const [errorMessage, setErrorMessage] =
    useState("");

  const [isSaving, setIsSaving] =
    useState(false);

  const isAssignment =
    action === "ASSIGN" ||
    action === "CHANGE_ASSIGNEE";

  const isPause =
    action === "PAUSE" ||
    action === "HANDOVER_PAUSE";

  const hasMaintenanceSource =
    ticket.observations.some(
      (item) => item.sourceType === "MAINTENANCE"
    );

  const requiresReason =
    action === "CHANGE_ASSIGNEE" ||
    isPause ||
    action === "CANCEL" ||
    action === "RESET_START" ||
    action === "UPDATE_REVIEW_DATE" ||
    action === "EXCLUDE_OBSERVATION";

  const technicians =
    access.technicians.filter(
      (user) => user.id !== ticket.assigneeId
    );

  const selectedObservation =
    ticket.observations.find(
      (item) => item.id === observationId
    );

  useEffect(() => {
    const dialog = dialogRef.current;

    if (dialog && !dialog.open) {
      dialog.showModal();
    }

    return () => {
      dialog?.close();
    };
  }, []);

  function clearError(field: string) {
    setErrors((current) => {
      const next = { ...current };

      delete next[field];

      return next;
    });

    setErrorMessage("");
  }

  function updateField(
    field: keyof typeof values,
    value: string
  ) {
    setValues((current) => ({
      ...current,
      [field]: value,
    }));

    clearError(field);
  }

  function validate() {
    const next: Record<string, string> = {};

    if (isAssignment) {
      const trimmedId = values.assigneeId.trim();
      if (!trimmedId) {
        next.assigneeId =
          "Vui lòng nhập ID nhân viên kỹ thuật.";
      } else if (!isCanonicalRepairId(trimmedId)) {
        next.assigneeId =
          "ID nhân viên kỹ thuật phải là số nguyên dương hợp lệ (VD: 14).";
      } else if (
        action === "CHANGE_ASSIGNEE" &&
        ticket.assigneeId === trimmedId
      ) {
        next.assigneeId =
          "Nhân viên mới trùng với người đang được phân công.";
      }
    }

    if (
      requiresReason &&
      !values.reason.trim()
    ) {
      next.reason = "Vui lòng nhập lý do.";
    }

    if (
      isPause &&
      !values.remainingWork.trim()
    ) {
      next.remainingWork =
        "Vui lòng nhập công việc còn dở.";
    }

    if (
      action === "RESUME" &&
      ticket.handoverCheckRequired &&
      !values.handoverCheck.trim()
    ) {
      next.handoverCheck =
        "Vui lòng nhập căn cứ kiểm tra bàn giao.";
    }

    if (action === "RESET_START") {
      if (!noTechnicalActivity) {
        next.noTechnicalActivity =
          "Cần xác nhận chưa thực hiện hoạt động kỹ thuật.";
      }

      if (
        access.role === "NVQLTS" &&
        !values.verificationEvidence.trim()
      ) {
        next.verificationEvidence =
          "Vui lòng nhập căn cứ xác minh.";
      }
    }

    if (
      action === "CANCEL" &&
      hasMaintenanceSource &&
      !acknowledgeMaintenanceSource
    ) {
      next.acknowledgeMaintenanceSource =
        "Cần xác nhận phát hiện bảo trì vẫn phải được xử lý.";
    }

    if (action === "ADD_OBSERVATION") {
      if (!values.description.trim()) {
        next.description =
          "Vui lòng nhập hiện tượng bổ sung.";
      }

      const timestamp = Date.parse(
        normalizeDateTime(values.detectedAt)
      );

      if (!Number.isFinite(timestamp)) {
        next.detectedAt =
          "Vui lòng chọn thời điểm phát hiện hợp lệ.";
      } else if (timestamp > Date.now()) {
        next.detectedAt =
          "Thời điểm phát hiện không được ở tương lai.";
      }
    }

    if (
      (
        isPause ||
        action === "UPDATE_REVIEW_DATE"
      ) &&
      values.reviewDate
    ) {
      const minimumDate =
        getVietnamCalendarDate(
          action === "UPDATE_REVIEW_DATE"
            ? ticket.pausedAt ||
                new Date().toISOString()
            : new Date().toISOString()
        );

      if (values.reviewDate < minimumDate) {
        next.reviewDate =
          "Ngày xem lại không được trước ngày tạm dừng.";
      }
    }

    return next;
  }

  function createActionInput(): RepairActionInput {
    switch (action) {
      case "ASSIGN":
      case "CHANGE_ASSIGNEE":
        return {
          action,
          assigneeId: values.assigneeId,
          reason: values.reason.trim(),
        };

      case "CLAIM_START":
      case "START":
        return { action };

      case "PAUSE":
      case "HANDOVER_PAUSE":
        return {
          action,
          reason: values.reason.trim(),
          remainingWork: values.remainingWork.trim(),
          reviewDate: values.reviewDate || null,
          technicalActivityDeclared,
        };

      case "RESUME":
        return {
          action,
          handoverCheck: values.handoverCheck.trim(),
        };

      case "RESET_START":
        return {
          action,
          reason: values.reason.trim(),
          noTechnicalActivity,
          verificationEvidence:
            values.verificationEvidence.trim(),
        };

      case "CANCEL":
        return {
          action,
          reason: values.reason.trim(),
          acknowledgeMaintenanceSource,
        };

      case "UPDATE_REVIEW_DATE":
        return {
          action,
          reason: values.reason.trim(),
          reviewDate: values.reviewDate || null,
          coordinationNote:
            values.coordinationNote.trim(),
        };

      case "ADD_OBSERVATION":
        return {
          action,
          description: values.description.trim(),
          detectedAt: normalizeDateTime(
            values.detectedAt
          ),
          reporterName: values.reporterName.trim(),
        };

      case "EXCLUDE_OBSERVATION":
        return {
          action,
          observationId: observationId || "",
          reason: values.reason.trim(),
          duplicateOfId:
            values.duplicateOfId || null,
        };
    }
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (savingRef.current) return;

    setErrorMessage("");

    const nextErrors = validate();

    setErrors(nextErrors);

    if (Object.keys(nextErrors).length) {
      return;
    }

    savingRef.current = true;
    setIsSaving(true);

    try {
      const updated =
        await repairService.execute(
          ticket.id,
          ticket.version,
          createActionInput()
        );

      onSuccess(
        actionMessages[action],
        updated.version
      );
    } catch (error) {
      setErrors(
        getRepairFieldErrors(error)
      );

      setErrorMessage(
        getRepairErrorMessage(error)
      );
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }

  function textArea(
    field: keyof typeof values,
    label: string,
    placeholder: string,
    required = false,
    maxLength = 2000
  ) {
    return (
      <RepairField
        label={label}
        required={required}
        error={errors[field]}
        htmlFor={`repair-action-${field}`}
      >
        <textarea
          id={`repair-action-${field}`}
          rows={3}
          maxLength={maxLength}
          className={inputClass(errors[field])}
          placeholder={placeholder}
          value={values[field]}
          onChange={(event) =>
            updateField(
              field,
              event.target.value
            )
          }
          disabled={isSaving}
        />
      </RepairField>
    );
  }

  const minimumReviewDate =
    getVietnamCalendarDate(
      action === "UPDATE_REVIEW_DATE"
        ? ticket.pausedAt ||
            new Date().toISOString()
        : new Date().toISOString()
    );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="repair-dialog-title"
      className="m-auto max-h-[90dvh] w-11/12 max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-0 text-slate-800 shadow-xl backdrop:bg-slate-900/50"
      onCancel={(event) => {
        event.preventDefault();

        if (!isSaving) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        noValidate
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 p-5">
          <div>
            <h2
              id="repair-dialog-title"
              className="text-lg font-semibold text-slate-900"
            >
              {actionLabels[action]}
            </h2>

            <p className="mt-1 text-sm text-slate-500">
              Phiếu sửa chữa {ticket.repairCode}
            </p>
          </div>

          <button
            type="button"
            aria-label="Đóng hộp thoại"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
            onClick={onClose}
            disabled={isSaving}
          >
            <X size={20} />
          </button>
        </div>

        <div className="space-y-5 p-5">
          <RepairErrorMessage
            message={errorMessage}
          />

          {isAssignment && (
            <>
              {action === "CHANGE_ASSIGNEE" && (
                <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                  Người thực hiện hiện tại:{" "}
                  <strong>
                    {getUserName(
                      access,
                      ticket.assigneeId
                    )}
                  </strong>
                </div>
              )}

              <RepairField
                label="ID nhân viên kỹ thuật (NVKT)"
                required
                error={errors.assigneeId}
                htmlFor="repair-action-assignee"
              >
                <input
                  id="repair-action-assignee"
                  type="text"
                  inputMode="numeric"
                  className={inputClass(
                    errors.assigneeId
                  )}
                  placeholder="Nhập users.id của NVKT (VD: 14)"
                  value={values.assigneeId}
                  onChange={(event) =>
                    updateField(
                      "assigneeId",
                      event.target.value
                    )
                  }
                  disabled={isSaving}
                />

                {technicians.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {technicians.map((user) => (
                      <button
                        key={user.id}
                        type="button"
                        disabled={isSaving}
                        onClick={() =>
                          updateField("assigneeId", user.id)
                        }
                        className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                          values.assigneeId === user.id
                            ? "border-blue-500 bg-blue-50 font-medium text-blue-700"
                            : "border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50"
                        }`}
                      >
                        #{user.id} · {user.name}
                      </button>
                    ))}
                  </div>
                )}
              </RepairField>

              <p className="text-sm text-slate-500">
                Phân công không làm thay đổi trạng thái hiện tại của phiếu. Backend sẽ
                xác minh tài khoản hoạt động, có quyền <code>repair.execute</code> và
                đúng phạm vi tài sản.
              </p>
            </>
          )}

          {action === "CLAIM_START" && (
            <p className="text-sm text-slate-600">
              Bạn sẽ trở thành người thực hiện chính.
              Phiếu được chuyển sang trạng thái Đang xử lý.
            </p>
          )}

          {action === "START" && (
            <p className="text-sm text-slate-600">
              Xác nhận bắt đầu xử lý phiếu sửa chữa này?
              Phiếu sẽ chuyển sang trạng thái Đang xử lý.
            </p>
          )}

          {isPause && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Phiếu sẽ chuyển sang trạng thái Tạm dừng
              và vẫn giữ nguyên người thực hiện.
            </div>
          )}

          {action === "CANCEL" && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              Bạn có chắc chắn muốn hủy phiếu{" "}
              <strong>{ticket.repairCode}</strong>?
              Lịch sử của phiếu vẫn được lưu lại.
            </div>
          )}

          {action === "RESET_START" && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Chỉ thực hiện khi đã bắt đầu nhầm và chưa
              có hoạt động kỹ thuật thực tế.
            </div>
          )}

          {action === "EXCLUDE_OBSERVATION" && (
            <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
              {selectedObservation?.description}
            </div>
          )}

          {requiresReason &&
            textArea(
              "reason",
              isPause
                ? "Lý do tạm dừng"
                : action === "CANCEL"
                  ? "Lý do hủy"
                  : action === "CHANGE_ASSIGNEE"
                    ? "Lý do đổi người thực hiện"
                    : "Lý do",
              "Nhập lý do...",
              true,
              1000
            )}

          {isPause && (
            <>
              {textArea(
                "remainingWork",
                "Công việc còn dở",
                "Mô tả công việc chưa hoàn thành...",
                true
              )}

              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-blue-600"
                  checked={technicalActivityDeclared}
                  disabled={
                    isSaving ||
                    ticket.technicalActivityDeclared
                  }
                  onChange={(event) =>
                    setTechnicalActivityDeclared(
                      event.target.checked
                    )
                  }
                />

                Đã thực hiện hoạt động kỹ thuật
              </label>
            </>
          )}

          {(
            isPause ||
            action === "UPDATE_REVIEW_DATE"
          ) && (
            <RepairField label="Ngày xem lại">
              <DateTimePicker
                id="repair-action-review-date"
                value={values.reviewDate}
                onChange={(value) =>
                  updateField(
                    "reviewDate",
                    value
                  )
                }
                dateOnly
                clearable
                placement="top"
                minDate={
                  minimumReviewDate || undefined
                }
                error={errors.reviewDate}
                disabled={isSaving}
              />
            </RepairField>
          )}

          {action === "UPDATE_REVIEW_DATE" &&
            textArea(
              "coordinationNote",
              "Ghi chú điều phối",
              "Nhập ghi chú nếu có..."
            )}

          {action === "RESUME" && (
            <>
              <p className="text-sm text-slate-600">
                Phiếu sẽ chuyển lại sang trạng thái Đang
                xử lý.
              </p>

              {ticket.handoverCheckRequired &&
                textArea(
                  "handoverCheck",
                  "Căn cứ kiểm tra bàn giao",
                  "Ghi nhận công việc và tình trạng thiết bị sau bàn giao...",
                  true
                )}
            </>
          )}

          {action === "RESET_START" && (
            <>
              <div>
                <label className="flex items-start gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 accent-blue-600"
                    checked={noTechnicalActivity}
                    disabled={isSaving}
                    onChange={(event) => {
                      setNoTechnicalActivity(
                        event.target.checked
                      );

                      clearError(
                        "noTechnicalActivity"
                      );
                    }}
                  />

                  Xác nhận chưa thực hiện hoạt động
                  kỹ thuật.
                </label>

                <FieldError
                  message={errors.noTechnicalActivity}
                />
              </div>

              {textArea(
                "verificationEvidence",
                "Căn cứ xác minh chưa làm kỹ thuật",
                "Nhập căn cứ xác minh chưa thực hiện hoạt động kỹ thuật...",
                access.role === "NVQLTS"
              )}
            </>
          )}

          {action === "CANCEL" &&
            hasMaintenanceSource && (
              <div>
                <label className="flex items-start gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 accent-blue-600"
                    checked={
                      acknowledgeMaintenanceSource
                    }
                    disabled={isSaving}
                    onChange={(event) => {
                      setAcknowledgeMaintenanceSource(
                        event.target.checked
                      );

                      clearError(
                        "acknowledgeMaintenanceSource"
                      );
                    }}
                  />

                  Tôi xác nhận phát hiện từ bảo trì vẫn
                  phải được xử lý theo quy định.
                </label>

                <FieldError
                  message={
                    errors.acknowledgeMaintenanceSource
                  }
                />
              </div>
            )}

          {action === "ADD_OBSERVATION" && (
            <>
              {textArea(
                "description",
                "Hiện tượng bổ sung",
                "Mô tả hiện tượng phát hiện thêm...",
                true
              )}

              <RepairField
                label="Thời điểm phát hiện"
                required
              >
                <DateTimePicker
                  id="repair-observation-detected-at"
                  value={values.detectedAt}
                  onChange={(value) =>
                    updateField(
                      "detectedAt",
                      value
                    )
                  }
                  disableFuture
                  clearable
                  error={errors.detectedAt}
                  disabled={isSaving}
                />
              </RepairField>

              <RepairField
                label="Người báo"
                error={errors.reporterName}
                htmlFor="repair-observation-reporter"
              >
                <input
                  id="repair-observation-reporter"
                  className={inputClass(
                    errors.reporterName
                  )}
                  value={values.reporterName}
                  maxLength={200}
                  placeholder="Nhập tên người báo nếu có..."
                  onChange={(event) =>
                    updateField(
                      "reporterName",
                      event.target.value
                    )
                  }
                  disabled={isSaving}
                />
              </RepairField>
            </>
          )}

          {action === "EXCLUDE_OBSERVATION" && (
            <RepairField
              label="Phát hiện trùng lặp với"
              error={errors.duplicateOfId}
              htmlFor="repair-duplicate-observation"
            >
              <select
                id="repair-duplicate-observation"
                className={inputClass(
                  errors.duplicateOfId
                )}
                value={values.duplicateOfId}
                onChange={(event) =>
                  updateField(
                    "duplicateOfId",
                    event.target.value
                  )
                }
                disabled={isSaving}
              >
                <option value="">
                  Không chọn phát hiện tham chiếu
                </option>

                {ticket.observations
                  .filter(
                    (item) =>
                      item.id !== observationId &&
                      !item.excluded
                  )
                  .map((item) => (
                    <option
                      key={item.id}
                      value={item.id}
                    >
                      {item.description}
                    </option>
                  ))}
              </select>
            </RepairField>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 p-5">
          <button
            type="button"
            className={secondary}
            disabled={isSaving}
            onClick={onClose}
          >
            Hủy
          </button>

          <button
            type="submit"
            className={
              action === "CANCEL"
                ? danger
                : primary
            }
            disabled={isSaving}
          >
            {isSaving && (
              <Loader2
                size={16}
                className="animate-spin"
              />
            )}

            {isSaving
              ? "Đang xử lý..."
              : isAssignment
                ? actionLabels[action]
                : "Xác nhận"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function RepairDetailBody({
  id,
  access,
}: {
  id: string;
  access: RepairContext;
}) {
  const [detail, setDetail] =
    useState<RepairDetail | null>(null);

  const [isLoading, setIsLoading] =
    useState(true);

  const [loadError, setLoadError] =
    useState("");

  const [successMessage, setSuccessMessage] =
    useState("");

  const [successVersion, setSuccessVersion] =
    useState<string | null>(null);

  const [refreshVersion, setRefreshVersion] =
    useState(0);

  const [dialog, setDialog] =
    useState<ActionDialogState | null>(null);

  const successRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;

    async function loadDetail() {
      setIsLoading(true);
      setLoadError("");

      try {
        const data =
          await repairService.detail(id);

        if (active) {
          setDetail(data);
        }
      } catch (error) {
        if (active) {
          setDetail(null);

          setLoadError(
            getRepairErrorMessage(error)
          );
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    void loadDetail();

    return () => {
      active = false;
    };
  }, [id, access, refreshVersion]);

  function handleSuccess(
    message: string,
    version: string
  ) {
    setDialog(null);

    setSuccessMessage(message);
    setSuccessVersion(version);

    setRefreshVersion(
      (current) => current + 1
    );

    requestAnimationFrame(() => {
      successRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    });
  }

  if (!detail && isLoading) {
    return <RepairLoading />;
  }

  if (!detail || loadError) {
    return (
      <section className={`${card} space-y-4`}>
        <RepairErrorMessage
          message={
            loadError ||
            "Không tìm thấy phiếu sửa chữa."
          }
        />

        <Link
          href="/repairs"
          className={secondary}
        >
          <ArrowLeft size={16} />
          Về danh sách
        </Link>
      </section>
    );
  }

  const {
    ticket,
    asset,
    allowedActions,
    blockReasons,
  } = detail;

  const result = ticket.result;

  const visibleSuccessMessage =
    !isLoading &&
    ticket.version === successVersion
      ? successMessage
      : "";

  function can(action: RepairAction) {
    return allowedActions.includes(action);
  }

  function openAction(
    action: ModalAction,
    observationId?: string
  ) {
    if (!can(action) || isLoading) {
      return;
    }

    setDialog({
      action,
      ticket,
      observationId,
    });
  }

  function actionButton(
    action: ModalAction,
    className = secondary,
    label = actionLabels[action]
  ) {
    if (!can(action)) {
      return null;
    }

    return (
      <button
        key={action}
        type="button"
        className={className}
        disabled={isLoading}
        onClick={() => openAction(action)}
      >
        {label}
      </button>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-slate-900">
          {ticket.repairCode}
        </span>

        <RepairStatusBadge
          status={ticket.status}
        />

        <RepairPriorityBadge
          priority={ticket.priority}
        />

        {ticket.initialSource ===
          "MAINTENANCE" && (
          <span className="rounded-md bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">
            Từ bảo trì
          </span>
        )}
      </div>

      <div ref={successRef}>
        <RepairSuccessMessage
          message={visibleSuccessMessage}
        />
      </div>

      {isOpenRepair(ticket.status) &&
        blockReasons.length > 0 && (
          <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            <AlertCircle
              size={19}
              className="shrink-0"
            />

            <div className="space-y-1">
              <p className="font-semibold">
                Lưu ý xử lý phiếu
              </p>

              {blockReasons.map(
                (reason, index) => (
                  <p key={index}>
                    {reason}
                  </p>
                )
              )}
            </div>
          </div>
        )}

      <section className={card}>
        <SectionTitle>
          Thông tin thiết bị
        </SectionTitle>

        {asset ? (
          <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
            <InfoItem label="Mã tài sản">
              {asset.code}
            </InfoItem>

            <InfoItem label="Tên tài sản">
              {asset.name}
            </InfoItem>

            <InfoItem label="Model">
              {asset.model}
            </InfoItem>

            <InfoItem label="Loại tài sản">
              {asset.category}
            </InfoItem>

            <InfoItem label="Vị trí">
              {asset.location}
            </InfoItem>

            <InfoItem label="Đơn vị">
              {asset.department}
            </InfoItem>

            <InfoItem label="Người phụ trách">
              {asset.custodianName}
            </InfoItem>

            <InfoItem label="Tình trạng kỹ thuật hiện tại">
              {
                repairConditionLabels[
                  asset.condition
                ]
              }
            </InfoItem>
          </dl>
        ) : (
          <p className="text-sm text-slate-500">
            Không tìm thấy thông tin thiết bị.
          </p>
        )}
      </section>

      <section className={card}>
        <SectionTitle>
          Thông tin phiếu sửa chữa
        </SectionTitle>

        <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          <InfoItem label="Mã phiếu">
            {ticket.repairCode}
          </InfoItem>

          <InfoItem label="Thời điểm phát hiện">
            {formatRepairDateTime(
              ticket.detectedAt
            )}
          </InfoItem>

          <InfoItem label="Mức ưu tiên">
            <RepairPriorityBadge
              priority={ticket.priority}
            />
          </InfoItem>

          <InfoItem label="Người thực hiện">
            {ticket.assigneeId ? (
              getUserName(
                access,
                ticket.assigneeId
              )
            ) : (
              <span className="text-slate-500">
                Chưa phân công
              </span>
            )}
          </InfoItem>

          <InfoItem label="Người lập">
            {getUserName(
              access,
              ticket.createdBy
            )}
          </InfoItem>

          <InfoItem label="Ngày lập">
            {formatRepairDateTime(
              ticket.createdAt
            )}
          </InfoItem>

          <InfoItem label="Người báo">
            {ticket.reporterName || "—"}
          </InfoItem>

          <InfoItem label="Nguồn phát hiện">
            {
              repairSourceLabels[
                ticket.initialSource
              ]
            }
          </InfoItem>

          <InfoItem label="Thời điểm bắt đầu">
            {formatRepairDateTime(
              ticket.startedAt
            )}
          </InfoItem>

          {ticket.assigneeId && (
            <>
              <InfoItem label="Người phân công">
                {getUserName(
                  access,
                  ticket.assignedBy
                )}
              </InfoItem>

              <InfoItem label="Thời điểm phân công">
                {formatRepairDateTime(
                  ticket.assignedAt
                )}
              </InfoItem>
            </>
          )}

          {ticket.previousRepairId && (
            <InfoItem label="Phiếu sửa chữa trước">
              <Link
                href={`/repairs/${ticket.previousRepairId}`}
                className="text-blue-600 hover:underline"
              >
                Xem phiếu liên quan
              </Link>
            </InfoItem>
          )}
        </dl>

        <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <p className="mb-2 text-sm font-medium text-slate-700">
            Hiện tượng bất thường
          </p>

          <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-800">
            {ticket.description}
          </p>
        </div>
      </section>

      {ticket.status === "PAUSED" && (
        <section className={card}>
          <SectionTitle>
            <span className="text-orange-700">
              Thông tin tạm dừng
            </span>
          </SectionTitle>

          <dl className="grid gap-5 sm:grid-cols-2">
            <InfoItem label="Lý do tạm dừng">
              {ticket.pauseReason}
            </InfoItem>

            <InfoItem label="Công việc còn dở">
              {ticket.remainingWork}
            </InfoItem>

            <InfoItem label="Người tạm dừng">
              {getUserName(
                access,
                ticket.pausedBy
              )}
            </InfoItem>

            <InfoItem label="Thời điểm tạm dừng">
              {formatRepairDateTime(
                ticket.pausedAt
              )}
            </InfoItem>

            <InfoItem label="Ngày xem lại">
              {ticket.reviewDate
                ? formatRepairDate(
                    ticket.reviewDate
                  )
                : "Chưa thiết lập"}
            </InfoItem>
          </dl>

          {ticket.handoverCheckRequired && (
            <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Người thực hiện mới cần kiểm tra lại công
              việc trước khi tiếp tục sửa chữa.
            </div>
          )}
        </section>
      )}

      {ticket.status === "CANCELLED" && (
        <section className={card}>
          <SectionTitle>
            Thông tin hủy phiếu
          </SectionTitle>

          <dl className="grid gap-5 sm:grid-cols-2">
            <InfoItem label="Lý do hủy">
              {ticket.cancelReason}
            </InfoItem>

            <InfoItem label="Người hủy">
              {getUserName(
                access,
                ticket.cancelledBy
              )}
            </InfoItem>

            <InfoItem label="Thời điểm hủy">
              {formatRepairDateTime(
                ticket.cancelledAt
              )}
            </InfoItem>
          </dl>
        </section>
      )}

      {result &&
        ticket.status === "CLOSED" && (
          <section className={card}>
            <SectionTitle
              action={
                <RepairOutcomeBadge
                  outcome={
                    result.effectiveOutcome
                  }
                />
              }
            >
              Kết quả sửa chữa
            </SectionTitle>

            <dl className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <InfoItem label="Tình trạng kỹ thuật trước">
                {
                  repairConditionLabels[
                    result.conditionBefore
                  ]
                }
              </InfoItem>

              <InfoItem label="Tình trạng kỹ thuật sau">
                {
                  repairConditionLabels[
                    result.conditionAfter
                  ]
                }
              </InfoItem>

              <InfoItem label="Hình thức đánh giá">
                {result.assessmentMode === "NEW"
                  ? "Đánh giá mới"
                  : "Giữ nguyên đánh giá"}
              </InfoItem>

              <InfoItem label="Người xác nhận">
                {getUserName(
                  access,
                  result.confirmedBy
                )}
              </InfoItem>

              <InfoItem label="Thời điểm kết thúc">
                {formatRepairDateTime(
                  ticket.closedAt
                )}
              </InfoItem>

              <InfoItem label="Thời điểm đánh giá">
                {formatRepairDateTime(
                  result.assessedAt
                )}
              </InfoItem>
            </dl>

            <div className="mt-5 space-y-4 rounded-lg bg-slate-50 p-4">
              <InfoItem label="Nội dung xử lý">
                {result.content}
              </InfoItem>

              <InfoItem label="Căn cứ đánh giá">
                {result.assessmentMode === "NEW"
                  ? result.assessmentEvidence
                  : result.assessmentReason}
              </InfoItem>

              <InfoItem label="Ghi chú">
                {result.notes}
              </InfoItem>
            </div>
          </section>
        )}

      <section className={card}>
        <SectionTitle
          action={
            can("ADD_OBSERVATION") && (
              <button
                type="button"
                className={secondary}
                disabled={isLoading}
                onClick={() =>
                  openAction("ADD_OBSERVATION")
                }
              >
                + Bổ sung phát hiện
              </button>
            )
          }
        >
          Các phát hiện
        </SectionTitle>

        <div className="space-y-3">
          {ticket.observations.map(
            (observation) => {
              const disposition =
                result?.observationDispositions.find(
                  (item) =>
                    item.observationId ===
                    observation.id
                );

              return (
                <div
                  key={observation.id}
                  className="rounded-lg border border-slate-200 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded bg-slate-100 px-2 py-1 text-slate-600">
                        {observation.isInitial
                          ? "Phát hiện ban đầu"
                          : "Phát hiện bổ sung"}
                      </span>

                      <span className="text-slate-500">
                        {
                          repairSourceLabels[
                            observation.sourceType
                          ]
                        }
                      </span>

                      {observation.excluded && (
                        <span className="rounded bg-red-50 px-2 py-1 text-red-700">
                          Đã loại trừ
                        </span>
                      )}
                    </div>

                    {!observation.excluded &&
                      can("EXCLUDE_OBSERVATION") && (
                        <button
                          type="button"
                          disabled={isLoading}
                          onClick={() =>
                            openAction(
                              "EXCLUDE_OBSERVATION",
                              observation.id
                            )
                          }
                          className="text-sm text-red-600 hover:underline disabled:opacity-50"
                        >
                          Loại trừ
                        </button>
                      )}
                  </div>

                  <p className="mt-3 whitespace-pre-wrap break-words text-sm font-medium text-slate-800">
                    {observation.description}
                  </p>

                  <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
                    <span>
                      Phát hiện:{" "}
                      {formatRepairDateTime(
                        observation.detectedAt
                      )}
                    </span>

                    <span>
                      Người báo:{" "}
                      {observation.reporterName || "—"}
                    </span>
                  </div>

                  {observation.maintenanceWorkCode && (
                    <p className="mt-3 text-sm text-blue-700">
                      Công việc bảo trì liên quan:{" "}
                      {
                        observation.maintenanceWorkCode
                      }
                    </p>
                  )}

                  {observation.excluded && (
                    <div className="mt-3 space-y-1 rounded bg-red-50 p-3 text-sm text-red-700">
                      <p>
                        Lý do:{" "}
                        {observation.exclusionReason}
                      </p>

                      <p>
                        Người loại trừ:{" "}
                        {getUserName(
                          access,
                          observation.excludedBy
                        )}
                      </p>

                      <p>
                        Thời điểm:{" "}
                        {formatRepairDateTime(
                          observation.excludedAt
                        )}
                      </p>
                    </div>
                  )}

                  {disposition && (
                    <div className="mt-3 space-y-1 rounded bg-slate-50 p-3 text-sm text-slate-700">
                      <p className="font-medium">
                        {
                          repairDispositionLabels[
                            disposition.disposition
                          ]
                        }
                      </p>

                      <p>
                        {disposition.evidence}
                      </p>
                    </div>
                  )}
                </div>
              );
            }
          )}

          {!ticket.observations.length && (
            <p className="text-sm text-slate-500">
              Chưa có phát hiện được ghi nhận.
            </p>
          )}
        </div>
      </section>

      <section className={card}>
        <SectionTitle>
          Lịch sử xử lý
        </SectionTitle>

        {ticket.audit.length ? (
          <ol className="space-y-5">
            {ticket.audit.map(
              (item, index) => (
                <li
                  key={item.id}
                  className="relative flex gap-3"
                >
                  {index <
                    ticket.audit.length - 1 && (
                    <div className="absolute left-4 top-8 h-full w-px bg-slate-200" />
                  )}

                  <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600">
                    <Clock3 size={16} />
                  </div>

                  <div className="min-w-0 flex-1 pb-2">
                    <p className="text-xs text-slate-500">
                      {formatRepairDateTime(
                        item.occurredAt
                      )}
                      {" · "}
                      {item.actorName}
                    </p>

                    <p className="mt-1 break-words text-sm font-medium text-slate-800">
                      {formatAuditDescription(
                        item.action,
                        item.description
                      )}
                    </p>

                    {item.reason && (
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-500">
                        Lý do: {item.reason}
                      </p>
                    )}
                  </div>
                </li>
              )
            )}
          </ol>
        ) : (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <ClipboardList size={18} />
            Chưa có lịch sử xử lý.
          </div>
        )}
      </section>

      {allowedActions.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap gap-3">
            {actionButton(
              "CANCEL",
              "inline-flex min-h-10 items-center justify-center rounded-md border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
            )}

            {actionButton("RESET_START")}
          </div>

          <div className="flex flex-wrap justify-end gap-3">
            {can("EDIT") && (
              <Link
                href={`/repairs/${id}/edit`}
                className={secondary}
              >
                Cập nhật thông tin
              </Link>
            )}

            {actionButton("UPDATE_REVIEW_DATE")}

            {actionButton("CHANGE_ASSIGNEE")}

            {actionButton("ASSIGN", primary)}

            {actionButton("CLAIM_START", primary)}

            {actionButton("START", primary)}

            {actionButton("PAUSE")}

            {actionButton("HANDOVER_PAUSE")}

            {actionButton("RESUME", primary)}

            {can("RECORD_RESULT") && (
              <Link
                href={`/repairs/${id}/results/new`}
                className={primary}
              >
                Ghi nhận kết quả
              </Link>
            )}
          </div>
        </div>
      )}

      {dialog && (
        <RepairActionDialog
          key={`${dialog.action}-${dialog.observationId || ""}`}
          state={dialog}
          access={access}
          onClose={() => setDialog(null)}
          onSuccess={handleSuccess}
        />
      )}
    </div>
  );
}

function RepairDetailContent() {
  const params =
    useParams<{ id: string }>();

  const id = params.id;

  const access = useRepairAccess();

  const [previewError, setPreviewError] =
    useState("");

  return (
    <div className="space-y-5 pb-8">
      <RepairHeader
        title="Chi tiết phiếu sửa chữa"
        description="Thông tin và tiến độ xử lý phiếu sửa chữa"
        action={
          <Link
            href="/repairs"
            className={secondary}
          >
            <ArrowLeft size={16} />
            Quay lại
          </Link>
        }
      />

      <RepairPreviewPanel
        access={access}
        onError={setPreviewError}
      />

      <RepairErrorMessage
        message={previewError}
      />

      {!access.ready ? (
        access.preview ? (
          <RepairLoading />
        ) : (
          <RepairErrorMessage
            message="Chức năng sửa chữa chưa kết nối API."
          />
        )
      ) : (
        <RepairDetailBody
          key={`${id}-${access.actorId}`}
          id={id}
          access={access}
        />
      )}
    </div>
  );
}

export default function RepairDetailPage() {
  return (
    <AssetLayout>
      <RepairDetailContent />
    </AssetLayout>
  );
}
