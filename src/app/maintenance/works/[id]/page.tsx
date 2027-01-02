"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";

import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  Play,
  RefreshCw,
  RotateCcw,
  XCircle,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import Pagination from "@/components/common/Pagination";
import AssignmentModal from "@/components/maintenance/AssignmentModal";

import {
  cancelMaintenanceWorkApi,
  continueMaintenanceWorkApi,
  createReplacementWorkApi,
  fetchMaintenanceWorkDetail,
  fetchWorkResultHistory,
  fromApiChecklist,
  generateMaintenanceRequestKey,
  MaintenanceApiError,
  startMaintenanceWorkApi,
  type MaintenancePagination,
  type MaintenanceResultHistoryDto,
  type MaintenanceWorkDetailDto,
} from "@/lib/api/maintenance";
import { emitNotificationsChanged } from "@/lib/api/notifications";

import {
  formatMaintenanceDate,
  kindLabels,
  statusLabels,
  statusStyles,
} from "@/components/maintenance/demoData";

import {
  badge,
  card,
  danger,
  Dialog,
  ErrorMessage,
  Field,
  formatMaintenanceDateTime,
  Header,
  input,
  LoadingPanel,
  primary,
  ReadField,
  RealAssetInformation,
  secondary,
  SuccessMessage,
  errorText,
  useAccess,
} from "@/components/maintenance/MaintenanceCommon";

import { ChecklistEditor } from "@/components/maintenance/ChecklistEditor";

const OUTCOME_LABELS: Record<string, string> = {
  PASSED: "Đạt yêu cầu",
  FOLLOW_UP: "Cần theo dõi / bổ sung",
  REPAIR_REQUIRED: "Phát hiện hư hỏng (FR-07)",
};

const OUTCOME_STYLES: Record<string, string> = {
  PASSED: "bg-emerald-50 text-emerald-700",
  FOLLOW_UP: "bg-amber-50 text-amber-700",
  REPAIR_REQUIRED: "bg-rose-50 text-rose-700",
};

const BLOCK_REASON_LABELS: Record<string, string> = {
  REPAIR_STATUS_UNAVAILABLE:
    "Chưa có nguồn xác minh trạng thái sửa chữa (FR-07) — các thao tác Bắt đầu/Tiếp tục/Ghi kết quả kỹ thuật có thể trả 503.",
  REPAIR_OPEN:
    "Tài sản đang có phiếu sửa chữa mở — tạm chặn thực hiện bảo trì.",
  REPAIR_RECHECK_REQUIRED:
    "Cần ghi nhận căn cứ kiểm tra lại (recheckEvidence) sau khi đóng sửa chữa.",
  UNRESOLVED_REPAIR_FINDING:
    "Công việc còn phát hiện hư hỏng chưa được xử lý xong.",
  PLAN_PAUSED: "Kế hoạch bảo trì của kỳ này đang tạm dừng.",
  PLAN_ENDED: "Kế hoạch bảo trì của kỳ này đã kết thúc.",
};

const AUDIT_LABELS: Record<string, string> = {
  CREATE_CONDITION_WORK: "Tạo công việc phát sinh",
  GENERATE_WORK: "Sinh công việc định kỳ",
  ASSIGN_WORK: "Phân công nhân viên kỹ thuật",
  REASSIGN_WORK: "Thay đổi phân công",
  CANCEL_WORK: "Hủy công việc",
  REPLACE_WORK: "Tạo công việc thay thế",
  START_WORK: "Bắt đầu thực hiện",
  CONTINUE_WORK: "Tiếp tục thực hiện sau kiểm tra lại",
  COMPLETE_WORK: "Hoàn thành công việc",
  RESCHEDULE_WORK: "Điều chỉnh lịch công việc",
};

type WorkActionModalType = "CANCEL" | "REPLACE" | "START" | "CONTINUE" | null;

