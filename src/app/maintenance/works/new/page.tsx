"use client";

import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";
import DateTimePicker from "@/components/DateTimePicker";

import { fetchAssetsList } from "@/lib/api/assets";
import {
  createConditionWorkApi,
  createMaintenanceInspectionApi,
  fetchMaintenanceAssets,
  generateMaintenanceRequestKey,
  toApiChecklist,
  type MaintenanceInspectionFinding,
} from "@/lib/api/maintenance";
import { emitNotificationsChanged } from "@/lib/api/notifications";

import {
  type MaintenanceChecklistItem,
} from "@/components/maintenance/demoData";

import { maintenanceToday } from "@/components/maintenance/maintenanceCatalog";

import {
  card,
  input,
  primary,
  secondary,
  useAccess,
  Header,
  Field,
  ReadField,
  RealAssetSelect,
  RealAssetInformation,
  ErrorMessage,
  SuccessMessage,
  errorText,
  type RealAssetOption,
} from "@/components/maintenance/MaintenanceCommon";

import { ChecklistEditor } from "@/components/maintenance/ChecklistEditor";

type FieldErrors = Partial<
  Record<
    "assetId" | "observedAt" | "observation" | "finding" | "dueDate" | "reason" | "checklist",
    string
  >
>;

function getVietnamDateTimeInput() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());

  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value || "00";

  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

function getFieldClass(hasError: boolean) {
  return hasError
    ? `${input} !border-red-500 focus:!border-red-500 focus:!ring-red-100`
    : input;
}

