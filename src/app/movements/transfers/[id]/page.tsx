
"use client";

import {
  Suspense,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useParams, useRouter } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";
import DateTimePicker from "@/components/DateTimePicker";

import {
  getMockTransferDetail,
  updateTransferHandoverPreview,
  completeTransferReceiptPreview,
  saveTransferReconciliationPreview,
  cancelTransferPreview,
  type TransferDetailViewModel,
  type TransferStatusTone,
  transferPeople,
  transferLocations,
} from "@/components/movements/transferDetailMockData";

const statusStyles: Record<TransferStatusTone, string> = {
  warning: "bg-amber-100 text-amber-700",
  info: "bg-blue-100 text-blue-700",
  success: "bg-green-100 text-green-700",
  danger: "bg-red-100 text-red-700",
  neutral: "bg-slate-100 text-slate-600",
};

const statusLabels: Record<string, string> = {
  UNKNOWN: "Chưa đánh giá",
  GOOD: "Bình thường",
  DEGRADED: "Cần kiểm tra",
  BROKEN: "Hư hỏng",
};

const conditionOptions = [
  { value: "GOOD", label: "Bình thường" },
  { value: "DEGRADED", label: "Cần kiểm tra" },
  { value: "BROKEN", label: "Hư hỏng" },
  { value: "UNKNOWN", label: "Chưa đánh giá" },
];

const fieldClass =
  "h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#2563EB] focus:ring-1 focus:ring-blue-100";

function InfoItem({
  label,
  value,
}: {
  label: string;
  value?: string | null;
}) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 break-words text-sm font-medium text-slate-800">
        {value || "—"}
      </p>
    </div>
  );
}

function TransferLocationCard({
  title,
  department,
  custodianLabel,
  custodian,
  location,
  destination = false,
}: {
  title: string;
  department?: string | null;
  custodianLabel: string;
  custodian?: string | null;
  location?: string | null;
  destination?: boolean;
}) {
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
      <h3
        className={`mb-3 text-sm font-semibold ${
          destination ? "text-[#2563EB]" : "text-slate-700"
        }`}
      >
        {title}
      </h3>

      <div className="space-y-2 text-[13px] text-slate-700">
        <p>Đơn vị: {department || "—"}</p>
        <p>
          {custodianLabel}: {custodian || "—"}
        </p>
        <p>Vị trí: {location || "—"}</p>
      </div>
    </div>
  );
}

function FormField({
  label,
  children,
  error,
}: {
  label: string;
  children: ReactNode;
  error?: string;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
        {label} <span className="text-red-500">*</span>
      </label>

      {children}

      {error && (
        <p className="mt-1 text-xs text-red-500">{error}</p>
      )}
    </div>
  );
}

function Modal({
  title,
  subtitle,
  children,
  onClose,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-900/40 p-4">
      <section
        role="dialog"
        aria-modal="true"
        className="my-auto w-full max-w-xl rounded-xl bg-white p-5 shadow-xl"
      >
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-800">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-1 text-xs text-slate-500">
                {subtitle}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="text-xl text-slate-400 hover:text-slate-700"
          >
            ×
          </button>
        </div>

        {children}
      </section>
    </div>
  );
}

