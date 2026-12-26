"use client";

import {
  Suspense,
  useRef,
  useState,
  type FormEvent,
} from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle } from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import DateTimePicker from "@/components/DateTimePicker";

import {
  formatMaintenanceDate,
  type MaintenanceChecklistItem,
} from "@/components/maintenance/demoData";

import {
  maintenanceToday,
  maintenanceCatalogAssets,
  findMaintenanceAsset,
  createConditionWork,
  recordMaintenanceInspection,
  validateChecklist,
  type InspectionFinding,
} from "@/components/maintenance/maintenanceCatalog";

import {
  maintenancePreviewEnabled,
} from "@/components/maintenance/previewStore";

import {
  card,
  primary,
  secondary,
  useAccess,
  Header,
  PreviewPanel,
  ReadField,
  AssetInformation,
  ErrorMessage,
  SuccessMessage,
  errorText,
} from "@/components/maintenance/MaintenanceCommon";

import {
  ChecklistEditor,
} from "@/components/maintenance/ChecklistEditor";

type FieldErrors = {
  assetId?: string;
  observedAt?: string;
  observation?: string;
  finding?: string;
  dueDate?: string;
  checklist?: string;
};

const baseInput =
  "w-full rounded-md border bg-white px-3 py-2.5 text-sm text-slate-700 outline-none transition-colors disabled:bg-slate-100";

function getInputClass(error?: string) {
  return `${baseInput} ${
    error
      ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-100"
      : "border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
  }`;
}

function RequiredMark() {
  return (
    <span className="ml-1 text-red-500">
      *
    </span>
  );
}

