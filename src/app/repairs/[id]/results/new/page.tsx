"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import {
  useParams,
  useRouter,
} from "next/navigation";

import {
  ArrowLeft,
  RefreshCw,
  Info,
  AlertTriangle,
  X,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";

import RepairResultForm from "@/components/repairs/RepairResultForm";

import {
  repairService,
  type RepairContext,
} from "@/components/repairs/repairService";

import {
  getRepairErrorMessage,
} from "@/components/repairs/repairActions";

import {
  card,
  primary,
  secondary,
  useRepairAccess,
  RepairHeader,
  RepairStatusBadge,
  RepairPriorityBadge,
  RepairPreviewPanel,
  RepairErrorMessage,
  RepairLoading,
} from "@/components/repairs/RepairCommon";

type RepairDetail = Awaited<
  ReturnType<typeof repairService.detail>
>;

function DiscardResultDialog({
  onClose,
  onConfirm,
}: {
  onClose: () => void;
  onConfirm: () => void;
}) {
  const dialogRef =
    useRef<HTMLDialogElement>(null);

  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;

    if (dialog && !dialog.open) {
      dialog.showModal();
    }

    return () => {
      if (dialog?.open) {
        dialog.close();
      }
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="m-auto w-11/12 max-w-md rounded-xl border border-slate-200 bg-white p-0 text-slate-800 shadow-xl backdrop:bg-slate-900/50"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
        <h2
          id={titleId}
          className="text-lg font-semibold text-slate-900"
        >
          Xác nhận hủy nội dung
        </h2>

        <button
          type="button"
          aria-label="Đóng hộp thoại"
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </div>

      <div className="flex items-start gap-3 p-5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600">
          <AlertTriangle size={21} />
        </div>

        <div
          id={descriptionId}
          className="space-y-2 text-sm leading-relaxed text-slate-600"
        >
          <p className="font-medium text-slate-900">
            Bạn có dữ liệu chưa lưu.
          </p>

          <p>
            Nếu rời khỏi trang, toàn bộ nội dung
            đang nhập sẽ bị mất.
          </p>

          <p>
            Bạn có chắc chắn muốn hủy nội dung
            ghi nhận kết quả này không?
          </p>
        </div>
      </div>

      <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 px-5 py-4">
        <button
          type="button"
          className={secondary}
          onClick={onClose}
          autoFocus
        >
          Tiếp tục nhập
        </button>

        <button
          type="button"
          className={primary}
          onClick={onConfirm}
        >
          Xác nhận hủy
        </button>
      </div>
    </dialog>
  );
}

function ResultPageBody({
  id,
  access,
}: {
  id: string;
  access: RepairContext;
}) {
  const router = useRouter();

  const savedRef = useRef(false);

  const [detail, setDetail] =
    useState<RepairDetail | null>(null);

  const [loading, setLoading] =
    useState(true);

  const [saving, setSaving] =
    useState(false);

  const [dirty, setDirty] =
    useState(false);

  const [loadError, setLoadError] =
    useState("");

  const [previewError, setPreviewError] =
    useState("");

  const [reloadMessage, setReloadMessage] =
    useState("");

  const [refreshVersion, setRefreshVersion] =
    useState(0);

  const [formVersion, setFormVersion] =
    useState(0);

  const [discardOpen, setDiscardOpen] =
    useState(false);

  useEffect(() => {
    let active = true;

    async function loadDetail() {
      setLoading(true);
      setLoadError("");

      try {
        const data =
          await repairService.detail(id);

        if (!active) return;

        setDetail(data);

        if (refreshVersion > 0) {
          setReloadMessage(
            "Đã tải lại thông tin phiếu và tài sản. Vui lòng kiểm tra lại dữ liệu trước khi xác nhận."
          );
        }
      } catch (error) {
        if (active) {
          setLoadError(
            getRepairErrorMessage(error)
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadDetail();

    return () => {
      active = false;
    };
  }, [id, access, refreshVersion]);

  useEffect(() => {
    function handleBeforeUnload(
      event: BeforeUnloadEvent
    ) {
      if (!dirty || savedRef.current) {
        return;
      }

      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener(
      "beforeunload",
      handleBeforeUnload
    );

    return () => {
      window.removeEventListener(
        "beforeunload",
        handleBeforeUnload
      );
    };
  }, [dirty]);

  function handleDirty() {
    savedRef.current = false;
    setDirty(true);
  }

  function resetForm() {
    savedRef.current = true;

    setDirty(false);
    setSaving(false);
    setDiscardOpen(false);
    setReloadMessage("");

    setFormVersion(
      (current) => current + 1
    );
  }

  function handleDiscard() {
    if (saving) return;

    resetForm();

    router.replace(`/repairs/${id}`);
  }

  function handleBack() {
    if (saving) return;

    if (dirty && !savedRef.current) {
      setDiscardOpen(true);
      return;
    }

    handleDiscard();
  }

  function handleReload() {
    if (loading || saving) return;

    setLoading(true);
    setLoadError("");
    setReloadMessage("");

    setRefreshVersion(
      (current) => current + 1
    );
  }

  function handleSaved(ticketId: string) {
    resetForm();

    router.replace(
      `/repairs/${ticketId}`
    );
  }

  const ticket = detail?.ticket;
  const asset = detail?.asset;

  return (
    <div className="space-y-5 pb-8">
      <RepairHeader
        title="Ghi nhận kết quả sửa chữa"
        description={
          ticket
            ? [
                `Phiếu ${ticket.repairCode}`,
                asset?.code,
                asset?.name,
              ]
                .filter(Boolean)
                .join(" · ")
            : "Ghi nhận kết quả xử lý phiếu sửa chữa"
        }
        action={
          <button
            type="button"
            className={secondary}
            disabled={saving}
            onClick={handleBack}
          >
            <ArrowLeft size={16} />
            Quay lại
          </button>
        }
      />

      <RepairPreviewPanel
        access={access}
        onError={setPreviewError}
      />

      <RepairErrorMessage
        message={previewError}
      />

      {ticket && (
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
      )}

      {loadError && (
        <section className={`${card} space-y-3`}>
          <RepairErrorMessage
            message={loadError}
          />

          <button
            type="button"
            className={secondary}
            disabled={loading || saving}
            onClick={handleReload}
          >
            <RefreshCw size={16} />
            Tải lại thông tin phiếu
          </button>
        </section>
      )}

      {reloadMessage && (
        <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-700">
          <Info
            size={18}
            className="shrink-0"
          />

          {reloadMessage}
        </div>
      )}

      {loading && !detail ? (
        <RepairLoading />
      ) : detail ? (
        <RepairResultForm
          key={`${id}-${access.actorId}-${formVersion}`}
          detail={detail}
          access={access}
          loading={loading}
          saving={saving}
          loadError={loadError}
          onSavingChange={setSaving}
          onDirty={handleDirty}
          onCancel={handleBack}
          onReload={handleReload}
          onSaved={handleSaved}
        />
      ) : !loadError ? (
        <section className={`${card} space-y-4`}>
          <RepairErrorMessage
            message="Không tìm thấy phiếu sửa chữa."
          />

          <button
            type="button"
            className={secondary}
            onClick={handleBack}
          >
            <ArrowLeft size={16} />
            Quay lại
          </button>
        </section>
      ) : null}

      {discardOpen && (
        <DiscardResultDialog
          onClose={() =>
            setDiscardOpen(false)
          }
          onConfirm={handleDiscard}
        />
      )}
    </div>
  );
}

function RepairResultContent() {
  const params =
    useParams<{ id: string }>();

  const access = useRepairAccess();

  if (!access.ready) {
    return (
      <div className="space-y-5">
        <RepairHeader
          title="Ghi nhận kết quả sửa chữa"
        />

        {access.preview ? (
          <RepairLoading />
        ) : (
          <RepairErrorMessage
            message="Chức năng sửa chữa chưa kết nối API."
          />
        )}
      </div>
    );
  }

  return (
    <ResultPageBody
      key={`${params.id}-${access.actorId}`}
      id={params.id}
      access={access}
    />
  );
}

export default function RepairResultPage() {
  return (
    <AssetLayout>
      <RepairResultContent />
    </AssetLayout>
  );
}