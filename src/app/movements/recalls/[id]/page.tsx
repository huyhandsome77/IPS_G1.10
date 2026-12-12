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
  cancelRecoveryApi,
  deliverRecoveryApi,
  fetchMovementOptions,
  fetchRecoveryById,
  getCurrentUserId,
  hasPermission,
  patchRecoveryApi,
  receiptRecoveryApi,
  reconcileMovementApi,
  type ApiMovementTicketDto,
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
  RECEIVER_LOCKED: "Tài khoản QLTS nhận lại bị khóa / vô hiệu hóa",
  RECEIVER_PERMISSION_REVOKED: "QLTS nhận lại bị thu hồi quyền",
  RECEIVER_INELIGIBLE: "Người nhận lại không còn đủ điều kiện",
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

function RecallModal({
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
        <div className="mb-4 flex items-start justify-between border-b border-slate-200 pb-3">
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

function RecallDetailContent({ id }: { id: string }) {
  const searchParams = useSearchParams();

  const [ticket, setTicket] = useState<ApiMovementTicketDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [toast, setToast] = useState(() =>
    searchParams.get("created") === "1"
      ? "Tạo phiếu thu hồi nháp thành công."
      : ""
  );

  const [activeModal, setActiveModal] = useState<
    null | "edit" | "deliver" | "receipt" | "cancel" | "reconcile"
  >(null);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState("");

  // Options
  const [deliverers, setDeliverers] = useState<ApiOptionUser[]>([]);
  const [receivers, setReceivers] = useState<ApiOptionUser[]>([]);
  const [warehouses, setWarehouses] = useState<ApiOptionLocation[]>([]);

  // Edit DRAFT
  const [editReceiverId, setEditReceiverId] = useState("");
  const [editWarehouseId, setEditWarehouseId] = useState("");
  const [editPlannedAt, setEditPlannedAt] = useState("");
  const [editReason, setEditReason] = useState("");

  // Deliver
  const [deliverHandoverBy, setDeliverHandoverBy] = useState("");
  const [deliverExpectedAt, setDeliverExpectedAt] = useState("");

  // Receipt
  const [receiptResult, setReceiptResult] = useState<
    "RECEIVED" | "NOT_RECEIVED"
  >("RECEIVED");
  const [receiptCondition, setReceiptCondition] =
    useState<ConditionStatus>("GOOD");
  const [receiptNote, setReceiptNote] = useState("");

  // Cancel
  const [cancelReason, setCancelReason] = useState("");
  const [exceptionCategory, setExceptionCategory] =
    useState<ExceptionCategory>("RECEIVER_LOCKED");
  const [cancelCondition, setCancelCondition] =
    useState<ConditionStatus>("GOOD");
  const [cancelVerifyNote, setCancelVerifyNote] = useState("");
  const [cancelVerified, setCancelVerified] = useState(false);

  // Reconcile
  const [reconcileCondition, setReconcileCondition] =
    useState<ConditionStatus>("GOOD");
  const [reconcileNote, setReconcileNote] = useState("");
  const [reconcileVerified, setReconcileVerified] = useState(false);

  useEffect(() => {
    let mounted = true;
    async function loadTicket() {
      try {
        const data = await fetchRecoveryById(id);
        if (!mounted) return;
        setTicket(data);
        setLoadError("");
      } catch (err) {
        if (!mounted) return;
        setTicket(null);
        setLoadError(
          err instanceof Error
            ? err.message
            : "Không thể tải chi tiết phiếu thu hồi."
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
    setEditReceiverId(ticket.expectedReceiverId || "");
    setEditWarehouseId(ticket.to?.locationId || "");
    setEditPlannedAt(toPickerValue(ticket.expectedHandoverAt));
    setEditReason(ticket.reason || "");
    setActiveModal("edit");

    try {
      const [recvs, whs] = await Promise.all([
        fetchMovementOptions<ApiOptionUser>("RECOVERY", "receivers", {
          limit: 50,
        }),
        fetchMovementOptions<ApiOptionLocation>("RECOVERY", "warehouses", {
          limit: 50,
        }),
      ]);
      setReceivers(recvs);
      setWarehouses(whs);
    } catch {
      // Giữ nguyên options hiện có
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
    setActiveModal("deliver");

    try {
      const opts = await fetchMovementOptions<ApiOptionUser>(
        "RECOVERY",
        "deliverers",
        { assetId: ticket.assetId || undefined, limit: 50 }
      );
      setDeliverers(opts);
    } catch {
      setDeliverers([]);
    }
  }

  async function handleEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (!ticket || submitting) return;
    if (
      !editReceiverId ||
      !editWarehouseId ||
      !editPlannedAt ||
      !editReason.trim()
    ) {
      setModalError("Vui lòng nhập đầy đủ thông tin thu hồi.");
      return;
    }

    setSubmitting(true);
    setModalError("");
    try {
      const updated = await patchRecoveryApi(ticket.id, {
        expectedReceiverId: editReceiverId,
        locationId: editWarehouseId,
        expectedHandoverAt: editPlannedAt,
        reason: editReason,
      });
      setTicket(updated);
      setActiveModal(null);
      setToast("Cập nhật phiếu thu hồi thành công.");
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Không thể cập nhật phiếu thu hồi."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeliverSubmit(e: FormEvent) {
    e.preventDefault();
    if (!ticket || submitting) return;
    if (!deliverHandoverBy || !deliverExpectedAt) {
      setModalError("Vui lòng chọn người giao trả và thời điểm bàn giao.");
      return;
    }

    setSubmitting(true);
    setModalError("");
    try {
      const updated = await deliverRecoveryApi(ticket.id, {
        handoverBy: deliverHandoverBy,
        expectedHandoverAt: deliverExpectedAt,
      });
      setTicket(updated);
      setActiveModal(null);
      setToast("Đã ghi nhận bàn giao thu hồi; phiếu chuyển sang Chờ tiếp nhận.");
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
      setModalError("Vui lòng nhập lý do chưa nhận lại tài sản.");
      return;
    }

    setSubmitting(true);
    setModalError("");
    try {
      const updated = await receiptRecoveryApi(ticket.id, {
        result: receiptResult,
        conditionAfter:
          receiptResult === "RECEIVED" ? receiptCondition : undefined,
        note: receiptNote,
      });
      setTicket(updated);
      setActiveModal(null);
      setToast(
        receiptResult === "RECEIVED"
          ? "Thu hồi hoàn tất! Tài sản đã về trạng thái Chưa phân bổ (IN_STOCK) tại kho."
          : "Đã ghi nhận chưa nhận lại; phiếu chuyển sang Chờ đối chiếu."
      );
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Không thể xác nhận tiếp nhận."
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
    if (isExceptional && (!cancelVerified || !cancelVerifyNote.trim())) {
      setModalError(
        "Hủy ngoại lệ yêu cầu xác nhận kiểm tra thực tế và ghi chú xác minh."
      );
      return;
    }

    setSubmitting(true);
    setModalError("");
    try {
      const updated = await cancelRecoveryApi(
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
      setToast("Đã hủy phiếu thu hồi.");
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Không thể hủy phiếu thu hồi."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReconcileSubmit(e: FormEvent) {
    e.preventDefault();
    if (!ticket || submitting) return;
    if (!reconcileVerified || !reconcileNote.trim()) {
      setModalError("Vui lòng xác nhận kiểm tra thực tế và nhập ghi chú đối chiếu.");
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
      setToast("Hoàn tất đối chiếu; tài sản đã được mở khóa.");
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Chi tiết phiếu thu hồi
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            {ticket
              ? `Mã phiếu ${ticket.transactionCode} · Thu hồi thiết bị về kho lưu giữ.`
              : "Xem thông tin và thực hiện thao tác thu hồi tài sản."}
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
          Đang tải chi tiết phiếu thu hồi...
        </div>
      ) : loadError || !ticket ? (
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center">
          <p className="text-sm text-red-600">
            {loadError || "Không tìm thấy phiếu thu hồi."}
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
          <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
              <div>
                <p className="text-xs text-slate-500">Mã phiếu thu hồi</p>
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
                    {hasPermission("asset.recovery.update") && (
                      <button
                        type="button"
                        onClick={openEditModal}
                        className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Sửa phiếu
                      </button>
                    )}
                    {hasPermission("asset.recovery.deliver") && (
                      <button
                        type="button"
                        onClick={openDeliverModal}
                        className="h-9 rounded-md bg-[#2563EB] px-3.5 text-xs font-medium text-white hover:bg-blue-700"
                      >
                        Ghi nhận giao trả
                      </button>
                    )}
                    {hasPermission("asset.recovery.cancel") && (
                      <button
                        type="button"
                        onClick={() => {
                          setModalError("");
                          setCancelReason("");
                          setActiveModal("cancel");
                        }}
                        className="h-9 rounded-md border border-red-200 bg-red-50 px-3 text-xs font-medium text-red-700 hover:bg-red-100"
                      >
                        Hủy phiếu
                      </button>
                    )}
                  </>
                )}

                {ticket.businessState === "AWAITING_RECEIPT" && (
                  <>
                    {hasPermission("asset.recovery.receive") &&
                      isExpectedReceiver && (
                        <button
                          type="button"
                          onClick={() => {
                            setModalError("");
                            setReceiptResult("RECEIVED");
                            setReceiptCondition("GOOD");
                            setReceiptNote("");
                            setActiveModal("receipt");
                          }}
                          className="h-9 rounded-md bg-green-600 px-3.5 text-xs font-medium text-white hover:bg-green-700"
                        >
                          Xác nhận nhận lại
                        </button>
                      )}
                    {hasPermission("asset.recovery.cancel") &&
                      ticket.visibility === "FULL" && (
                        <button
                          type="button"
                          onClick={() => {
                            setModalError("");
                            setCancelReason("");
                            setCancelVerified(false);
                            setCancelVerifyNote("");
                            setActiveModal("cancel");
                          }}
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
                      onClick={() => {
                        setModalError("");
                        setReconcileCondition("GOOD");
                        setReconcileNote("");
                        setReconcileVerified(false);
                        setActiveModal("reconcile");
                      }}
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
                  Chỉ nhân viên QLTS nhận lại được chỉ định (
                  <strong>{ticket.expectedReceiver?.fullName || "—"}</strong>)
                  mới có quyền xác nhận tiếp nhận lại phiếu này.
                </div>
              )}

            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              <InfoItem
                label="Tài sản"
                value={`${ticket.assetCode || "—"} – ${ticket.assetName || "—"}`}
              />
              <InfoItem label="Người lập phiếu" value={ticket.creator?.fullName} />
              <InfoItem
                label="Thời điểm lập"
                value={formatDateTime(ticket.createdAt)}
              />
              <InfoItem
                label="Người giao trả"
                value={ticket.handover?.fullName}
              />
              <InfoItem
                label="Thời điểm dự kiến thu hồi"
                value={formatDateTime(ticket.expectedHandoverAt)}
              />
              <InfoItem
                label="QLTS nhận lại được chỉ định"
                value={ticket.expectedReceiver?.fullName}
              />
              {ticket.visibility === "FULL" && (
                <div className="md:col-span-2 lg:col-span-3">
                  <InfoItem label="Lý do thu hồi" value={ticket.reason} />
                </div>
              )}
            </div>
          </section>

          <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-700">
                Thông tin trước thu hồi (Bên giao trả)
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
                  <span className="text-slate-500">Vị trí cũ:</span>{" "}
                  {ticket.from?.location?.locationName || "—"}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-5">
              <h3 className="border-b border-amber-200 pb-2 text-sm font-semibold text-amber-900">
                Kho lưu giữ sau thu hồi
              </h3>
              <div className="mt-3 space-y-2 text-sm text-slate-700">
                <p>
                  <span className="text-slate-500">Kho lưu giữ:</span>{" "}
                  <strong>{ticket.to?.location?.locationName || "—"}</strong>
                </p>
                <p>
                  <span className="text-slate-500">QLTS nhận lại:</span>{" "}
                  {ticket.expectedReceiver?.fullName || "—"}
                </p>
                <p>
                  <span className="text-slate-500">Trạng thái sau hoàn tất:</span>{" "}
                  Chưa phân bổ (IN_STOCK), bỏ người phụ trách
                </p>
              </div>
            </div>
          </section>

          {ticket.receiptResult && (
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
                Kết quả tiếp nhận lại vào kho
              </h3>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <InfoItem
                  label="Kết quả"
                  value={
                    ticket.receiptResult === "RECEIVED"
                      ? "Đã nhận lại vào kho"
                      : "Chưa nhận lại"
                  }
                />
                <InfoItem
                  label="Người xác nhận"
                  value={
                    ticket.responder?.fullName || ticket.receiver?.fullName
                  }
                />
                <InfoItem
                  label="Thời điểm xác nhận"
                  value={formatDateTime(
                    ticket.respondedAt || ticket.receivedAt
                  )}
                />
                <InfoItem
                  label="Tình trạng quan sát khi nhận lại"
                  value={
                    ticket.conditionAfter
                      ? conditionLabels[ticket.conditionAfter]
                      : "—"
                  }
                />
                <div className="sm:col-span-2">
                  <InfoItem label="Ghi chú / Lý do" value={ticket.receiptNote} />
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
              </div>
            </section>
          )}
        </>
      )}

      {/* Modal: Edit DRAFT */}
      {activeModal === "edit" && ticket && (
        <RecallModal
          title="Chỉnh sửa phiếu thu hồi nháp"
          onClose={() => setActiveModal(null)}
        >
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                QLTS nhận lại *
              </label>
              <select
                value={editReceiverId}
                onChange={(e) => setEditReceiverId(e.target.value)}
                className={fieldClass}
              >
                <option value="">-- Chọn QLTS nhận lại --</option>
                {receivers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Kho lưu giữ *
              </label>
              <select
                value={editWarehouseId}
                onChange={(e) => setEditWarehouseId(e.target.value)}
                className={fieldClass}
              >
                <option value="">-- Chọn kho --</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.locationName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Thời điểm dự kiến thu hồi *
              </label>
              <DateTimePicker
                id="edit-recall-planned"
                value={editPlannedAt}
                onChange={setEditPlannedAt}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Lý do thu hồi *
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
        </RecallModal>
      )}

      {/* Modal: Deliver */}
      {activeModal === "deliver" && ticket && (
        <RecallModal
          title="Ghi nhận giao trả thiết bị thu hồi"
          subtitle="Chuyển phiếu sang Chờ tiếp nhận lại vào kho."
          onClose={() => setActiveModal(null)}
        >
          <form onSubmit={handleDeliverSubmit} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Người giao trả thực tế *
              </label>
              <select
                value={deliverHandoverBy}
                onChange={(e) => setDeliverHandoverBy(e.target.value)}
                className={fieldClass}
              >
                <option value="">-- Chọn người giao trả --</option>
                {deliverers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Thời điểm dự kiến giao trả *
              </label>
              <DateTimePicker
                id="deliver-recall-time"
                value={deliverExpectedAt}
                onChange={setDeliverExpectedAt}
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
                {submitting ? "Đang gửi..." : "Xác nhận đã giao trả"}
              </button>
            </div>
          </form>
        </RecallModal>
      )}

      {/* Modal: Receipt */}
      {activeModal === "receipt" && ticket && (
        <RecallModal
          title="Xác nhận tiếp nhận lại vào kho"
          onClose={() => setActiveModal(null)}
        >
          <form onSubmit={handleReceiptSubmit} className="space-y-4">
            <div className="flex gap-6">
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="radio"
                  checked={receiptResult === "RECEIVED"}
                  onChange={() => setReceiptResult("RECEIVED")}
                  className="accent-green-600"
                />
                Đã nhận lại vào kho
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="radio"
                  checked={receiptResult === "NOT_RECEIVED"}
                  onChange={() => setReceiptResult("NOT_RECEIVED")}
                  className="accent-red-600"
                />
                Chưa nhận lại
              </label>
            </div>

            {receiptResult === "RECEIVED" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Tình trạng quan sát khi nhận lại *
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
                  ? "Lý do chưa nhận lại *"
                  : "Ghi chú tiếp nhận (tùy chọn)"}
              </label>
              <textarea
                rows={3}
                value={receiptNote}
                onChange={(e) => setReceiptNote(e.target.value)}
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
        </RecallModal>
      )}

      {/* Modal: Cancel */}
      {activeModal === "cancel" && ticket && (
        <RecallModal
          title={
            ticket.businessState === "AWAITING_RECEIPT"
              ? "Hủy ngoại lệ phiếu thu hồi"
              : "Hủy phiếu thu hồi"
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
                <input
                  type="text"
                  value={cancelVerifyNote}
                  onChange={(e) => setCancelVerifyNote(e.target.value)}
                  placeholder="Ghi chú xác minh tại bên nguồn..."
                  className={fieldClass}
                />
                <label className="flex items-start gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={cancelVerified}
                    onChange={(e) => setCancelVerified(e.target.checked)}
                    className="mt-0.5 accent-red-600"
                  />
                  <span>Xác nhận thiết bị đang giữ nguyên tại bên nguồn.</span>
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
        </RecallModal>
      )}

      {/* Modal: Reconcile */}
      {activeModal === "reconcile" && ticket && (
        <RecallModal
          title="Đối chiếu tài sản thu hồi tại nguồn"
          onClose={() => setActiveModal(null)}
        >
          <form onSubmit={handleReconcileSubmit} className="space-y-4">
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
            <textarea
              rows={3}
              value={reconcileNote}
              onChange={(e) => setReconcileNote(e.target.value)}
              placeholder="Ghi chú kết quả đối chiếu tại bên nguồn..."
              className="w-full rounded-md border border-slate-300 p-2.5 text-sm"
            />
            <label className="flex items-start gap-2 text-xs">
              <input
                type="checkbox"
                checked={reconcileVerified}
                onChange={(e) => setReconcileVerified(e.target.checked)}
                className="mt-0.5 accent-amber-600"
              />
              <span>
                Xác nhận đã kiểm tra vật lý tài sản đang ở đúng bên nguồn để mở
                khóa.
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
        </RecallModal>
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

function RecallDetailPageInner() {
  const params = useParams<{ id: string }>();
  return (
    <AssetLayout>
      <RecallDetailContent key={params.id} id={params.id} />
    </AssetLayout>
  );
}

export default function RecallDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F7FA] p-8 text-center text-sm text-[#64748B]">
          Đang tải chi tiết phiếu thu hồi...
        </div>
      }
    >
      <RecallDetailPageInner />
    </Suspense>
  );
}
