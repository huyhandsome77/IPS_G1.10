"use client";

import {
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { AlertCircle, Info, X } from "lucide-react";

type Technician = {
  id: string;
  name: string;
};

type AssignmentModalProps = {
  workCode: string;
  assetName: string;
  dueDate: string;
  currentAssigneeId?: string | null;
  onPreviewAssign?: (
    technician: Technician,
    reason: string
  ) => string | null;
};

const technicians: Technician[] = [
  { id: "demo-tech-01", name: "Lê Hoàng Nam" },
  { id: "demo-tech-02", name: "Nguyễn Đức Anh" },
  { id: "demo-tech-03", name: "Trần Minh Khang" },
];

export default function AssignmentModal({
  workCode,
  assetName,
  dueDate,
  currentAssigneeId = null,
  onPreviewAssign,
}: AssignmentModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const technicianRef = useRef<HTMLSelectElement>(null);

  const titleId = useId();
  const errorId = useId();

  const [technicianId, setTechnicianId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  const isReassignment = Boolean(currentAssigneeId);

  const availableTechnicians = technicians.filter(
    (technician) => technician.id !== currentAssigneeId
  );

  const actionLabel = isReassignment
    ? "Đổi người thực hiện"
    : "Phân công";

  function openModal() {
    setTechnicianId("");
    setReason("");
    setError("");

    dialogRef.current?.showModal();
  }

  function closeModal() {
    dialogRef.current?.close();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!onPreviewAssign) {
      setError("Chức năng phân công chưa được kết nối.");
      return;
    }

    const selectedTechnician = availableTechnicians.find(
      (technician) => technician.id === technicianId
    );

    if (!selectedTechnician) {
      setError("Vui lòng chọn nhân viên kỹ thuật.");
      technicianRef.current?.focus();
      return;
    }

    const validationError = onPreviewAssign(
      selectedTechnician,
      reason.trim()
    );

    if (validationError) {
      setError(validationError);
      return;
    }

    closeModal();
  }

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
        className="m-auto w-[92vw] max-w-[440px] rounded-xl border border-slate-200 bg-white p-0 text-slate-800 shadow-xl backdrop:bg-slate-900/50"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2
            id={titleId}
            className="text-lg font-semibold text-slate-900"
          >
            {isReassignment
              ? "Đổi người thực hiện"
              : "Phân công công việc"}
          </h2>

          <button
            type="button"
            onClick={closeModal}
            aria-label="Đóng"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={19} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="space-y-5 px-6 py-5">
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              <p>
                Mã công việc:{" "}
                <strong className="text-slate-800">
                  {workCode}
                </strong>
              </p>

              <p>Thiết bị: {assetName}</p>
              <p>Hạn hoàn thành: {dueDate}</p>
            </div>

            <div>
              <label
                htmlFor={`${titleId}-technician`}
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                Người thực hiện{" "}
                <span className="text-red-500">*</span>
              </label>

              <select
                ref={technicianRef}
                id={`${titleId}-technician`}
                value={technicianId}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? errorId : undefined}
                onChange={(event) => {
                  setTechnicianId(event.target.value);
                  setError("");
                }}
                className={`h-10 w-full rounded-md border bg-white px-3 text-sm text-slate-800 outline-none focus:ring-2 ${
                  error
                    ? "border-red-400 focus:ring-red-100"
                    : "border-slate-300 focus:border-blue-500 focus:ring-blue-100"
                }`}
              >
                <option value="">
                  Chọn nhân viên kỹ thuật
                </option>

                {availableTechnicians.map((technician) => (
                  <option
                    key={technician.id}
                    value={technician.id}
                  >
                    {technician.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor={`${titleId}-reason`}
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                {isReassignment
                  ? "Lý do thay đổi"
                  : "Ghi chú"}
              </label>

              <textarea
                id={`${titleId}-reason`}
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setError("");
                }}
                placeholder={
                  isReassignment
                    ? "Nhập lý do thay đổi..."
                    : "Nhập ghi chú..."
                }
                className="w-full resize-none rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            {error && (
              <p
                id={errorId}
                role="alert"
                className="flex items-center gap-2 text-xs text-red-600"
              >
                <AlertCircle size={15} />
                {error}
              </p>
            )}

            {!onPreviewAssign && (
              <div className="flex items-start gap-2 text-xs leading-5 text-slate-500">
                <Info size={15} className="mt-0.5 shrink-0" />
                <p>
                  Chưa kết nối nguồn dữ liệu và chức năng phân công.
                </p>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4">
            <button
              type="button"
              onClick={closeModal}
              className="h-10 rounded-md border border-slate-300 bg-white px-5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Hủy
            </button>

            <button
              type="submit"
              disabled={!onPreviewAssign}
              title={
                !onPreviewAssign
                  ? "Chưa kết nối API phân công"
                  : undefined
              }
              className="h-10 rounded-md bg-blue-600 px-5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {actionLabel}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}