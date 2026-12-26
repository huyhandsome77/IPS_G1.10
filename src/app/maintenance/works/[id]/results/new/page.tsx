"use client";

import {
  Suspense,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, AlertCircle, Info } from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import DateTimePicker from "@/components/DateTimePicker";

import {
  formatMaintenanceDate,
} from "@/components/maintenance/demoData";

import {
  getMaintenancePreview,
  getServerMaintenancePreview,
  subscribeMaintenancePreview,
  saveMaintenancePreviewResult,
  maintenancePreviewEnabled,
  outcomeLabels,
  conditionLabels,
  type MaintenanceResultOutcome,
  type MaintenanceCondition,
  type MaintenancePreviewWork,
  type MaintenancePreviewResult,
  type MaintenanceResultItem,
} from "@/components/maintenance/previewStore";

const cardClass =
  "rounded-xl border border-slate-200 bg-white p-5 shadow-sm";

const inputClass =
  "w-full rounded-md border bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition-colors";

const primaryButton =
  "inline-flex h-10 items-center justify-center gap-2 rounded-md bg-blue-600 px-5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50";

const secondaryButton =
  "inline-flex h-10 items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-5 text-sm font-medium text-slate-700 hover:bg-slate-50";

type ItemDraft = {
  status: "" | "COMPLETED" | "NOT_COMPLETED";
  note: string;
  measurementValue: string;
  measurementUnit: string;
};

type FieldErrors = Record<string, string>;

function getInputClass(error?: string) {
  return `${inputClass} ${
    error
      ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-100"
      : "border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
  }`;
}

function RequiredMark() {
  return <span className="text-red-500">*</span>;
}

function FieldError({
  id,
  message,
}: {
  id: string;
  message?: string;
}) {
  if (!message) return null;

  return (
    <p
      id={id}
      role="alert"
      className="mt-1.5 flex items-start gap-1.5 text-xs leading-5 text-red-600"
    >
      <AlertCircle
        size={14}
        className="mt-0.5 shrink-0"
      />

      <span>{message}</span>
    </p>
  );
}

function AssetField({
  label,
  value,
}: {
  label: string;
  value?: string | null;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-xs text-slate-500">
        {label}
      </dt>

      <dd className="break-words text-sm font-semibold text-slate-800">
        {value || "—"}
      </dd>
    </div>
  );
}

/**
 * Giá trị ngày giờ nội bộ theo giờ Việt Nam.
 *
 * DateTimePicker sử dụng:
 * YYYY-MM-DDTHH:mm
 *
 * Giao diện hiển thị:
 * dd/MM/yyyy HH:mm
 */
function getVietnamCurrentTime() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts.map((part) => [
      part.type,
      part.value,
    ])
  );

  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

/**
 * Chuyển giá trị DateTimePicker sang thời điểm thực tế.
 *
 * Bộ chọn ngày giờ có độ chính xác đến phút.
 * Nếu chọn đúng phút bắt đầu công việc thì sử dụng
 * thời điểm bắt đầu thực tế để tránh sai lệch giây.
 */
function resolvePerformedTime(
  value: string,
  startedAt?: string | null
): number {
  if (!value) return Number.NaN;

  const normalizedValue = value.trim();

  const match = normalizedValue.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/
  );

  if (!match) return Number.NaN;

  const [
    ,
    year,
    month,
    day,
    hour,
    minute,
    second = "00",
  ] = match;

  const date = new Date(
    `${year}-${month}-${day}T${hour}:${minute}:${second}+07:00`
  );

  const selectedTime = date.getTime();

  if (!Number.isFinite(selectedTime)) {
    return Number.NaN;
  }

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts.map((part) => [
      part.type,
      part.value,
    ])
  );

  const reconstructedValue =
    `${values.year}-${values.month}-${values.day}` +
    `T${values.hour}:${values.minute}:${values.second}`;

  const expectedValue =
    `${year}-${month}-${day}T${hour}:${minute}:${second}`;

  if (reconstructedValue !== expectedValue) {
    return Number.NaN;
  }

  const startedTime = Date.parse(
    startedAt ?? ""
  );

  if (
    Number.isFinite(startedTime) &&
    selectedTime < startedTime &&
    Math.floor(selectedTime / 60000) ===
      Math.floor(startedTime / 60000)
  ) {
    return startedTime;
  }

  return selectedTime;
}

