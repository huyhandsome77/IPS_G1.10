"use client";

import {
  useState,
  type FormEvent,
} from "react";

import {
  Pause,
  Play,
  Square,
  AlertTriangle,
} from "lucide-react";

import {
  executeMaintenancePlanActionApi,
  MaintenanceApiError,
  type MaintenancePlanLifecycleAction,
  type MaintenancePlanStatus,
  type MaintenancePlanWriteDto,
} from "@/lib/api/maintenance";

import {
  input,
  primary,
  secondary,
  danger,
  Dialog,
  Field,
  ErrorMessage,
  errorText,
} from "./MaintenanceCommon";

export type PlanAction = MaintenancePlanLifecycleAction;

export const actionLabels: Record<
  PlanAction,
  string
> = {
  PAUSE: "Tạm dừng",
  RESUME: "Tiếp tục",
  END: "Kết thúc",
};

export type PlanActionTarget = {
  id: string;
  planCode: string;
  name: string;
  status: MaintenancePlanStatus;
  version: string;
  revisionNo: number;
};

export type PlanActionModalProps = {
  plan: PlanActionTarget;
  action: PlanAction;
  canManage: boolean;
  onClose: () => void;
  onSuccess: (message: string, updated: MaintenancePlanWriteDto) => void;
  onConflictRefresh?: () => void;
};

export function isPlanActionAllowed(
  status: MaintenancePlanStatus,
  action: PlanAction
): boolean {
  switch (action) {
    case "PAUSE":
      return status === "ACTIVE";
    case "RESUME":
      return status === "PAUSED";
    case "END":
      return status === "ACTIVE" || status === "PAUSED";
    default:
      return false;
  }
}

function ActionInformation({
  action,
}: {
  action: PlanAction;
}) {
  if (action === "PAUSE") {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
        <Pause size={20} className="mt-0.5 shrink-0" />
        <div className="space-y-1.5">
          <p className="font-semibold">Lưu ý khi tạm dừng kế hoạch</p>
          <p>Ngừng sinh công việc bảo trì mới trong thời gian tạm dừng.</p>
          <p>
            Công việc tương lai chưa bắt đầu sẽ được hủy và kỳ tương ứng đánh dấu
            không áp dụng; các kỳ đến hạn/quá hạn còn tồn đọng vẫn được giữ nguyên.
          </p>
          <p>
            Không thể tạm dừng khi còn công việc định kỳ đang thực hiện (IN_PROGRESS).
          </p>
        </div>
      </div>
    );
  }

  if (action === "RESUME") {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
        <Play size={20} className="mt-0.5 shrink-0" />
        <div className="space-y-1.5">
          <p className="font-semibold">Lưu ý khi tiếp tục kế hoạch</p>
          <p>Kế hoạch được chuyển về trạng thái Đang áp dụng đồng bộ.</p>
          <p>
            Tiếp tục theo lịch bảo trì gốc, giữ nguyên lịch sử không áp dụng/đã hủy
            và không sinh bù các kỳ rơi trong thời gian tạm dừng.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
      <Square size={20} className="mt-0.5 shrink-0" />
      <div className="space-y-1.5">
        <p className="font-semibold">Lưu ý khi kết thúc kế hoạch</p>
        <p>Ngừng sinh công việc bảo trì mới theo kế hoạch này và giữ nguyên toàn bộ lịch sử.</p>
        <p>
          Hệ thống chỉ cho phép kết thúc khi không còn kỳ tồn đọng (đến hạn/quá hạn) hoặc công việc đang thực hiện.
        </p>
        <p className="font-semibold">
          Kế hoạch sau khi kết thúc không thể mở lại.
        </p>
      </div>
    </div>
  );
}

export function PlanActionModal(props: PlanActionModalProps) {
  return (
    <PlanActionModalContent
      key={`${props.plan.id}-${props.action}-${props.plan.version}`}
      {...props}
    />
  );
}

