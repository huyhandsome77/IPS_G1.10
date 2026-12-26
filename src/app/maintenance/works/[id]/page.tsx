"use client";

import {
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import Link from "next/link";

import {
  useParams,
  useRouter,
  useSearchParams,
} from "next/navigation";

import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Info,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import AssignmentModal from "@/components/maintenance/AssignmentModal";

import {
  getStoredAuthSession,
  subscribeAuthSession,
  hasAllPermissions,
  type AuthSession,
} from "@/lib/api/auth";

import {
  statusLabels,
  statusStyles,
  dueStatusLabels,
  dueStatusStyles,
  kindLabels,
  intervalUnitLabels,
  previewRoleOptions,
  formatMaintenanceDate,
  type MaintenanceWork,
  type MaintenancePreviewRole,
} from "@/components/maintenance/demoData";

import {
  maintenancePreviewEnabled,
  getMaintenancePreview,
  getServerMaintenancePreview,
  subscribeMaintenancePreview,
  setMaintenancePreviewRole,
  updateMaintenancePreviewWork,
  resetMaintenancePreview,
  outcomeLabels,
  conditionLabels,
  type MaintenancePreviewWork,
  type MaintenancePreviewResult,
} from "@/components/maintenance/previewStore";

import {
  getMaintenanceBaseWorks,
  getMaintenanceAllWorks,
  getServerMaintenanceWorks,
  subscribeMaintenanceCatalog,
  canReplaceMaintenanceWork,
  replaceMaintenanceWork,
} from "@/components/maintenance/maintenanceCatalog";

const getServerAuthSnapshot = (): AuthSession | null => null;

const cardClass =
  "rounded-xl border border-slate-200 bg-white p-5 shadow-sm";

const primaryButton =
  "inline-flex h-10 items-center justify-center gap-2 rounded-md bg-blue-600 px-5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50";

const secondaryButton =
  "inline-flex h-10 items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

const dangerButton =
  "inline-flex h-10 items-center justify-center rounded-md border border-red-200 bg-white px-5 text-sm font-medium text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50";

const badgeClass =
  "inline-flex whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium";

type PreviewAction = "START" | "CANCEL" | "REPLACE";

function getErrorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Không thể thực hiện thao tác.";
}

