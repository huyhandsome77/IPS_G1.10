"use client";

import {
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { AlertCircle, X } from "lucide-react";

import {
  assignMaintenanceWorkApi,
  formatWorkResultError,
  isCanonicalMaintenanceId,
  MaintenanceApiError,
  type MaintenanceWorkDto,
} from "@/lib/api/maintenance";
import { emitNotificationsChanged } from "@/lib/api/notifications";

type AssignmentModalProps = {
  workId: string;
  workCode: string;
  workVersion: string;
  assetName: string;
  dueDate: string;
  currentAssigneeId?: string | null;
  suggestedAssigneeIds?: Array<{ id: string; label: string }>;
  onSuccess: (updated: MaintenanceWorkDto, message: string) => void;
  onConflictRefresh?: () => void;
};

export default function AssignmentModal({
  workId,
  workCode,
  workVersion,
  assetName,
  dueDate,
  currentAssigneeId = null,
  suggestedAssigneeIds = [],
  onSuccess,
  onConflictRefresh,
}: AssignmentModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const technicianRef = useRef<HTMLInputElement>(null);

  const titleId = useId();
  const errorId = useId();

  const [assigneeId, setAssigneeId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [isConflict, setIsConflict] = useState(false);
  const [saving, setSaving] = useState(false);

  const isReassignment = Boolean(currentAssigneeId);
  const actionLabel = isReassignment ? "Đổi người thực hiện" : "Phân công";

  function openModal() {
    setAssigneeId("");
    setReason("");
    setError("");
    setIsConflict(false);
    dialogRef.current?.showModal();
  }

  function closeModal() {
    if (saving) return;
    dialogRef.current?.close();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    setError("");
    setIsConflict(false);

    const trimmedAssignee = assigneeId.trim();
    if (!isCanonicalMaintenanceId(trimmedAssignee)) {
      setError("Vui lòng nhập ID nội bộ (số nguyên dương) của nhân viên kỹ thuật.");
      technicianRef.current?.focus();
      return;
    }

    if (currentAssigneeId && trimmedAssignee === currentAssigneeId) {
      setError("Nhân viên kỹ thuật mới trùng với người đang được phân công.");
      technicianRef.current?.focus();
      return;
    }

    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      setError("Vui lòng nhập lý do phân công / thay đổi phân công.");
      return;
    }
    if (trimmedReason.length > 2000) {
      setError("Lý do không được vượt quá 2000 ký tự.");
      return;
    }

    setSaving(true);
    try {
      const updated = await assignMaintenanceWorkApi(workId, {
        assignedTo: trimmedAssignee,
        expectedWorkVersion: workVersion,
        reason: trimmedReason,
      });

      emitNotificationsChanged();
      dialogRef.current?.close();
      onSuccess(
        updated,
        isReassignment
          ? `Đã đổi người thực hiện sang NVKT #${trimmedAssignee}.`
          : `Đã phân công công việc cho NVKT #${trimmedAssignee}.`
      );
    } catch (caughtError) {
      if (
        caughtError instanceof MaintenanceApiError &&
        caughtError.code === "WORK_VERSION_CONFLICT"
      ) {
        setIsConflict(true);
      }
      setError(formatWorkResultError(caughtError));
    } finally {
      setSaving(false);
    }
  }

  const selectableSuggestions = suggestedAssigneeIds.filter(
    (item) => item.id !== currentAssigneeId
  );

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        className="inline-flex h-10 min-w-[130px] items-center justify-center rounded-md bg-blue-600 px-5 text-sm font-medium text-white transition-colors hover:bg-blue-700"
      >
        {actionLabel}
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="m-auto w-[92vw] max-w-[460px] rounded-xl border border-slate-200 bg-white p-0 text-slate-800 shadow-xl backdrop:bg-slate-900/50"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 id={titleId} className="text-lg font-semibold text-slate-900">
            {isReassignment ? "Đổi người thực hiện" : "Phân công công việc"}
          </h2>

          <button
            type="button"
            onClick={closeModal}
            disabled={saving}
            aria-label="Đóng"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={19} />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="space-y-4 px-6 py-5">
            <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              <p>
                Mã công việc: <strong className="text-slate-800">{workCode}</strong>
              </p>
              <p>Thiết bị: {assetName}</p>
              <p>Hạn hoàn thành: {dueDate}</p>
              {currentAssigneeId && (
                <p>
                  Đang giao cho: <strong className="text-slate-800">NVKT #{currentAssigneeId}</strong>
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor={`${titleId}-technician`}
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                ID nhân viên kỹ thuật (NVKT) <span className="text-red-500">*</span>
              </label>

              <input
                ref={technicianRef}
                id={`${titleId}-technician`}
                type="text"
                inputMode="numeric"
                value={assigneeId}
                disabled={saving}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? errorId : undefined}
                placeholder="Nhập users.id của NVKT (VD: 13)"
                onChange={(event) => {
                  setAssigneeId(event.target.value);
                  setError("");
                }}
                className={`h-10 w-full rounded-md border bg-white px-3 text-sm text-slate-800 outline-none focus:ring-2 ${
                  error
                    ? "border-red-400 focus:ring-red-100"
                    : "border-slate-300 focus:border-blue-500 focus:ring-blue-100"
                }`}
              />

              <p className="mt-1 text-xs text-slate-500">
                Backend sẽ xác minh tài khoản đang hoạt động, có quyền{" "}
                <code>maintenance.work.execute</code> và đủ phạm vi tài sản.
              </p>

              {selectableSuggestions.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {selectableSuggestions.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setAssigneeId(item.id);
                        setError("");
                      }}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 hover:border-blue-300 hover:bg-blue-50"
                    >
                      #{item.id} · {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor={`${titleId}-reason`}
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                {isReassignment ? "Lý do thay đổi phân công" : "Lý do phân công"}{" "}
                <span className="text-red-500">*</span>
              </label>

              <textarea
                id={`${titleId}-reason`}
                rows={3}
                maxLength={2000}
                value={reason}
                disabled={saving}
                onChange={(event) => {
                  setReason(event.target.value);
                  setError("");
                }}
                placeholder={
                  isReassignment
                    ? "Nhập lý do đổi nhân viên kỹ thuật..."
                    : "Nhập lý do phân công công việc..."
                }
                className="w-full resize-none rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            {error && (
              <div
                id={errorId}
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"
              >
                <span className="flex items-start gap-2">
                  <AlertCircle size={15} className="mt-0.5 shrink-0" />
                  {error}
                </span>
                {isConflict && onConflictRefresh && (
                  <button
                    type="button"
                    onClick={() => {
                      onConflictRefresh();
                      dialogRef.current?.close();
                    }}
                    className="rounded border border-red-300 bg-white px-2.5 py-1 font-medium text-red-700 hover:bg-red-50"
                  >
                    Tải lại
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4">
            <button
              type="button"
              disabled={saving}
              onClick={closeModal}
              className="h-10 rounded-md border border-slate-300 bg-white px-5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Hủy
            </button>

            <button
              type="submit"
              disabled={saving}
              className="h-10 rounded-md bg-blue-600 px-5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? "Đang lưu..." : actionLabel}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
