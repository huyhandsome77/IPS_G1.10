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
  changeMaintenancePlanStatus,
  type MaintenancePlan,
} from "./maintenanceCatalog";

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

export type PlanAction =
  | "PAUSE"
  | "RESUME"
  | "END";

export const actionLabels: Record<
  PlanAction,
  string
> = {
  PAUSE: "Tạm dừng",
  RESUME: "Tiếp tục",
  END: "Kết thúc",
};

export type PlanActionModalProps = {
  plan: MaintenancePlan;
  action: PlanAction;
  actor: string;
  canManage: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
};

// Kiểm tra thao tác được phép theo trạng thái hiện tại của kế hoạch.
export function isPlanActionAllowed(
  status: MaintenancePlan["status"],
  action: PlanAction
): boolean {
  switch (action) {
    case "PAUSE":
      return status === "ACTIVE";

    case "RESUME":
      return status === "PAUSED";

    case "END":
      return (
        status === "ACTIVE" ||
        status === "PAUSED"
      );

    default:
      return false;
  }
}

// Hiển thị lưu ý nghiệp vụ tương ứng với từng thao tác.
function ActionInformation({
  action,
}: {
  action: PlanAction;
}) {
  if (action === "PAUSE") {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
        <Pause
          size={20}
          className="mt-0.5 shrink-0"
        />

        <div className="space-y-2">
          <p className="font-semibold">
            Lưu ý khi tạm dừng kế hoạch
          </p>

          <p>
            Ngừng sinh công việc bảo trì mới
            trong thời gian tạm dừng.
          </p>

          <p>
            Công việc chưa bắt đầu được hủy
            và kỳ tương ứng không tính quá hạn.
          </p>

          <p>
            Cần xử lý công việc đang thực hiện
            trước khi tạm dừng kế hoạch.
          </p>

          <p>
            Lịch sử công việc và kết quả bảo trì
            đã ghi nhận được giữ nguyên.
          </p>
        </div>
      </div>
    );
  }

  if (action === "RESUME") {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
        <Play
          size={20}
          className="mt-0.5 shrink-0"
        />

        <div className="space-y-2">
          <p className="font-semibold">
            Lưu ý khi tiếp tục kế hoạch
          </p>

          <p>
            Kế hoạch được chuyển về trạng thái
            đang áp dụng.
          </p>

          <p>
            Tiếp tục theo lịch bảo trì gốc,
            không tính lại chu kỳ từ ngày
            tiếp tục kế hoạch.
          </p>

          <p>
            Không sinh bù các kỳ trong thời gian
            kế hoạch tạm dừng.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
      <Square
        size={20}
        className="mt-0.5 shrink-0"
      />

      <div className="space-y-2">
        <p className="font-semibold">
          Lưu ý khi kết thúc kế hoạch
        </p>

        <p>
          Ngừng sinh công việc bảo trì mới
          theo kế hoạch này.
        </p>

        <p>
          Cần xử lý công việc đang thực hiện
          trước khi kết thúc kế hoạch.
        </p>

        <p>
          Lịch sử kế hoạch và kết quả bảo trì
          đã ghi nhận được giữ nguyên.
        </p>

        <p className="font-semibold">
          Kế hoạch sau khi kết thúc không thể
          mở lại.
        </p>
      </div>
    </div>
  );
}

// Khởi tạo lại trạng thái modal khi thay đổi kế hoạch hoặc thao tác.
export function PlanActionModal(
  props: PlanActionModalProps
) {
  return (
    <PlanActionModalContent
      key={`${props.plan.id}-${props.action}`}
      {...props}
    />
  );
}

