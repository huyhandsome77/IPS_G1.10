"use client";

import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import Link from "next/link";
import { useParams } from "next/navigation";

import { ArrowLeft } from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import DateTimePicker from "@/components/DateTimePicker";

import {
  fetchMaintenanceWorkDetail,
  fetchWorkResultHistory,
  generateMaintenanceRequestKey,
  MaintenanceApiError,
  recordMaintenanceResultApi,
  type MaintenanceConditionStatus,
  type MaintenanceResultHistoryDto,
  type MaintenanceResultItemApiDto,
  type MaintenanceResultOutcome,
  type MaintenanceWorkDetailDto,
  type RecordResultPayload,
  type ResultResolutionInput,
} from "@/lib/api/maintenance";
import { emitNotificationsChanged } from "@/lib/api/notifications";

import { formatMaintenanceDate } from "@/components/maintenance/demoData";

import {
  card,
  ErrorMessage,
  Field,
  Header,
  input,
  LoadingPanel,
  primary,
  ReadField,
  secondary,
  SuccessMessage,
  errorText,
  useAccess,
} from "@/components/maintenance/MaintenanceCommon";

type ItemDraft = {
  completed: boolean;
  measurement: string;
  note: string;
};

type ResolutionDraft = {
  include: boolean;
  disposition: "PARTIAL" | "RESOLVED";
  evidence: string;
  remaining: string;
};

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