function CreateConditionWorkScreen() {
  const router = useRouter();
  const access = useAccess();

  const canCreateInspection = access.hasPermission("maintenance.inspection.create");
  const canCreateWork = access.hasPermission("maintenance.work.create");
  const canReadMaintenance = access.hasPermission("maintenance.read");
  const canReadAsset = access.hasPermission("asset.read");
  const canReadWorks = access.hasPermission("maintenance.work.read");

  const [assetId, setAssetId] = useState("");
  const [observedAt, setObservedAt] = useState(getVietnamDateTimeInput);
  const [observation, setObservation] = useState("");
  const [finding, setFinding] = useState<MaintenanceInspectionFinding>("MAINTENANCE_NEEDED");
  const [dueDate, setDueDate] = useState(maintenanceToday);
  const [reason, setReason] = useState("");
  const [checklist, setChecklist] = useState<MaintenanceChecklistItem[]>([]);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [createdInspectionId, setCreatedInspectionId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [submitNowMs, setSubmitNowMs] = useState<number | null>(null);

  // Giữ khóa idempotency ổn định cho cùng payload khi retry lỗi mạng
  const inspectionKeyRef = useRef<string>(generateMaintenanceRequestKey("insp"));
  const workKeyRef = useRef<string>(generateMaintenanceRequestKey("cwork"));

  const shouldLoadAssets =
    access.isAuthenticated && canCreateInspection && (canReadMaintenance || canReadAsset);
  const assetsKey = `${canReadMaintenance}:${canReadAsset}`;
  const [assetsState, setAssetsState] = useState<{
    key: string;
    options: RealAssetOption[];
    error: string;
  }>({ key: "", options: [], error: "" });

  const loadingAssets = shouldLoadAssets && assetsState.key !== assetsKey;
  const assetOptions = assetsState.key === assetsKey ? assetsState.options : [];
  const assetsLoadError = assetsState.key === assetsKey ? assetsState.error : "";

  useEffect(() => {
    if (!shouldLoadAssets) return;

    const controller = new AbortController();
    let active = true;

    async function loadAssets() {
      try {
        if (canReadAsset) {
          const assets = await fetchAssetsList();
          if (!active) return;
          setAssetsState({
            key: assetsKey,
            options: assets
              .filter((asset) => asset.lifecycle_status !== "RETIRED")
              .map((asset) => ({
                id: asset.id,
                code: asset.asset_code,
                name: asset.asset_name,
              })),
            error: "",
          });
        } else if (canReadMaintenance) {
          const res = await fetchMaintenanceAssets(
            { page: 1, limit: 100 },
            controller.signal
          );
          if (!active) return;
          setAssetsState({
            key: assetsKey,
            options: res.data.map((row) => ({
              id: row.assetId,
              code: row.asset?.assetCode || `TS-${row.assetId}`,
              name: row.asset?.assetName || `Tài sản #${row.assetId}`,
            })),
            error: "",
          });
        }
      } catch (caughtError) {
        if (!active || controller.signal.aborted) return;
        setAssetsState({
          key: assetsKey,
          options: [],
          error: errorText(caughtError),
        });
      }
    }

    void loadAssets();

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoadAssets, assetsKey, canReadAsset, canReadMaintenance]);

  const needsMaintenance = finding === "MAINTENANCE_NEEDED";
  const allowed =
    canCreateInspection && (!needsMaintenance || canCreateWork);

  function resetKeysOnEdit() {
    inspectionKeyRef.current = generateMaintenanceRequestKey("insp");
    workKeyRef.current = generateMaintenanceRequestKey("cwork");
    setError("");
    setSuccess("");
    setCreatedInspectionId(null);
  }

  function validate(referenceNowMs: number | null): FieldErrors {
    const errors: FieldErrors = {};

    if (!assetId) {
      errors.assetId = "Vui lòng chọn tài sản cần kiểm tra.";
    }

    if (!observedAt) {
      errors.observedAt = "Vui lòng chọn thời điểm kiểm tra.";
    } else {
      const time = Date.parse(`${observedAt}:00+07:00`);
      if (!Number.isFinite(time)) {
        errors.observedAt = "Thời điểm kiểm tra không hợp lệ.";
      } else if (referenceNowMs !== null && time > referenceNowMs) {
        errors.observedAt = "Thời điểm kiểm tra không được nằm trong tương lai.";
      }
    }

    if (!observation.trim()) {
      errors.observation = "Vui lòng nhập nội dung quan sát / kiểm tra.";
    }

    if (needsMaintenance) {
      if (!dueDate) {
        errors.dueDate = "Vui lòng chọn hạn hoàn thành công việc.";
      }
      if (!reason.trim()) {
        errors.reason = "Vui lòng nhập lý do tạo công việc phát sinh.";
      }
      if (checklist.length === 0) {
        errors.checklist = "Vui lòng thêm ít nhất một hạng mục bảo trì.";
      } else if (checklist.some((item) => !item.name.trim())) {
        errors.checklist = "Nội dung hạng mục bảo trì không được để trống.";
      }
    }

    return errors;
  }

  const fieldErrors = hasAttemptedSubmit ? validate(submitNowMs) : {};

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!allowed || saving) return;

    const nowMs = Date.now();
    setSubmitNowMs(nowMs);
    setHasAttemptedSubmit(true);
    setError("");
    setSuccess("");

    const errors = validate(nowMs);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    try {
      const observedIso = `${observedAt.length === 16 ? `${observedAt}:00` : observedAt}+07:00`;

      const inspection = await createMaintenanceInspectionApi({
        assetId,
        observedAt: observedIso,
        observation: observation.trim(),
        finding,
        requestKey: inspectionKeyRef.current,
      });

      if (finding === "MAINTENANCE_NEEDED") {
        const work = await createConditionWorkApi({
          inspectionId: inspection.id,
          dueDate,
          checklist: toApiChecklist(checklist),
          reason: reason.trim(),
          requestKey: workKeyRef.current,
        });

        if (canReadWorks) {
          router.replace(`/maintenance/works/${encodeURIComponent(work.id)}`);
        } else {
          setCreatedInspectionId(inspection.id);
          setSuccess(
            `Đã ghi nhận kiểm tra #${inspection.id} và tạo công việc phát sinh ${work.workCode}.`
          );
        }
        return;
      }

      if (finding === "REPAIR_NEEDED") {
        emitNotificationsChanged();
        setCreatedInspectionId(inspection.id);
        setSuccess(
          "Đã ghi nhận phát hiện hư hỏng (chờ tiếp nhận sửa chữa FR-07). Không tự tạo công việc bảo trì."
        );
      } else {
        setCreatedInspectionId(inspection.id);
        setSuccess("Đã ghi nhận kết quả kiểm tra tình trạng (không cần xử lý thêm).");
      }
    } catch (caughtError) {
      setError(errorText(caughtError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5 pb-8">
      <Header
        title="Kiểm tra tình trạng & Tạo việc phát sinh"
        description="Ghi nhận quan sát thực tế tại hiện trường (POST /inspections) và tạo công việc bảo trì phát sinh (POST /works)"
        back="/maintenance"
      />

      {!allowed && (
        <ErrorMessage
          message={
            !canCreateInspection
              ? "Tài khoản hiện tại không có quyền maintenance.inspection.create."
              : "Tài khoản cần có thêm quyền maintenance.work.create để tạo công việc bảo trì phát sinh."
          }
        />
      )}

      {assetsLoadError && (
        <ErrorMessage message={`Không thể tải danh sách tài sản: ${assetsLoadError}`} />
      )}

      <SuccessMessage message={success} />

      {createdInspectionId && canReadWorks && (
        <div>
          <Link
            href={`/maintenance/inspections/${encodeURIComponent(createdInspectionId)}`}
            className={secondary}
          >
            Xem chi tiết bản ghi kiểm tra #{createdInspectionId}
          </Link>
        </div>
      )}

      <form noValidate onSubmit={handleSubmit} className="space-y-5">
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <section className={`${card} space-y-5`}>
            <h2 className="font-semibold text-slate-900">
              1. Thông tin kiểm tra tình trạng
            </h2>

            <Field label="Tài sản kiểm tra" required>
              <RealAssetSelect
                value={assetId}
                options={assetOptions}
                loading={loadingAssets}
                disabled={!canCreateInspection || saving}
                onChange={(val) => {
                  setAssetId(val);
                  resetKeysOnEdit();
                }}
              />
              {fieldErrors.assetId && (
                <p role="alert" className="text-xs font-medium text-red-600">
                  {fieldErrors.assetId}
                </p>
              )}
            </Field>

            {assetId && (
              <RealAssetInformation
                assetId={assetId}
                canReadAsset={canReadAsset}
              />
            )}

            <Field label="Thời điểm quan sát (UTC+7)" required>
              <DateTimePicker
                id="inspection-observed-at"
                value={observedAt}
                onChange={(val) => {
                  setObservedAt(val);
                  resetKeysOnEdit();
                }}
                disabled={!canCreateInspection || saving}
                error={fieldErrors.observedAt}
              />
            </Field>

            <Field label="Nội dung quan sát thực tế" required>
              <textarea
                rows={4}
                maxLength={10000}
                className={getFieldClass(Boolean(fieldErrors.observation))}
                value={observation}
                disabled={!canCreateInspection || saving}
                placeholder="Mô tả dấu hiệu, hiện tượng quan sát được..."
                onChange={(event) => {
                  setObservation(event.target.value);
                  resetKeysOnEdit();
                }}
              />
              {fieldErrors.observation && (
                <p role="alert" className="text-xs font-medium text-red-600">
                  {fieldErrors.observation}
                </p>
              )}
            </Field>

            <Field label="Kết luận kiểm tra" required>
              <select
                className={input}
                value={finding}
                disabled={!canCreateInspection || saving}
                onChange={(event) => {
                  setFinding(event.target.value as MaintenanceInspectionFinding);
                  resetKeysOnEdit();
                }}
              >
                <option value="MAINTENANCE_NEEDED">
                  Cần bảo dưỡng / tạo công việc bảo trì phát sinh (MAINTENANCE_NEEDED)
                </option>
                <option value="REPAIR_NEEDED">
                  Phát hiện hư hỏng — chuyển quy trình sửa chữa FR-07 (REPAIR_NEEDED)
                </option>
                <option value="NO_ACTION">
                  Bình thường — chỉ lưu lịch sử kiểm tra (NO_ACTION)
                </option>
              </select>
            </Field>

            <ReadField label="Người ghi nhận" value={access.actor} />
          </section>

          {needsMaintenance ? (
            <div className="space-y-5">
              <section className={`${card} space-y-4`}>
                <h2 className="font-semibold text-slate-900">
                  2. Thông tin công việc bảo trì phát sinh
                </h2>

                <Field label="Hạn hoàn thành công việc" required>
                  <DateTimePicker
                    id="condition-work-due-date"
                    value={dueDate}
                    onChange={(val) => {
                      setDueDate(val);
                      resetKeysOnEdit();
                    }}
                    disabled={!allowed || saving}
                    error={fieldErrors.dueDate}
                    dateOnly
                    clearable
                  />
                </Field>

                <Field label="Lý do tạo công việc phát sinh" required>
                  <textarea
                    rows={3}
                    maxLength={2000}
                    className={getFieldClass(Boolean(fieldErrors.reason))}
                    value={reason}
                    disabled={!allowed || saving}
                    placeholder="VD: Vệ sinh ống kính camera bị mờ do bụi..."
                    onChange={(event) => {
                      setReason(event.target.value);
                      resetKeysOnEdit();
                    }}
                  />
                  {fieldErrors.reason && (
                    <p role="alert" className="text-xs font-medium text-red-600">
                      {fieldErrors.reason}
                    </p>
                  )}
                </Field>
              </section>

              <div className="space-y-1">
                <ChecklistEditor
                  items={checklist}
                  disabled={!allowed || saving}
                  onChange={(items) => {
                    setChecklist(items);
                    resetKeysOnEdit();
                  }}
                />
                {fieldErrors.checklist && (
                  <p role="alert" className="text-xs font-medium text-red-600">
                    {fieldErrors.checklist}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <section className={`${card} space-y-3`}>
              <h2 className="font-semibold text-slate-900">
                {finding === "REPAIR_NEEDED"
                  ? "Chuyển phát hiện sang sửa chữa (FR-07)"
                  : "Chỉ lưu bản ghi kiểm tra"}
              </h2>
              <p className="text-sm leading-6 text-slate-600">
                {finding === "REPAIR_NEEDED"
                  ? "Hệ thống sẽ lưu phát hiện hư hỏng với trạng thái chờ tiếp nhận sửa chữa (repairHandoffStatus = UNAVAILABLE), phát thông báo NT-BT-08 khi bật cấu hình, và không tự tạo công việc bảo trì."
                  : "Hệ thống sẽ chỉ lưu bản ghi kiểm tra tình trạng mà không tạo công việc bảo trì phát sinh."}
              </p>
            </section>
          )}
        </div>

        <ErrorMessage message={error} />

        <div className="flex justify-end gap-3">
          <Link href="/maintenance" className={secondary}>
            Hủy
          </Link>

          <button type="submit" className={primary} disabled={!allowed || saving}>
            {saving
              ? "Đang lưu..."
              : needsMaintenance
                ? "Lưu kiểm tra & Tạo công việc"
                : "Lưu bản ghi kiểm tra"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function NewConditionWorkPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-center text-sm text-slate-500">
          Đang tải biểu mẫu kiểm tra tình trạng...
        </div>
      }
    >
      <AssetLayout>
        <CreateConditionWorkScreen />
      </AssetLayout>
    </Suspense>
  );
}