function WorkDetailScreen() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const workId = params.id;

  const access = useAccess();
  const canRead = access.hasPermission("maintenance.work.read");
  const canAssign = access.hasPermission("maintenance.work.assign");
  const canCancel = access.hasPermission("maintenance.work.cancel");
  const canReplace = access.hasPermission("maintenance.work.replace");
  const canExecute = access.hasPermission("maintenance.work.execute");
  const canRecordResult = access.hasPermission("maintenance.result.create");
  const canReadAsset = access.hasPermission("asset.read");
  const canReadRepair = access.hasPermission("repair.read");
  const canCreateRepair = access.hasPermission("repair.create");

  const [auditPage, setAuditPage] = useState(1);
  const [resultPage, setResultPage] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);

  const [notice, setNotice] = useState("");
  const [actionModal, setActionModal] = useState<WorkActionModalType>(null);
  const [actionInput, setActionInput] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionSaving, setActionSaving] = useState(false);

  const replaceKeyRef = useRef<string>(generateMaintenanceRequestKey("rep"));

  const triggerRefresh = useCallback(() => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  const shouldLoad = access.isAuthenticated && canRead;
  const workKey = `${workId}:${auditPage}:${canReadAsset}:${refreshTick}`;
  const [workState, setWorkState] = useState<{
    key: string;
    data: MaintenanceWorkDetailDto | null;
    notFound: boolean;
    error: string;
  }>({ key: "", data: null, notFound: false, error: "" });

  const loading = shouldLoad && workState.key !== workKey;
  const work = workState.data && workState.data.id === workId ? workState.data : null;
  const notFound = workState.key === workKey && workState.notFound;
  const error = workState.key === workKey ? workState.error : "";

  const resultsKey = `${workId}:${resultPage}:${refreshTick}`;
  const [resultsState, setResultsState] = useState<{
    key: string;
    data: MaintenanceResultHistoryDto[];
    pagination: MaintenancePagination;
    error: string;
  }>({
    key: "",
    data: [],
    pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    error: "",
  });

  const resultsLoading = shouldLoad && !notFound && resultsState.key !== resultsKey;
  const results = resultsState.key === resultsKey ? resultsState.data : [];
  const resultsPagination =
    resultsState.key === resultsKey
      ? resultsState.pagination
      : { page: 1, limit: 10, total: 0, totalPages: 0 };
  const resultsError = resultsState.key === resultsKey ? resultsState.error : "";

  useEffect(() => {
    if (!shouldLoad) return;

    const controller = new AbortController();
    let active = true;

    fetchMaintenanceWorkDetail(
      workId,
      {
        auditPage,
        auditLimit: 10,
        include: canReadAsset ? "asset" : undefined,
      },
      controller.signal
    )
      .then((detail) => {
        if (!active) return;
        setWorkState({ key: workKey, data: detail, notFound: false, error: "" });
      })
      .catch((caughtError) => {
        if (!active || controller.signal.aborted) return;
        if (
          caughtError instanceof MaintenanceApiError &&
          caughtError.status === 404
        ) {
          setWorkState({ key: workKey, data: null, notFound: true, error: "" });
        } else {
          setWorkState((prev) => ({
            key: workKey,
            data: prev.data && prev.data.id === workId ? prev.data : null,
            notFound: false,
            error: errorText(caughtError),
          }));
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoad, workKey, workId, auditPage, canReadAsset]);

  useEffect(() => {
    if (!shouldLoad || notFound) return;

    const controller = new AbortController();
    let active = true;

    fetchWorkResultHistory(
      workId,
      { page: resultPage, limit: 10 },
      controller.signal
    )
      .then((res) => {
        if (!active) return;
        setResultsState({
          key: resultsKey,
          data: res.data,
          pagination: res.pagination,
          error: "",
        });
      })
      .catch((caughtError) => {
        if (!active || controller.signal.aborted) return;
        setResultsState({
          key: resultsKey,
          data: [],
          pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
          error: errorText(caughtError),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldLoad, notFound, resultsKey, workId, resultPage]);

  if (!canRead) {
    return (
      <section className={`${card} space-y-4`}>
        <ErrorMessage message="Bạn không có quyền maintenance.work.read để xem chi tiết công việc bảo trì này." />
        <Link href="/maintenance" className={secondary}>
          <ArrowLeft size={16} />
          Quay lại danh sách công việc
        </Link>
      </section>
    );
  }

  if (loading && !work) {
    return <LoadingPanel message="Đang tải chi tiết công việc bảo trì..." />;
  }

  if (notFound) {
    return (
      <section className={card}>
        <h1 className="text-lg font-semibold text-slate-900">
          Không tìm thấy công việc bảo trì
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          Công việc không tồn tại hoặc nằm ngoài phạm vi truy cập của tài khoản hiện tại.
        </p>
        <Link href="/maintenance" className={`${secondary} mt-4`}>
          <ArrowLeft size={16} />
          Quay lại danh sách
        </Link>
      </section>
    );
  }

  if (!work) {
    return (
      <div className="space-y-4">
        <ErrorMessage
          message={error || "Không thể tải chi tiết công việc bảo trì."}
          onRetry={triggerRefresh}
        />
        <Link href="/maintenance" className={secondary}>
          <ArrowLeft size={16} />
          Quay lại danh sách
        </Link>
      </div>
    );
  }

  const currentUserId = access.session?.user.id ?? null;
  const isAssignedToMe = Boolean(currentUserId && work.assignedTo === currentUserId);
  const beforeStart = work.status === "UNASSIGNED" || work.status === "ASSIGNED";
  const canShowAssign = canAssign && beforeStart;
  const canShowCancel = canCancel && beforeStart;
  const canShowReplace =
    canReplace &&
    work.status === "CANCELLED" &&
    work.source === "PERIODIC" &&
    Boolean(work.periodId);
  const canShowStart = canExecute && work.status === "ASSIGNED" && isAssignedToMe;
  const canShowContinue = canExecute && work.status === "IN_PROGRESS" && isAssignedToMe;
  const canShowRecordResult =
    canRecordResult && work.status === "IN_PROGRESS" && isAssignedToMe;

  const assetDisplayName = work.asset
    ? `${work.asset.assetCode} - ${work.asset.assetName}`
    : `Tài sản #${work.assetId}`;

  function openModal(type: WorkActionModalType) {
    setActionModal(type);
    setActionInput("");
    setActionError("");
    if (type === "REPLACE") {
      replaceKeyRef.current = generateMaintenanceRequestKey("rep");
    }
  }

  async function handleActionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!work || !actionModal || actionSaving) return;

    const trimmed = actionInput.trim();
    setActionError("");

    if (
      (actionModal === "CANCEL" ||
        actionModal === "REPLACE" ||
        actionModal === "CONTINUE") &&
      !trimmed
    ) {
      setActionError(
        actionModal === "CONTINUE"
          ? "Vui lòng nhập căn cứ kiểm tra lại (recheckEvidence)."
          : "Vui lòng nhập lý do thực hiện thao tác."
      );
      return;
    }

    setActionSaving(true);
    try {
      if (actionModal === "CANCEL") {
        await cancelMaintenanceWorkApi(work.id, {
          expectedWorkVersion: work.version,
          reason: trimmed,
        });
        setNotice("Đã hủy công việc bảo trì. Kỳ định kỳ và lịch sử được giữ nguyên.");
        setActionModal(null);
        triggerRefresh();
      } else if (actionModal === "REPLACE" && work.periodId) {
        const replacement = await createReplacementWorkApi(work.periodId, {
          cancelledWorkId: work.id,
          expectedWorkVersion: work.version,
          reason: trimmed,
          requestKey: replaceKeyRef.current,
        });
        setActionModal(null);
        router.replace(`/maintenance/works/${encodeURIComponent(replacement.id)}`);
      } else if (actionModal === "START") {
        await startMaintenanceWorkApi(work.id, {
          expectedWorkVersion: work.version,
          recheckEvidence: trimmed || undefined,
        });
        setNotice("Đã bắt đầu thực hiện công việc bảo trì.");
        setActionModal(null);
        triggerRefresh();
      } else if (actionModal === "CONTINUE") {
        await continueMaintenanceWorkApi(work.id, {
          expectedWorkVersion: work.version,
          recheckEvidence: trimmed,
        });
        setNotice("Đã ghi nhận kiểm tra lại và tiếp tục công việc.");
        setActionModal(null);
        triggerRefresh();
      }
      emitNotificationsChanged();
    } catch (caughtError) {
      setActionError(errorText(caughtError));
    } finally {
      setActionSaving(false);
    }
  }

  return (
    <div className="space-y-5 pb-8">
      <Header
        title={`Chi tiết công việc ${work.workCode}`}
        description="Thông tin thực hiện, trạng thái sửa chữa liên kết, kết quả bảo trì và nhật ký kiểm toán"
        back="/maintenance"
        actions={
          <button
            type="button"
            className={secondary}
            onClick={triggerRefresh}
            disabled={loading}
          >
            <RefreshCw size={15} />
            Làm mới
          </button>
        }
      />

      <SuccessMessage message={notice} />
      {error && <ErrorMessage message={error} onRetry={triggerRefresh} />}

      {work.blockReasons.length > 0 && (
        <div
          role="status"
          className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          <p className="flex items-center gap-2 font-semibold">
            <AlertTriangle size={17} className="shrink-0" />
            Lưu ý trạng thái chặn / phụ thuộc (Repair status: {work.repairStatus})
          </p>
          <ul className="list-disc space-y-1 pl-6 text-xs">
            {work.blockReasons.map((code) => (
              <li key={code}>{BLOCK_REASON_LABELS[code] || code}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2 pt-1.5">
            {canReadRepair && work.repairStatus === "OPEN" && (
              <Link
                href={`/assets/${encodeURIComponent(work.assetId)}?tab=repair-history`}
                className="inline-flex items-center rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
              >
                Xem phiếu sửa chữa đang mở →
              </Link>
            )}
            {canCreateRepair &&
              work.repairStatus !== "OPEN" &&
              work.blockReasons.includes("UNRESOLVED_REPAIR_FINDING") && (
                <Link
                  href={`/repairs/new?assetId=${encodeURIComponent(work.assetId)}`}
                  className="inline-flex items-center rounded-md bg-amber-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800"
                >
                  Lập phiếu sửa chữa (FR-07)
                </Link>
              )}
          </div>
        </div>
      )}

      {/* Thanh hành động nghiệp vụ */}
      {(canShowAssign ||
        canShowCancel ||
        canShowReplace ||
        canShowStart ||
        canShowContinue ||
        canShowRecordResult) && (
        <div className="flex flex-wrap justify-end gap-2">
          {canShowAssign && (
            <AssignmentModal
              workId={work.id}
              workCode={work.workCode}
              workVersion={work.version}
              assetName={assetDisplayName}
              dueDate={formatMaintenanceDate(work.dueDate)}
              currentAssigneeId={work.assignedTo}
              suggestedAssigneeIds={
                currentUserId
                  ? [{ id: currentUserId, label: access.actor }]
                  : []
              }
              onConflictRefresh={triggerRefresh}
              onSuccess={(_, msg) => {
                setNotice(msg);
                triggerRefresh();
              }}
            />
          )}

          {canShowCancel && (
            <button
              type="button"
              className={danger}
              onClick={() => openModal("CANCEL")}
            >
              <XCircle size={15} />
              Hủy công việc
            </button>
          )}

          {canShowReplace && (
            <button
              type="button"
              className={primary}
              onClick={() => openModal("REPLACE")}
            >
              <RotateCcw size={15} />
              Tạo công việc thay thế
            </button>
          )}

          {canShowStart && (
            <button
              type="button"
              className={primary}
              onClick={() => openModal("START")}
            >
              <Play size={15} />
              Bắt đầu thực hiện
            </button>
          )}

          {canShowContinue && (
            <button
              type="button"
              className={secondary}
              onClick={() => openModal("CONTINUE")}
            >
              <CheckCircle2 size={15} />
              Tiếp tục (sau kiểm tra lại)
            </button>
          )}

          {canShowRecordResult && (
            <Link
              href={`/maintenance/works/${encodeURIComponent(work.id)}/results/new`}
              className={primary}
            >
              <ClipboardCheck size={15} />
              Ghi nhận kết quả bảo trì
            </Link>
          )}
        </div>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-5">
        <section className={`${card} space-y-5 xl:col-span-3`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-900">Thông tin công việc</h2>
            <span className={`${badge} ${statusStyles[work.status]}`}>
              {statusLabels[work.status]}
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <ReadField label="Mã công việc" value={work.workCode} />
            <ReadField label="Nguồn phát sinh" value={kindLabels[work.source]} />
            <ReadField
              label="Hạn thực hiện"
              value={formatMaintenanceDate(work.dueDate)}
            />
            <ReadField label="Work version" value={`v${work.version}`} />
            <ReadField
              label="NVKT được giao"
              value={work.assignedTo ? `NVKT #${work.assignedTo}` : "Chưa phân công"}
            />
            <ReadField
              label="Thời điểm phân công"
              value={formatMaintenanceDateTime(work.assignedAt)}
            />
            <ReadField
              label="Thời điểm bắt đầu"
              value={formatMaintenanceDateTime(work.startedAt)}
            />
            <ReadField
              label="Thời điểm hoàn thành"
              value={formatMaintenanceDateTime(work.completedAt)}
            />
            {work.periodId && (
              <ReadField
                label="Kỳ bảo trì định kỳ"
                value={
                  <Link
                    href={`/maintenance/periods/${encodeURIComponent(work.periodId)}`}
                    className="text-blue-600 hover:underline"
                  >
                    Xem kỳ #{work.periodId}
                  </Link>
                }
              />
            )}
            {work.inspectionId && (
              <ReadField
                label="Bản ghi kiểm tra nguồn"
                value={
                  <Link
                    href={`/maintenance/inspections/${encodeURIComponent(work.inspectionId)}`}
                    className="text-blue-600 hover:underline"
                  >
                    Xem kiểm tra #{work.inspectionId}
                  </Link>
                }
              />
            )}
            {work.cancelledAt && (
              <>
                <ReadField
                  label="Thời điểm hủy"
                  value={formatMaintenanceDateTime(work.cancelledAt)}
                />
                <ReadField label="Lý do hủy" value={work.cancelReason || "—"} />
              </>
            )}
          </div>
        </section>

        <div className="space-y-5 xl:col-span-2">
          <section className={`${card} space-y-4`}>
            <h2 className="font-semibold text-slate-900">Tài sản áp dụng</h2>
            <RealAssetInformation
              assetId={work.assetId}
              projection={work.asset}
              canReadAsset={canReadAsset}
            />
          </section>

          <ChecklistEditor
            items={fromApiChecklist(work.checklist)}
            onChange={() => {}}
            disabled
          />
        </div>
      </div>

      {/* Lịch sử kết quả thực hiện */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 p-5">
          <h2 className="font-semibold text-slate-900">
            Lịch sử kết quả bảo trì của công việc
          </h2>
          <span className="text-xs text-slate-500">
            {resultsPagination.total} bản ghi
          </span>
        </div>

        {resultsError && (
          <div className="px-5 pb-3">
            <ErrorMessage message={resultsError} onRetry={triggerRefresh} />
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="border-y border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                {[
                  "Mã kết quả",
                  "Thời điểm thực hiện",
                  "Người thực hiện",
                  "Kết quả",
                  "Tình trạng sau",
                  "Nội dung / Tồn tại",
                  "Thao tác",
                ].map((label) => (
                  <th key={label} scope="col" className="whitespace-nowrap px-4 py-3.5">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {resultsLoading && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-sm text-slate-500">
                    Đang tải lịch sử kết quả...
                  </td>
                </tr>
              )}

              {!resultsLoading &&
                results.map((res) => (
                  <tr key={res.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-3.5 font-medium text-blue-600">
                      <Link
                        href={`/maintenance/results/${encodeURIComponent(res.id)}`}
                        className="hover:underline"
                      >
                        {res.resultCode}
                      </Link>
                    </td>

                    <td className="whitespace-nowrap px-4 py-3.5 text-slate-700">
                      {formatMaintenanceDateTime(res.performedAt)}
                    </td>

                    <td className="px-4 py-3.5 text-slate-700">
                      {res.performedByName}
                    </td>

                    <td className="whitespace-nowrap px-4 py-3.5">
                      <span
                        className={`${badge} ${
                          OUTCOME_STYLES[res.outcome] || "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {OUTCOME_LABELS[res.outcome] || res.outcome}
                      </span>
                    </td>

                    <td className="whitespace-nowrap px-4 py-3.5 text-slate-700">
                      {res.conditionAfter}
                    </td>

                    <td className="max-w-xs truncate px-4 py-3.5 text-slate-600">
                      {res.defectDescription || res.outstanding || res.content}
                    </td>

                    <td className="whitespace-nowrap px-4 py-3.5">
                      <Link
                        href={`/maintenance/results/${encodeURIComponent(res.id)}`}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline"
                      >
                        <Eye size={15} />
                        Chi tiết
                      </Link>
                    </td>
                  </tr>
                ))}

              {!resultsLoading && results.length === 0 && !resultsError && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-sm text-slate-500">
                    Chưa có bản ghi kết quả bảo trì nào cho công việc này.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {resultsPagination.totalPages > 1 && (
          <div className="flex justify-end border-t border-slate-200 p-4">
            <Pagination
              currentPage={resultsPagination.page}
              totalPages={resultsPagination.totalPages}
              onPageChange={setResultPage}
            />
          </div>
        )}
      </section>

      {/* Nhật ký thay đổi công việc */}
      <section className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">Nhật ký công việc (Audit)</h2>
          <span className="text-xs text-slate-500">
            {work.audit.pagination.total} bản ghi
          </span>
        </div>

        {work.audit.data.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">
            Chưa có bản ghi nhật ký.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {work.audit.data.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-start justify-between gap-3 p-3.5 text-sm"
              >
                <div>
                  <p className="font-medium text-slate-800">
                    {AUDIT_LABELS[entry.action] || entry.action}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {entry.actorId ? `Người thao tác #${entry.actorId}` : "Hệ thống"}
                  </p>
                  {entry.reason && (
                    <p className="mt-1 text-xs text-slate-600">
                      Lý do / ghi chú: {entry.reason}
                    </p>
                  )}
                </div>
                <span className="whitespace-nowrap text-xs text-slate-500">
                  {formatMaintenanceDateTime(entry.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}

        {work.audit.pagination.totalPages > 1 && (
          <div className="flex justify-end pt-2">
            <Pagination
              currentPage={work.audit.pagination.page}
              totalPages={work.audit.pagination.totalPages}
              onPageChange={setAuditPage}
            />
          </div>
        )}
      </section>

      {actionModal && (
        <Dialog
          title={
            actionModal === "CANCEL"
              ? "Hủy công việc bảo trì"
              : actionModal === "REPLACE"
                ? "Tạo công việc thay thế cho kỳ định kỳ"
                : actionModal === "START"
                  ? "Bắt đầu thực hiện công việc"
                  : "Tiếp tục thực hiện sau kiểm tra lại"
          }
          onClose={() => {
            if (!actionSaving) setActionModal(null);
          }}
        >
          <form onSubmit={handleActionSubmit} className="space-y-4">
            <Field
              label={
                actionModal === "START"
                  ? "Căn cứ kiểm tra lại (tùy chọn)"
                  : actionModal === "CONTINUE"
                    ? "Căn cứ kiểm tra lại sau sửa chữa (recheckEvidence)"
                    : "Lý do thực hiện"
              }
              required={actionModal !== "START"}
            >
              <textarea
                rows={4}
                maxLength={actionModal === "START" || actionModal === "CONTINUE" ? 10000 : 2000}
                className={input}
                disabled={actionSaving}
                value={actionInput}
                placeholder={
                  actionModal === "CANCEL"
                    ? "Nhập lý do hủy công việc chưa bắt đầu..."
                    : actionModal === "REPLACE"
                      ? "Nhập lý do tạo công việc thay thế..."
                      : "Nhập căn cứ / ghi chú kiểm tra..."
                }
                onChange={(event) => {
                  setActionInput(event.target.value);
                  setActionError("");
                }}
              />
            </Field>

            <ErrorMessage message={actionError} />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                className={secondary}
                disabled={actionSaving}
                onClick={() => setActionModal(null)}
              >
                Hủy
              </button>
              <button
                type="submit"
                className={actionModal === "CANCEL" ? danger : primary}
                disabled={actionSaving}
              >
                {actionSaving ? "Đang xử lý..." : "Xác nhận"}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}

export default function MaintenanceWorkDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-center text-sm text-slate-500">
          Đang tải chi tiết công việc bảo trì...
        </div>
      }
    >
      <AssetLayout>
        <WorkDetailScreen />
      </AssetLayout>
    </Suspense>
  );
}
