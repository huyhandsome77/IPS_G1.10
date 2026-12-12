"use client";

import {
  Suspense,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";
import DateTimePicker from "@/components/DateTimePicker";
import {
  businessStateColors,
  businessStateLabels,
  cancelTransferApi,
  deliverTransferApi,
  fetchMovementOptions,
  fetchTransferById,
  getCurrentUserId,
  hasPermission,
  patchTransferApi,
  receiptTransferApi,
  reconcileMovementApi,
  type ApiMovementTicketDto,
  type ApiOptionDepartment,
  type ApiOptionLocation,
  type ApiOptionUser,
  type ExceptionCategory,
} from "@/lib/api/movements";
import type { ConditionStatus } from "@/types/asset";

const fieldClass =
  "h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#2563EB] focus:ring-1 focus:ring-blue-100";

const conditionLabels: Record<string, string> = {
  UNKNOWN: "Chưa đánh giá",
  GOOD: "Bình thường",
  DEGRADED: "Cần kiểm tra",
  BROKEN: "Hư hỏng",
};

const conditionOptions: Array<{ value: ConditionStatus; label: string }> = [
  { value: "GOOD", label: "Bình thường (GOOD)" },
  { value: "DEGRADED", label: "Cần kiểm tra (DEGRADED)" },
  { value: "BROKEN", label: "Hư hỏng (BROKEN)" },
  { value: "UNKNOWN", label: "Chưa đánh giá (UNKNOWN)" },
];

const exceptionLabels: Record<ExceptionCategory, string> = {
  RECEIVER_LOCKED: "Tài khoản người nhận bị khóa / vô hiệu hóa",
  RECEIVER_PERMISSION_REVOKED: "Người nhận bị thu hồi quyền tiếp nhận",
  RECEIVER_INELIGIBLE: "Người nhận không còn đủ điều kiện tiếp nhận",
};

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
}

function toPickerValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

function InfoItem({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 break-words text-sm font-medium text-slate-800">
        {value || "—"}
      </p>
    </div>
  );
}