function isWorkBlocked(work: MaintenancePreviewWork) {
  return (
    Boolean(work.blockedReason) ||
    work.repairHandoffPending === true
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

function AssetSection({
  work,
}: {
  work: MaintenanceWork;
}) {
  return (
    <section className={cardClass}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-900">
          Thông tin thiết bị
        </h2>

        <span
          className={`${badgeClass} ${statusStyles[work.status]}`}
        >
          {statusLabels[work.status]}
        </span>
      </div>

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
    </section>
  );
}

function WorkInformation({
  work,
}: {
  work: MaintenancePreviewWork;
}) {
  const interval =
    work.kind === "CONDITION"
      ? "Không áp dụng"
      : work.intervalValue && work.intervalUnit
        ? `${work.intervalValue} ${
            intervalUnitLabels[work.intervalUnit]
          }`
        : work.intervalMonths
          ? `${work.intervalMonths} tháng`
          : "—";

  const rows = [
    {
      label: "Mã công việc",
      value: work.code,
    },
    {
      label: "Mã kế hoạch",
      value:
        work.kind === "PERIODIC"
          ? work.planCode ?? "—"
          : "Không áp dụng",
    },
    {
      label: "Loại công việc",
      value: kindLabels[work.kind],
    },
    {
      label: "Chu kỳ",
      value: interval,
    },
    {
      label: "Ngày tạo",
      value: formatMaintenanceDate(work.createdAt),
    },
    {
      label: "Ngày bảo trì dự kiến",
      value: formatMaintenanceDate(
        work.scheduledDate ?? work.dueDate
      ),
    },
    {
      label: "Hạn hoàn thành",
      value: formatMaintenanceDate(work.dueDate),
    },
    {
      label: "Người thực hiện",
      value: work.assignee ?? "Chưa phân công",
    },
    {
      label: "Thời điểm bắt đầu",
      value: formatMaintenanceDate(work.startedAt),
    },
  ];

  if (work.assignedAt) {
    rows.push({
      label: "Thời điểm phân công",
      value: formatMaintenanceDate(work.assignedAt),
    });
  }

  if (work.assignedBy) {
    rows.push({
      label: "Người phân công",
      value: work.assignedBy,
    });
  }

  return (
    <section className={`${cardClass} h-full`}>
      <h2 className="mb-5 text-base font-semibold text-slate-900">
        Thông tin công việc
      </h2>

      <dl className="space-y-4">
        {rows.map(({ label, value }) => (
          <div
            key={label}
            className="grid grid-cols-[minmax(115px,0.85fr)_minmax(0,1.15fr)] gap-3 text-sm"
          >
            <dt className="text-slate-500">
              {label}:
            </dt>

            <dd className="break-words font-medium text-slate-800">
              {value}
            </dd>
          </div>
        ))}

        <div className="grid grid-cols-[minmax(115px,0.85fr)_minmax(0,1.15fr)] gap-3 text-sm">
          <dt className="text-slate-500">
            Tiến độ kỳ hạn:
          </dt>

          <dd>
            {work.dueStatus ? (
              <span
                className={`${badgeClass} ${
                  dueStatusStyles[work.dueStatus]
                }`}
              >
                {dueStatusLabels[work.dueStatus]}
              </span>
            ) : (
              <span className="text-xs text-slate-500">
                {work.kind === "CONDITION"
                  ? "Không gắn kỳ định kỳ"
                  : "Chưa có dữ liệu"}
              </span>
            )}
          </dd>
        </div>
      </dl>

      <div className="mt-5 border-t border-slate-100 pt-4">
        <p className="mb-1 text-xs font-medium text-slate-500">
          Nội dung công việc
        </p>

        <p className="whitespace-pre-wrap text-sm leading-6 text-slate-800">
          {work.description}
        </p>
      </div>
    </section>
  );
}

function ChecklistSection({
  work,
  latestResult,
}: {
  work: MaintenanceWork;
  latestResult?: MaintenancePreviewResult;
}) {
  const items = work.checklist ?? [];

  return (
    <section className={`${cardClass} h-full`}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">
          Hạng mục bảo trì
        </h2>

        <span className="text-xs text-slate-500">
          {items.length} hạng mục
        </span>
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-slate-500">
          Chưa có hạng mục bảo trì.
        </p>
      ) : (
        <ul className="space-y-4">
          {items.map((item, index) => {
            const result = latestResult?.items.find(
              (resultItem) => resultItem.key === item.id
            );

            return (
              <li
                key={item.id}
                className="flex items-start gap-3"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-blue-100 bg-blue-50 text-xs font-semibold text-blue-700">
                  {index + 1}
                </span>

                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm leading-6 text-slate-800">
                    {item.name}
                  </p>

                  <div className="mt-1 flex flex-wrap gap-1.5">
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

                    {result && (
                      <span
                        className={`rounded px-2 py-0.5 text-xs ${
                          result.completed
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {result.completed
                          ? "Đã hoàn tất"
                          : "Chưa hoàn tất"}
                      </span>
                    )}
                  </div>

                  {result?.note && (
                    <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-600">
                      {result.note}
                    </p>
                  )}

                  {result?.measurement && (
                    <p className="mt-2 text-xs text-slate-600">
                      Chỉ số đo:{" "}
                      {result.measurement.value}{" "}
                      {result.measurement.unit}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-5 flex items-start gap-2 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500">
        <Info
          size={14}
          className="mt-0.5 shrink-0"
        />

        <p>
          {latestResult
            ? "Hiển thị kết quả của lần ghi nhận gần nhất."
            : "Chưa có dữ liệu kết quả chi tiết của từng hạng mục."}
        </p>
      </div>
    </section>
  );
}

function ResultSection({
  work,
}: {
  work: MaintenancePreviewWork;
}) {
  if (work.status === "COMPLETED") {
    return (
      <section className={cardClass}>
        <div className="mb-5 flex items-center gap-2">
          <CheckCircle2
            size={18}
            className="text-emerald-600"
          />

          <h2 className="text-base font-semibold text-slate-900">
            Kết quả bảo trì
          </h2>
        </div>

        <dl className="grid gap-4 sm:grid-cols-2">
          <AssetField
            label="Thời điểm hoàn thành"
            value={formatMaintenanceDate(
              work.completedAt
            )}
          />

          <AssetField
            label="Người thực hiện"
            value={work.assignee}
          />
        </dl>

        <div className="mt-4 border-t border-slate-100 pt-4">
          <p className="text-xs text-slate-500">
            Tổng kết kết quả
          </p>

          <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-800">
            {work.resultSummary ??
              "Chưa có dữ liệu kết quả chi tiết."}
          </p>
        </div>
      </section>
    );
  }

  if (work.status === "CANCELLED") {
    return (
      <section className={cardClass}>
        <h2 className="mb-4 text-base font-semibold text-slate-900">
          Thông tin hủy công việc
        </h2>

        <dl className="grid gap-4 sm:grid-cols-2">
          <AssetField
            label="Thời điểm hủy"
            value={formatMaintenanceDate(
              work.cancelledAt
            )}
          />

          <AssetField
            label="Người hủy"
            value={work.cancelledBy}
          />

          <AssetField
            label="Lý do hủy"
            value={work.cancellationReason}
          />
        </dl>

        {work.kind === "PERIODIC" && (
          <p className="mt-4 rounded-md bg-slate-50 px-3 py-3 text-sm text-slate-600">
            Việc hủy công việc không làm mất hoặc
            hoàn thành kỳ bảo trì liên quan.
          </p>
        )}
      </section>
    );
  }

  return null;
}

function ResultHistory({
  results,
  work,
}: {
  results: MaintenancePreviewResult[];
  work: MaintenanceWork;
}) {
  if (!results.length) return null;

  return (
    <section className={cardClass}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">
          Lịch sử ghi nhận kết quả
        </h2>

        <span className="text-xs text-slate-500">
          {results.length} lần ghi nhận
        </span>
      </div>

      <div className="space-y-4">
        {[...results].reverse().map((result) => (
          <div
            key={result.id}
            className="rounded-lg border border-slate-200 p-4"
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <span
                className={`${badgeClass} ${
                  result.outcome === "PASSED"
                    ? "bg-emerald-50 text-emerald-700"
                    : result.outcome === "FOLLOW_UP"
                      ? "bg-amber-50 text-amber-700"
                      : "bg-rose-50 text-rose-700"
                }`}
              >
                {outcomeLabels[result.outcome]}
              </span>

              <span className="text-xs text-slate-500">
                {formatMaintenanceDate(
                  result.createdAt
                )}
              </span>
            </div>

            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <AssetField
                label="Người thực hiện"
                value={result.performerName}
              />

              <AssetField
                label="Thời điểm thực hiện"
                value={formatMaintenanceDate(
                  result.performedAt
                )}
              />

              <AssetField
                label="Tình trạng kỹ thuật"
                value={
                  conditionLabels[result.conditionAfter]
                }
              />
            </dl>

            <div className="mt-4">
              <p className="text-xs text-slate-500">
                Nội dung thực hiện
              </p>

              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">
                {result.content}
              </p>
            </div>

            {result.conditionEvidence && (
              <div className="mt-4">
                <p className="text-xs text-slate-500">
                  Căn cứ đánh giá
                </p>

                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">
                  {result.conditionEvidence}
                </p>
              </div>
            )}

            {result.outstanding && (
              <div className="mt-4 rounded-md bg-amber-50 p-3">
                <p className="mb-1 text-xs font-medium text-amber-700">
                  Nội dung cần xử lý
                </p>

                <p className="whitespace-pre-wrap text-sm text-amber-900">
                  {result.outstanding}
                </p>
              </div>
            )}

            <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
              {result.items.map((item) => {
                const checklistItem =
                  work.checklist?.find(
                    (entry) => entry.id === item.key
                  );

                return (
                  <div
                    key={item.key}
                    className="rounded-md bg-slate-50 px-3 py-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm text-slate-800">
                        {checklistItem?.name ??
                          item.key}
                      </span>

                      <span
                        className={`text-xs font-medium ${
                          item.completed
                            ? "text-emerald-700"
                            : "text-amber-700"
                        }`}
                      >
                        {item.completed
                          ? "Đã hoàn tất"
                          : "Chưa hoàn tất"}
                      </span>
                    </div>

                    {item.note && (
                      <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">
                        {item.note}
                      </p>
                    )}

                    {item.measurement && (
                      <p className="mt-1 text-xs text-slate-600">
                        Chỉ số đo:{" "}
                        {item.measurement.value}{" "}
                        {item.measurement.unit}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function WorkDetail({
  work: initialWork,
  currentWork: synchronizedWork,
}: {
  work: MaintenanceWork;
  currentWork: MaintenanceWork;
}) {
  const router = useRouter();

  const searchParams = useSearchParams();

  const savedResultId =
    searchParams.get("savedResult");

  const actionSectionRef =
    useRef<HTMLElement | null>(null);

  const reasonRef =
    useRef<HTMLTextAreaElement | null>(null);

  const session = useSyncExternalStore(
    subscribeAuthSession,
    getStoredAuthSession,
    getServerAuthSnapshot
  );

  const preview = useSyncExternalStore(
    subscribeMaintenancePreview,
    () => getMaintenancePreview(initialWork.id),
    getServerMaintenancePreview
  );

  const [action, setAction] =
    useState<PreviewAction | null>(null);

  const [reason, setReason] = useState("");

  const [reasonError, setReasonError] = useState("");

  const [error, setError] = useState("");

  const [notice, setNotice] = useState("");

  const [processing, setProcessing] =
    useState(false);

  const previewRole: MaintenancePreviewRole =
    maintenancePreviewEnabled
      ? preview?.role ?? "NVQLTS"
      : "SESSION";

  const isPreview =
    maintenancePreviewEnabled &&
    previewRole !== "SESSION";

  const work: MaintenancePreviewWork =
    maintenancePreviewEnabled
      ? synchronizedWork
      : initialWork;

  const results =
    maintenancePreviewEnabled
      ? preview?.results ?? []
      : [];

  const latestResult =
    results[results.length - 1];

  useEffect(() => {
    if (!action) return;

    const frameId = requestAnimationFrame(() => {
      actionSectionRef.current?.scrollIntoView({
        behavior: window.matchMedia(
          "(prefers-reduced-motion: reduce)"
        ).matches
          ? "auto"
          : "smooth",
        block: "start",
        inline: "nearest",
      });
    });

    return () => {
      cancelAnimationFrame(frameId);
    };
  }, [action]);

  useEffect(() => {
    if (
      !isPreview ||
      !savedResultId ||
      !latestResult ||
      latestResult.id !== savedResultId
    ) {
      return;
    }

    const nextNotice =
      latestResult.outcome === "PASSED"
        ? "Ghi nhận kết quả bảo trì thành công. Công việc đã hoàn thành."
        : latestResult.outcome === "FOLLOW_UP"
          ? "Ghi nhận kết quả bảo trì thành công. Công việc tiếp tục ở trạng thái Đang thực hiện."
          : latestResult.outcome === "REPAIR_REQUIRED"
            ? "Ghi nhận kết quả bảo trì thành công. Phát hiện hư hỏng cần chuyển sang nghiệp vụ sửa chữa FR-07."
            : "";

    const url = new URL(
      window.location.href
    );

    url.searchParams.delete("savedResult");

    window.history.replaceState(
      null,
      "",
      `${url.pathname}${url.search}${url.hash}`
    );

    if (!nextNotice) return;

    const frameId = requestAnimationFrame(() => {
      setNotice(nextNotice);
    });

    return () => {
      cancelAnimationFrame(frameId);
    };
  }, [
    isPreview,
    savedResultId,
    latestResult,
  ]);

  function hasActualPermission(code: string) {
    return (
      Array.isArray(session?.permissions) &&
      hasAllPermissions(
        ["maintenance.read", code],
        session.permissions
      )
    );
  }

  const beforeStart =
    work.status === "UNASSIGNED" ||
    work.status === "ASSIGNED";

  const isBlocked = isWorkBlocked(work);

  const isActualAssignee =
    Boolean(session?.user.id) &&
    session?.user.id === work.assignedTo;

  const canAssign =
    beforeStart &&
    (
      isPreview
        ? previewRole === "NVQLTS"
        : hasActualPermission(
            "maintenance.work.assign"
          )
    );

  const canCancel =
    beforeStart &&
    (
      isPreview
        ? previewRole === "NVQLTS"
        : hasActualPermission(
            "maintenance.work.cancel"
          )
    );

  const canStart =
    work.status === "ASSIGNED" &&
    Boolean(work.assignedTo) &&
    (
      isPreview
        ? previewRole === "NVKT_ASSIGNED"
        : isActualAssignee &&
          hasActualPermission(
            "maintenance.work.execute"
          )
    );

  const canRecord =
    work.status === "IN_PROGRESS" &&
    Boolean(work.assignedTo) &&
    (
      isPreview
        ? previewRole === "NVKT_ASSIGNED"
        : isActualAssignee &&
          hasActualPermission(
            "maintenance.result.create"
          )
    );

  const canReplace =
    work.status === "CANCELLED" &&
    work.kind === "PERIODIC" &&
    Boolean(work.periodId) &&
    work.replacementAllowed === true &&
    (
      isPreview
        ? previewRole === "NVQLTS" &&
          canReplaceMaintenanceWork(work)
        : hasActualPermission(
            "maintenance.work.replace"
          )
    );

  function resetAction() {
    setAction(null);
    setReason("");
    setReasonError("");
    setError("");
  }

  function resetPreview() {
    if (!isPreview || processing) return;

    resetMaintenancePreview(initialWork);

    resetAction();

    setNotice("");
  }

  function changePreviewRole(
    role: MaintenancePreviewRole
  ) {
    if (processing) return;

    resetAction();

    setNotice("");

    setMaintenancePreviewRole(
      initialWork,
      role
    );
  }

  function openAction(next: PreviewAction) {
    if (processing) return;

    if (action === next) {
      actionSectionRef.current?.scrollIntoView({
        behavior: window.matchMedia(
          "(prefers-reduced-motion: reduce)"
        ).matches
          ? "auto"
          : "smooth",
        block: "start",
        inline: "nearest",
      });

      return;
    }

    setAction(next);
    setReason("");
    setReasonError("");
    setError("");
    setNotice("");
  }

  function updateReason(value: string) {
    setReason(value);
    setError("");

    if (reasonError) {
      if (value.trim()) {
        setReasonError("");
      } else {
        setReasonError(
          action === "REPLACE"
            ? "Vui lòng nhập lý do tạo công việc thay thế."
            : "Vui lòng nhập lý do hủy."
        );
      }
    }
  }

  function showReasonError(message: string) {
    setReasonError(message);

    requestAnimationFrame(() => {
      reasonRef.current?.focus({
        preventScroll: true,
      });

      reasonRef.current?.scrollIntoView({
        behavior: window.matchMedia(
          "(prefers-reduced-motion: reduce)"
        ).matches
          ? "auto"
          : "smooth",
        block: "nearest",
        inline: "nearest",
      });
    });
  }

  function handlePreviewAssignment(
    technician: {
      id: string;
      name: string;
    },
    assignmentReason: string
  ): string | null {
    const current =
      getMaintenancePreview(initialWork.id);

    const currentWork =
      current?.work ?? initialWork;

    if (
      !isPreview ||
      processing ||
      (current?.role ?? "NVQLTS") !== "NVQLTS" ||
      (
        currentWork.status !== "UNASSIGNED" &&
        currentWork.status !== "ASSIGNED"
      )
    ) {
      return "Không đủ điều kiện phân công công việc.";
    }

    if (!technician.id || !technician.name.trim()) {
      return "Vui lòng chọn nhân viên kỹ thuật.";
    }

    if (technician.id === currentWork.assignedTo) {
      return "Nhân viên này đang được phân công thực hiện.";
    }

    const isReassignment =
      currentWork.status === "ASSIGNED";

    const assignedAt =
      new Date().toISOString();

    try {
      updateMaintenancePreviewWork(
        initialWork,
        (previous) => ({
          ...previous,
          status: "ASSIGNED",
          assignee: technician.name,
          assignedTo: technician.id,
          assignedAt,
          assignedBy: "NVQLTS (minh họa)",
          assignmentNote:
            assignmentReason.trim() || null,
        })
      );

      resetAction();

      setNotice(
        isReassignment
          ? `Đã đổi người thực hiện thành ${technician.name}.`
          : `Đã phân công ${technician.name} thực hiện công việc.`
      );

      return null;
    } catch (error) {
      return getErrorMessage(error);
    }
  }

  async function checkAction() {
    if (!action || processing) return;

    setError("");

    if (!isPreview) {
      setError(
        "Chức năng chưa được kết nối."
      );

      return;
    }

    const currentPreview =
      getMaintenancePreview(initialWork.id);

    const currentWork =
      currentPreview?.work ?? initialWork;

    const currentRole =
      currentPreview?.role ?? "NVQLTS";

    const trimmedReason = reason.trim();

    if (action === "START") {
      if (
        currentRole !== "NVKT_ASSIGNED" ||
        currentWork.status !== "ASSIGNED" ||
        !currentWork.assignedTo ||
        isWorkBlocked(currentWork)
      ) {
        setError(
          "Không đủ điều kiện bắt đầu thực hiện công việc."
        );

        return;
      }
    }

    if (action === "CANCEL") {
      if (
        currentRole !== "NVQLTS" ||
        (
          currentWork.status !== "UNASSIGNED" &&
          currentWork.status !== "ASSIGNED"
        )
      ) {
        setError(
          "Không đủ điều kiện hủy công việc."
        );

        return;
      }

      if (!trimmedReason) {
        showReasonError(
          "Vui lòng nhập lý do hủy."
        );

        return;
      }
    }

    if (action === "REPLACE") {
      if (
        currentRole !== "NVQLTS" ||
        !canReplaceMaintenanceWork(currentWork)
      ) {
        setError(
          "Kỳ bảo trì không đủ điều kiện tạo công việc thay thế."
        );

        return;
      }

      if (!trimmedReason) {
        showReasonError(
          "Vui lòng nhập lý do tạo công việc thay thế."
        );

        return;
      }
    }

    if (
      action !== "START" &&
      trimmedReason.length > 500
    ) {
      showReasonError(
        "Lý do không được vượt quá 500 ký tự."
      );

      return;
    }

    setReasonError("");

    setProcessing(true);

    try {
      const actionTime =
        new Date().toISOString();

      if (action === "START") {
        updateMaintenancePreviewWork(
          initialWork,
          (previous) => ({
            ...previous,
            status: "IN_PROGRESS",
            startedAt: actionTime,
          })
        );

        resetAction();

        setNotice(
          "Công việc đã chuyển sang Đang thực hiện."
        );

        return;
      }

      if (action === "CANCEL") {
        updateMaintenancePreviewWork(
          initialWork,
          (previous) => ({
            ...previous,
            status: "CANCELLED",
            cancelledAt: actionTime,
            cancelledBy: "NVQLTS (minh họa)",
            cancellationReason: trimmedReason,
            replacementAllowed:
              previous.kind === "PERIODIC" &&
              Boolean(previous.periodId) &&
              previous.dueStatus !== "COMPLETED" &&
              previous.dueStatus !== "NOT_APPLICABLE",
          })
        );

        resetAction();

        setNotice(
          "Công việc đã được hủy."
        );

        return;
      }

      if (action === "REPLACE") {
        const replacement =
          await replaceMaintenanceWork(
            currentWork.id,
            trimmedReason
          );

        resetAction();

        router.push(
          `/maintenance/works/${encodeURIComponent(
            replacement.id
          )}`
        );
      }
    } catch (error) {
      setError(
        getErrorMessage(error)
      );
    } finally {
      setProcessing(false);
    }
  }

  const actionTitles: Record<
    PreviewAction,
    string
  > = {
    START: "Bắt đầu thực hiện",
    CANCEL: "Hủy công việc bảo trì",
    REPLACE: "Tạo công việc thay thế",
  };

  const actionAllowed =
    action === "START"
      ? canStart && !isBlocked
      : action === "CANCEL"
        ? canCancel
        : action === "REPLACE"
          ? canReplace
          : false;

  const hasAvailableAction =
    canAssign ||
    canCancel ||
    canStart ||
    canRecord ||
    canReplace;

  return (
    <div className="space-y-5 pb-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Chi tiết công việc bảo trì
          </h1>

          <p className="mt-1 text-sm text-slate-500">
            Thông tin chi tiết và tiến độ thực hiện
            công việc
          </p>
        </div>

        <Link
          href="/maintenance"
          className={secondaryButton}
        >
          <ArrowLeft size={16} />
          Quay lại
        </Link>
      </div>

      {maintenancePreviewEnabled && (
        <section className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <div className="flex items-start gap-2">
            <ClipboardList
              size={16}
              className="mt-0.5 shrink-0"
            />

            <p>
              <strong>
                Chế độ kiểm thử FE:
              </strong>{" "}

              Dữ liệu mô phỏng, chưa kết nối API.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex flex-wrap items-center gap-3">
              <span>
                Kiểm thử vai trò:
              </span>

              <select
                value={previewRole}
                disabled={processing}
                onChange={(event) =>
                  changePreviewRole(
                    event.target.value as MaintenancePreviewRole
                  )
                }
                className="h-10 w-full max-w-[320px] rounded-md border border-amber-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-blue-500"
              >
                {previewRoleOptions.map((option) => (
                  <option
                    key={option.value}
                    value={option.value}
                  >
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            {isPreview && (
              <button
                type="button"
                disabled={processing}
                onClick={resetPreview}
                className="rounded-md border border-amber-300 bg-white px-3 py-2 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
              >
                Đặt lại dữ liệu kiểm thử
              </button>
            )}
          </div>
        </section>
      )}

      {notice && isPreview && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800"
        >
          <Info
            size={17}
            className="mt-0.5 shrink-0"
          />

          <p>
            {notice} Thay đổi chỉ được lưu trong
            phiên kiểm thử.
          </p>
        </div>
      )}

      <AssetSection work={work} />

      {work.dueStatus === "OVERDUE" && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <AlertTriangle
            size={17}
            className="mt-0.5 shrink-0"
          />

          <p>
            Kỳ bảo trì liên quan đã quá hạn.
            Hạn bảo trì:{" "}
            {formatMaintenanceDate(
              work.dueDate
            )}.
          </p>
        </div>
      )}

      {isBlocked && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-800"
        >
          <AlertTriangle
            size={17}
            className="mt-0.5 shrink-0"
          />

          <p>
            {work.repairHandoffPending
              ? "Đã ghi nhận phát hiện hư hỏng. Chờ xử lý sửa chữa trước khi tiếp tục bảo trì."
              : work.blockedReason === "REPAIR_OPEN"
                ? "Thiết bị đang có phiếu sửa chữa mở. Không thể bắt đầu hoặc tiếp tục bảo trì."
                : "Thiết bị cần được kiểm tra lại sau sửa chữa trước khi tiếp tục bảo trì."}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-5">
        <div className="min-w-0 lg:col-span-3">
          <WorkInformation work={work} />
        </div>

        <div className="min-w-0 lg:col-span-2">
          <ChecklistSection
            work={work}
            latestResult={latestResult}
          />
        </div>
      </div>

      <section className={cardClass}>
        <h2 className="mb-4 text-base font-semibold text-slate-900">
          Ghi chú
        </h2>

        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-500">
              Ghi chú công việc
            </p>

            <div className="whitespace-pre-wrap break-words rounded-lg border border-slate-100 bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-700">
              {work.note || "Không có ghi chú."}
            </div>
          </div>

          {work.assignmentNote && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-500">
                Ghi chú phân công
              </p>

              <div className="whitespace-pre-wrap break-words rounded-lg border border-slate-100 bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-700">
                {work.assignmentNote}
              </div>
            </div>
          )}
        </div>
      </section>

      <ResultSection work={work} />

      <ResultHistory
        results={results}
        work={work}
      />

      {action && (
        <section
          ref={actionSectionRef}
          className={`${cardClass} scroll-mt-28`}
          aria-labelledby="work-action-title"
        >
          <h2
            id="work-action-title"
            className="mb-4 text-base font-semibold text-slate-900"
          >
            {actionTitles[action]}
          </h2>

          <p className="mb-4 text-sm leading-6 text-slate-600">
            {action === "START"
              ? `Bạn có muốn bắt đầu thực hiện công việc ${work.code}?`
              : action === "CANCEL"
                ? `Bạn có muốn hủy công việc ${work.code}?`
                : "Công việc thay thế phải giữ nguyên tài sản, kỳ bảo trì, ngày đến hạn và hạng mục của kỳ."}
          </p>

          {action === "CANCEL" &&
            work.kind === "PERIODIC" && (
              <div className="mb-4 rounded-lg border border-amber-100 bg-amber-50 p-3 text-sm text-amber-800">
                Hủy công việc không đồng nghĩa với hoàn
                thành hoặc xóa kỳ bảo trì. Lịch sử công
                việc vẫn được giữ lại.
              </div>
            )}

          {action === "REPLACE" && (
            <div className="mb-4 rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-blue-800">
              Công việc mới sẽ có mã riêng và trạng thái
              Chưa phân công, nhưng vẫn thuộc kỳ bảo trì
              của công việc đã hủy.
            </div>
          )}

          <form
            className="space-y-4"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              checkAction();
            }}
          >
            {action !== "START" && (
              <div>
                <label
                  htmlFor="action-reason"
                  className="mb-2 block text-sm font-medium text-slate-700"
                >
                  Lý do{" "}

                  <span className="text-red-500">
                    *
                  </span>
                </label>

                <textarea
                  ref={reasonRef}
                  id="action-reason"
                  rows={4}
                  maxLength={500}
                  required
                  disabled={processing}
                  value={reason}
                  onChange={(event) =>
                    updateReason(event.target.value)
                  }
                  placeholder={
                    action === "CANCEL"
                      ? "Nhập lý do hủy công việc..."
                      : "Nhập lý do tạo công việc thay thế..."
                  }
                  aria-invalid={Boolean(reasonError)}
                  aria-describedby={
                    reasonError
                      ? "action-reason-error"
                      : undefined
                  }
                  className={`block w-full resize-y rounded-md border bg-white p-3 text-sm text-slate-700 outline-none transition-colors disabled:bg-slate-100 ${
                    reasonError
                      ? "border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-100"
                      : "border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  }`}
                />

                <div className="mt-1.5 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {reasonError && (
                      <p
                        id="action-reason-error"
                        role="alert"
                        className="flex items-start gap-1.5 text-xs leading-5 text-red-600"
                      >
                        <AlertCircle
                          size={14}
                          className="mt-0.5 shrink-0"
                        />

                        <span>{reasonError}</span>
                      </p>
                    )}
                  </div>

                  <span className="shrink-0 text-xs text-slate-400">
                    {reason.length}/500
                  </span>
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
              >
                <AlertCircle
                  size={16}
                  className="mt-0.5 shrink-0"
                />

                <span>{error}</span>
              </div>
            )}

            {!isPreview && (
              <p className="text-xs text-slate-500">
                Chức năng chưa được kết nối API.
              </p>
            )}

            {isPreview && !actionAllowed && (
              <p className="text-sm text-amber-700">
                Trạng thái hoặc quyền hiện tại không
                cho phép thực hiện thao tác này.
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={processing}
                onClick={resetAction}
                className={secondaryButton}
              >
                Đóng
              </button>

              <button
                type="submit"
                disabled={
                  !isPreview ||
                  !actionAllowed ||
                  processing
                }
                className={
                  action === "CANCEL"
                    ? "inline-flex h-10 items-center justify-center rounded-md bg-red-600 px-5 text-sm font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                    : primaryButton
                }
              >
                {processing
                  ? "Đang xử lý..."
                  : action === "CANCEL"
                    ? "Xác nhận hủy"
                    : action === "START"
                      ? "Xác nhận bắt đầu"
                      : "Tạo công việc thay thế"}
              </button>
            </div>
          </form>
        </section>
      )}

      {hasAvailableAction ? (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {canCancel && (
            <button
              type="button"
              disabled={processing}
              onClick={() =>
                openAction("CANCEL")
              }
              className={dangerButton}
            >
              Hủy công việc
            </button>
          )}

          {canAssign && !processing && (
            <AssignmentModal
              key={`${previewRole}-${work.id}-${
                work.assignedTo ?? "unassigned"
              }`}
              workCode={work.code}
              assetName={
                work.asset?.name ??
                "Chưa có thông tin"
              }
              dueDate={formatMaintenanceDate(
                work.dueDate
              )}
              currentAssigneeId={work.assignedTo}
              onPreviewAssign={
                isPreview
                  ? handlePreviewAssignment
                  : undefined
              }
            />
          )}

          {canStart && (
            <button
              type="button"
              disabled={isBlocked || processing}
              onClick={() =>
                openAction("START")
              }
              title={
                isBlocked
                  ? "Công việc đang bị chặn"
                  : undefined
              }
              className={primaryButton}
            >
              Bắt đầu thực hiện
            </button>
          )}

          {canRecord && (
            isPreview &&
            !isBlocked &&
            !processing ? (
              <Link
                href={`/maintenance/works/${encodeURIComponent(
                  work.id
                )}/results/new`}
                onClick={() => setNotice("")}
                className={primaryButton}
              >
                Ghi nhận kết quả
              </Link>
            ) : (
              <div className="flex flex-col items-end gap-1">
                <button
                  type="button"
                  disabled
                  className={primaryButton}
                >
                  Ghi nhận kết quả
                </button>

                <p className="text-xs text-slate-500">
                  {isBlocked
                    ? "Công việc đang bị chặn."
                    : processing
                      ? "Đang xử lý thao tác."
                      : "Chức năng chưa được kết nối."}
                </p>
              </div>
            )
          )}

          {canReplace && (
            <button
              type="button"
              disabled={processing}
              onClick={() =>
                openAction("REPLACE")
              }
              className={primaryButton}
            >
              Tạo công việc thay thế
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-end gap-2 text-xs text-slate-500">
          <Info size={14} />

          <span>
            {work.status === "COMPLETED"
              ? "Công việc đã hoàn thành."
              : work.status === "CANCELLED"
                ? "Công việc đã bị hủy."
                : "Không có thao tác khả dụng với quyền hiện tại."}
          </span>
        </div>
      )}
    </div>
  );
}

function WorkDetailContent() {
  const params = useParams<{ id: string }>();

  const baseWorks = useSyncExternalStore(
    subscribeMaintenanceCatalog,
    getMaintenanceBaseWorks,
    getServerMaintenanceWorks
  );

  const currentWorks = useSyncExternalStore(
    subscribeMaintenanceCatalog,
    getMaintenanceAllWorks,
    getServerMaintenanceWorks
  );

  if (!maintenancePreviewEnabled) {
    return (
      <section className={cardClass}>
        <h1 className="text-xl font-semibold text-slate-900">
          Chi tiết công việc bảo trì
        </h1>

        <p className="mt-2 text-sm text-slate-500">
          Chưa kết nối nguồn dữ liệu bảo trì.
        </p>

        <Link
          href="/maintenance"
          className={`${secondaryButton} mt-5`}
        >
          <ArrowLeft size={16} />
          Quay lại danh sách
        </Link>
      </section>
    );
  }

  const currentWork = currentWorks.find(
    (item) => item.id === params.id
  );

  const baseWork = baseWorks.find(
    (item) => item.id === params.id
  );

  if (!currentWork || !baseWork) {
    return (
      <section className={cardClass}>
        <h1 className="text-xl font-semibold text-slate-900">
          Không tìm thấy công việc bảo trì
        </h1>

        <p className="mt-2 text-sm text-slate-500">
          Công việc không tồn tại hoặc không còn
          khả dụng.
        </p>

        <Link
          href="/maintenance"
          className={`${secondaryButton} mt-5`}
        >
          <ArrowLeft size={16} />
          Quay lại danh sách
        </Link>
      </section>
    );
  }

  return (
    <WorkDetail
      key={baseWork.id}
      work={baseWork}
      currentWork={currentWork}
    />
  );
}

export default function MaintenanceWorkDetailPage() {
  return (
    <AssetLayout>
      <Suspense
        fallback={
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            Đang tải chi tiết công việc bảo trì...
          </div>
        }
      >
        <WorkDetailContent />
      </Suspense>
    </AssetLayout>
  );
}