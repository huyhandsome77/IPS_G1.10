"use client";

import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import {
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  Loader2,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import DateTimePicker from "@/components/DateTimePicker";

import {
  isOpenRepair,
  repairPriorityLabels,
  repairConditionLabels,
  type RepairPriority,
  type RepairCreateMode,
} from "@/components/repairs/repairTypes";

import {
  getRepairErrorMessage,
  getRepairFieldErrors,
  type CreateRepairInput,
} from "@/components/repairs/repairActions";

import {
  repairService,
  initialRepairFilters,
  type RepairContext,
} from "@/components/repairs/repairService";

import type {
  RepairTicket,
} from "@/components/repairs/demoData";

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
import { isCanonicalRepairId } from "@/lib/api/repairs";

type RepairFormValues = {
  assetId: string;
  description: string;
  detectedAt: string;
  priority: RepairPriority;
  reporterName: string;
  assigneeId: string;
  previousRepairId: string;
};

type AssetLookup = {
  context: RepairContext;
  assetId: string;
  tickets: RepairTicket[];
  error: string;
};

function getInitialValues(
  initialAssetId = "",
  initialDescription = ""
): RepairFormValues {
  return {
    assetId: initialAssetId,
    description: initialDescription,
    detectedAt: new Date().toISOString(),
    priority: "NORMAL",
    reporterName: "",
    assigneeId: "",
    previousRepairId: "",
  };
}

function normalizeDetectedAt(value: string): string {
  if (
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
  ) {
    return `${value}:00+07:00`;
  }

  return value;
}

function RepairInfoItem({
  label,
  value,
}: {
  label: string;
  value?: string;
}) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-slate-500">
        {label}
      </p>

      <p className="mt-1 break-words text-sm font-medium text-slate-800">
        {value || "—"}
      </p>
    </div>
  );
}