function PlanActionModalContent({
  plan,
  action,
  canManage,
  onClose,
  onSuccess,
  onConflictRefresh,
}: PlanActionModalProps) {
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [error, setError] = useState("");
  const [isConflict, setIsConflict] = useState(false);
  const [saving, setSaving] = useState(false);

  const label = actionLabels[action];
  const validStatus = isPlanActionAllowed(plan.status, action);
  const allowed = canManage && validStatus;

  const reasonInputId = `plan-action-reason-${action.toLowerCase()}`;
  const reasonErrorId = `${reasonInputId}-error`;

  function closeModal() {
    if (saving) return;
    onClose();
  }

  function handleReasonChange(value: string) {
    setReason(value);
    setError("");
    setIsConflict(false);
    if (value.trim()) {
      setReasonError("");
    }
  }

  async function confirmAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    setError("");
    setIsConflict(false);

    if (!canManage) {
      setError("Bạn không có quyền thực hiện thao tác này.");
      return;
    }

    if (!validStatus) {
      setError("Trạng thái hiện tại của kế hoạch không phù hợp với thao tác đã chọn.");
      return;
    }

    const normalizedReason = reason.trim();
    if (!normalizedReason) {
      setReasonError(`Vui lòng nhập lý do ${label.toLowerCase()} kế hoạch.`);
      return;
    }
    if (normalizedReason.length > 2000) {
      setReasonError("Lý do không được vượt quá 2000 ký tự.");
      return;
    }

    setReasonError("");
    setSaving(true);

    try {
      const updated = await executeMaintenancePlanActionApi(plan.id, action, {
        reason: normalizedReason,
        expectedVersion: plan.version,
        expectedRevisionNo: plan.revisionNo,
      });

      setSaving(false);
      onSuccess(`${label} kế hoạch thành công.`, updated);
      onClose();
    } catch (caughtError) {
      if (
        caughtError instanceof MaintenanceApiError &&
        caughtError.code === "REVISION_CONFLICT"
      ) {
        setIsConflict(true);
      }
      setError(errorText(caughtError));
      setSaving(false);
    }
  }

  return (
    <Dialog title={`${label} kế hoạch`} onClose={closeModal}>
      <form noValidate onSubmit={confirmAction} className="space-y-4">
        <p className="text-sm leading-6 text-slate-600">
          Bạn có chắc chắn muốn{" "}
          <strong className="text-slate-800">{label.toLowerCase()}</strong> kế hoạch{" "}
          <strong className="text-slate-900">
            {plan.planCode} - {plan.name}
          </strong>
          ?
        </p>

        <ActionInformation action={action} />

        <Field label="Lý do" required>
          <textarea
            id={reasonInputId}
            rows={4}
            maxLength={2000}
            className={
              reasonError
                ? `${input} !border-red-500 focus:!border-red-500 focus:!ring-red-100`
                : input
            }
            value={reason}
            required
            aria-label="Lý do"
            aria-invalid={Boolean(reasonError)}
            aria-describedby={reasonError ? reasonErrorId : undefined}
            disabled={!allowed || saving}
            placeholder={`Nhập lý do ${label.toLowerCase()} kế hoạch...`}
            onChange={(event) => handleReasonChange(event.target.value)}
          />

          {reasonError && (
            <p id={reasonErrorId} role="alert" className="mt-1 text-xs text-red-600">
              {reasonError}
            </p>
          )}
        </Field>

        {!canManage && (
          <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
            <AlertTriangle size={17} className="mt-0.5 shrink-0" />
            <p>Bạn không có quyền thực hiện thao tác này.</p>
          </div>
        )}

        {!validStatus && (
          <ErrorMessage message="Trạng thái hiện tại của kế hoạch không cho phép thực hiện thao tác này." />
        )}

        <ErrorMessage
          message={error}
          onRetry={
            isConflict && onConflictRefresh
              ? () => {
                  onConflictRefresh();
                  onClose();
                }
              : undefined
          }
        />

        <div className="flex justify-end gap-2">
          <button
            className={secondary}
            type="button"
            disabled={saving}
            onClick={closeModal}
          >
            Hủy
          </button>

          <button
            className={action === "END" ? danger : primary}
            type="submit"
            disabled={!allowed || saving}
          >
            {saving ? "Đang xử lý..." : "Xác nhận"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export default PlanActionModal;