function RecordResultScreen() {
  const params = useParams<{ id: string }>();
  const workId = params.id;

  const access = useAccess();
  const canRead = access.hasPermission("maintenance.work.read");
  const canCreateResult = access.hasPermission("maintenance.result.create");
  const canUpdateCondition = access.hasPermission("maintenance.condition.update");
  const canReadAsset = access.hasPermission("asset.read");

  const shouldLoad = access.isAuthenticated && canRead;
  const loadKey = `${workId}:${canReadAsset}`;
  const [loadState, setLoadState] = useState<{
    key: string;
    work: MaintenanceWorkDetailDto | null;
    openResults: MaintenanceResultHistoryDto[];
    notFound: boolean;
    error: string;
  }>({ key: "", work: null, openResults: [], notFound: false, error: "" });

  const loading = shouldLoad && loadState.key !== loadKey;
  const work = loadState.work && loadState.work.id === workId ? loadState.work : null;
  const openResults = loadState.key === loadKey ? loadState.openResults : [];
  const notFound = loadState.key === loadKey && loadState.notFound;
  const loadError = loadState.key === loadKey ? loadState.error : "";

  const [performedAt, setPerformedAt] = useState(getVietnamDateTimeInput);
  const [outcome, setOutcome] = useState<MaintenanceResultOutcome>("PASSED");
  const [content, setContent] = useState("");
  const [outstanding, setOutstanding] = useState("");
  const [defectDescription, setDefectDescription] = useState("");
  const [conditionAfter, setConditionAfter] = useState<MaintenanceConditionStatus>("GOOD");
  const [updateAssetCondition, setUpdateAssetCondition] = useState(false);
  const [conditionEvidence, setConditionEvidence] = useState("");
  const [itemsDraft, setItemsDraft] = useState<Record<string, ItemDraft>>({});
  const [resolutionsDraft, setResolutionsDraft] = useState<Record<string, ResolutionDraft>>({});

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [savedResultId, setSavedResultId] = useState<string | null>(null);

  // Giữ nguyên Idempotency-Key khi retry cùng payload sau lỗi mạng (section 3 & 8)
  const idempotencyKeyRef = useRef<string>(generateMaintenanceRequestKey("res"));

  useEffect(() => {
    if (!shouldLoad) return;

    const controller = new AbortController();
    let active = true;

    Promise.all([
      fetchMaintenanceWorkDetail(
        workId,
        { auditLimit: 1, include: canReadAsset ? "asset" : undefined },
        controller.signal
      ),
      fetchWorkResultHistory(workId, { page: 1, limit: 50 }, controller.signal),
    ])
      .then(([detail, history]) => {
        if (!active) return;
        const unresolved = history.data.filter(
          (r) =>
            (r.outcome === "FOLLOW_UP" || r.outcome === "REPAIR_REQUIRED") &&
            !r.resolvedByResultId
        );
        setLoadState({
          key: loadKey,
          work: detail,
          openResults: unresolved,
          notFound: false,
          error: "",
        });
      })
      .catch((caughtError) => {
        if (!active || controller.signal.aborted) return;
        if (
          caughtError instanceof MaintenanceApiError &&
          caughtError.status === 404
        ) {
          setLoadState({
            key: loadKey,
            work: null,
            openResults: [],
            notFound: true,
            error: "",
          });
        } else {
          setLoadState({
            key: loadKey,
            work: null,
            openResults: [],
            notFound: false,
            error: errorText(caughtError),
          });
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoad, loadKey, workId, canReadAsset]);

  function markEdited() {
    idempotencyKeyRef.current = generateMaintenanceRequestKey("res");
    setError("");
    setSuccess("");
    setSavedResultId(null);
  }

  if (!canCreateResult) {
    return (
      <section className={`${card} space-y-4`}>
        <ErrorMessage message="Tài khoản không có quyền maintenance.result.create để ghi nhận kết quả bảo trì." />
        <Link href={`/maintenance/works/${encodeURIComponent(workId)}`} className={secondary}>
          <ArrowLeft size={16} />
          Quay lại chi tiết công việc
        </Link>
      </section>
    );
  }

  if (loading && !work) {
    return <LoadingPanel message="Đang tải thông tin công việc bảo trì..." />;
  }

  if (notFound || !work) {
    return (
      <section className={`${card} space-y-4`}>
        <ErrorMessage
          message={
            loadError ||
            "Không tìm thấy công việc bảo trì hoặc công việc nằm ngoài phạm vi."
          }
        />
        <Link href="/maintenance" className={secondary}>
          <ArrowLeft size={16} />
          Quay lại danh sách
        </Link>
      </section>
    );
  }

  const currentUserId = access.session?.user.id ?? null;
  const isAssignee = Boolean(currentUserId && work.assignedTo === currentUserId);
  const canSubmit = work.status === "IN_PROGRESS" && isAssignee && !saving;

  function getItemDraft(key: string): ItemDraft {
    return (
      itemsDraft[key] ?? {
        completed: true,
        measurement: "",
        note: "",
      }
    );
  }

  function updateItem(key: string, patch: Partial<ItemDraft>) {
    setItemsDraft((prev) => ({
      ...prev,
      [key]: { ...getItemDraft(key), ...patch },
    }));
    markEdited();
  }

  function getResolutionDraft(resultId: string): ResolutionDraft {
    return (
      resolutionsDraft[resultId] ?? {
        include: false,
        disposition: "RESOLVED",
        evidence: "",
        remaining: "",
      }
    );
  }

  function updateResolution(resultId: string, patch: Partial<ResolutionDraft>) {
    setResolutionsDraft((prev) => ({
      ...prev,
      [resultId]: { ...getResolutionDraft(resultId), ...patch },
    }));
    markEdited();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!work || !canSubmit) return;

    setError("");
    setSuccess("");

    const performedIso = `${performedAt.length === 16 ? `${performedAt}:00` : performedAt}+07:00`;
    if (!Number.isFinite(Date.parse(performedIso))) {
      setError("Thời điểm thực hiện không hợp lệ.");
      return;
    }

    let payload: RecordResultPayload;

    if (outcome === "REPAIR_REQUIRED") {
      if (!defectDescription.trim()) {
        setError("Vui lòng nhập mô tả phát hiện hư hỏng.");
        return;
      }

      payload = {
        outcome: "REPAIR_REQUIRED",
        expectedWorkVersion: work.version,
        performedAt: performedIso,
        defectDescription: defectDescription.trim(),
        ...(content.trim() ? { content: content.trim() } : {}),
        ...(outstanding.trim() ? { outstanding: outstanding.trim() } : {}),
      };
    } else {
      if (!content.trim()) {
        setError("Vui lòng nhập nội dung bảo trì đã thực hiện.");
        return;
      }

      if (outcome === "FOLLOW_UP" && !outstanding.trim()) {
        setError("Kết quả Cần bổ sung bắt buộc nhập nội dung tồn tại cần theo dõi.");
        return;
      }

      if (updateAssetCondition && !conditionEvidence.trim()) {
        setError("Cập nhật tình trạng kỹ thuật tài sản bắt buộc nhập căn cứ kiểm tra.");
        return;
      }

      const items: MaintenanceResultItemApiDto[] = [];
      for (const c of work.checklist) {
        const draft = getItemDraft(c.key);
        if (outcome === "PASSED" && c.required && !draft.completed) {
          setError(`Hạng mục bắt buộc "${c.label}" phải được hoàn tất khi chọn Đạt yêu cầu.`);
          return;
        }
        if (
          (draft.completed || outcome === "PASSED") &&
          c.measurementRequired &&
          !draft.measurement.trim()
        ) {
          setError(`Hạng mục "${c.label}" yêu cầu nhập chỉ số đo.`);
          return;
        }

        const rawMeas = draft.measurement.trim();
        const numericMeas =
          rawMeas && /^-?\d+(\.\d+)?$/.test(rawMeas) ? Number(rawMeas) : undefined;

        items.push({
          key: c.key,
          completed: draft.completed,
          ...(rawMeas
            ? {
                measurement:
                  numericMeas !== undefined && Number.isFinite(numericMeas)
                    ? numericMeas
                    : rawMeas,
              }
            : {}),
          ...(draft.note.trim() ? { note: draft.note.trim() } : {}),
        });
      }

      const resolutions: ResultResolutionInput[] = [];
      for (const openRes of openResults) {
        const rDraft = getResolutionDraft(openRes.id);
        if (!rDraft.include) continue;
        if (!rDraft.evidence.trim()) {
          setError(`Vui lòng nhập căn cứ xử lý cho tồn tại ${openRes.resultCode}.`);
          return;
        }
        if (rDraft.disposition === "PARTIAL" && !rDraft.remaining.trim()) {
          setError(`Cần nhập phần còn lại khi đánh dấu PARTIAL cho ${openRes.resultCode}.`);
          return;
        }
        resolutions.push({
          sourceResultId: openRes.id,
          disposition: rDraft.disposition,
          evidence: rDraft.evidence.trim(),
          ...(rDraft.disposition === "PARTIAL"
            ? { remaining: rDraft.remaining.trim() }
            : {}),
        });
      }

      payload = {
        outcome,
        expectedWorkVersion: work.version,
        performedAt: performedIso,
        content: content.trim(),
        items,
        conditionAfter,
        updateAssetCondition: canUpdateCondition && updateAssetCondition,
        ...(canUpdateCondition && updateAssetCondition
          ? { conditionEvidence: conditionEvidence.trim() }
          : {}),
        ...(outcome === "FOLLOW_UP" ? { outstanding: outstanding.trim() } : {}),
        resolutions,
      };
    }

    setSaving(true);
    try {
      const saved = await recordMaintenanceResultApi(
        work.id,
        idempotencyKeyRef.current,
        payload
      );

      emitNotificationsChanged();
      setSavedResultId(saved.id);

      if (saved.outcome === "REPAIR_REQUIRED") {
        setSuccess(
          "Đã ghi nhận hư hỏng, chờ tiếp nhận sửa chữa. Công việc giữ trạng thái Đang thực hiện và đã lưu dấu vết bất biến."
        );
      } else if (saved.outcome === "PASSED") {
        setSuccess(
          "Ghi nhận kết quả Đạt yêu cầu thành công. Công việc (và kỳ định kỳ liên quan) đã chuyển Hoàn thành."
        );
      } else {
        setSuccess(
          "Ghi nhận kết quả Cần bổ sung thành công. Công việc tiếp tục giữ trạng thái Đang thực hiện."
        );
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
        title={`Ghi nhận kết quả — ${work.workCode}`}
        description="Gửi kết quả bảo trì bất biến kèm Idempotency-Key chống gửi trùng"
        back={`/maintenance/works/${encodeURIComponent(work.id)}`}
      />

      {!isAssignee && (
        <ErrorMessage message="Chỉ nhân viên kỹ thuật đang được phân công mới có quyền ghi nhận kết quả cho công việc này." />
      )}

      {work.status !== "IN_PROGRESS" && (
        <ErrorMessage
          message={`Công việc đang ở trạng thái ${work.status}. Chỉ công việc Đang thực hiện (IN_PROGRESS) mới có thể ghi nhận kết quả.`}
        />
      )}

      <SuccessMessage message={success} />

      {savedResultId && (
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/maintenance/results/${encodeURIComponent(savedResultId)}`}
            className={primary}
          >
            Xem chi tiết bản ghi kết quả
          </Link>
          <Link
            href={`/maintenance/works/${encodeURIComponent(work.id)}`}
            className={secondary}
          >
            Quay lại công việc
          </Link>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <section className={`${card} space-y-4`}>
          <div className="grid gap-4 sm:grid-cols-3">
            <ReadField label="Công việc" value={work.workCode} />
            <ReadField
              label="Hạn thực hiện"
              value={formatMaintenanceDate(work.dueDate)}
            />
            <ReadField label="Work version" value={`v${work.version}`} />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Thời điểm thực hiện (UTC+7)" required>
              <DateTimePicker
                id="result-performed-at"
                value={performedAt}
                onChange={(val) => {
                  setPerformedAt(val);
                  markEdited();
                }}
                disabled={!canSubmit}
              />
            </Field>

            <Field label="Kết quả đánh giá" required>
              <select
                className={input}
                value={outcome}
                disabled={!canSubmit}
                onChange={(event) => {
                  setOutcome(event.target.value as MaintenanceResultOutcome);
                  markEdited();
                }}
              >
                <option value="PASSED">Đạt yêu cầu (PASSED)</option>
                <option value="FOLLOW_UP">
                  Cần theo dõi / thực hiện bổ sung (FOLLOW_UP)
                </option>
                <option value="REPAIR_REQUIRED">
                  Phát hiện hư hỏng cần chuyển sửa chữa FR-07 (REPAIR_REQUIRED)
                </option>
              </select>
            </Field>
          </div>

          {outcome === "REPAIR_REQUIRED" ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                Thao tác này ghi nhận phát hiện hư hỏng (chờ tiếp nhận sửa chữa FR-07),
                giữ công việc ở trạng thái <strong>IN_PROGRESS</strong> và không tự đổi
                tình trạng kỹ thuật tài sản.
              </div>

              <Field label="Mô tả phát hiện hư hỏng" required>
                <textarea
                  rows={4}
                  maxLength={10000}
                  className={input}
                  disabled={!canSubmit}
                  value={defectDescription}
                  placeholder="Mô tả chi tiết lỗi/hư hỏng phát hiện được..."
                  onChange={(event) => {
                    setDefectDescription(event.target.value);
                    markEdited();
                  }}
                />
              </Field>

              <Field label="Ghi chú bổ sung (tùy chọn)">
                <textarea
                  rows={2}
                  maxLength={10000}
                  className={input}
                  disabled={!canSubmit}
                  value={content}
                  placeholder="Nội dung quan sát thêm nếu có..."
                  onChange={(event) => {
                    setContent(event.target.value);
                    markEdited();
                  }}
                />
              </Field>
            </div>
          ) : (
            <div className="space-y-4">
              <Field label="Nội dung bảo trì đã thực hiện" required>
                <textarea
                  rows={3}
                  maxLength={10000}
                  className={input}
                  disabled={!canSubmit}
                  value={content}
                  placeholder="Tóm tắt công việc kiểm tra, vệ sinh, bảo dưỡng đã làm..."
                  onChange={(event) => {
                    setContent(event.target.value);
                    markEdited();
                  }}
                />
              </Field>

              {outcome === "FOLLOW_UP" && (
                <Field label="Nội dung tồn tại / cần thực hiện bổ sung" required>
                  <textarea
                    rows={3}
                    maxLength={10000}
                    className={input}
                    disabled={!canSubmit}
                    value={outstanding}
                    placeholder="Ghi rõ vấn đề còn tồn đọng cần theo dõi..."
                    onChange={(event) => {
                      setOutstanding(event.target.value);
                      markEdited();
                    }}
                  />
                </Field>
              )}

              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Tình trạng kỹ thuật quan sát sau bảo trì" required>
                  <select
                    className={input}
                    value={conditionAfter}
                    disabled={!canSubmit}
                    onChange={(event) => {
                      setConditionAfter(
                        event.target.value as MaintenanceConditionStatus
                      );
                      markEdited();
                    }}
                  >
                    <option value="GOOD">Tốt (GOOD)</option>
                    <option value="DEGRADED">Xuống cấp (DEGRADED)</option>
                    <option value="BROKEN">Hư hỏng (BROKEN)</option>
                    <option value="UNKNOWN">Chưa xác định (UNKNOWN)</option>
                  </select>
                </Field>

                {canUpdateCondition && (
                  <div className="flex items-end pb-2">
                    <label className="flex items-center gap-2 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        checked={updateAssetCondition}
                        disabled={!canSubmit}
                        onChange={(event) => {
                          setUpdateAssetCondition(event.target.checked);
                          markEdited();
                        }}
                      />
                      Đồng thời cập nhật <code>condition_status</code> trên hồ sơ FR-01
                    </label>
                  </div>
                )}
              </div>

              {canUpdateCondition && updateAssetCondition && (
                <Field label="Căn cứ cập nhật tình trạng kỹ thuật" required>
                  <textarea
                    rows={2}
                    maxLength={10000}
                    className={input}
                    disabled={!canSubmit}
                    value={conditionEvidence}
                    placeholder="Nhập căn cứ kiểm tra thực tế để cập nhật hồ sơ tài sản..."
                    onChange={(event) => {
                      setConditionEvidence(event.target.value);
                      markEdited();
                    }}
                  />
                </Field>
              )}
            </div>
          )}
        </section>

        {outcome !== "REPAIR_REQUIRED" && (
          <section className={`${card} space-y-4`}>
            <h2 className="font-semibold text-slate-900">
              Checklist hạng mục bảo trì ({work.checklist.length} mục)
            </h2>

            <div className="space-y-3">
              {work.checklist.map((item, idx) => {
                const draft = getItemDraft(item.key);
                return (
                  <div
                    key={item.key}
                    className="space-y-3 rounded-lg border border-slate-200 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-slate-800">
                        {idx + 1}. {item.label}
                        {item.required && (
                          <span className="ml-1 text-red-500">*</span>
                        )}
                        {item.measurementRequired && (
                          <span className="ml-2 text-xs text-blue-600">
                            (Yêu cầu chỉ số đo)
                          </span>
                        )}
                      </p>

                      <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={draft.completed}
                          disabled={!canSubmit}
                          onChange={(event) =>
                            updateItem(item.key, {
                              completed: event.target.checked,
                            })
                          }
                        />
                        Đã hoàn tất
                      </label>
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                      {item.measurementRequired && (
                        <input
                          className={input}
                          disabled={!canSubmit}
                          value={draft.measurement}
                          placeholder="Chỉ số đo (VD: 12.5 hoặc 42°C)..."
                          onChange={(event) =>
                            updateItem(item.key, {
                              measurement: event.target.value,
                            })
                          }
                        />
                      )}

                      <input
                        className={input}
                        disabled={!canSubmit}
                        value={draft.note}
                        placeholder="Ghi chú hạng mục (tùy chọn)..."
                        onChange={(event) =>
                          updateItem(item.key, { note: event.target.value })
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {outcome !== "REPAIR_REQUIRED" && openResults.length > 0 && (
          <section className={`${card} space-y-4`}>
            <h2 className="font-semibold text-slate-900">
              Xử lý tồn tại từ các lần ghi nhận trước ({openResults.length})
            </h2>

            <div className="space-y-3">
              {openResults.map((openRes) => {
                const draft = getResolutionDraft(openRes.id);
                return (
                  <div
                    key={openRes.id}
                    className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/40 p-4"
                  >
                    <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
                      <input
                        type="checkbox"
                        checked={draft.include}
                        disabled={!canSubmit}
                        onChange={(event) =>
                          updateResolution(openRes.id, {
                            include: event.target.checked,
                          })
                        }
                      />
                      Đính kèm xử lý cho {openRes.resultCode}:{" "}
                      <span className="font-normal text-slate-600">
                        {openRes.outstanding || openRes.defectDescription}
                      </span>
                    </label>

                    {draft.include && (
                      <div className="grid gap-3 md:grid-cols-3">
                        <select
                          className={input}
                          value={draft.disposition}
                          disabled={!canSubmit}
                          onChange={(event) =>
                            updateResolution(openRes.id, {
                              disposition: event.target.value as
                                | "PARTIAL"
                                | "RESOLVED",
                            })
                          }
                        >
                          <option value="RESOLVED">Đã giải quyết dứt điểm (RESOLVED)</option>
                          <option value="PARTIAL">Xử lý một phần (PARTIAL)</option>
                        </select>

                        <input
                          className={input}
                          disabled={!canSubmit}
                          value={draft.evidence}
                          placeholder="Căn cứ xử lý *"
                          onChange={(event) =>
                            updateResolution(openRes.id, {
                              evidence: event.target.value,
                            })
                          }
                        />

                        {draft.disposition === "PARTIAL" && (
                          <input
                            className={input}
                            disabled={!canSubmit}
                            value={draft.remaining}
                            placeholder="Phần còn lại cần tiếp tục *"
                            onChange={(event) =>
                              updateResolution(openRes.id, {
                                remaining: event.target.value,
                              })
                            }
                          />
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <ErrorMessage message={error} />

        <div className="flex justify-end gap-3">
          <Link
            href={`/maintenance/works/${encodeURIComponent(work.id)}`}
            className={secondary}
          >
            Quay lại
          </Link>

          <button type="submit" className={primary} disabled={!canSubmit}>
            {saving ? "Đang lưu kết quả..." : "Lưu kết quả bảo trì"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function NewMaintenanceResultPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-center text-sm text-slate-500">
          Đang tải biểu mẫu ghi nhận kết quả...
        </div>
      }
    >
      <AssetLayout>
        <RecordResultScreen />
      </AssetLayout>
    </Suspense>
  );
}