function Modal({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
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
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-800">{title}</h2>
            {subtitle && (
              <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="text-xl leading-none text-slate-400 hover:text-slate-700"
          >
            ×
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

function TransferDetailContent({ id }: { id: string }) {
  const searchParams = useSearchParams();

  const [ticket, setTicket] = useState<ApiMovementTicketDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [toast, setToast] = useState(() =>
    searchParams.get("created") === "1"
      ? "Tạo phiếu điều chuyển nháp thành công."
      : ""
  );

  // Modals
  const [activeModal, setActiveModal] = useState<
    null | "edit" | "deliver" | "receipt" | "cancel" | "reconcile"
  >(null);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState("");

  // Options loaded on demand
  const [deliverers, setDeliverers] = useState<ApiOptionUser[]>([]);
  const [departments, setDepartments] = useState<ApiOptionDepartment[]>([]);
  const [receivers, setReceivers] = useState<ApiOptionUser[]>([]);
  const [locations, setLocations] = useState<ApiOptionLocation[]>([]);

  // Edit DRAFT form
  const [editDeptId, setEditDeptId] = useState("");
  const [editCustodianId, setEditCustodianId] = useState("");
  const [editLocationId, setEditLocationId] = useState("");
  const [editPlannedAt, setEditPlannedAt] = useState("");
  const [editReason, setEditReason] = useState("");

  // Deliver form
  const [deliverHandoverBy, setDeliverHandoverBy] = useState("");
  const [deliverExpectedAt, setDeliverExpectedAt] = useState("");
  const [deliverInspectionResult, setDeliverInspectionResult] = useState<
    "" | "ELIGIBLE_FOR_TRANSFER" | "NOT_ELIGIBLE"
  >("ELIGIBLE_FOR_TRANSFER");
  const [deliverInspectionNote, setDeliverInspectionNote] = useState("");

  // Receipt form
  const [receiptResult, setReceiptResult] = useState<
    "RECEIVED" | "NOT_RECEIVED"
  >("RECEIVED");
  const [receiptCondition, setReceiptCondition] =
    useState<ConditionStatus>("GOOD");
  const [receiptNote, setReceiptNote] = useState("");

  // Cancel form
  const [cancelReason, setCancelReason] = useState("");
  const [exceptionCategory, setExceptionCategory] =
    useState<ExceptionCategory>("RECEIVER_LOCKED");
  const [cancelCondition, setCancelCondition] =
    useState<ConditionStatus>("GOOD");
  const [cancelVerifyNote, setCancelVerifyNote] = useState("");
  const [cancelVerified, setCancelVerified] = useState(false);

  // Reconcile form
  const [reconcileCondition, setReconcileCondition] =
    useState<ConditionStatus>("GOOD");
  const [reconcileNote, setReconcileNote] = useState("");
  const [reconcileVerified, setReconcileVerified] = useState(false);

  useEffect(() => {
    let mounted = true;
    async function loadTicket() {
      try {
        const data = await fetchTransferById(id);
        if (!mounted) return;
        setTicket(data);
        setLoadError("");
      } catch (err) {
        if (!mounted) return;
        setTicket(null);
        setLoadError(
          err instanceof Error
            ? err.message
            : "Không thể tải chi tiết phiếu điều chuyển."
        );
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void loadTicket();
    return () => {
      mounted = false;
    };
  }, [id]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(""), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  async function openEditModal() {
    if (!ticket) return;
    setModalError("");
    setEditDeptId(ticket.to?.departmentId || "");
    setEditCustodianId(
      ticket.to?.custodianId || ticket.expectedReceiverId || ""
    );
    setEditLocationId(ticket.to?.locationId || "");
    setEditPlannedAt(toPickerValue(ticket.expectedHandoverAt));
    setEditReason(ticket.reason || "");
    setActiveModal("edit");

    try {
      const [depts, recvs, locs] = await Promise.all([
        fetchMovementOptions<ApiOptionDepartment>("TRANSFER", "departments", {
          limit: 50,
        }),
        fetchMovementOptions<ApiOptionUser>("TRANSFER", "receivers", {
          limit: 50,
        }),
        fetchMovementOptions<ApiOptionLocation>("TRANSFER", "locations", {
          limit: 50,
        }),
      ]);
      setDepartments(depts);
      setReceivers(recvs);
      setLocations(locs);
    } catch {
      // Giữ nguyên nếu tải options thất bại
    }
  }

  async function openDeliverModal() {
    if (!ticket) return;
    setModalError("");
    setDeliverHandoverBy(
      ticket.handoverBy || ticket.from?.custodianId || getCurrentUserId() || ""
    );
    setDeliverExpectedAt(
      toPickerValue(ticket.expectedHandoverAt) ||
        toPickerValue(new Date(Date.now() + 3600_000).toISOString())
    );
    setDeliverInspectionResult("ELIGIBLE_FOR_TRANSFER");
    setDeliverInspectionNote("");
    setActiveModal("deliver");

    try {
      const opts = await fetchMovementOptions<ApiOptionUser>(
        "TRANSFER",
        "deliverers",
        { assetId: ticket.assetId || undefined, limit: 50 }
      );
      setDeliverers(opts);
    } catch {
      setDeliverers([]);
    }
  }

  function openReceiptModal() {
    setModalError("");
    setReceiptResult("RECEIVED");
    setReceiptCondition("GOOD");
    setReceiptNote("");
    setActiveModal("receipt");
  }

  function openCancelModal() {
    setModalError("");
    setCancelReason("");
    setExceptionCategory("RECEIVER_LOCKED");
    setCancelCondition("GOOD");
    setCancelVerifyNote("");
    setCancelVerified(false);
    setActiveModal("cancel");
  }

  function openReconcileModal() {
    setModalError("");
    setReconcileCondition("GOOD");
    setReconcileNote("");
    setReconcileVerified(false);
    setActiveModal("reconcile");
  }

  async function handleEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (!ticket || submitting) return;
    if (!editCustodianId || !editLocationId || !editReason.trim()) {
      setModalError("Vui lòng nhập đầy đủ người nhận, vị trí đích và lý do.");
      return;
    }

    setSubmitting(true);
    setModalError("");
    try {
      const updated = await patchTransferApi(ticket.id, {
        departmentId: editDeptId || null,
        custodianId: editCustodianId,
        locationId: editLocationId,
        expectedHandoverAt: editPlannedAt || null,
        reason: editReason,
      });
      setTicket(updated);
      setActiveModal(null);
      setToast("Cập nhật phiếu điều chuyển thành công.");
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Không thể cập nhật phiếu."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeliverSubmit(e: FormEvent) {
    e.preventDefault();
    if (!ticket || submitting) return;
    if (!deliverHandoverBy || !deliverExpectedAt) {
      setModalError(
        "Vui lòng chọn người bàn giao thực tế và thời điểm dự kiến bàn giao."
      );
      return;
    }

    const needsInspection =
      ticket.asset?.conditionStatus === "DEGRADED" ||
      ticket.asset?.conditionStatus === "UNKNOWN";

    setSubmitting(true);
    setModalError("");
    try {
      const updated = await deliverTransferApi(ticket.id, {
        handoverBy: deliverHandoverBy,
        expectedHandoverAt: deliverExpectedAt,
        inspection: needsInspection
          ? {
              result: deliverInspectionResult || "ELIGIBLE_FOR_TRANSFER",
              note: deliverInspectionNote.trim() || null,
            }
          : null,
      });
      setTicket(updated);
      setActiveModal(null);
      setToast("Đã ghi nhận bàn giao; phiếu chuyển sang Chờ tiếp nhận.");
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Không thể ghi nhận bàn giao."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReceiptSubmit(e: FormEvent) {
    e.preventDefault();
    if (!ticket || submitting) return;
    if (receiptResult === "NOT_RECEIVED" && !receiptNote.trim()) {
      setModalError("Vui lòng nhập lý do chưa tiếp nhận tài sản.");
      return;
    }

    setSubmitting(true);
    setModalError("");
    try {
      const updated = await receiptTransferApi(ticket.id, {
        result: receiptResult,
        conditionAfter:
          receiptResult === "RECEIVED" ? receiptCondition : undefined,
        note: receiptNote,
      });
      setTicket(updated);
      setActiveModal(null);
      setToast(
        receiptResult === "RECEIVED"
          ? "Xác nhận tiếp nhận điều chuyển thành công."
          : "Đã ghi nhận từ chối tiếp nhận; phiếu chuyển sang Chờ đối chiếu."
      );
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Không thể gửi phản hồi tiếp nhận."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelSubmit(e: FormEvent) {
    e.preventDefault();
    if (!ticket || submitting) return;
    if (!cancelReason.trim()) {
      setModalError("Vui lòng nhập lý do hủy phiếu.");
      return;
    }

    const isExceptional = ticket.businessState === "AWAITING_RECEIPT";
    if (isExceptional) {
      if (!cancelVerified) {
        setModalError(
          "Hủy ngoại lệ yêu cầu xác nhận đã kiểm tra tài sản thực tế tại bên nguồn."
        );
        return;
      }
      if (!cancelVerifyNote.trim()) {
        setModalError("Vui lòng nhập ghi chú xác minh thực tế tại nguồn.");
        return;
      }
    }

    setSubmitting(true);
    setModalError("");
    try {
      const updated = await cancelTransferApi(
        ticket.id,
        isExceptional
          ? {
              reason: cancelReason,
              exceptionCategory,
              physicalVerification: {
                verifiedAtSource: true,
                observedCondition: cancelCondition,
                note: cancelVerifyNote,
              },
            }
          : { reason: cancelReason }
      );
      setTicket(updated);
      setActiveModal(null);
      setToast(
        isExceptional
          ? "Đã hủy ngoại lệ phiếu điều chuyển."
          : "Đã hủy phiếu điều chuyển."
      );
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Không thể hủy phiếu điều chuyển."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReconcileSubmit(e: FormEvent) {
    e.preventDefault();
    if (!ticket || submitting) return;
    if (!reconcileVerified) {
      setModalError(
        "Vui lòng xác nhận đã đối chiếu thiết bị thực tế về đúng bên nguồn."
      );
      return;
    }
    if (!reconcileNote.trim()) {
      setModalError("Vui lòng nhập ghi chú đối chiếu.");
      return;
    }

    setSubmitting(true);
    setModalError("");
    try {
      const updated = await reconcileMovementApi(ticket.id, {
        verifiedAtSource: true,
        observedCondition: reconcileCondition,
        note: reconcileNote,
      });
      setTicket(updated);
      setActiveModal(null);
      setToast(
        "Hoàn tất đối chiếu; phiếu đã kết thúc và tài sản đã được mở khóa."
      );
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Không thể hoàn tất đối chiếu."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const currentUserId = getCurrentUserId();
  const isExpectedReceiver = Boolean(
    currentUserId &&
      ticket?.expectedReceiverId &&
      String(currentUserId) === String(ticket.expectedReceiverId)
  );
  const needsInspection =
    ticket?.asset?.conditionStatus === "DEGRADED" ||
    ticket?.asset?.conditionStatus === "UNKNOWN";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Chi tiết phiếu điều chuyển
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            {ticket
              ? `Mã phiếu ${ticket.transactionCode} · Quản lý toàn bộ vòng đời điều chuyển.`
              : "Xem thông tin và thực hiện thao tác điều chuyển tài sản."}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {ticket?.assetId && (
            <Link
              href={`/assets/${encodeURIComponent(ticket.assetId)}?tab=allocation-history`}
              className="inline-flex h-10 items-center rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
            >
              Lịch sử tài sản
            </Link>
          )}
          <Link
            href="/movements?tab=documents"
            className="inline-flex h-10 items-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
          >
            ← Quay lại
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
          Đang tải chi tiết phiếu điều chuyển...
        </div>
      ) : loadError || !ticket ? (
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center">
          <p className="text-sm text-red-600">
            {loadError || "Không tìm thấy phiếu điều chuyển."}
          </p>
          <Link
            href="/movements"
            className="mt-4 inline-flex rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Về danh sách biến động
          </Link>
        </div>
      ) : (
        <>
          {/* Header & Actions */}
          <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
              <div>
                <p className="text-xs text-slate-500">Mã phiếu điều chuyển</p>
                <h2 className="mt-1 text-lg font-bold text-slate-900">
                  {ticket.transactionCode}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${
                    businessStateColors[ticket.businessState]
                  }`}
                >
                  {businessStateLabels[ticket.businessState]}
                </span>

                {ticket.businessState === "AWAITING_HANDOVER" && (
                  <>
                    {hasPermission("asset.transfer.update") && (
                      <button
                        type="button"
                        onClick={openEditModal}
                        className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Sửa phiếu
                      </button>
                    )}
                    {hasPermission("asset.transfer.deliver") && (
                      <button
                        type="button"
                        onClick={openDeliverModal}
                        className="h-9 rounded-md bg-[#2563EB] px-3.5 text-xs font-medium text-white hover:bg-blue-700"
                      >
                        Ghi nhận bàn giao
                      </button>
                    )}
                    {hasPermission("asset.transfer.cancel") && (
                      <button
                        type="button"
                        onClick={openCancelModal}
                        className="h-9 rounded-md border border-red-200 bg-red-50 px-3 text-xs font-medium text-red-700 hover:bg-red-100"
                      >
                        Hủy phiếu
                      </button>
                    )}
                  </>
                )}

                {ticket.businessState === "AWAITING_RECEIPT" && (
                  <>
                    {hasPermission("asset.transfer.receive") &&
                      isExpectedReceiver && (
                        <button
                          type="button"
                          onClick={openReceiptModal}
                          className="h-9 rounded-md bg-green-600 px-3.5 text-xs font-medium text-white hover:bg-green-700"
                        >
                          Xác nhận tiếp nhận
                        </button>
                      )}
                    {hasPermission("asset.transfer.cancel") &&
                      ticket.visibility === "FULL" && (
                        <button
                          type="button"
                          onClick={openCancelModal}
                          className="h-9 rounded-md border border-red-200 bg-red-50 px-3 text-xs font-medium text-red-700 hover:bg-red-100"
                        >
                          Hủy ngoại lệ
                        </button>
                      )}
                  </>
                )}

                {ticket.businessState === "AWAITING_RECONCILIATION" &&
                  hasPermission("asset.movement.reconcile") &&
                  ticket.visibility === "FULL" && (
                    <button
                      type="button"
                      onClick={openReconcileModal}
                      className="h-9 rounded-md bg-amber-600 px-3.5 text-xs font-medium text-white hover:bg-amber-700"
                    >
                      Đối chiếu tại nguồn
                    </button>
                  )}
              </div>
            </div>

            {ticket.businessState === "AWAITING_RECEIPT" &&
              !isExpectedReceiver && (
                <div className="mt-4 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                  Chỉ người nhận được chỉ định (
                  <strong>
                    {ticket.expectedReceiver?.fullName ||
                      ticket.designatedRecipient?.fullName ||
                      "—"}
                  </strong>
                  ) mới có quyền xác nhận tiếp nhận phiếu này.
                </div>
              )}

            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              <InfoItem label="Tài sản" value={`${ticket.assetCode || "—"} – ${ticket.assetName || "—"}`} />
              <InfoItem
                label="Người lập phiếu"
                value={ticket.creator?.fullName}
              />
              <InfoItem
                label="Thời điểm lập"
                value={formatDateTime(ticket.createdAt)}
              />
              <InfoItem
                label="Người bàn giao"
                value={ticket.handover?.fullName}
              />
              <InfoItem
                label="Thời điểm dự kiến bàn giao"
                value={formatDateTime(ticket.expectedHandoverAt)}
              />
              <InfoItem
                label="Người nhận được chỉ định"
                value={
                  ticket.expectedReceiver?.fullName ||
                  ticket.designatedRecipient?.fullName
                }
              />
              {ticket.visibility === "FULL" && (
                <div className="md:col-span-2 lg:col-span-3">
                  <InfoItem label="Lý do điều chuyển" value={ticket.reason} />
                </div>
              )}
            </div>
          </section>

          {/* Source vs Destination */}
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-700">
                Thông tin trước điều chuyển (Nguồn)
              </h3>
              <div className="mt-3 space-y-2 text-sm text-slate-700">
                <p>
                  <span className="text-slate-500">Đơn vị:</span>{" "}
                  {ticket.from?.department?.departmentName || "—"}
                </p>
                <p>
                  <span className="text-slate-500">Người phụ trách:</span>{" "}
                  {ticket.from?.custodian?.fullName || "—"}
                </p>
                <p>
                  <span className="text-slate-500">Vị trí:</span>{" "}
                  {ticket.from?.location?.locationName || "—"}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-5">
              <h3 className="border-b border-blue-200 pb-2 text-sm font-semibold text-[#2563EB]">
                Thông tin sau điều chuyển (Đích)
              </h3>
              <div className="mt-3 space-y-2 text-sm text-slate-700">
                <p>
                  <span className="text-slate-500">Đơn vị đích:</span>{" "}
                  {ticket.to?.department?.departmentName ||
                    "Không áp dụng (Cá nhân)"}
                </p>
                <p>
                  <span className="text-slate-500">Người phụ trách mới:</span>{" "}
                  {ticket.to?.custodian?.fullName ||
                    ticket.expectedReceiver?.fullName ||
                    "—"}
                </p>
                <p>
                  <span className="text-slate-500">Vị trí đích:</span>{" "}
                  {ticket.to?.location?.locationName || "—"}
                </p>
              </div>
            </div>
          </section>

          {/* Inspection / Receipt / Reconciliation / Cancellation Audit Sections */}
          {ticket.inspection && (
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
                Kết quả kiểm tra kỹ thuật trước bàn giao
              </h3>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <InfoItem
                  label="Kết quả"
                  value={
                    ticket.inspection.result === "ELIGIBLE_FOR_TRANSFER"
                      ? "Đủ điều kiện điều chuyển"
                      : "Không đủ điều kiện"
                  }
                />
                <InfoItem
                  label="Người kiểm tra"
                  value={ticket.inspection.inspector?.fullName}
                />
                <InfoItem
                  label="Thời điểm kiểm tra"
                  value={formatDateTime(ticket.inspection.inspectedAt)}
                />
                {ticket.inspection.note && (
                  <div className="sm:col-span-3">
                    <InfoItem label="Ghi chú kiểm tra" value={ticket.inspection.note} />
                  </div>
                )}
              </div>
            </section>
          )}

          {ticket.receiptResult && (
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
                Kết quả phản hồi tiếp nhận
              </h3>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <InfoItem
                  label="Kết quả"
                  value={
                    ticket.receiptResult === "RECEIVED"
                      ? "Đã tiếp nhận"
                      : "Chưa tiếp nhận (Từ chối)"
                  }
                />
                <InfoItem
                  label="Người phản hồi"
                  value={
                    ticket.responder?.fullName || ticket.receiver?.fullName
                  }
                />
                <InfoItem
                  label="Thời điểm phản hồi"
                  value={formatDateTime(
                    ticket.respondedAt || ticket.receivedAt
                  )}
                />
                <InfoItem
                  label="Tình trạng quan sát khi nhận"
                  value={
                    ticket.conditionAfter
                      ? conditionLabels[ticket.conditionAfter]
                      : "—"
                  }
                />
                <div className="sm:col-span-2">
                  <InfoItem
                    label={
                      ticket.receiptResult === "NOT_RECEIVED"
                        ? "Lý do chưa tiếp nhận"
                        : "Ghi chú tiếp nhận"
                    }
                    value={ticket.receiptNote}
                  />
                </div>
              </div>
            </section>
          )}

          {ticket.reconciliation && (
            <section className="rounded-lg border border-amber-200 bg-amber-50/40 p-5">
              <h3 className="border-b border-amber-200 pb-2 text-sm font-semibold text-amber-900">
                Thông tin đối chiếu tại nguồn
              </h3>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <InfoItem
                  label="Người đối chiếu"
                  value={ticket.reconciliation.reconciler?.fullName}
                />
                <InfoItem
                  label="Thời điểm đối chiếu"
                  value={formatDateTime(ticket.reconciliation.reconciledAt)}
                />
                <InfoItem
                  label="Ghi chú đối chiếu"
                  value={ticket.reconciliation.note}
                />
              </div>
            </section>
          )}

          {ticket.cancellation && (
            <section className="rounded-lg border border-red-200 bg-red-50/40 p-5">
              <h3 className="border-b border-red-200 pb-2 text-sm font-semibold text-red-900">
                Thông tin hủy phiếu (
                {ticket.cancellation.cancelType === "EXCEPTIONAL"
                  ? "Hủy ngoại lệ"
                  : "Hủy thường"}
                )
              </h3>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <InfoItem
                  label="Người hủy"
                  value={ticket.cancellation.canceller?.fullName}
                />
                <InfoItem
                  label="Thời điểm hủy"
                  value={formatDateTime(ticket.cancellation.cancelledAt)}
                />
                <InfoItem label="Lý do hủy" value={ticket.cancellation.reason} />
                {ticket.cancellation.exceptionCategory && (
                  <div className="sm:col-span-3">
                    <InfoItem
                      label="Phân loại ngoại lệ"
                      value={
                        exceptionLabels[ticket.cancellation.exceptionCategory]
                      }
                    />
                  </div>
                )}
              </div>
            </section>
          )}
        </>
      )}

      {/* Modal: Edit DRAFT */}
      {activeModal === "edit" && ticket && (
        <Modal
          title="Chỉnh sửa phiếu điều chuyển nháp"
          subtitle={`Mã phiếu ${ticket.transactionCode}`}
          onClose={() => setActiveModal(null)}
        >
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Đơn vị tiếp nhận (để trống nếu giao cá nhân)
              </label>
              <select
                value={editDeptId}
                onChange={(e) => setEditDeptId(e.target.value)}
                className={fieldClass}
              >
                <option value="">-- Không áp dụng (Cá nhân) --</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.departmentName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Người phụ trách mới *
              </label>
              <select
                value={editCustodianId}
                onChange={(e) => setEditCustodianId(e.target.value)}
                className={fieldClass}
              >
                <option value="">-- Chọn người nhận --</option>
                {receivers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Vị trí đích *
              </label>
              <select
                value={editLocationId}
                onChange={(e) => setEditLocationId(e.target.value)}
                className={fieldClass}
              >
                <option value="">-- Chọn vị trí --</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.locationName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Thời điểm dự kiến bàn giao
              </label>
              <DateTimePicker
                id="edit-transfer-planned"
                value={editPlannedAt}
                onChange={setEditPlannedAt}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Lý do điều chuyển *
              </label>
              <textarea
                rows={3}
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                className="w-full rounded-md border border-slate-300 p-2.5 text-sm"
              />
            </div>
            {modalError && (
              <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">
                {modalError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="h-9 rounded-md border border-slate-300 px-4 text-xs font-medium"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-9 rounded-md bg-[#2563EB] px-4 text-xs font-medium text-white disabled:opacity-50"
              >
                {submitting ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Deliver (DRAFT -> PENDING) */}
      {activeModal === "deliver" && ticket && (
        <Modal
          title="Ghi nhận bàn giao điều chuyển"
          subtitle="Chuyển phiếu sang Chờ tiếp nhận (chưa thay đổi trách nhiệm trên hồ sơ)."
          onClose={() => setActiveModal(null)}
        >
          <form onSubmit={handleDeliverSubmit} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Người bàn giao thực tế *
              </label>
              <select
                value={deliverHandoverBy}
                onChange={(e) => setDeliverHandoverBy(e.target.value)}
                className={fieldClass}
              >
                <option value="">-- Chọn người bàn giao --</option>
                {deliverers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Thời điểm bàn giao dự kiến *
              </label>
              <DateTimePicker
                id="deliver-transfer-time"
                value={deliverExpectedAt}
                onChange={setDeliverExpectedAt}
              />
            </div>

            {needsInspection && (
              <div className="space-y-3 rounded-md border border-amber-200 bg-amber-50 p-3">
                <p className="text-xs font-semibold text-amber-900">
                  Kiểm tra kỹ thuật bắt buộc (Tài sản đang{" "}
                  {conditionLabels[ticket.asset?.conditionStatus || "UNKNOWN"]})
                </p>
                <select
                  value={deliverInspectionResult}
                  onChange={(e) =>
                    setDeliverInspectionResult(
                      e.target.value as
                        | "ELIGIBLE_FOR_TRANSFER"
                        | "NOT_ELIGIBLE"
                    )
                  }
                  className={fieldClass}
                >
                  <option value="ELIGIBLE_FOR_TRANSFER">
                    Đủ điều kiện điều chuyển (ELIGIBLE_FOR_TRANSFER)
                  </option>
                  <option value="NOT_ELIGIBLE">
                    Không đủ điều kiện (NOT_ELIGIBLE)
                  </option>
                </select>
                <input
                  type="text"
                  value={deliverInspectionNote}
                  onChange={(e) => setDeliverInspectionNote(e.target.value)}
                  placeholder="Ghi chú kiểm tra thực tế (tùy chọn)..."
                  className={fieldClass}
                />
              </div>
            )}

            {modalError && (
              <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">
                {modalError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="h-9 rounded-md border border-slate-300 px-4 text-xs font-medium"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-9 rounded-md bg-[#2563EB] px-4 text-xs font-medium text-white disabled:opacity-50"
              >
                {submitting ? "Đang gửi..." : "Xác nhận đã giao"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Receipt (RECEIVED / NOT_RECEIVED) */}
      {activeModal === "receipt" && ticket && (
        <Modal
          title="Xác nhận tiếp nhận điều chuyển"
          subtitle="Chỉ người nhận được chỉ định mới được phản hồi phiếu này."
          onClose={() => setActiveModal(null)}
        >
          <form onSubmit={handleReceiptSubmit} className="space-y-4">
            <div className="flex gap-6">
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="radio"
                  checked={receiptResult === "RECEIVED"}
                  onChange={() => setReceiptResult("RECEIVED")}
                  className="accent-[#2563EB]"
                />
                Đã tiếp nhận
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="radio"
                  checked={receiptResult === "NOT_RECEIVED"}
                  onChange={() => setReceiptResult("NOT_RECEIVED")}
                  className="accent-red-600"
                />
                Chưa tiếp nhận (Từ chối)
              </label>
            </div>

            {receiptResult === "RECEIVED" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Tình trạng quan sát khi nhận *
                </label>
                <select
                  value={receiptCondition}
                  onChange={(e) =>
                    setReceiptCondition(e.target.value as ConditionStatus)
                  }
                  className={fieldClass}
                >
                  {conditionOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                {receiptResult === "NOT_RECEIVED"
                  ? "Lý do chưa tiếp nhận *"
                  : "Ghi chú tiếp nhận (tùy chọn)"}
              </label>
              <textarea
                rows={3}
                value={receiptNote}
                onChange={(e) => setReceiptNote(e.target.value)}
                placeholder={
                  receiptResult === "NOT_RECEIVED"
                    ? "Nhập rõ lý do chưa tiếp nhận..."
                    : "Ghi chú thêm (nếu có)..."
                }
                className="w-full rounded-md border border-slate-300 p-2.5 text-sm"
              />
            </div>

            {modalError && (
              <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">
                {modalError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="h-9 rounded-md border border-slate-300 px-4 text-xs font-medium"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={submitting}
                className={`h-9 rounded-md px-4 text-xs font-medium text-white disabled:opacity-50 ${
                  receiptResult === "RECEIVED"
                    ? "bg-green-600 hover:bg-green-700"
                    : "bg-red-600 hover:bg-red-700"
                }`}
              >
                {submitting ? "Đang gửi..." : "Gửi xác nhận"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Cancel (Normal or Exceptional) */}
      {activeModal === "cancel" && ticket && (
        <Modal
          title={
            ticket.businessState === "AWAITING_RECEIPT"
              ? "Hủy ngoại lệ phiếu điều chuyển"
              : "Hủy phiếu điều chuyển"
          }
          onClose={() => setActiveModal(null)}
        >
          <form onSubmit={handleCancelSubmit} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Lý do hủy phiếu *
              </label>
              <textarea
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                className="w-full rounded-md border border-slate-300 p-2.5 text-sm"
              />
            </div>

            {ticket.businessState === "AWAITING_RECEIPT" && (
              <div className="space-y-3 rounded-md border border-red-200 bg-red-50/50 p-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Loại ngoại lệ *
                  </label>
                  <select
                    value={exceptionCategory}
                    onChange={(e) =>
                      setExceptionCategory(e.target.value as ExceptionCategory)
                    }
                    className={fieldClass}
                  >
                    {Object.entries(exceptionLabels).map(([val, lbl]) => (
                      <option key={val} value={val}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Tình trạng quan sát tại nguồn *
                  </label>
                  <select
                    value={cancelCondition}
                    onChange={(e) =>
                      setCancelCondition(e.target.value as ConditionStatus)
                    }
                    className={fieldClass}
                  >
                    {conditionOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Ghi chú xác minh vật lý tại nguồn *
                  </label>
                  <input
                    type="text"
                    value={cancelVerifyNote}
                    onChange={(e) => setCancelVerifyNote(e.target.value)}
                    className={fieldClass}
                  />
                </div>
                <label className="flex items-start gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={cancelVerified}
                    onChange={(e) => setCancelVerified(e.target.checked)}
                    className="mt-0.5 accent-red-600"
                  />
                  <span>
                    Xác nhận đã kiểm tra thiết bị thực tế còn nguyên tại bên
                    nguồn.
                  </span>
                </label>
              </div>
            )}

            {modalError && (
              <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">
                {modalError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="h-9 rounded-md border border-slate-300 px-4 text-xs font-medium"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-9 rounded-md bg-red-600 px-4 text-xs font-medium text-white disabled:opacity-50"
              >
                {submitting ? "Đang xử lý..." : "Xác nhận hủy"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Reconcile (AWAITING_RECONCILIATION -> CANCELLED + unlock) */}
      {activeModal === "reconcile" && ticket && (
        <Modal
          title="Đối chiếu tài sản tại nguồn"
          subtitle="Xác minh thiết bị đã trở về đúng bên nguồn để kết thúc phiếu và mở khóa tài sản."
          onClose={() => setActiveModal(null)}
        >
          <form onSubmit={handleReconcileSubmit} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Tình trạng quan sát thực tế tại nguồn *
              </label>
              <select
                value={reconcileCondition}
                onChange={(e) =>
                  setReconcileCondition(e.target.value as ConditionStatus)
                }
                className={fieldClass}
              >
                {conditionOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Ghi chú đối chiếu (nơi giữ, căn cứ kiểm tra) *
              </label>
              <textarea
                rows={3}
                value={reconcileNote}
                onChange={(e) => setReconcileNote(e.target.value)}
                placeholder="VD: Đã kiểm tra tài sản đang giữ nguyên tại đơn vị nguồn..."
                className="w-full rounded-md border border-slate-300 p-2.5 text-sm"
              />
            </div>
            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={reconcileVerified}
                onChange={(e) => setReconcileVerified(e.target.checked)}
                className="mt-0.5 accent-amber-600"
              />
              <span>
                Tôi xác nhận đã kiểm tra vật lý thiết bị tại đúng bên nguồn và
                vị trí cũ.
              </span>
            </label>

            {modalError && (
              <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">
                {modalError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="h-9 rounded-md border border-slate-300 px-4 text-xs font-medium"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-9 rounded-md bg-amber-600 px-4 text-xs font-medium text-white disabled:opacity-50"
              >
                {submitting ? "Đang xử lý..." : "Hoàn tất đối chiếu"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {toast && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-50 flex w-[360px] max-w-[calc(100vw-3rem)] items-start gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xl"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-700">
            ✓
          </div>
          <p className="flex-1 text-sm text-slate-900">{toast}</p>
          <button
            type="button"
            onClick={() => setToast("")}
            className="text-lg leading-none text-slate-400 hover:text-slate-700"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}

function TransferDetailPageInner() {
  const params = useParams<{ id: string }>();
  return (
    <AssetLayout>
      <TransferDetailContent key={params.id} id={params.id} />
    </AssetLayout>
  );
}

export default function TransferDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F7FA] p-8 text-center text-sm text-[#64748B]">
          Đang tải chi tiết phiếu điều chuyển...
        </div>
      }
    >
      <TransferDetailPageInner />
    </Suspense>
  );
}