function TransferDetailContent() {
  const router = useRouter();
  const params = useParams<{ id: string }>();

  const [transfer, setTransfer] =
    useState<TransferDetailViewModel | null>(null);

  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [handoverOpen, setHandoverOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [reconciliationOpen, setReconciliationOpen] = useState(false);

  const [handoverPerson, setHandoverPerson] = useState("");
  const [handedOverAt, setHandedOverAt] = useState("");
  const [conditionAtHandover, setConditionAtHandover] = useState("GOOD");

  const [confirmedBy, setConfirmedBy] = useState("");
  const [confirmedAt, setConfirmedAt] = useState("");
  const [receiptResult, setReceiptResult] =
    useState<"RECEIVED" | "NOT_RECEIVED">("RECEIVED");
  const [conditionAtReceipt, setConditionAtReceipt] = useState("GOOD");
  const [receiptNote, setReceiptNote] = useState("");

  const [actualHolder, setActualHolder] = useState("");
  const [actualLocation, setActualLocation] = useState("");
  const [reconciliationNote, setReconciliationNote] = useState("");
  const [reconciliationResult, setReconciliationResult] =
    useState<"RETURNED" | "UNCONFIRMED">("RETURNED");

  useEffect(() => {
    const record = getMockTransferDetail(params.id);
    setTransfer(record);
    setLoading(false);
  }, [params.id]);

  function handleBack() {
    router.push("/movements");
  }

  function refreshTransfer() {
    const updated = getMockTransferDetail(params.id);
    setTransfer(updated);
  }

  function openHandoverForm() {
    setHandoverPerson(transfer?.current.custodian || "");
    setHandedOverAt("");
    setConditionAtHandover("GOOD");
    setErrors({});
    setNotice("");
    setHandoverOpen(true);
  }

  function openReceiptForm() {
    setConfirmedBy(transfer?.destination.receiver || "");
    setConfirmedAt("");
    setReceiptResult("RECEIVED");
    setConditionAtReceipt("GOOD");
    setReceiptNote("");
    setErrors({});
    setNotice("");
    setReceiptOpen(true);
  }

  function openReconciliationForm() {
    setActualHolder("");
    setActualLocation("");
    setReconciliationNote("");
    setReconciliationResult("RETURNED");
    setErrors({});
    setNotice("");
    setReconciliationOpen(true);
  }

  function handleHandoverSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!transfer) return;

    const nextErrors: Record<string, string> = {};

    if (!handoverPerson.trim()) {
      nextErrors.handoverPerson = "Vui lòng nhập người giao thực tế.";
    }

    if (!handedOverAt) {
      nextErrors.handedOverAt = "Vui lòng chọn thời điểm giao.";
    }

    if (!conditionAtHandover) {
      nextErrors.conditionAtHandover = "Vui lòng chọn tình trạng tài sản.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    try {
      const updated = updateTransferHandoverPreview(transfer.id, {
        actualHandoverPerson: handoverPerson,
        handedOverAt,
        conditionAtHandover,
      });

      if (!updated) {
        setNotice("Không tìm thấy phiếu để cập nhật.");
        return;
      }

      setTransfer(updated);
      setHandoverOpen(false);
      setNotice("Đã lưu thông tin bàn giao. Phiếu đang chờ xác nhận tiếp nhận.");
      setErrors({});
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "Không thể cập nhật thông tin bàn giao."
      );
    }
  }

  function handleReceiptSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!transfer) return;

    const nextErrors: Record<string, string> = {};

    if (!confirmedBy.trim()) {
      nextErrors.confirmedBy = "Vui lòng nhập người xác nhận.";
    }

    if (!confirmedAt) {
      nextErrors.confirmedAt = "Vui lòng chọn thời điểm xác nhận.";
    }

    if (receiptResult === "NOT_RECEIVED" && !receiptNote.trim()) {
      nextErrors.receiptNote = "Vui lòng nhập lý do chưa tiếp nhận.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    try {
      const updated = completeTransferReceiptPreview(transfer.id, {
        confirmedBy,
        confirmedAt,
        result: receiptResult,
        conditionAtReceipt,
        note: receiptNote,
      });

      if (!updated) {
        setNotice("Không tìm thấy phiếu để cập nhật.");
        return;
      }

      setTransfer(updated);
      setReceiptOpen(false);
      setNotice(
        receiptResult === "RECEIVED"
          ? "Đã xác nhận tiếp nhận. Phiếu điều chuyển đã hoàn tất."
          : "Đã ghi nhận chưa tiếp nhận. Phiếu chuyển sang trạng thái chờ đối chiếu."
      );
      setErrors({});
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "Không thể cập nhật kết quả tiếp nhận."
      );
    }
  }

  function handleReconciliationSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!transfer) return;

    const nextErrors: Record<string, string> = {};

    if (!actualHolder.trim()) {
      nextErrors.actualHolder = "Vui lòng nhập người đang giữ thực tế.";
    }

    if (!actualLocation.trim()) {
      nextErrors.actualLocation = "Vui lòng nhập vị trí thực tế.";
    }

    if (!reconciliationNote.trim()) {
      nextErrors.reconciliationNote = "Vui lòng nhập nội dung đối chiếu.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    try {
      const updated = saveTransferReconciliationPreview(transfer.id, {
        holderName: actualHolder,
        locationName: actualLocation,
        note: reconciliationNote,
        result: reconciliationResult,
        // Figma 04.10 không có trường người thực hiện riêng.
        // Dùng người lập phiếu hiện tại làm người ghi nhận trong dữ liệu preview.
        reconciledBy: transfer.createdBy || "Người dùng demo",
      });

      if (!updated) {
        setNotice("Không tìm thấy phiếu để cập nhật.");
        return;
      }

      setTransfer(updated);
      setReconciliationOpen(false);
      setNotice("Đã lưu kết quả đối chiếu trong dữ liệu preview.");
      setErrors({});
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "Không thể lưu kết quả đối chiếu."
      );
    }
  }

  function handleCancelTransfer() {
    if (!transfer) return;

    const confirmed = window.confirm(
      "Bạn có chắc chắn muốn hủy phiếu điều chuyển này không?"
    );

    if (!confirmed) return;

    try {
      const updated = cancelTransferPreview(transfer.id);

      if (!updated) return;

      setTransfer(updated);
      setNotice("Phiếu preview đã được chuyển sang trạng thái Đã hủy.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Không thể hủy phiếu."
      );
    }
  }

  if (loading) {
    return (
      <div className="p-10 text-center text-sm text-slate-500">
        Đang tải thông tin phiếu điều chuyển...
      </div>
    );
  }

  if (!transfer) {
    return (
      <section className="rounded-lg border border-slate-200 bg-white p-8 text-center">
        <p className="text-sm font-medium text-slate-700">
          Không tìm thấy phiếu trong bộ dữ liệu preview.
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Mã phiếu: {params.id}
        </p>
        <button
          type="button"
          onClick={handleBack}
          className="mt-4 rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700"
        >
          Quay lại danh sách
        </button>
      </section>
    );
  }

  const canCancel =
    transfer.status === "PENDING_HANDOVER" ||
    transfer.status === "PENDING_RECEIPT" ||
    transfer.status === "PENDING_RECONCILIATION";

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-bold text-[#0F172A]">
            Chi tiết phiếu điều chuyển
          </h1>

          <div className="mt-1 flex flex-wrap items-center gap-3">
            <span className="text-sm text-slate-600">
              {transfer.transferCode}
            </span>

            <span
              className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${statusStyles[transfer.statusTone]}`}
            >
              {transfer.statusLabel}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleBack}
          className="h-9 shrink-0 rounded-md border border-slate-300 bg-white px-5 text-sm text-slate-700 hover:bg-slate-50"
        >
          Quay lại
        </button>
      </div>

      <section className="rounded-lg border border-slate-200 bg-white px-4 py-3">
        <h2 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
          Thông tin chung
        </h2>

        <div className="grid grid-cols-1 gap-x-6 gap-y-4 pt-3 md:grid-cols-2 lg:grid-cols-3">
          <InfoItem label="Mã tài sản" value={transfer.asset.code} />
          <InfoItem label="Tên tài sản" value={transfer.asset.name} />
          <InfoItem
            label="Tình trạng kỹ thuật"
            value={statusLabels[transfer.asset.condition] || transfer.asset.condition}
          />
          <InfoItem label="Loại thiết bị" value={transfer.asset.category} />
          <InfoItem label="Người lập phiếu" value={transfer.createdBy} />
          <InfoItem label="Thời điểm lập" value={transfer.createdAt} />
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white px-4 py-3">
        <h2 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
          Thông tin điều chuyển
        </h2>

        <div className="mt-3 grid grid-cols-1 items-center gap-3 lg:grid-cols-[1fr_32px_1fr]">
          <TransferLocationCard
            title="Trước điều chuyển"
            department={transfer.current.department}
            custodianLabel="Người phụ trách"
            custodian={transfer.current.custodian}
            location={transfer.current.location}
          />

          <div className="hidden justify-center text-2xl text-slate-500 lg:flex">
            →
          </div>

          <TransferLocationCard
            title="Điều chuyển đến (dự kiến)"
            department={transfer.destination.department}
            custodianLabel="Người tiếp nhận"
            custodian={transfer.destination.receiver}
            location={transfer.destination.location}
            destination
          />
        </div>

        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
          <InfoItem label="Thời điểm dự kiến" value={transfer.plannedAt} />
          <InfoItem label="Lý do điều chuyển" value={transfer.reason} />
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white px-4 py-3">
        <h2 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
          Thông tin bàn giao và tiếp nhận
        </h2>

        <div className="grid grid-cols-1 gap-x-6 gap-y-4 pt-3 md:grid-cols-2 lg:grid-cols-3">
          <InfoItem
            label="Người giao thực tế"
            value={transfer.handover.actualHandoverPerson}
          />
          <InfoItem
            label="Thời điểm giao"
            value={transfer.handover.handedOverAt}
          />
          <InfoItem
            label="Tình trạng khi giao"
            value={
              transfer.handover.conditionAtHandover
                ? statusLabels[transfer.handover.conditionAtHandover] ||
                  transfer.handover.conditionAtHandover
                : null
            }
          />
          <InfoItem
            label="Người xác nhận"
            value={transfer.handover.confirmedBy}
          />
          <InfoItem
            label="Thời điểm xác nhận"
            value={transfer.handover.confirmedAt}
          />
          <InfoItem
            label="Kết quả tiếp nhận"
            value={transfer.handover.receiptResult}
          />
        </div>

        {transfer.handover.receiptNote && (
          <div className="mt-4 rounded-md bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Ghi chú tiếp nhận</p>
            <p className="mt-1 text-sm text-slate-700">
              {transfer.handover.receiptNote}
            </p>
          </div>
        )}
      </section>

      {transfer.reconciliation && (
        <section className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <h2 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
            Kết quả đối chiếu
          </h2>

          <div className="grid grid-cols-1 gap-4 pt-3 md:grid-cols-2 lg:grid-cols-3">
            <InfoItem
              label="Người đang giữ thực tế"
              value={transfer.reconciliation.holderName}
            />
            <InfoItem
              label="Vị trí thực tế"
              value={transfer.reconciliation.locationName}
            />
            <InfoItem
              label="Kết quả đối chiếu"
              value={
                transfer.reconciliation.result === "RETURNED"
                  ? "Đã hoàn trả về bên nguồn"
                  : "Chưa xác nhận hoàn trả"
              }
            />
            <InfoItem
              label="Người thực hiện"
              value={transfer.reconciliation.reconciledBy}
            />
            <InfoItem
              label="Thời điểm đối chiếu"
              value={transfer.reconciliation.reconciledAt}
            />
            <InfoItem
              label="Nội dung đối chiếu"
              value={transfer.reconciliation.note}
            />
          </div>
        </section>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800"
        >
          {notice}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {canCancel ? (
          <button
            type="button"
            onClick={handleCancelTransfer}
            className="h-9 rounded-md border border-slate-300 bg-white px-4 text-sm text-slate-700 hover:bg-slate-50"
          >
            Hủy phiếu
          </button>
        ) : (
          <span />
        )}

        <div className="flex flex-wrap justify-end gap-3">
          {transfer.status === "PENDING_HANDOVER" && (
            <button
              type="button"
              onClick={openHandoverForm}
              className="h-9 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700"
            >
              Xác nhận đã giao
            </button>
          )}

          {transfer.status === "PENDING_RECEIPT" && (
            <button
              type="button"
              onClick={openReceiptForm}
              className="h-9 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700"
            >
              Xác nhận tiếp nhận
            </button>
          )}

          {transfer.status === "PENDING_RECONCILIATION" && (
            <button
              type="button"
              onClick={openReconciliationForm}
              className="h-9 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700"
            >
              Ghi nhận đối chiếu
            </button>
          )}

          {transfer.status === "COMPLETED" && (
            <span className="rounded-md bg-green-50 px-4 py-2 text-sm font-medium text-green-700">
              Phiếu đã hoàn tất
            </span>
          )}

          {transfer.status === "CANCELLED" && (
            <span className="rounded-md bg-slate-100 px-4 py-2 text-sm font-medium text-slate-600">
              Phiếu đã hủy
            </span>
          )}
        </div>
      </div>

      <div className="text-xs text-amber-700">
        Dữ liệu minh họa từ MockData, chỉ phục vụ kiểm thử giao diện.
      </div>

      {handoverOpen && (
        <Modal
          title="Xác nhận đã giao"
          subtitle={`Phiếu ${transfer.transferCode}`}
          onClose={() => setHandoverOpen(false)}
        >
          <form onSubmit={handleHandoverSubmit} className="space-y-4">
            <div className="rounded-md bg-slate-50 p-3 text-sm text-slate-700">
              <p>
                Tài sản: {transfer.asset.code} – {transfer.asset.name}
              </p>
              <p className="mt-1">
                Người phụ trách hiện tại: {transfer.current.custodian}
              </p>
              <p className="mt-1">
                Người dự kiến tiếp nhận: {transfer.destination.receiver}
              </p>
            </div>

            <FormField
              label="Người giao thực tế"
              error={errors.handoverPerson}
            >
              <input
                value={handoverPerson}
                onChange={(event) => {
                  setHandoverPerson(event.target.value);
                  setErrors((prev) => ({
                    ...prev,
                    handoverPerson: "",
                  }));
                }}
                className={fieldClass}
                placeholder="Nhập họ tên người giao"
              />
            </FormField>

            <FormField
              label="Thời điểm giao"
              error={errors.handedOverAt}
            >
              <DateTimePicker
                id="handoverTime"
                value={handedOverAt}
                onChange={setHandedOverAt}
                error={errors.handedOverAt}
              />
            </FormField>

            <FormField
              label="Tình trạng thực tế khi giao"
              error={errors.conditionAtHandover}
            >
              <select
                value={conditionAtHandover}
                onChange={(event) =>
                  setConditionAtHandover(event.target.value)
                }
                className={fieldClass}
              >
                {conditionOptions.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </FormField>

            <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setHandoverOpen(false)}
                className="h-9 rounded-md border border-slate-300 px-4 text-sm text-slate-700"
              >
                Hủy
              </button>

              <button
                type="submit"
                className="h-9 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white"
              >
                Xác nhận
              </button>
            </div>
          </form>
        </Modal>
      )}

      {receiptOpen && (
        <Modal
          title="Xác nhận tiếp nhận"
          subtitle={`Phiếu ${transfer.transferCode}`}
          onClose={() => setReceiptOpen(false)}
        >
          <form onSubmit={handleReceiptSubmit} className="space-y-4">
            <div className="rounded-md bg-slate-50 p-3 text-sm text-slate-700">
              <p>
                Tài sản: {transfer.asset.code} – {transfer.asset.name}
              </p>
              <p className="mt-1">
                Người giao: {transfer.handover.actualHandoverPerson || "—"}
              </p>
              <p className="mt-1">
                Người dự kiến nhận: {transfer.destination.receiver}
              </p>
            </div>

            <FormField label="Kết quả tiếp nhận">
              <div className="flex flex-wrap gap-6 pt-1">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                  <input
                    type="radio"
                    name="receiptResult"
                    checked={receiptResult === "RECEIVED"}
                    onChange={() => setReceiptResult("RECEIVED")}
                    className="h-4 w-4 accent-[#2563EB]"
                  />
                  Đã tiếp nhận
                </label>

                <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                  <input
                    type="radio"
                    name="receiptResult"
                    checked={receiptResult === "NOT_RECEIVED"}
                    onChange={() => setReceiptResult("NOT_RECEIVED")}
                    className="h-4 w-4 accent-[#2563EB]"
                  />
                  Chưa tiếp nhận
                </label>
              </div>
            </FormField>

            <FormField
              label="Người xác nhận"
              error={errors.confirmedBy}
            >
              <input
                value={confirmedBy}
                onChange={(event) => {
                  setConfirmedBy(event.target.value);
                  setErrors((prev) => ({
                    ...prev,
                    confirmedBy: "",
                  }));
                }}
                className={fieldClass}
                placeholder="Nhập họ tên người xác nhận"
              />
            </FormField>

            <FormField
              label="Thời điểm xác nhận"
              error={errors.confirmedAt}
            >
              <DateTimePicker
                id="receiptTime"
                value={confirmedAt}
                onChange={setConfirmedAt}
                error={errors.confirmedAt}
              />
            </FormField>

            <FormField label="Tình trạng thực tế khi nhận">
              <select
                value={conditionAtReceipt}
                onChange={(event) =>
                  setConditionAtReceipt(event.target.value)
                }
                className={fieldClass}
              >
                {conditionOptions.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </FormField>

            {receiptResult === "NOT_RECEIVED" && (
              <FormField
                label="Lý do chưa tiếp nhận"
                error={errors.receiptNote}
              >
                <textarea
                  rows={3}
                  value={receiptNote}
                  onChange={(event) => {
                    setReceiptNote(event.target.value);
                    setErrors((prev) => ({
                      ...prev,
                      receiptNote: "",
                    }));
                  }}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#2563EB]"
                  placeholder="Nhập lý do chưa tiếp nhận..."
                />
              </FormField>
            )}

            <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setReceiptOpen(false)}
                className="h-9 rounded-md border border-slate-300 px-4 text-sm text-slate-700"
              >
                Hủy
              </button>

              <button
                type="submit"
                className="h-9 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white"
              >
                Xác nhận
              </button>
            </div>
          </form>
        </Modal>
      )}

      {reconciliationOpen && (
        <Modal
          title="Ghi nhận đối chiếu"
          subtitle={`Phiếu ${transfer.transferCode}`}
          onClose={() => setReconciliationOpen(false)}
        >
          <form
            onSubmit={handleReconciliationSubmit}
            className="space-y-4"
          >
            <div className="rounded-md bg-slate-50 p-3 text-sm text-slate-700">
              <p>
                Tài sản: {transfer.asset.code} – {transfer.asset.name}
              </p>
              <p className="mt-1">
                Người nhận dự kiến: {transfer.destination.receiver}
              </p>
              <p className="mt-1">
                Kết quả tiếp nhận: Chưa tiếp nhận
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                label="Người đang giữ thực tế"
                error={errors.actualHolder}
              >
                <select
                  value={actualHolder}
                  onChange={(event) => {
                    setActualHolder(event.target.value);
                    setErrors((prev) => ({
                      ...prev,
                      actualHolder: "",
                    }));
                  }}
                  className={fieldClass}
                >
                  <option value="">Chọn người đang giữ</option>
                  {transferPeople.map((person) => (
                    <option key={person.id} value={person.name}>
                      {person.name}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField
                label="Vị trí thực tế"
                error={errors.actualLocation}
              >
                <select
                  value={actualLocation}
                  onChange={(event) => {
                    setActualLocation(event.target.value);
                    setErrors((prev) => ({
                      ...prev,
                      actualLocation: "",
                    }));
                  }}
                  className={fieldClass}
                >
                  <option value="">Chọn vị trí</option>
                  {transferLocations.map((location) => (
                    <option key={location.id} value={location.name}>
                      {location.name}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>

            <FormField
              label="Nội dung / Căn cứ đối chiếu"
              error={errors.reconciliationNote}
            >
              <textarea
                rows={3}
                value={reconciliationNote}
                onChange={(event) => {
                  setReconciliationNote(event.target.value);
                  setErrors((prev) => ({
                    ...prev,
                    reconciliationNote: "",
                  }));
                }}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#2563EB]"
                placeholder="Nhập kết quả kiểm tra thực tế..."
              />
            </FormField>

            <FormField label="Kết quả đối chiếu">
              <div className="space-y-2 pt-1">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                  <input
                    type="radio"
                    name="reconciliationResult"
                    checked={reconciliationResult === "RETURNED"}
                    onChange={() => setReconciliationResult("RETURNED")}
                    className="h-4 w-4 accent-[#2563EB]"
                  />
                  Đã hoàn trả về bên nguồn tại vị trí ban đầu
                </label>

                <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                  <input
                    type="radio"
                    name="reconciliationResult"
                    checked={reconciliationResult === "UNCONFIRMED"}
                    onChange={() => setReconciliationResult("UNCONFIRMED")}
                    className="h-4 w-4 accent-[#2563EB]"
                  />
                  Chưa xác nhận hoàn trả
                </label>
              </div>
            </FormField>

            <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setReconciliationOpen(false)}
                className="h-9 rounded-md border border-slate-300 px-4 text-sm text-slate-700"
              >
                Hủy
              </button>

              <button
                type="submit"
                className="h-9 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white"
              >
                Lưu đối chiếu
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

export default function TransferDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="p-10 text-center text-sm text-slate-500">
          Đang tải thông tin phiếu điều chuyển...
        </div>
      }
    >
      <AssetLayout>
        <TransferDetailContent />
      </AssetLayout>
    </Suspense>
  );
}
