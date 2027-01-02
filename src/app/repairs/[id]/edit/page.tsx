"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";

import {
  ArrowLeft,
  Info,
  Loader2,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import DateTimePicker from "@/components/DateTimePicker";

import {
  repairPriorityLabels,
  type RepairPriority,
} from "@/components/repairs/repairTypes";

import {
  getRepairErrorMessage,
  getRepairFieldErrors,
  type EditRepairInput,
} from "@/components/repairs/repairActions";

import {
  repairService,
  type RepairContext,
} from "@/components/repairs/repairService";

import {
  card,
  primary,
  secondary,
  inputClass,
  useRepairAccess,
  RepairHeader,
  RepairField,
  RepairStatusBadge,
  RepairPreviewPanel,
  RepairErrorMessage,
  RepairLoading,
} from "@/components/repairs/RepairCommon";

type RepairDetail = Awaited<
  ReturnType<typeof repairService.detail>
>;

type EditFormValues = {
  description: string;
  detectedAt: string;
  priority: RepairPriority;
  reason: string;
};

type FormErrors = Record<string, string>;

function normalizeDetectedAt(value: string): string {
  if (
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
  ) {
    return `${value}:00+07:00`;
  }

  return value;
}

function canEditDescription(
  detail: RepairDetail,
  access: RepairContext
): boolean {
  const { ticket, allowedActions } = detail;

  if (!allowedActions.includes("EDIT")) {
    return false;
  }

  const isAssignedTechnician =
    access.role === "NVKT" &&
    ticket.assigneeId === access.actorId;

  const isUnassignedCreator =
    (
      access.role === "NVKT" ||
      access.role === "NVQLTS"
    ) &&
    !ticket.assigneeId &&
    ticket.createdBy === access.actorId;

  return (
    ticket.status === "WAITING" &&
    !ticket.technicalActivityDeclared &&
    ticket.initialSource === "DIRECT" &&
    (
      isAssignedTechnician ||
      isUnassignedCreator
    )
  );
}

function getLockedReason(
  detail: RepairDetail
): string {
  const { ticket } = detail;

  if (ticket.initialSource === "MAINTENANCE") {
    return "Thông tin phát hiện từ bảo trì được giữ nguyên để bảo toàn dữ liệu nguồn.";
  }

  if (
    ticket.status !== "WAITING" ||
    ticket.technicalActivityDeclared
  ) {
    return "Không được sửa hiện tượng và thời điểm phát hiện khi phiếu không còn đủ điều kiện chỉnh sửa ban đầu.";
  }

  return "Vai trò hiện tại không có quyền chỉnh sửa hiện tượng và thời điểm phát hiện.";
}

function RepairEditForm({
  detail,
  access,
  onReload,
}: {
  detail: RepairDetail;
  access: RepairContext;
  onReload: () => void;
}) {
  const router = useRouter();

  const { ticket } = detail;

  const detailHref = `/repairs/${ticket.id}`;

  const canEditFields = canEditDescription(
    detail,
    access
  );

  const [values, setValues] =
    useState<EditFormValues>({
      description: ticket.description,
      detectedAt: ticket.detectedAt,
      priority: ticket.priority,
      reason: "",
    });

  const [errors, setErrors] =
    useState<FormErrors>({});

  const [submitError, setSubmitError] =
    useState("");

  const [isSaving, setIsSaving] =
    useState(false);

  const savingRef = useRef(false);

  const errorRef =
    useRef<HTMLDivElement>(null);

  const normalizedDetectedAt =
    normalizeDetectedAt(values.detectedAt);

  const originalTimestamp =
    Date.parse(ticket.detectedAt);

  const currentTimestamp =
    Date.parse(normalizedDetectedAt);

  const descriptionChanged =
    canEditFields &&
    values.description.trim() !==
      ticket.description.trim();

  const detectedAtChanged =
    canEditFields &&
    (
      !Number.isFinite(currentTimestamp) ||
      Math.floor(currentTimestamp / 60000) !==
        Math.floor(originalTimestamp / 60000)
    );

  const priorityChanged =
    values.priority !== ticket.priority;

  const hasChanges =
    descriptionChanged ||
    detectedAtChanged ||
    priorityChanged;

  function updateField<
    K extends keyof EditFormValues
  >(
    field: K,
    value: EditFormValues[K]
  ) {
    setValues((current) => ({
      ...current,
      [field]: value,
    }));

    setErrors((current) => {
      const next = { ...current };

      delete next[field];

      return next;
    });

    setSubmitError("");
  }

  function validateForm(): FormErrors {
    const nextErrors: FormErrors = {};

    if (canEditFields) {
      const description =
        values.description.trim();

      if (!description) {
        nextErrors.description =
          "Vui lòng nhập hiện tượng bất thường.";
      } else if (description.length > 2000) {
        nextErrors.description =
          "Hiện tượng không được vượt quá 2000 ký tự.";
      }

      if (!normalizedDetectedAt) {
        nextErrors.detectedAt =
          "Vui lòng chọn thời điểm phát hiện.";
      } else if (
        !Number.isFinite(currentTimestamp)
      ) {
        nextErrors.detectedAt =
          "Thời điểm phát hiện không hợp lệ.";
      } else if (
        currentTimestamp > Date.now()
      ) {
        nextErrors.detectedAt =
          "Thời điểm phát hiện không được ở tương lai.";
      }
    }

    if (
      !Object.prototype.hasOwnProperty.call(
        repairPriorityLabels,
        values.priority
      )
    ) {
      nextErrors.priority =
        "Mức ưu tiên không hợp lệ.";
    }

    const reason = values.reason.trim();

    if (!reason) {
      nextErrors.reason =
        "Vui lòng nhập lý do cập nhật.";
    } else if (reason.length > 1000) {
      nextErrors.reason =
        "Lý do không được vượt quá 1000 ký tự.";
    }

    return nextErrors;
  }

  function showErrorMessage(message: string) {
    setSubmitError(message);

    requestAnimationFrame(() => {
      errorRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    });
  }

  function cancelEdit() {
    if (savingRef.current) return;

    if (
      (hasChanges || values.reason.trim()) &&
      !window.confirm(
        "Thông tin chưa được lưu. Bạn có muốn hủy thay đổi không?"
      )
    ) {
      return;
    }

    router.push(detailHref);
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (savingRef.current) return;

    setSubmitError("");

    if (
      !detail.allowedActions.includes("EDIT")
    ) {
      showErrorMessage(
        "Bạn không có quyền cập nhật phiếu sửa chữa."
      );

      return;
    }

    const nextErrors = validateForm();

    setErrors(nextErrors);

    if (
      Object.keys(nextErrors).length > 0
    ) {
      return;
    }

    if (!hasChanges) {
      showErrorMessage(
        "Thông tin phiếu chưa có thay đổi."
      );

      return;
    }

    const payload: EditRepairInput = {
      reason: values.reason.trim(),
    };

    // Chỉ gửi những trường được phép sửa và có thay đổi.
    if (descriptionChanged) {
      payload.description =
        values.description.trim();
    }

    if (detectedAtChanged) {
      payload.detectedAt = new Date(
        normalizedDetectedAt
      ).toISOString();
    }

    if (priorityChanged) {
      payload.priority = values.priority;
    }

    savingRef.current = true;
    setIsSaving(true);

    try {
      await repairService.execute(
        ticket.id,
        ticket.version,
        {
          action: "EDIT",
          values: payload,
        }
      );

      router.replace(detailHref);
    } catch (error) {
      const fieldErrors =
        getRepairFieldErrors(error);

      setErrors(fieldErrors);

      if (
        Object.keys(fieldErrors).length === 0
      ) {
        showErrorMessage(
          getRepairErrorMessage(error)
        );
      }

      savingRef.current = false;
      setIsSaving(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="space-y-5"
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-semibold text-slate-900">
          {ticket.repairCode}
        </span>

        <RepairStatusBadge
          status={ticket.status}
        />
      </div>

      <div ref={errorRef}>
        <RepairErrorMessage
          message={submitError}
        />

        {submitError && (
          <button
            type="button"
            disabled={isSaving}
            className="mt-2 text-sm font-medium text-blue-600 hover:underline disabled:opacity-50"
            onClick={() => {
              if (
                !hasChanges ||
                window.confirm(
                  "Tải lại sẽ bỏ các thay đổi chưa lưu. Bạn có muốn tiếp tục không?"
                )
              ) {
                onReload();
              }
            }}
          >
            Tải lại thông tin phiếu
          </button>
        )}
      </div>

      <section className={`${card} space-y-5`}>
        <div className="border-b border-slate-100 pb-4">
          <h2 className="text-base font-semibold text-slate-900">
            Thông tin phiếu sửa chữa
          </h2>
        </div>

        {!canEditFields && (
          <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-700">
            <Info
              size={17}
              className="mt-0.5 shrink-0"
            />

            <div>
              <p className="font-medium">
                Giới hạn cập nhật thông tin
              </p>

              <p className="mt-1">
                {getLockedReason(detail)}
              </p>

              <p className="mt-1">
                Bạn vẫn có thể cập nhật mức ưu tiên
                và ghi lý do thay đổi.
              </p>
            </div>
          </div>
        )}

        <RepairField
          label="Hiện tượng"
          htmlFor="repair-edit-description"
          required
          error={errors.description}
        >
          <textarea
            id="repair-edit-description"
            rows={4}
            maxLength={2000}
            value={values.description}
            disabled={
              isSaving || !canEditFields
            }
            aria-invalid={
              Boolean(errors.description)
            }
            className={`${inputClass(
              errors.description
            )} min-h-28 resize-y`}
            placeholder="Mô tả sự cố hoặc bất thường của thiết bị..."
            onChange={(event) =>
              updateField(
                "description",
                event.target.value
              )
            }
          />

          <p className="text-right text-xs text-slate-400">
            {values.description.length}/2000
          </p>
        </RepairField>

        <RepairField
          label="Thời điểm phát hiện"
          htmlFor="repair-edit-detected-at"
          required
        >
          <DateTimePicker
            id="repair-edit-detected-at"
            value={values.detectedAt}
            error={errors.detectedAt}
            disabled={
              isSaving || !canEditFields
            }
            clearable={canEditFields}
            disableFuture
            onChange={(value) =>
              updateField(
                "detectedAt",
                value
              )
            }
          />
        </RepairField>

        <RepairField
          label="Mức ưu tiên"
          htmlFor="repair-edit-priority"
          required
          error={errors.priority}
        >
          <select
            id="repair-edit-priority"
            value={values.priority}
            disabled={isSaving}
            aria-invalid={
              Boolean(errors.priority)
            }
            className={inputClass(
              errors.priority
            )}
            onChange={(event) =>
              updateField(
                "priority",
                event.target
                  .value as RepairPriority
              )
            }
          >
            {Object.entries(
              repairPriorityLabels
            ).map(([value, label]) => (
              <option
                key={value}
                value={value}
              >
                {label}
              </option>
            ))}
          </select>
        </RepairField>

        <RepairField
          label="Lý do cập nhật"
          htmlFor="repair-edit-reason"
          required
          error={errors.reason}
        >
          <textarea
            id="repair-edit-reason"
            rows={4}
            maxLength={1000}
            value={values.reason}
            disabled={isSaving}
            aria-invalid={
              Boolean(errors.reason)
            }
            placeholder="Nhập lý do thay đổi..."
            className={`${inputClass(
              errors.reason
            )} min-h-28 resize-y`}
            onChange={(event) =>
              updateField(
                "reason",
                event.target.value
              )
            }
          />

          <p className="text-right text-xs text-slate-400">
            {values.reason.length}/1000
          </p>
        </RepairField>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
          Thay đổi sẽ được ghi nhận vào lịch sử
          xử lý phiếu sửa chữa. Thiết bị, trạng thái
          và người thực hiện không thay đổi.
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-3">
        <button
          type="button"
          disabled={isSaving}
          className={secondary}
          onClick={cancelEdit}
        >
          Hủy
        </button>

        <button
          type="submit"
          disabled={isSaving}
          className={primary}
        >
          {isSaving && (
            <Loader2
              size={16}
              className="animate-spin"
            />
          )}

          {isSaving
            ? "Đang lưu..."
            : "Lưu thay đổi"}
        </button>
      </div>
    </form>
  );
}

function RepairEditBody({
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

  const [previewError, setPreviewError] =
    useState("");

  const [refreshVersion, setRefreshVersion] =
    useState(0);

  const detailHref = `/repairs/${id}`;

  useEffect(() => {
    if (!access.ready) return;

    let active = true;

    async function loadDetail() {
      setIsLoading(true);
      setLoadError("");
      setDetail(null);

      try {
        const data =
          await repairService.detail(id);

        if (active) {
          setDetail(data);
        }
      } catch (error) {
        if (active) {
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
  }, [id, access.ready, refreshVersion]);

  function reloadDetail() {
    setRefreshVersion(
      (current) => current + 1
    );
  }

  return (
    <div className="space-y-5 pb-8">
      <RepairHeader
        title="Cập nhật thông tin phiếu"
        description={
          detail
            ? `Cập nhật thông tin phiếu ${detail.ticket.repairCode}`
            : "Cập nhật thông tin phiếu sửa chữa"
        }
        action={
          <Link
            href={detailHref}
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
      ) : isLoading ? (
        <RepairLoading />
      ) : !detail || loadError ? (
        <section className={`${card} space-y-4`}>
          <RepairErrorMessage
            message={
              loadError ||
              "Không tìm thấy phiếu sửa chữa."
            }
          />

          <div className="flex flex-wrap gap-3">
            <Link
              href="/repairs"
              className={secondary}
            >
              <ArrowLeft size={16} />
              Về danh sách
            </Link>

            <button
              type="button"
              className={secondary}
              onClick={reloadDetail}
            >
              Thử lại
            </button>
          </div>
        </section>
      ) : !detail.allowedActions.includes(
          "EDIT"
        ) ? (
        <section className={`${card} space-y-4`}>
          <RepairErrorMessage
            message="Bạn không có quyền hoặc trạng thái phiếu không cho phép cập nhật thông tin."
          />

          <Link
            href={detailHref}
            className={secondary}
          >
            <ArrowLeft size={16} />
            Về chi tiết phiếu
          </Link>
        </section>
      ) : (
        <RepairEditForm
          key={`${detail.ticket.id}-${detail.ticket.version}-${refreshVersion}`}
          detail={detail}
          access={access}
          onReload={reloadDetail}
        />
      )}
    </div>
  );
}

function RepairEditContent() {
  const params = useParams<{
    id: string;
  }>();

  const access = useRepairAccess();

  return (
    <RepairEditBody
      key={`${params.id}-${access.actorId}-${access.role}`}
      id={params.id}
      access={access}
    />
  );
}

export default function RepairEditPage() {
  return (
    <AssetLayout>
      <RepairEditContent />
    </AssetLayout>
  );
}