function ResultForm({
  work,
  previousResult,
  resultCount,
}: {
  work: MaintenancePreviewWork;
  previousResult?: MaintenancePreviewResult;
  resultCount: number;
}) {
  const router = useRouter();

  const submittedRef = useRef(false);

  const formRef =
    useRef<HTMLFormElement>(null);

  const checklist = work.checklist ?? [];

  const isAdditionalResult =
    Boolean(previousResult);

  const previousOutstanding =
    previousResult?.outstanding?.trim() ?? "";

  const [performedAt, setPerformedAt] =
    useState("");

  const [content, setContent] =
    useState("");

  const [outcome, setOutcome] =
    useState<MaintenanceResultOutcome | "">("");

  const [conditionAfter, setConditionAfter] =
    useState<MaintenanceCondition | "">("");

  const [conditionEvidence, setConditionEvidence] =
    useState("");

  const [outstanding, setOutstanding] =
    useState("");

  const [error, setError] =
    useState("");

  const [
    hasAttemptedSubmit,
    setHasAttemptedSubmit,
  ] = useState(false);

  const [submitNowMs, setSubmitNowMs] = useState<number | null>(null);

  const [isSaving, setIsSaving] =
    useState(false);

  const [items, setItems] = useState<
    Record<string, ItemDraft>
  >(() =>
    Object.fromEntries(
      checklist.map((item) => {
        const previousItem =
          previousResult?.items.find(
            (entry) => entry.key === item.id
          );

        const draft: ItemDraft = {
          status: previousItem
            ? previousItem.completed
              ? "COMPLETED"
              : "NOT_COMPLETED"
            : "",

          note: previousItem?.note ?? "",

          measurementValue:
            previousItem?.measurement != null
              ? String(
                  previousItem.measurement.value
                )
              : "",

          measurementUnit:
            previousItem?.measurement?.unit ?? "",
        };

        return [item.id, draft];
      })
    )
  );

  const backHref =
    `/maintenance/works/${encodeURIComponent(work.id)}`;

  const requiredItems = checklist.filter(
    (item) => item.required
  );

  const completedRequiredCount =
    requiredItems.filter(
      (item) =>
        items[item.id]?.status === "COMPLETED"
    ).length;

  const allRequiredCompleted =
    requiredItems.length ===
    completedRequiredCount;

  const canSelectPassed =
    checklist.length > 0 &&
    allRequiredCompleted &&
    !outstanding.trim();

  const requiresOutstanding =
    outcome === "FOLLOW_UP" ||
    outcome === "REPAIR_REQUIRED";

  const outstandingPlaceholder =
    outcome === "PASSED"
      ? "Không còn tồn tại cần xử lý..."
      : outcome === "FOLLOW_UP"
        ? "Nhập nội dung cần theo dõi hoặc thực hiện bổ sung..."
        : outcome === "REPAIR_REQUIRED"
          ? "Mô tả hư hỏng phát hiện cần sửa chữa..."
          : isAdditionalResult
            ? "Nhập các tồn tại còn lại hoặc hư hỏng mới phát hiện..."
            : "Nhập nội dung tồn tại hoặc hư hỏng phát hiện...";

  const outstandingHint =
    outcome === "PASSED"
      ? "Để trống nội dung này khi tất cả tồn tại đã được xử lý. Nếu vẫn còn tồn tại hoặc hư hỏng, cần chọn kết quả bảo trì phù hợp."
      : outcome === "FOLLOW_UP"
        ? "Bắt buộc nhập nội dung cần theo dõi hoặc thực hiện bổ sung. Công việc chưa được xác nhận hoàn thành."
        : outcome === "REPAIR_REQUIRED"
          ? "Bắt buộc mô tả hư hỏng phát hiện để làm căn cứ xử lý theo nghiệp vụ sửa chữa FR-07."
          : isAdditionalResult
            ? "Chỉ ghi nhận tồn tại thực tế còn lại hoặc mới phát hiện. Nội dung lần trước được lưu riêng trong lịch sử."
            : "Yêu cầu nhập nội dung tồn tại hoặc hư hỏng phụ thuộc vào kết quả bảo trì được lựa chọn.";

  function validateForm(referenceNowMs: number | null): FieldErrors {
    const errors: FieldErrors = {};

    if (!performedAt) {
      errors["performed-at"] =
        "Vui lòng chọn thời điểm thực hiện.";
    } else {
      const performedTime =
        resolvePerformedTime(
          performedAt,
          work.startedAt
        );

      const startedTime = Date.parse(
        work.startedAt ?? ""
      );

      if (!Number.isFinite(performedTime)) {
        errors["performed-at"] =
          "Thời điểm thực hiện không hợp lệ.";
      } else if (
        Number.isFinite(startedTime) &&
        performedTime < startedTime
      ) {
        errors["performed-at"] =
          "Thời điểm thực hiện không được trước thời điểm bắt đầu công việc.";
      } else if (
        referenceNowMs !== null &&
        performedTime > referenceNowMs
      ) {
        errors["performed-at"] =
          "Thời điểm thực hiện không được nằm trong tương lai.";
      }
    }

    for (const item of checklist) {
      const draft = items[item.id];

      if (!draft?.status) {
        errors[`item-status-${item.id}`] =
          "Vui lòng chọn kết quả thực hiện.";
      }

      if (item.measurementRequired) {
        const rawValue =
          draft?.measurementValue.trim() ?? "";

        const unit =
          draft?.measurementUnit.trim() ?? "";

        const value = Number(rawValue);

        if (!rawValue) {
          errors[`item-value-${item.id}`] =
            "Vui lòng nhập chỉ số đo.";
        } else if (!Number.isFinite(value)) {
          errors[`item-value-${item.id}`] =
            "Chỉ số đo không hợp lệ.";
        }

        if (!unit) {
          errors[`item-unit-${item.id}`] =
            "Vui lòng nhập đơn vị đo.";
        }
      }
    }

    if (!outcome) {
      errors["maintenance-outcome"] =
        "Vui lòng chọn kết quả bảo trì.";
    } else if (outcome === "PASSED") {
      if (!checklist.length) {
        errors["maintenance-outcome"] =
          "Công việc chưa có hạng mục bảo trì.";
      } else if (!allRequiredCompleted) {
        errors["maintenance-outcome"] =
          "Tất cả hạng mục bắt buộc phải hoàn tất để chọn Đạt yêu cầu.";
      } else if (outstanding.trim()) {
        errors["maintenance-outcome"] =
          "Không thể chọn Đạt yêu cầu khi còn nội dung tồn tại hoặc hư hỏng.";
      }
    }

    if (!conditionAfter) {
      errors["condition-after"] =
        "Vui lòng chọn tình trạng kỹ thuật sau bảo trì.";
    }

    if (!content.trim()) {
      errors["result-content"] =
        "Vui lòng nhập nội dung đã thực hiện.";
    }

    if (
      requiresOutstanding &&
      !outstanding.trim()
    ) {
      errors["outstanding"] =
        outcome === "REPAIR_REQUIRED"
          ? "Vui lòng mô tả hư hỏng phát hiện."
          : "Vui lòng nhập nội dung cần theo dõi hoặc thực hiện bổ sung.";
    }

    return errors;
  }

  const fieldErrors: FieldErrors =
    hasAttemptedSubmit
      ? validateForm(submitNowMs)
      : {};

  const fieldErrorCount =
    Object.keys(fieldErrors).length;

  function focusFirstError() {
    requestAnimationFrame(() => {
      const firstInvalid =
        formRef.current?.querySelector<HTMLElement>(
          '[aria-invalid="true"]'
        );

      if (!firstInvalid) return;

      firstInvalid.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "nearest",
      });

      firstInvalid.focus({
        preventScroll: true,
      });
    });
  }

  function updateItem(
    itemId: string,
    changes: Partial<ItemDraft>
  ) {
    setItems((current) => ({
      ...current,

      [itemId]: {
        ...current[itemId],
        ...changes,
      },
    }));

    if (
      outcome === "PASSED" &&
      changes.status !== undefined &&
      changes.status !== "COMPLETED" &&
      requiredItems.some(
        (item) => item.id === itemId
      )
    ) {
      setOutcome("");
    }

    setError("");
  }

  function updateOutstanding(value: string) {
    setOutstanding(value);

    if (
      outcome === "PASSED" &&
      value.trim()
    ) {
      setOutcome("");
    }

    setError("");
  }

  function setCurrentTime() {
    setPerformedAt(
      getVietnamCurrentTime()
    );

    setError("");
  }

  function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (submittedRef.current) return;

    setError("");

    const nowMs = Date.now();
    setSubmitNowMs(nowMs);
    setHasAttemptedSubmit(true);

    const validationErrors =
      validateForm(nowMs);

    if (
      Object.keys(validationErrors).length > 0
    ) {
      focusFirstError();

      return;
    }

    if (!outcome || !conditionAfter) {
      return;
    }

    const resultItems: MaintenanceResultItem[] =
      [];

    for (const item of checklist) {
      const draft = items[item.id];

      if (!draft?.status) {
        return;
      }

      let measurement:
        MaintenanceResultItem["measurement"] =
        null;

      if (item.measurementRequired) {
        measurement = {
          value: Number(
            draft.measurementValue.trim()
          ),

          unit: draft.measurementUnit.trim(),
        };
      }

      resultItems.push({
        key: item.id,

        completed:
          draft.status === "COMPLETED",

        note: draft.note.trim(),

        measurement,
      });
    }

    const performedTime =
      resolvePerformedTime(
        performedAt,
        work.startedAt
      );

    if (!Number.isFinite(performedTime)) {
      setError(
        "Thời điểm thực hiện không hợp lệ."
      );

      return;
    }

    const performedDate =
      new Date(performedTime);

    submittedRef.current = true;

    setIsSaving(true);

    try {
      const response =
        saveMaintenancePreviewResult(
          work.id,
          {
            performedAt:
              performedDate.toISOString(),

            content: content.trim(),

            items: resultItems,

            outcome,

            conditionAfter,

            conditionEvidence:
              conditionEvidence.trim(),

            outstanding:
              outstanding.trim(),
          }
        );

      if (!response.success) {
        setError(response.message);

        submittedRef.current = false;

        setIsSaving(false);

        return;
      }

      const savedResults =
        getMaintenancePreview(work.id)
          ?.results ?? [];

      const savedResult =
        savedResults[savedResults.length - 1];

      router.replace(
        savedResult
          ? `${backHref}?savedResult=${encodeURIComponent(
              savedResult.id
            )}`
          : backHref
      );
    } catch {
      setError(
        "Không thể ghi nhận kết quả. Vui lòng thử lại."
      );

      submittedRef.current = false;

      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-5 pb-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Ghi nhận kết quả
          </h1>

          <p className="mt-1 text-sm text-slate-500">
            Ghi nhận kết quả bảo trì của thiết bị
          </p>
        </div>

        <Link
          href={backHref}
          className={secondaryButton}
        >
          <ArrowLeft size={16} />

          Quay lại
        </Link>
      </div>

      {maintenancePreviewEnabled && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Info
            size={17}
            className="mt-0.5 shrink-0"
          />

          <p>
            <strong>
              Chế độ kiểm thử FE:
            </strong>{" "}

            Dữ liệu chỉ được lưu trong phiên
            kiểm thử, chưa lưu vào hệ thống.
          </p>
        </div>
      )}

      {isAdditionalResult && (
        <div className="flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
          <Info
            size={18}
            className="mt-0.5 shrink-0"
          />

          <div className="space-y-1">
            <p className="font-semibold">
              Ghi nhận kết quả lần{" "}
              {resultCount + 1}
            </p>

            <p className="leading-6">
              Kết quả từng hạng mục được kế thừa
              từ lần ghi nhận gần nhất. Vui lòng
              kiểm tra và cập nhật các hạng mục
              đã thực hiện bổ sung.
            </p>

            <p className="leading-6">
              Kết quả mới được lưu thành một
              bản ghi riêng, không thay đổi
              lịch sử đã ghi nhận trước đó.
            </p>
          </div>
        </div>
      )}

      {/* Thông tin thiết bị */}

      <section className={cardClass}>
        <h2 className="mb-5 text-base font-semibold text-slate-900">
          Thông tin thiết bị
        </h2>

        <dl className="grid grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-5">
          <AssetField
            label="Mã tài sản"
            value={work.asset?.code}
          />

          <AssetField
            label="Tên tài sản"
            value={work.asset?.name}
          />

          <AssetField
            label="Loại"
            value={work.asset?.category}
          />

          <AssetField
            label="Model"
            value={work.asset?.model}
          />

          <AssetField
            label="Vị trí"
            value={work.asset?.location}
          />
        </dl>

        <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-100 pt-5 md:grid-cols-3">
          <AssetField
            label="Mã công việc"
            value={work.code}
          />

          <AssetField
            label="Người thực hiện"
            value={work.assignee}
          />

          <AssetField
            label="Thời điểm bắt đầu"
            value={formatMaintenanceDate(
              work.startedAt
            )}
          />
        </dl>
      </section>

      <form
        ref={formRef}
        className="space-y-5"
        onSubmit={handleSubmit}
        noValidate
      >
        {/* Thông tin thực hiện */}

        <section className={cardClass}>
          <h2 className="mb-4 text-base font-semibold text-slate-900">
            Thông tin thực hiện
          </h2>

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label
                htmlFor="performed-at"
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                Thời điểm thực hiện{" "}
                <RequiredMark />
              </label>

              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <DateTimePicker
                    id="performed-at"
                    value={performedAt}
                    onChange={(value) => {
                      setPerformedAt(value);

                      setError("");
                    }}
                    error={
                      fieldErrors["performed-at"]
                    }
                    clearable
                  />
                </div>

                <button
                  type="button"
                  onClick={setCurrentTime}
                  className={`${secondaryButton} shrink-0`}
                >
                  Hiện tại
                </button>
              </div>

              <FieldError
                id="performed-at-error"
                message={
                  fieldErrors["performed-at"]
                }
              />

              <p
                id="performed-at-hint"
                className="mt-1.5 text-xs text-slate-500"
              >
                Giờ Việt Nam (UTC+7)
              </p>
            </div>

            <div>
              <label
                htmlFor="performed-by"
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                Người thực hiện
              </label>

              <input
                id="performed-by"
                value={work.assignee ?? ""}
                readOnly
                className={`${getInputClass()} !bg-slate-50`}
              />
            </div>
          </div>
        </section>

        {/* Kết quả lần ghi nhận trước */}

        {previousResult && (
          <section className={cardClass}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                Kết quả lần ghi nhận trước
              </h2>

              <span className="text-xs text-slate-500">
                Chỉ dùng để tham chiếu
              </span>
            </div>

            <dl className="grid gap-4 md:grid-cols-3">
              <AssetField
                label="Kết quả bảo trì"
                value={
                  outcomeLabels[
                    previousResult.outcome
                  ]
                }
              />

              <AssetField
                label="Thời điểm thực hiện"
                value={formatMaintenanceDate(
                  previousResult.performedAt
                )}
              />

              <AssetField
                label="Tình trạng kỹ thuật"
                value={
                  conditionLabels[
                    previousResult.conditionAfter
                  ]
                }
              />
            </dl>

            {previousOutstanding && (
              <div className="mt-4 rounded-md border border-amber-100 bg-amber-50 px-4 py-3">
                <p className="mb-2 text-xs font-semibold text-amber-800">
                  Nội dung cần xử lý từ lần trước
                </p>

                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-amber-900">
                  {previousOutstanding}
                </p>
              </div>
            )}

            <p className="mt-3 text-xs leading-5 text-slate-500">
              Nội dung này được giữ nguyên trong
              lịch sử. Hãy xác nhận tình trạng
              thực tế và ghi nhận kết quả của
              lần thực hiện hiện tại.
            </p>
          </section>
        )}

        {/* Kết quả từng hạng mục */}

        <section className={cardClass}>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">
              Kết quả từng hạng mục{" "}
              <RequiredMark />
            </h2>

            <span className="text-xs text-slate-500">
              {completedRequiredCount}/
              {requiredItems.length}{" "}
              hạng mục bắt buộc đã hoàn tất
            </span>
          </div>

          {checklist.length === 0 ? (
            <div className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
              Công việc chưa có hạng mục bảo trì.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-600">
                    <th className="w-[32%] px-4 py-3">
                      Hạng mục bảo trì
                    </th>

                    <th className="w-[26%] px-4 py-3">
                      Kết quả thực hiện
                    </th>

                    <th className="px-4 py-3">
                      Nội dung thực hiện
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {checklist.map((item, index) => {
                    const draft = items[item.id];

                    const statusId =
                      `item-status-${item.id}`;

                    const valueId =
                      `item-value-${item.id}`;

                    const unitId =
                      `item-unit-${item.id}`;

                    const statusError =
                      fieldErrors[statusId];

                    const valueError =
                      fieldErrors[valueId];

                    const unitError =
                      fieldErrors[unitId];

                    return (
                      <tr
                        key={item.id}
                        className="border-b border-slate-100 align-top"
                      >
                        <td className="px-4 py-4">
                          <div className="flex items-start gap-2">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-blue-50 text-xs font-medium text-blue-700">
                              {index + 1}
                            </span>

                            <div>
                              <p className="leading-6 text-slate-800">
                                {item.name}
                              </p>

                              <div className="mt-1 flex flex-wrap gap-1">
                                {item.required && (
                                  <span className="rounded bg-amber-50 px-2 py-0.5 text-xs text-amber-700">
                                    Bắt buộc
                                  </span>
                                )}

                                {item.measurementRequired && (
                                  <span className="rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-700">
                                    Yêu cầu đo
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="px-4 py-4">
                          <select
                            id={statusId}
                            aria-label={`Kết quả ${item.name}`}
                            aria-invalid={Boolean(
                              statusError
                            )}
                            aria-describedby={
                              statusError
                                ? `${statusId}-error`
                                : undefined
                            }
                            required
                            value={draft.status}
                            onChange={(event) =>
                              updateItem(item.id, {
                                status:
                                  event.target
                                    .value as ItemDraft["status"],
                              })
                            }
                            className={getInputClass(
                              statusError
                            )}
                          >
                            <option value="">
                              Chọn kết quả
                            </option>

                            <option value="COMPLETED">
                              Đã hoàn tất
                            </option>

                            <option value="NOT_COMPLETED">
                              Chưa hoàn tất
                            </option>
                          </select>

                          <FieldError
                            id={`${statusId}-error`}
                            message={statusError}
                          />
                        </td>

                        <td className="space-y-3 px-4 py-4">
                          <textarea
                            aria-label={`Nội dung ${item.name}`}
                            rows={2}
                            maxLength={1000}
                            value={draft.note}
                            onChange={(event) =>
                              updateItem(item.id, {
                                note:
                                  event.target.value,
                              })
                            }
                            placeholder="Nhập nội dung thực hiện..."
                            className={`${getInputClass()} resize-y`}
                          />

                          {item.measurementRequired && (
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label
                                  htmlFor={valueId}
                                  className="mb-1.5 block text-xs font-medium text-slate-600"
                                >
                                  Chỉ số đo{" "}
                                  <RequiredMark />
                                </label>

                                <input
                                  id={valueId}
                                  aria-label={`Chỉ số đo ${item.name}`}
                                  aria-invalid={Boolean(
                                    valueError
                                  )}
                                  aria-describedby={
                                    valueError
                                      ? `${valueId}-error`
                                      : undefined
                                  }
                                  type="number"
                                  step="any"
                                  required
                                  value={
                                    draft.measurementValue
                                  }
                                  onChange={(event) =>
                                    updateItem(
                                      item.id,
                                      {
                                        measurementValue:
                                          event.target
                                            .value,
                                      }
                                    )
                                  }
                                  placeholder="Chỉ số đo"
                                  className={getInputClass(
                                    valueError
                                  )}
                                />

                                <FieldError
                                  id={`${valueId}-error`}
                                  message={valueError}
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor={unitId}
                                  className="mb-1.5 block text-xs font-medium text-slate-600"
                                >
                                  Đơn vị đo{" "}
                                  <RequiredMark />
                                </label>

                                <input
                                  id={unitId}
                                  aria-label={`Đơn vị đo ${item.name}`}
                                  aria-invalid={Boolean(
                                    unitError
                                  )}
                                  aria-describedby={
                                    unitError
                                      ? `${unitId}-error`
                                      : undefined
                                  }
                                  type="text"
                                  required
                                  maxLength={50}
                                  value={
                                    draft.measurementUnit
                                  }
                                  onChange={(event) =>
                                    updateItem(
                                      item.id,
                                      {
                                        measurementUnit:
                                          event.target
                                            .value,
                                      }
                                    )
                                  }
                                  placeholder="Đơn vị đo"
                                  className={getInputClass(
                                    unitError
                                  )}
                                />

                                <FieldError
                                  id={`${unitId}-error`}
                                  message={unitError}
                                />
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Kết quả bảo trì */}

        <section className={cardClass}>
          <h2
            id="maintenance-outcome-label"
            className="mb-5 text-base font-semibold text-slate-900"
          >
            Kết quả bảo trì{" "}
            <RequiredMark />
          </h2>

          <div
            id="maintenance-outcome"
            role="radiogroup"
            tabIndex={-1}
            aria-labelledby="maintenance-outcome-label"
            aria-required="true"
            aria-invalid={Boolean(
              fieldErrors["maintenance-outcome"]
            )}
            aria-describedby={
              fieldErrors["maintenance-outcome"]
                ? "maintenance-outcome-error"
                : undefined
            }
            className="grid gap-3 rounded-lg outline-none md:grid-cols-3"
          >
            {(
              Object.entries(outcomeLabels) as [
                MaintenanceResultOutcome,
                string,
              ][]
            ).map(([value, label]) => {
              const disabled =
                value === "PASSED" &&
                !canSelectPassed;

              const hasOutcomeError = Boolean(
                fieldErrors["maintenance-outcome"]
              );

              return (
                <label
                  key={value}
                  className={`flex items-center gap-3 rounded-lg border p-4 text-sm transition-colors ${
                    hasOutcomeError
                      ? disabled
                        ? "cursor-not-allowed border-red-300 bg-slate-50 text-slate-400"
                        : "cursor-pointer border-red-500 bg-red-50/30 text-slate-700"
                      : disabled
                        ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400"
                        : outcome === value
                          ? "cursor-pointer border-blue-500 bg-blue-50 text-blue-800"
                          : "cursor-pointer border-slate-200 text-slate-700 hover:border-blue-300"
                  }`}
                >
                  <input
                    type="radio"
                    name="maintenance-outcome"
                    value={value}
                    checked={outcome === value}
                    disabled={disabled}
                    onChange={() => {
                      setOutcome(value);

                      setError("");
                    }}
                    className="h-4 w-4 shrink-0 accent-blue-600"
                  />

                  <span>{label}</span>
                </label>
              );
            })}
          </div>

          <FieldError
            id="maintenance-outcome-error"
            message={
              fieldErrors["maintenance-outcome"]
            }
          />

          {!allRequiredCompleted && (
            <p className="mt-3 flex items-start gap-2 text-xs text-amber-700">
              <Info
                size={14}
                className="mt-0.5 shrink-0"
              />

              Chỉ được chọn Đạt yêu cầu khi tất cả
              hạng mục bắt buộc đã hoàn tất.
            </p>
          )}

          {checklist.length === 0 && (
            <p className="mt-3 flex items-start gap-2 text-xs text-amber-700">
              <Info
                size={14}
                className="mt-0.5 shrink-0"
              />

              Không thể chọn Đạt yêu cầu khi
              công việc chưa có hạng mục bảo trì.
            </p>
          )}

          {Boolean(outstanding.trim()) && (
            <p className="mt-3 flex items-start gap-2 text-xs text-amber-700">
              <Info
                size={14}
                className="mt-0.5 shrink-0"
              />

              Không thể chọn Đạt yêu cầu khi lần
              thực hiện hiện tại vẫn còn nội dung
              tồn tại hoặc hư hỏng.
            </p>
          )}

          {isAdditionalResult &&
            canSelectPassed &&
            outcome !== "PASSED" && (
              <div className="mt-4 flex items-start gap-2 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                <Info
                  size={16}
                  className="mt-0.5 shrink-0"
                />

                <p>
                  Tất cả hạng mục bắt buộc đã hoàn
                  tất và chưa ghi nhận tồn tại mới.
                  Bạn có thể chọn Đạt yêu cầu nếu
                  các tồn tại trước đó đã được xử lý.
                </p>
              </div>
            )}

          {outcome === "PASSED" && (
            <div className="mt-4 rounded-md bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-800">
              Xác nhận các hạng mục bắt buộc đã
              hoàn tất và không còn tồn tại cần
              xử lý. Công việc sẽ được ghi nhận
              hoàn thành sau khi lưu kết quả
              thành công.
            </div>
          )}

          {outcome === "FOLLOW_UP" && (
            <div className="mt-4 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Công việc giữ trạng thái Đang thực
              hiện. Kỳ bảo trì chưa hoàn thành.
            </div>
          )}

          {outcome === "REPAIR_REQUIRED" && (
            <div className="mt-4 rounded-md bg-rose-50 px-4 py-3 text-sm text-rose-800">
              Công việc chưa hoàn thành. Phát hiện
              hư hỏng cần chuyển sang FR-07 để
              xử lý.
            </div>
          )}

          {/* Tình trạng kỹ thuật sau bảo trì */}

          <div className="mt-5">
            <label
              htmlFor="condition-after"
              className="mb-2 block text-sm font-medium text-slate-700"
            >
              Tình trạng kỹ thuật sau bảo trì{" "}
              <RequiredMark />
            </label>

            <select
              id="condition-after"
              required
              value={conditionAfter}
              aria-invalid={Boolean(
                fieldErrors["condition-after"]
              )}
              aria-describedby={
                fieldErrors["condition-after"]
                  ? "condition-after-error condition-after-hint"
                  : "condition-after-hint"
              }
              onChange={(event) => {
                setConditionAfter(
                  event.target.value as
                    | MaintenanceCondition
                    | ""
                );

                setError("");
              }}
              className={`${getInputClass(
                fieldErrors["condition-after"]
              )} max-w-md`}
            >
              <option value="">
                Chọn tình trạng kỹ thuật
              </option>

              {Object.entries(
                conditionLabels
              ).map(([value, label]) => (
                <option
                  key={value}
                  value={value}
                >
                  {label}
                </option>
              ))}
            </select>

            <FieldError
              id="condition-after-error"
              message={
                fieldErrors["condition-after"]
              }
            />

            <p
              id="condition-after-hint"
              className="mt-2 text-xs text-slate-500"
            >
              Tình trạng được ghi nhận theo kết quả
              kiểm tra, không tự cập nhật hồ sơ
              tài sản.
            </p>
          </div>

          <div className="mt-5">
            <label
              htmlFor="condition-evidence"
              className="mb-2 block text-sm font-medium text-slate-700"
            >
              Căn cứ đánh giá tình trạng
            </label>

            <textarea
              id="condition-evidence"
              rows={3}
              maxLength={1000}
              value={conditionEvidence}
              onChange={(event) => {
                setConditionEvidence(
                  event.target.value
                );

                setError("");
              }}
              placeholder="Nhập nội dung kiểm tra hoặc căn cứ đánh giá..."
              className={`${getInputClass()} resize-y`}
            />
          </div>
        </section>

        {/* Nội dung và ghi chú */}

        <section className={cardClass}>
          <h2 className="mb-5 text-base font-semibold text-slate-900">
            Nội dung và ghi chú
          </h2>

          <div className="space-y-5">
            <div>
              <label
                htmlFor="result-content"
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                {isAdditionalResult
                  ? "Nội dung thực hiện bổ sung"
                  : "Nội dung đã thực hiện"}{" "}

                <RequiredMark />
              </label>

              <textarea
                id="result-content"
                required
                rows={4}
                maxLength={2000}
                value={content}
                aria-invalid={Boolean(
                  fieldErrors["result-content"]
                )}
                aria-describedby={
                  fieldErrors["result-content"]
                    ? "result-content-error"
                    : undefined
                }
                onChange={(event) => {
                  setContent(event.target.value);

                  setError("");
                }}
                placeholder={
                  isAdditionalResult
                    ? "Nhập nội dung đã thực hiện bổ sung và kết quả xử lý tồn tại trước đó..."
                    : "Nhập nội dung công việc đã thực hiện..."
                }
                className={`${getInputClass(
                  fieldErrors["result-content"]
                )} resize-y`}
              />

              <FieldError
                id="result-content-error"
                message={
                  fieldErrors["result-content"]
                }
              />
            </div>

            <div>
              <label
                htmlFor="outstanding"
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                {isAdditionalResult
                  ? "Nội dung còn tồn tại hoặc hư hỏng phát hiện"
                  : "Nội dung tồn tại hoặc hư hỏng phát hiện"}{" "}

                {requiresOutstanding && (
                  <RequiredMark />
                )}
              </label>

              <textarea
                id="outstanding"
                rows={4}
                maxLength={2000}
                required={requiresOutstanding}
                value={outstanding}
                aria-invalid={Boolean(
                  fieldErrors["outstanding"]
                )}
                aria-describedby={
                  fieldErrors["outstanding"]
                    ? "outstanding-error outstanding-hint"
                    : "outstanding-hint"
                }
                onChange={(event) =>
                  updateOutstanding(
                    event.target.value
                  )
                }
                placeholder={
                  outstandingPlaceholder
                }
                className={`${getInputClass(
                  fieldErrors["outstanding"]
                )} resize-y`}
              />

              <FieldError
                id="outstanding-error"
                message={
                  fieldErrors["outstanding"]
                }
              />

              <p
                id="outstanding-hint"
                className="mt-2 text-xs leading-5 text-slate-500"
              >
                {outstandingHint}
              </p>

              {requiresOutstanding &&
                previousOutstanding && (
                  <button
                    type="button"
                    onClick={() =>
                      updateOutstanding(
                        previousOutstanding
                      )
                    }
                    className="mt-3 text-sm font-medium text-blue-600 hover:text-blue-800 hover:underline"
                  >
                    Sử dụng nội dung tồn tại lần
                    trước nếu vẫn chưa được xử lý
                  </button>
                )}
            </div>
          </div>
        </section>

        {/* Lỗi khi lưu */}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            <AlertCircle
              size={18}
              className="mt-0.5 shrink-0"
            />

            <span>{error}</span>
          </div>
        )}

        {/* Thao tác cuối biểu mẫu */}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            aria-live="polite"
            className="text-sm"
          >
            {fieldErrorCount > 0 && (
              <p className="flex items-start gap-2 text-red-600">
                <AlertCircle
                  size={16}
                  className="mt-0.5 shrink-0"
                />

                Vui lòng kiểm tra{" "}
                {fieldErrorCount} trường chưa
                hợp lệ.
              </p>
            )}
          </div>

          <div className="ml-auto flex flex-wrap justify-end gap-3">
            <Link
              href={backHref}
              className={secondaryButton}
            >
              Hủy
            </Link>

            <button
              type="submit"
              disabled={isSaving}
              className={primaryButton}
            >
              {isSaving
                ? "Đang lưu..."
                : "Lưu kết quả"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

/**
 * Kiểm tra quyền ghi nhận kết quả trong
 * môi trường kiểm thử frontend.
 *
 * Khi tích hợp API, backend phải xác thực
 * quyền, người được phân công, trạng thái
 * công việc và phạm vi dữ liệu thực tế.
 */
function ResultContent() {
  const params =
    useParams<{ id: string }>();

  const preview = useSyncExternalStore(
    subscribeMaintenancePreview,

    () => getMaintenancePreview(params.id),

    getServerMaintenancePreview
  );

  const work = preview?.work;

  const results =
    preview?.results ?? [];

  const previousResult =
    results.length > 0
      ? results[results.length - 1]
      : undefined;

  const canRecord =
    maintenancePreviewEnabled &&
    preview?.role === "NVKT_ASSIGNED" &&
    work?.status === "IN_PROGRESS" &&
    Boolean(work.assignedTo) &&
    !work.blockedReason &&
    !work.repairHandoffPending;

  if (!canRecord || !work) {
    return (
      <section className={cardClass}>
        <div className="flex items-start gap-3">
          <AlertCircle
            size={22}
            className="mt-0.5 shrink-0 text-amber-600"
          />

          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              Không thể ghi nhận kết quả
            </h1>

            <p className="mt-2 text-sm leading-6 text-slate-500">
              {maintenancePreviewEnabled
                ? "Chỉ NVKT được phân công mới được ghi nhận kết quả cho công việc đang thực hiện và không bị chặn."
                : "Chưa kết nối chức năng ghi nhận kết quả bảo trì."}
            </p>

            <Link
              href={`/maintenance/works/${encodeURIComponent(
                params.id
              )}`}
              className={`${secondaryButton} mt-5`}
            >
              <ArrowLeft size={16} />

              Quay lại chi tiết công việc
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <ResultForm
      key={work.id}
      work={work}
      previousResult={previousResult}
      resultCount={results.length}
    />
  );
}

export default function MaintenanceResultPage() {
  return (
    <AssetLayout>
      <Suspense
        fallback={
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            Đang tải biểu mẫu kết quả bảo trì...
          </div>
        }
      >
        <ResultContent />
      </Suspense>
    </AssetLayout>
  );
}