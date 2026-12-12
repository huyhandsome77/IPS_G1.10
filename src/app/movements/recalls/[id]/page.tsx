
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
  getRecallPreview,
  confirmRecallHandoverPreview,
  confirmRecallReceiptPreview,
  cancelRecallPreview,
  type RecallPreview,
} from "@/components/movements/recallMockData";

const fieldClass =
  "h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#2563EB] focus:ring-1 focus:ring-blue-100";

const conditionLabels: Record<string, string> = {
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

const statusStyles: Record<string, string> = {
  PENDING_RECALL: "bg-amber-100 text-amber-700",
  PENDING_RECEIPT: "bg-blue-100 text-blue-700",
  COMPLETED: "bg-green-100 text-green-700",
  CANCELLED: "bg-slate-100 text-slate-600",
};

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
      {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
    </div>
  );
}

function RecallModal({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-900/40 p-4">
      <section
        role="dialog"
        aria-modal="true"
        className="my-auto w-full max-w-xl rounded-xl bg-white p-5 shadow-xl"
      >
        <div className="mb-4 flex items-start justify-between border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-800">
              {title}
            </h2>
            <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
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

function RecallDetailContent() {
  const router = useRouter();
  const params = useParams<{ id: string }>();

  const [recall, setRecall] = useState<RecallPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [handoverOpen, setHandoverOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);

  const [handoverPerson, setHandoverPerson] = useState("");
  const [handedOverAt, setHandedOverAt] = useState("");
  const [conditionAtHandover, setConditionAtHandover] = useState("GOOD");

  const [confirmedBy, setConfirmedBy] = useState("");
  const [confirmedAt, setConfirmedAt] = useState("");
  const [receiptResult, setReceiptResult] =
    useState<"RECEIVED" | "NOT_RECEIVED">("RECEIVED");
  const [conditionAtReceipt, setConditionAtReceipt] = useState("GOOD");
  const [receiptNote, setReceiptNote] = useState("");

  useEffect(() => {
    setRecall(getRecallPreview(params.id));
    setLoading(false);
  }, [params.id]);

  function handleBack() {
    router.push("/movements");
  }

  function openHandover() {
    setHandoverPerson(recall?.current.custodian || "");
    setHandedOverAt("");
    setConditionAtHandover("GOOD");
    setErrors({});
    setNotice("");
    setHandoverOpen(true);
  }

  function openReceipt() {
    setConfirmedBy(recall?.receiver.name || "");
    setConfirmedAt("");
    setReceiptResult("RECEIVED");
    setConditionAtReceipt("GOOD");
    setReceiptNote("");
    setErrors({});
    setNotice("");
    setReceiptOpen(true);
  }

  function handleHandoverSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!recall) return;

    const nextErrors: Record<string, string> = {};

    if (!handoverPerson.trim()) {
      nextErrors.handoverPerson = "Vui lòng nhập người bàn giao.";
    }
    if (!handedOverAt) {
      nextErrors.handedOverAt = "Vui lòng chọn thời điểm bàn giao.";
    }
    if (!conditionAtHandover) {
      nextErrors.conditionAtHandover = "Vui lòng chọn tình trạng tài sản.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    try {
      const updated = confirmRecallHandoverPreview(recall.id, {
        actualHandoverPerson: handoverPerson,
        handedOverAt,
        conditionAtHandover,
      });

      if (!updated) {
        setNotice("Không tìm thấy phiếu thu hồi.");
        return;
      }

      setRecall(updated);
      setHandoverOpen(false);
      setNotice("Đã ghi nhận bàn giao tài sản thu hồi.");
      setErrors({});
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Không thể lưu bàn giao."
      );
    }
  }

  function handleReceiptSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!recall) return;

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
      const updated = confirmRecallReceiptPreview(recall.id, {
        confirmedBy,
        confirmedAt,
        result: receiptResult,
        conditionAtReceipt,
        note: receiptNote,
      });

      if (!updated) {
        setNotice("Không tìm thấy phiếu thu hồi.");
        return;
      }

      setRecall(updated);
      setReceiptOpen(false);
      setNotice(
        receiptResult === "RECEIVED"
          ? "Kho đã xác nhận tiếp nhận tài sản. Phiếu đã hoàn tất."
          : "Đã ghi nhận kho chưa tiếp nhận tài sản."
      );
      setErrors({});
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Không thể xác nhận."
      );
    }
  }

  function handleCancel() {
    if (!recall) return;

    if (!window.confirm("Bạn có chắc chắn muốn hủy phiếu thu hồi?")) {
      return;
    }

    try {
      const updated = cancelRecallPreview(recall.id);
      if (!updated) return;

      setRecall(updated);
      setNotice("Phiếu thu hồi đã được hủy.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Không thể hủy phiếu."
      );
    }
  }

  if (loading) {
    return (
      <div className="p-10 text-center text-sm text-slate-500">
        Đang tải thông tin phiếu thu hồi...
      </div>
    );
  }

  if (!recall) {
    return (
      <section className="rounded-lg border border-slate-200 bg-white p-8 text-center">
        <p className="text-sm font-medium text-slate-700">
          Không tìm thấy phiếu thu hồi trong dữ liệu preview.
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
    recall.status === "PENDING_RECALL" ||
    recall.status === "PENDING_RECEIPT";

  return (
    <div className="space-y-4">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-bold text-[#0F172A]">
            Chi tiết phiếu thu hồi
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <span className="text-sm text-slate-600">
              {recall.recallCode}
            </span>
            <span
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                statusStyles[recall.status]
              }`}
            >
              {recall.statusLabel}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleBack}
          className="h-9 rounded-md border border-slate-300 bg-white px-5 text-sm text-slate-700 hover:bg-slate-50"
        >
          Quay lại
        </button>
      </header>

      <section className="rounded-lg border border-slate-200 bg-white px-4 py-3">
        <h2 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
          Thông tin tài sản
        </h2>
        <div className="grid grid-cols-1 gap-4 pt-3 md:grid-cols-2 lg:grid-cols-4">
          <InfoItem label="Mã tài sản" value={recall.asset.code} />
          <InfoItem label="Tên tài sản" value={recall.asset.name} />
          <InfoItem label="Loại thiết bị" value={recall.asset.category} />
          <InfoItem
            label="Tình trạng kỹ thuật"
            value={
              conditionLabels[recall.asset.condition] ||
              recall.asset.condition
            }
          />
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white px-4 py-3">
        <h2 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
          Thông tin hiện tại
        </h2>
        <div className="grid grid-cols-1 gap-4 pt-3 md:grid-cols-3">
          <InfoItem label="Đơn vị hiện tại" value={recall.current.department} />
          <InfoItem label="Người phụ trách" value={recall.current.custodian} />
          <InfoItem label="Vị trí hiện tại" value={recall.current.location} />
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white px-4 py-3">
        <h2 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
          Thông tin thu hồi
        </h2>
        <div className="grid grid-cols-1 gap-4 pt-3 md:grid-cols-2 lg:grid-cols-3">
          <InfoItem label="Người nhận lại" value={recall.receiver.name} />
          <InfoItem label="Kho lưu giữ" value={recall.warehouse.name} />
          <InfoItem label="Thời điểm dự kiến" value={recall.plannedAt} />
          <InfoItem label="Lý do thu hồi" value={recall.reason} />
          <InfoItem label="Người lập phiếu" value="Người dùng demo" />
          <InfoItem label="Thời điểm lập" value={recall.createdAt} />
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white px-4 py-3">
        <h2 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
          Thông tin bàn giao và tiếp nhận
        </h2>
        <div className="grid grid-cols-1 gap-4 pt-3 md:grid-cols-2 lg:grid-cols-3">
          <InfoItem
            label="Người bàn giao thực tế"
            value={recall.handover.actualHandoverPerson}
          />
          <InfoItem
            label="Thời điểm bàn giao"
            value={recall.handover.handedOverAt}
          />
          <InfoItem
            label="Tình trạng khi bàn giao"
            value={
              recall.handover.conditionAtHandover
                ? conditionLabels[recall.handover.conditionAtHandover] ||
                  recall.handover.conditionAtHandover
                : null
            }
          />
          <InfoItem
            label="Người xác nhận tiếp nhận"
            value={recall.receipt.confirmedBy}
          />
          <InfoItem
            label="Thời điểm tiếp nhận"
            value={recall.receipt.confirmedAt}
          />
          <InfoItem
            label="Kết quả tiếp nhận"
            value={recall.receipt.result}
          />
        </div>

        {recall.receipt.note && (
          <div className="mt-4 rounded-md bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Ghi chú tiếp nhận</p>
            <p className="mt-1 text-sm text-slate-700">
              {recall.receipt.note}
            </p>
          </div>
        )}
      </section>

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
            onClick={handleCancel}
            className="h-9 rounded-md border border-slate-300 bg-white px-4 text-sm text-slate-700"
          >
            Hủy phiếu
          </button>
        ) : (
          <span />
        )}

        <div className="flex flex-wrap justify-end gap-3">
          {recall.status === "PENDING_RECALL" && (
            <button
              type="button"
              onClick={openHandover}
              className="h-9 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white"
            >
              Xác nhận đã bàn giao
            </button>
          )}

          {recall.status === "PENDING_RECEIPT" && (
            <button
              type="button"
              onClick={openReceipt}
              className="h-9 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white"
            >
              Xác nhận kho tiếp nhận
            </button>
          )}

          {recall.status === "COMPLETED" && (
            <span className="rounded-md bg-green-50 px-4 py-2 text-sm font-medium text-green-700">
              Phiếu đã hoàn tất
            </span>
          )}

          {recall.status === "CANCELLED" && (
            <span className="rounded-md bg-slate-100 px-4 py-2 text-sm text-slate-600">
              Phiếu đã hủy
            </span>
          )}
        </div>
      </div>

      <p className="text-xs text-amber-700">
        Dữ liệu minh họa từ MockData, chỉ phục vụ kiểm thử giao diện.
      </p>

      {handoverOpen && (
        <RecallModal
          title="Xác nhận bàn giao tài sản thu hồi"
          subtitle={`Phiếu ${recall.recallCode}`}
          onClose={() => setHandoverOpen(false)}
        >
          <form onSubmit={handleHandoverSubmit} className="space-y-4">
            <FormField
              label="Người bàn giao thực tế"
              error={errors.handoverPerson}
            >
              <input
                value={handoverPerson}
                onChange={(event) => setHandoverPerson(event.target.value)}
                className={fieldClass}
                placeholder="Nhập họ tên người bàn giao"
              />
            </FormField>

            <FormField
              label="Thời điểm bàn giao"
              error={errors.handedOverAt}
            >
              <DateTimePicker
                id="recallHandoverTime"
                value={handedOverAt}
                onChange={setHandedOverAt}
                error={errors.handedOverAt}
              />
            </FormField>

            <FormField label="Tình trạng khi bàn giao">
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
                className="h-9 rounded-md border border-slate-300 px-4 text-sm"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="h-9 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white"
              >
                Lưu bàn giao
              </button>
            </div>
          </form>
        </RecallModal>
      )}

      {receiptOpen && (
        <RecallModal
          title="Xác nhận kho tiếp nhận"
          subtitle={`Phiếu ${recall.recallCode}`}
          onClose={() => setReceiptOpen(false)}
        >
          <form onSubmit={handleReceiptSubmit} className="space-y-4">
            <FormField label="Kết quả tiếp nhận">
              <div className="flex flex-wrap gap-5 pt-1">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    checked={receiptResult === "RECEIVED"}
                    onChange={() => setReceiptResult("RECEIVED")}
                    className="accent-[#2563EB]"
                  />
                  Đã tiếp nhận
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    checked={receiptResult === "NOT_RECEIVED"}
                    onChange={() => setReceiptResult("NOT_RECEIVED")}
                    className="accent-[#2563EB]"
                  />
                  Chưa tiếp nhận
                </label>
              </div>
            </FormField>

            <FormField label="Người xác nhận" error={errors.confirmedBy}>
              <input
                value={confirmedBy}
                onChange={(event) => setConfirmedBy(event.target.value)}
                className={fieldClass}
                placeholder="Nhập người xác nhận"
              />
            </FormField>

            <FormField label="Thời điểm xác nhận" error={errors.confirmedAt}>
              <DateTimePicker
                id="recallReceiptTime"
                value={confirmedAt}
                onChange={setConfirmedAt}
                error={errors.confirmedAt}
              />
            </FormField>

            <FormField label="Tình trạng khi tiếp nhận">
              <select
                value={conditionAtReceipt}
                onChange={(event) => setConditionAtReceipt(event.target.value)}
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
                  onChange={(event) => setReceiptNote(event.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#2563EB]"
                  placeholder="Nhập lý do chưa tiếp nhận..."
                />
              </FormField>
            )}

            <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setReceiptOpen(false)}
                className="h-9 rounded-md border border-slate-300 px-4 text-sm"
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
        </RecallModal>
      )}
    </div>
  );
}

export default function RecallDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="p-10 text-center text-sm text-slate-500">
          Đang tải thông tin phiếu thu hồi...
        </div>
      }
    >
      <AssetLayout>
        <RecallDetailContent />
      </AssetLayout>
    </Suspense>
  );
}