function FieldError({
  id,
  message,
}: {
  id: string;
  message?: string;
}) {
  if (!message) {
    return null;
  }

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

function localDateTime() {
  const parts = new Intl.DateTimeFormat(
    "en-GB",
    {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }
  ).formatToParts(new Date());

  const get = (type: string) =>
    parts.find(
      (part) => part.type === type
    )?.value || "";

  return `${get("year")}-${get("month")}-${get(
    "day"
  )}T${get("hour")}:${get("minute")}`;
}

function ConditionWorkScreen() {
  const router = useRouter();

  const access = useAccess();

  const formRef =
    useRef<HTMLFormElement>(null);

  const submittingRef = useRef(false);

  const [assetId, setAssetId] =
    useState("");

  const [observedAt, setObservedAt] =
    useState(localDateTime);

  const [observation, setObservation] =
    useState("");

  const [finding, setFinding] =
    useState<InspectionFinding>(
      "MAINTENANCE_NEEDED"
    );

  const [dueDate, setDueDate] =
    useState(maintenanceToday);

  const [checklist, setChecklist] =
    useState<MaintenanceChecklistItem[]>([]);

  const [
    hasAttemptedSubmit,
    setHasAttemptedSubmit,
  ] = useState(false);

  const [submitNowMs, setSubmitNowMs] = useState<number | null>(null);

  const [error, setError] =
    useState("");

  const [success, setSuccess] =
    useState("");

  const [saving, setSaving] =
    useState(false);

  const [saved, setSaved] =
    useState(false);

  const needsMaintenance =
    finding === "MAINTENANCE_NEEDED";

  const allowed =
    access.can("maintenance.inspection.create") &&
    (
      !needsMaintenance ||
      access.can("maintenance.work.create")
    );

  const disabled =
    saved || saving;

  function validate(referenceNowMs: number | null): FieldErrors {
    const errors: FieldErrors = {};

    if (!assetId) {
      errors.assetId =
        "Vui lòng chọn tài sản cần kiểm tra.";
    } else if (!findMaintenanceAsset(assetId)) {
      errors.assetId =
        "Tài sản được chọn không hợp lệ.";
    }

    if (!observedAt) {
      errors.observedAt =
        "Vui lòng chọn thời điểm kiểm tra.";
    } else {
      const inspectionTime = new Date(
        `${observedAt}+07:00`
      );

      const time = inspectionTime.getTime();

      if (!Number.isFinite(time)) {
        errors.observedAt =
          "Thời điểm kiểm tra không hợp lệ.";
      } else if (
        referenceNowMs !== null &&
        time > referenceNowMs
      ) {
        errors.observedAt =
          "Thời điểm kiểm tra không được nằm trong tương lai.";
      }
    }

    if (!observation.trim()) {
      errors.observation =
        "Vui lòng nhập nội dung kiểm tra.";
    }

    if (
      finding !== "MAINTENANCE_NEEDED" &&
      finding !== "REPAIR_NEEDED" &&
      finding !== "NO_ACTION"
    ) {
      errors.finding =
        "Vui lòng chọn kết luận kiểm tra hợp lệ.";
    }

    if (needsMaintenance) {
      if (!dueDate) {
        errors.dueDate =
          "Vui lòng chọn hạn hoàn thành.";
      } else {
        const date = new Date(
          `${dueDate}T00:00:00+07:00`
        );

        if (!Number.isFinite(date.getTime())) {
          errors.dueDate =
            "Hạn hoàn thành không hợp lệ.";
        } else if (dueDate < maintenanceToday()) {
          errors.dueDate =
            "Hạn hoàn thành không được trước ngày hiện tại.";
        }
      }

      if (checklist.length === 0) {
        errors.checklist =
          "Vui lòng thêm ít nhất một hạng mục bảo trì.";
      } else {
        try {
          validateChecklist(checklist);
        } catch (error) {
          errors.checklist = errorText(error);
        }
      }
    }

    return errors;
  }

  const fieldErrors =
    hasAttemptedSubmit && !saved
      ? validate(submitNowMs)
      : {};

  const fieldErrorCount =
    Object.keys(fieldErrors).length;

  function focusFirstError() {
    requestAnimationFrame(() => {
      const firstInvalid =
        formRef.current?.querySelector<HTMLElement>(
          '[aria-invalid="true"]'
        );

      if (!firstInvalid) {
        return;
      }

      firstInvalid.scrollIntoView({
        behavior: window.matchMedia(
          "(prefers-reduced-motion: reduce)"
        ).matches
          ? "auto"
          : "smooth",
        block: "center",
        inline: "nearest",
      });

      firstInvalid.focus({
        preventScroll: true,
      });
    });
  }

  async function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (
      !allowed ||
      saving ||
      saved ||
      submittingRef.current
    ) {
      return;
    }

    setError("");
    setSuccess("");
    const nowMs = Date.now();
    setSubmitNowMs(nowMs);
    setHasAttemptedSubmit(true);

    const validationErrors = validate(nowMs);

    if (
      Object.keys(validationErrors).length > 0
    ) {
      focusFirstError();

      return;
    }

    submittingRef.current = true;

    setSaving(true);

    let completed = false;

    try {
      const inspection = {
        assetId,

        observedAt: new Date(
          `${observedAt}+07:00`
        ).toISOString(),

        observation: observation.trim(),

        finding,
      };

      if (needsMaintenance) {
        const work = await createConditionWork(
          {
            inspection,

            dueDate,

            checklist: checklist.map((item) => ({
              ...item,

              name: item.name.trim(),
            })),
          },
          access.actor
        );

        completed = true;

        setSaved(true);

        router.push(
          `/maintenance/works/${encodeURIComponent(
            work.id
          )}`
        );
      } else {
        await recordMaintenanceInspection(
          inspection,
          access.actor
        );

        completed = true;

        setSaved(true);

        setSuccess(
          finding === "REPAIR_NEEDED"
            ? "Đã lưu phát hiện cần sửa chữa. Chưa tạo phiếu sửa chữa vì chưa tích hợp FR-07."
            : "Đã ghi nhận kết quả kiểm tra. Không phát sinh công việc bảo trì."
        );
      }
    } catch (error) {
      setError(errorText(error));
    } finally {
      if (!completed) {
        submittingRef.current = false;
      }

      setSaving(false);
    }
  }

  return (
    <div className="space-y-5 pb-8">
      <Header
        title="Tạo công việc bảo trì phát sinh"
        description="Ghi nhận tình trạng thiết bị và tạo công việc bảo trì từ nhu cầu thực tế"
        back="/maintenance"
      />

      <PreviewPanel access={access} />

      <form
        ref={formRef}
        onSubmit={submit}
        className="space-y-5"
        noValidate
      >
        <section className={`${card} space-y-5`}>
          <h2 className="font-semibold text-slate-900">
            Thông tin tài sản và kiểm tra
          </h2>

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label
                htmlFor="asset-id"
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                Tài sản cần kiểm tra
                <RequiredMark />
              </label>

              <select
                id="asset-id"
                className={getInputClass(
                  fieldErrors.assetId
                )}
                value={assetId}
                required
                disabled={disabled}
                aria-invalid={Boolean(
                  fieldErrors.assetId
                )}
                aria-describedby={
                  fieldErrors.assetId
                    ? "asset-id-error"
                    : undefined
                }
                onChange={(event) => {
                  setAssetId(event.target.value);

                  setError("");
                }}
              >
                <option value="">
                  Chọn tài sản...
                </option>

                {maintenancePreviewEnabled &&
                  maintenanceCatalogAssets.map((asset) => (
                    <option
                      key={asset.id}
                      value={asset.id}
                    >
                      {asset.code} - {asset.name}
                    </option>
                  ))}
              </select>

              <FieldError
                id="asset-id-error"
                message={fieldErrors.assetId}
              />
            </div>

            <ReadField
              label="Ngày tạo"
              value={formatMaintenanceDate(
                maintenanceToday()
              )}
            />

            <ReadField
              label="Người tạo"
              value={access.actor}
            />

            <div>
              <label
                htmlFor="observed-at"
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                Thời điểm kiểm tra
                <RequiredMark />
              </label>

              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <DateTimePicker
                    id="observed-at"
                    value={observedAt}
                    disabled={disabled}
                    error={fieldErrors.observedAt}
                    dateOnly={false}
                    clearable={false}
                    onChange={(value) => {
                      setObservedAt(value);

                      setError("");
                    }}
                  />
                </div>

                <button
                  type="button"
                  className={`${secondary} h-10 shrink-0`}
                  disabled={disabled}
                  onClick={() => {
                    setObservedAt(
                      localDateTime()
                    );

                    setError("");
                  }}
                >
                  Hiện tại
                </button>
              </div>

              <p
                id="observed-at-hint"
                className="mt-1.5 text-xs text-slate-500"
              >
                Giờ Việt Nam (UTC+7)
              </p>
            </div>
          </div>

          <AssetInformation assetId={assetId} />

          <div>
            <label
              htmlFor="observation"
              className="mb-2 block text-sm font-medium text-slate-700"
            >
              Nội dung kiểm tra
              <RequiredMark />
            </label>

            <textarea
              id="observation"
              className={`${getInputClass(
                fieldErrors.observation
              )} resize-y`}
              rows={4}
              required
              disabled={disabled}
              value={observation}
              aria-invalid={Boolean(
                fieldErrors.observation
              )}
              aria-describedby={
                fieldErrors.observation
                  ? "observation-error"
                  : undefined
              }
              onChange={(event) => {
                setObservation(event.target.value);

                setError("");
              }}
              placeholder="Mô tả tình trạng thiết bị, lý do cần bảo trì..."
            />

            <FieldError
              id="observation-error"
              message={fieldErrors.observation}
            />
          </div>

          <div>
            <label
              htmlFor="inspection-finding"
              className="mb-2 block text-sm font-medium text-slate-700"
            >
              Kết luận kiểm tra
              <RequiredMark />
            </label>

            <select
              id="inspection-finding"
              className={getInputClass(
                fieldErrors.finding
              )}
              value={finding}
              required
              disabled={disabled}
              aria-invalid={Boolean(
                fieldErrors.finding
              )}
              aria-describedby={
                fieldErrors.finding
                  ? "inspection-finding-error"
                  : undefined
              }
              onChange={(event) => {
                setFinding(
                  event.target.value as InspectionFinding
                );

                setError("");
              }}
            >
              <option value="MAINTENANCE_NEEDED">
                Cần bảo trì
              </option>

              <option value="REPAIR_NEEDED">
                Phát hiện hư hỏng, cần sửa chữa
              </option>

              <option value="NO_ACTION">
                Không cần xử lý
              </option>
            </select>

            <FieldError
              id="inspection-finding-error"
              message={fieldErrors.finding}
            />
          </div>

          {needsMaintenance && (
            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <label
                  htmlFor="due-date"
                  className="mb-2 block text-sm font-medium text-slate-700"
                >
                  Hạn hoàn thành
                  <RequiredMark />
                </label>

                <DateTimePicker
                  id="due-date"
                  value={dueDate}
                  disabled={disabled}
                  error={fieldErrors.dueDate}
                  dateOnly
                  clearable={false}
                  minDate={maintenanceToday()}
                  onChange={(value) => {
                    setDueDate(value);

                    setError("");
                  }}
                />
              </div>

              <ReadField
                label="Trạng thái sau khi tạo"
                value="Chưa phân công"
              />
            </div>
          )}

          {finding === "REPAIR_NEEDED" && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Phát hiện hư hỏng được ghi nhận để chuyển
              xử lý sửa chữa, không tạo công việc bảo trì.
            </div>
          )}

          {finding === "NO_ACTION" && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              Chỉ lưu kết quả kiểm tra tình trạng thiết bị.
              Không phát sinh công việc bảo trì.
            </div>
          )}
        </section>

        {needsMaintenance && (
          <ChecklistEditor
            items={checklist}
            onChange={(items) => {
              setChecklist(items);

              setError("");
            }}
            disabled={disabled}
            validationError={fieldErrors.checklist}
          />
        )}

        <ErrorMessage message={error} />

        <SuccessMessage message={success} />

        {!allowed && (
          <p className="text-right text-sm text-slate-500">
            Không có quyền thực hiện hoặc chưa kết nối API.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div aria-live="polite">
            {fieldErrorCount > 0 && !saved && (
              <p className="flex items-start gap-2 text-sm text-red-600">
                <AlertCircle
                  size={16}
                  className="mt-0.5 shrink-0"
                />

                Vui lòng kiểm tra{" "}
                {fieldErrorCount} mục chưa hợp lệ.
              </p>
            )}
          </div>

          <div className="ml-auto flex flex-wrap justify-end gap-3">
            <Link
              href="/maintenance"
              className={secondary}
            >
              {saved ? "Về danh sách" : "Hủy"}
            </Link>

            {!saved && (
              <button
                type="submit"
                className={primary}
                disabled={!allowed || saving}
              >
                {saving
                  ? "Đang lưu..."
                  : needsMaintenance
                    ? "Tạo công việc"
                    : "Lưu kết quả kiểm tra"}
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

export default function CreateMaintenanceWorkPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-center text-sm text-slate-500">
          Đang tải biểu mẫu...
        </div>
      }
    >
      <AssetLayout>
        <ConditionWorkScreen />
      </AssetLayout>
    </Suspense>
  );
}