function PlanActionModalContent({
  plan,
  action,
  actor,
  canManage,
  onClose,
  onSuccess,
}: PlanActionModalProps) {
  const [reason, setReason] = useState("");

  const [reasonError, setReasonError] =
    useState("");

  const [error, setError] = useState("");

  const [saving, setSaving] = useState(false);

  const [expectedRevisionNo] = useState(
    plan.revisionNo
  );

  const label = actionLabels[action];

  const validStatus = isPlanActionAllowed(
    plan.status,
    action
  );

  const revisionChanged =
    plan.revisionNo !== expectedRevisionNo;

  const allowed =
    canManage &&
    validStatus &&
    !revisionChanged;

  const reasonInputId =
    `plan-action-reason-${action.toLowerCase()}`;

  const reasonErrorId =
    `${reasonInputId}-error`;

  // Xóa dữ liệu nhập và thông báo lỗi khi đóng modal.
  function resetForm() {
    setReason("");
    setReasonError("");
    setError("");
  }

  function closeModal() {
    if (saving) return;

    resetForm();
    onClose();
  }

  // Cập nhật lý do và xóa lỗi khi dữ liệu đã hợp lệ.
  function handleReasonChange(value: string) {
    setReason(value);
    setError("");

    if (value.trim()) {
      setReasonError("");
    }
  }

  // Kiểm tra quyền, trạng thái, phiên bản và lý do trước khi xác nhận.
  async function confirmAction(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (saving) return;

    setError("");

    if (!canManage) {
      setError(
        "Bạn không có quyền thực hiện thao tác này."
      );

      return;
    }

    if (!validStatus) {
      setError(
        "Trạng thái kế hoạch không phù hợp với thao tác đã chọn."
      );

      return;
    }

    if (revisionChanged) {
      setError(
        "Kế hoạch đã được thay đổi. Vui lòng đóng cửa sổ và thực hiện lại thao tác."
      );

      return;
    }

    const normalizedReason = reason.trim();

    if (!normalizedReason) {
      setReasonError(
        `Vui lòng nhập lý do ${label.toLowerCase()} kế hoạch.`
      );

      return;
    }

    setReasonError("");
    setSaving(true);

    // Thực hiện thay đổi trạng thái thông qua lớp dữ liệu bảo trì hiện tại.
    try {
      await changeMaintenancePlanStatus(
        plan.id,
        action,
        normalizedReason,
        actor,
        expectedRevisionNo
      );
    } catch (error) {
      setError(errorText(error));
      setSaving(false);
      return;
    }

    setSaving(false);
    resetForm();

    onSuccess(
      `${label} kế hoạch thành công.`
    );

    onClose();
  }

  return (
    <Dialog
      title={`${label} kế hoạch`}
      onClose={closeModal}
    >
      <form
        noValidate
        onSubmit={confirmAction}
        className="space-y-4"
      >
        <p className="text-sm leading-6 text-slate-600">
          Bạn có chắc chắn muốn{" "}
          <strong className="text-slate-800">
            {label.toLowerCase()}
          </strong>{" "}
          kế hoạch{" "}
          <strong className="text-slate-900">
            {plan.planCode} - {plan.name}
          </strong>
          ?
        </p>

        <ActionInformation action={action} />

        <Field
          label="Lý do"
          required
        >
          <textarea
            id={reasonInputId}
            rows={4}
            className={
              reasonError
                ? `${input} !border-red-500 focus:!border-red-500 focus:!ring-red-100`
                : input
            }
            value={reason}
            required
            aria-label="Lý do"
            aria-invalid={Boolean(reasonError)}
            aria-describedby={
              reasonError
                ? reasonErrorId
                : undefined
            }
            disabled={!allowed || saving}
            placeholder={`Nhập lý do ${label.toLowerCase()} kế hoạch...`}
            onChange={(event) =>
              handleReasonChange(
                event.target.value
              )
            }
          />

          {reasonError && (
            <p
              id={reasonErrorId}
              role="alert"
              className="mt-1 text-xs text-red-600"
            >
              {reasonError}
            </p>
          )}
        </Field>

        {!canManage && (
          <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
            <AlertTriangle
              size={17}
              className="mt-0.5 shrink-0"
            />

            <p>
              Bạn không có quyền thực hiện
              thao tác này.
            </p>
          </div>
        )}

        {!validStatus && (
          <ErrorMessage
            message="Trạng thái hiện tại của kế hoạch không cho phép thực hiện thao tác này."
          />
        )}

        {revisionChanged && (
          <ErrorMessage
            message="Kế hoạch đã được thay đổi. Vui lòng đóng cửa sổ và thực hiện lại thao tác."
          />
        )}

        <ErrorMessage message={error} />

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
            className={
              action === "END"
                ? danger
                : primary
            }
            type="submit"
            disabled={!allowed || saving}
          >
            {saving
              ? "Đang xử lý..."
              : "Xác nhận"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export default PlanActionModal;