function RepairCreateForm({
  access,
  initialAssetId = "",
  initialDescription = "",
  onLeave,
}: {
  access: RepairContext;
  initialAssetId?: string;
  initialDescription?: string;
  onLeave: () => void;
}) {
  const [values, setValues] =
    useState<RepairFormValues>(() =>
      getInitialValues(initialAssetId, initialDescription)
    );

  const [errors, setErrors] =
    useState<Record<string, string>>({});

  const [submitError, setSubmitError] =
    useState("");

  const [savingMode, setSavingMode] =
    useState<RepairCreateMode | null>(null);

  const [assetLookup, setAssetLookup] =
    useState<AssetLookup | null>(null);

  const [lookupAttempt, setLookupAttempt] =
    useState(0);

  const [createdTicket, setCreatedTicket] =
    useState<RepairTicket | null>(null);

  const submittingRef = useRef(false);

  const selectedAsset =
    access.assets.find(
      (asset) => asset.id === values.assetId
    ) ?? null;

  const currentLookup =
    assetLookup?.assetId === values.assetId &&
    assetLookup.context === access
      ? assetLookup
      : null;

  const checkingAsset =
    Boolean(values.assetId) && !currentLookup;

  const existingTicket =
    currentLookup?.tickets.find((ticket) =>
      isOpenRepair(ticket.status)
    ) ?? null;

  const previousTickets =
    currentLookup?.tickets.filter(
      (ticket) => !isOpenRepair(ticket.status)
    ) ?? [];

  const isManager =
    access.role === "NVQLTS";

  const isTechnician =
    access.role === "NVKT";

  const isSaving =
    savingMode !== null;

  const startBlockReason =
    selectedAsset?.executionBlock || "";

  const assetError =
    errors.assetId ||
    (selectedAsset?.retired
      ? "Tài sản đã ngừng sử dụng."
      : existingTicket
        ? "Tài sản đang có phiếu sửa chữa mở."
        : "");

  const lookupError =
    currentLookup?.error || "";

  const cannotSave =
    isSaving ||
    checkingAsset ||
    Boolean(existingTicket) ||
    Boolean(selectedAsset?.retired) ||
    Boolean(lookupError) ||
    !access.canCreate;

  useEffect(() => {
    if (!values.assetId || !access.ready) {
      return;
    }

    let active = true;

    const assetId = values.assetId;

    repairService
      .list(
        {
          ...initialRepairFilters,
          assetId,
        },
        1,
        100
      )
      .then((response) => {
        if (!active) return;

        setAssetLookup({
          context: access,
          assetId,
          tickets: response.data.map(
            (item) => item.ticket
          ),
          error: "",
        });
      })
      .catch((error: unknown) => {
        if (!active) return;

        setAssetLookup({
          context: access,
          assetId,
          tickets: [],
          error: getRepairErrorMessage(error),
        });
      });

    return () => {
      active = false;
    };
  }, [
    access,
    values.assetId,
    lookupAttempt,
  ]);

  function updateField<
    K extends keyof RepairFormValues
  >(
    key: K,
    value: RepairFormValues[K]
  ) {
    setValues((current) => ({
      ...current,
      [key]: value,
    }));

    setErrors((current) => {
      const next = { ...current };

      delete next[key];

      return next;
    });

    setSubmitError("");
  }

  function changeAsset(assetId: string) {
    setAssetLookup(null);

    setValues((current) => ({
      ...current,
      assetId,
      previousRepairId: "",
      assigneeId: "",
    }));

    setErrors((current) => {
      const next = { ...current };

      delete next.assetId;
      delete next.previousRepairId;
      delete next.assigneeId;

      return next;
    });

    setSubmitError("");
  }

  function changeDetectedAt(value: string) {
    const normalized =
      normalizeDetectedAt(value);

    updateField(
      "detectedAt",
      normalized
    );

    if (!normalized) return;

    const timestamp =
      Date.parse(normalized);

    if (!Number.isFinite(timestamp)) {
      setErrors((current) => ({
        ...current,
        detectedAt:
          "Thời điểm phát hiện không hợp lệ.",
      }));

      return;
    }

    if (timestamp > Date.now()) {
      setErrors((current) => ({
        ...current,
        detectedAt:
          "Thời điểm phát hiện không được ở tương lai.",
      }));
    }
  }

  async function handleCreate(
    mode: RepairCreateMode
  ) {
    if (
      submittingRef.current ||
      cannotSave
    ) {
      return;
    }

    setSubmitError("");

    if (!access.canCreate) {
      setSubmitError(
        "Bạn không có quyền lập phiếu sửa chữa."
      );

      return;
    }

    if (
      mode === "START" &&
      !isTechnician
    ) {
      setSubmitError(
        "Chỉ nhân viên kỹ thuật được tạo và bắt đầu sửa chữa."
      );

      return;
    }

    if (
      mode === "START" &&
      startBlockReason
    ) {
      setErrors((current) => ({
        ...current,
        assetId: startBlockReason,
      }));

      return;
    }

    const nextErrors:
      Record<string, string> = {};

    if (!values.assetId) {
      nextErrors.assetId =
        "Vui lòng chọn tài sản cần sửa chữa.";
    } else if (!selectedAsset) {
      nextErrors.assetId =
        "Không tìm thấy tài sản.";
    } else if (selectedAsset.retired) {
      nextErrors.assetId =
        "Tài sản đã ngừng sử dụng.";
    }

    if (!values.description.trim()) {
      nextErrors.description =
        "Vui lòng nhập hiện tượng bất thường.";
    } else if (
      values.description.trim().length > 2000
    ) {
      nextErrors.description =
        "Hiện tượng không được vượt quá 2000 ký tự.";
    }

    const detectedAt =
      normalizeDetectedAt(values.detectedAt);

    if (!detectedAt) {
      nextErrors.detectedAt =
        "Vui lòng chọn thời điểm phát hiện.";
    } else if (
      !Number.isFinite(Date.parse(detectedAt))
    ) {
      nextErrors.detectedAt =
        "Thời điểm phát hiện không hợp lệ.";
    } else if (
      Date.parse(detectedAt) > Date.now()
    ) {
      nextErrors.detectedAt =
        "Thời điểm phát hiện không được ở tương lai.";
    }

    if (
      !Object.prototype.hasOwnProperty.call(
        repairPriorityLabels,
        values.priority
      )
    ) {
      nextErrors.priority =
        "Vui lòng chọn mức ưu tiên hợp lệ.";
    }

    if (
      values.reporterName.trim().length > 200
    ) {
      nextErrors.reporterName =
        "Người báo không được vượt quá 200 ký tự.";
    }

    if (
      isManager &&
      values.assigneeId.trim() &&
      !isCanonicalRepairId(values.assigneeId)
    ) {
      nextErrors.assigneeId =
        "ID nhân viên kỹ thuật phải là số nguyên dương hợp lệ (VD: 14).";
    }

    setErrors(nextErrors);

    if (Object.keys(nextErrors).length) {
      return;
    }

    const payload: CreateRepairInput = {
      assetId: values.assetId,
      description: values.description.trim(),
      detectedAt,
      priority: values.priority,
      reporterName: values.reporterName.trim(),
      mode,
      assigneeId:
        isManager && mode === "WAIT"
          ? values.assigneeId || null
          : null,
      previousRepairId:
        values.previousRepairId || null,
    };

    submittingRef.current = true;
    setSavingMode(mode);

    try {
      const ticket =
        await repairService.create(payload);

      setCreatedTicket(ticket);
      setErrors({});
      setSubmitError("");
    } catch (error: unknown) {
      const fieldErrors =
        getRepairFieldErrors(error);

      setErrors(fieldErrors);

      if (!Object.keys(fieldErrors).length) {
        setSubmitError(
          getRepairErrorMessage(error)
        );
      }
    } finally {
      setSavingMode(null);
      submittingRef.current = false;
    }
  }

  function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    void handleCreate("WAIT");
  }

  function retryLookup() {
    setAssetLookup(null);

    setLookupAttempt(
      (current) => current + 1
    );
  }

  if (createdTicket) {
    return (
      <section className={`${card} mx-auto max-w-2xl`}>
        <div className="flex flex-col items-center py-6 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <CheckCircle2 size={30} />
          </div>

          <h2 className="text-xl font-semibold text-slate-900">
            Lập phiếu sửa chữa thành công
          </h2>

          <p className="mt-2 text-sm text-slate-500">
            Phiếu{" "}
            <span className="font-semibold text-slate-800">
              {createdTicket.repairCode}
            </span>{" "}
            đã được tạo.
          </p>

          <div className="mt-3">
            <RepairStatusBadge
              status={createdTicket.status}
            />
          </div>

          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/repairs"
              className={secondary}
              onClick={onLeave}
            >
              Về danh sách
            </Link>

            <Link
              href={`/repairs/${createdTicket.id}`}
              className={primary}
              onClick={onLeave}
            >
              Xem chi tiết phiếu
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="space-y-5"
    >
      <section className={`${card} space-y-5`}>
        <h2 className="border-b border-slate-100 pb-4 text-lg font-semibold text-slate-900">
          Thông tin phiếu sửa chữa
        </h2>

        <RepairErrorMessage
          message={submitError}
        />

        <RepairField
          label="Tài sản"
          htmlFor="repair-create-asset"
          required
          error={assetError}
        >
          <select
            id="repair-create-asset"
            className={inputClass(assetError)}
            value={values.assetId}
            disabled={isSaving}
            onChange={(event) =>
              changeAsset(event.target.value)
            }
          >
            <option value="">
              Chọn tài sản...
            </option>

            {access.assets.map((asset) => (
              <option
                key={asset.id}
                value={asset.id}
              >
                {asset.code} - {asset.name}
                {asset.retired
                  ? " (Đã ngừng sử dụng)"
                  : ""}
              </option>
            ))}
          </select>
        </RepairField>

        {selectedAsset && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <h3 className="mb-4 text-sm font-semibold text-slate-800">
              Thông tin tài sản
            </h3>

            <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
              <RepairInfoItem
                label="Mã tài sản"
                value={selectedAsset.code}
              />

              <RepairInfoItem
                label="Tên tài sản"
                value={selectedAsset.name}
              />

              <RepairInfoItem
                label="Model"
                value={selectedAsset.model}
              />

              <RepairInfoItem
                label="Loại tài sản"
                value={selectedAsset.category}
              />

              <RepairInfoItem
                label="Vị trí"
                value={selectedAsset.location}
              />

              <RepairInfoItem
                label="Đơn vị"
                value={selectedAsset.department}
              />

              <RepairInfoItem
                label="Người phụ trách"
                value={selectedAsset.custodianName}
              />

              <RepairInfoItem
                label="Tình trạng kỹ thuật"
                value={
                  repairConditionLabels[
                    selectedAsset.condition
                  ]
                }
              />
            </div>
          </div>
        )}

        {checkingAsset && (
          <div
            role="status"
            className="flex items-center gap-2 text-sm text-slate-500"
          >
            <Loader2
              size={16}
              className="animate-spin"
            />

            Đang kiểm tra phiếu sửa chữa của tài sản...
          </div>
        )}

        {lookupError && (
          <div className="space-y-2">
            <RepairErrorMessage
              message={lookupError}
            />

            <button
              type="button"
              className={secondary}
              onClick={retryLookup}
            >
              Thử lại
            </button>
          </div>
        )}

        {existingTicket && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
            <div className="flex items-start gap-3">
              <AlertCircle
                size={20}
                className="mt-0.5 shrink-0 text-amber-600"
              />

              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-amber-800">
                  Tài sản đang có phiếu sửa chữa mở
                </p>

                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-amber-900">
                    {existingTicket.repairCode}
                  </span>

                  <RepairStatusBadge
                    status={existingTicket.status}
                  />
                </div>

                <p className="mt-2 text-sm text-amber-700">
                  Không thể lập thêm phiếu sửa chữa
                  khi phiếu hiện tại chưa kết thúc
                  hoặc chưa được hủy.
                </p>

                <Link
                  href={`/repairs/${existingTicket.id}`}
                  className="mt-3 inline-flex text-sm font-medium text-blue-600 hover:text-blue-800 hover:underline"
                  onClick={onLeave}
                >
                  Xem phiếu sửa chữa hiện tại
                </Link>
              </div>
            </div>
          </div>
        )}

        <RepairField
          label="Hiện tượng"
          htmlFor="repair-create-description"
          required
          error={errors.description}
        >
          <textarea
            id="repair-create-description"
            rows={4}
            maxLength={2000}
            className={`${inputClass(
              errors.description
            )} min-h-28 resize-y`}
            placeholder="Mô tả sự cố hoặc bất thường của thiết bị..."
            value={values.description}
            disabled={isSaving}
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

        <div className="grid gap-5 md:grid-cols-2">
          <RepairField
            label="Thời điểm phát hiện"
            htmlFor="repair-create-detected-at"
            required
          >
            <DateTimePicker
              id="repair-create-detected-at"
              value={values.detectedAt}
              onChange={changeDetectedAt}
              error={errors.detectedAt}
              disabled={isSaving}
              clearable
              disableFuture
            />
          </RepairField>

          <RepairField
            label="Mức ưu tiên"
            htmlFor="repair-create-priority"
            required
            error={errors.priority}
          >
            <select
              id="repair-create-priority"
              className={inputClass(
                errors.priority
              )}
              value={values.priority}
              disabled={isSaving}
              onChange={(event) =>
                updateField(
                  "priority",
                  event.target.value as RepairPriority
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
        </div>

        <RepairField
          label="Người báo"
          htmlFor="repair-create-reporter"
          error={errors.reporterName}
        >
          <input
            id="repair-create-reporter"
            type="text"
            maxLength={200}
            className={inputClass(
              errors.reporterName
            )}
            placeholder="Nhập tên người báo sự cố (nếu có)..."
            value={values.reporterName}
            disabled={isSaving}
            onChange={(event) =>
              updateField(
                "reporterName",
                event.target.value
              )
            }
          />
        </RepairField>

        {isManager && (
          <RepairField
            label="Người thực hiện (tùy chọn — nhập ID NVKT)"
            htmlFor="repair-create-assignee"
            error={errors.assigneeId}
          >
            <input
              id="repair-create-assignee"
              type="text"
              inputMode="numeric"
              className={inputClass(
                errors.assigneeId
              )}
              value={values.assigneeId}
              disabled={isSaving}
              placeholder="Để trống nếu chưa phân công, hoặc nhập users.id của NVKT (VD: 14)"
              onChange={(event) =>
                updateField(
                  "assigneeId",
                  event.target.value
                )
              }
            />

            {access.technicians.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {access.technicians.map((user) => (
                  <button
                    key={user.id}
                    type="button"
                    disabled={isSaving}
                    onClick={() =>
                      updateField("assigneeId", user.id)
                    }
                    className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                      values.assigneeId === user.id
                        ? "border-blue-500 bg-blue-50 font-medium text-blue-700"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50"
                    }`}
                  >
                    #{user.id} · {user.name}
                  </button>
                ))}
              </div>
            )}

            <p className="text-xs text-slate-500">
              Có thể phân công ngay hoặc để phân công sau khi lập phiếu. Backend sẽ
              xác minh quyền và phạm vi của NVKT được chọn.
            </p>
          </RepairField>
        )}

        {selectedAsset &&
          !existingTicket &&
          previousTickets.length > 0 && (
            <RepairField
              label="Phiếu sửa chữa trước đó"
              htmlFor="repair-create-previous"
              error={errors.previousRepairId}
            >
              <select
                id="repair-create-previous"
                className={inputClass(
                  errors.previousRepairId
                )}
                value={values.previousRepairId}
                disabled={isSaving}
                onChange={(event) =>
                  updateField(
                    "previousRepairId",
                    event.target.value
                  )
                }
              >
                <option value="">
                  Không liên kết
                </option>

                {previousTickets.map(
                  (ticket) => (
                    <option
                      key={ticket.id}
                      value={ticket.id}
                    >
                      {ticket.repairCode} -{" "}
                      {ticket.description}
                    </option>
                  )
                )}
              </select>

              <p className="text-xs text-slate-500">
                Chọn phiếu trước nếu đây là
                đợt sự cố tái phát của cùng tài sản.
              </p>
            </RepairField>
          )}

        {isTechnician && startBlockReason && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            <AlertCircle
              size={18}
              className="mt-0.5 shrink-0"
            />

            <div>
              <p className="font-medium">
                Chưa thể bắt đầu sửa chữa
              </p>

              <p className="mt-1">
                {startBlockReason}
              </p>

              <p className="mt-1">
                Bạn vẫn có thể lập phiếu chờ xử lý.
              </p>
            </div>
          </div>
        )}

        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          {isTechnician
            ? "Bạn có thể lưu phiếu chờ xử lý hoặc tạo và bắt đầu sửa chữa ngay."
            : "Phiếu sau khi lập sẽ ở trạng thái Chờ xử lý, kể cả khi đã phân công người thực hiện."}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {isSaving ? (
          <button
            type="button"
            className={secondary}
            disabled
          >
            Hủy
          </button>
        ) : (
          <Link
            href="/repairs"
            className={secondary}
            onClick={onLeave}
          >
            Hủy
          </Link>
        )}

        <button
          type="submit"
          className={
            isTechnician
              ? secondary
              : primary
          }
          disabled={cannotSave}
        >
          {savingMode === "WAIT" && (
            <Loader2
              size={16}
              className="animate-spin"
            />
          )}

          {savingMode === "WAIT"
            ? "Đang lưu..."
            : isTechnician
              ? "Lưu chờ xử lý"
              : "Lập phiếu"}
        </button>

        {isTechnician && (
          <button
            type="button"
            className={primary}
            disabled={
              cannotSave ||
              Boolean(startBlockReason)
            }
            title={
              startBlockReason || undefined
            }
            onClick={() =>
              void handleCreate("START")
            }
          >
            {savingMode === "START" && (
              <Loader2
                size={16}
                className="animate-spin"
              />
            )}

            {savingMode === "START"
              ? "Đang tạo phiếu..."
              : "Tạo và bắt đầu"}
          </button>
        )}
      </div>
    </form>
  );
}

function RepairCreateContent() {
  const searchParams = useSearchParams();
  const initialAssetId = searchParams.get("assetId") ?? "";
  const initialDescription = searchParams.get("description") ?? "";
  const access = useRepairAccess();

  const [previewError, setPreviewError] =
    useState("");

  const [formVersion, setFormVersion] =
    useState(0);

  const hasOpenedRef = useRef(false);

  useEffect(() => {
    if (!hasOpenedRef.current) {
      hasOpenedRef.current = true;
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      setFormVersion(
        (current) => current + 1
      );

      setPreviewError("");
    });

    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, []);

  function resetCreateForm() {
    setFormVersion(
      (current) => current + 1
    );

    setPreviewError("");
  }

  return (
    <div className="space-y-5 pb-8">
      <RepairHeader
        title="Lập phiếu sửa chữa"
        description="Ghi nhận sự cố hoặc bất thường của thiết bị"
        action={
          <Link
            href="/repairs"
            className={secondary}
            onClick={resetCreateForm}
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
      ) : !access.canCreate ? (
        <section className={`${card} space-y-4`}>
          <RepairErrorMessage
            message="Bạn không có quyền lập phiếu sửa chữa."
          />

          <Link
            href="/repairs"
            className={secondary}
            onClick={resetCreateForm}
          >
            <ArrowLeft size={16} />

            Về danh sách
          </Link>
        </section>
      ) : (
        <RepairCreateForm
          key={`${access.actorId}-${initialAssetId}-${formVersion}`}
          access={access}
          initialAssetId={initialAssetId}
          initialDescription={initialDescription}
          onLeave={resetCreateForm}
        />
      )}
    </div>
  );
}

export default function RepairCreatePage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-center text-sm text-slate-500">
          Đang tải biểu mẫu lập phiếu sửa chữa...
        </div>
      }
    >
      <AssetLayout>
        <RepairCreateContent />
      </AssetLayout>
    </Suspense>
  );
}