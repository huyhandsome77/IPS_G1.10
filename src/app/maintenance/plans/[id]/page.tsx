"use client";

import {
  Suspense,
  useState,
} from "react";

import Link from "next/link";
import { useParams } from "next/navigation";

import {
  ArrowLeft,
  Eye,
  Pencil,
  Pause,
  Play,
  Square,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";

import {
  formatMaintenanceDate,
  intervalUnitLabels,
  statusLabels,
  statusStyles,
  dueStatusLabels,
  dueStatusStyles,
} from "@/components/maintenance/demoData";

import {
  findMaintenanceAsset,
  getPlanNextDue,
  planStatusLabels,
  revisionLabels,
  type MaintenancePlan,
  type PlanRevision,
} from "@/components/maintenance/maintenanceCatalog";

import {
  card,
  primary,
  secondary,
  danger,
  badge,
  useAccess,
  useCatalog,
  useWorks,
  Header,
  PreviewPanel,
  ReadField,
  AssetInformation,
  PlanBadge,
  SuccessMessage,
} from "@/components/maintenance/MaintenanceCommon";

import {
  ChecklistEditor,
} from "@/components/maintenance/ChecklistEditor";

import {
  PlanActionModal,
  isPlanActionAllowed,
  type PlanAction,
} from "@/components/maintenance/PlanActionModal";

function PlanNotFound() {
  return (
    <section className={card}>
      <h1 className="text-lg font-semibold text-slate-900">
        Không tìm thấy kế hoạch bảo trì
      </h1>

      <p className="mt-2 text-sm text-slate-500">
        Kế hoạch không tồn tại hoặc chưa có dữ liệu.
      </p>

      <Link
        href="/maintenance/plans"
        className={`${secondary} mt-4`}
      >
        <ArrowLeft size={16} />
        Quay lại danh sách
      </Link>
    </section>
  );
}

function PlanRevisionSnapshot({
  title,
  snapshot,
  changed = false,
}: {
  title: string;
  snapshot: PlanRevision["after"];
  changed?: boolean;
}) {
  return (
    <div
      className={`space-y-3 rounded-md p-4 ${
        changed
          ? "bg-blue-50"
          : "bg-slate-50"
      }`}
    >
      <p
        className={`text-xs font-semibold ${
          changed
            ? "text-blue-600"
            : "text-slate-500"
        }`}
      >
        {title}
      </p>

      <ReadField
        label="Tên kế hoạch"
        value={snapshot.name}
      />

      <ReadField
        label="Chu kỳ"
        value={`${snapshot.intervalValue} ${
          intervalUnitLabels[snapshot.intervalUnit]
        }`}
      />

      <ReadField
        label="Ngày áp dụng"
        value={formatMaintenanceDate(
          snapshot.anchorDate
        )}
      />

      <ReadField
        label="Số lượng hạng mục"
        value={`${snapshot.checklist.length} hạng mục`}
      />

      <ReadField
        label="Trạng thái"
        value={planStatusLabels[snapshot.status]}
      />

      {snapshot.checklist.length > 0 && (
        <details className="border-t border-slate-200 pt-3">
          <summary className="cursor-pointer text-xs font-medium text-slate-600">
            Xem nội dung hạng mục
          </summary>

          <ol className="mt-3 space-y-2">
            {snapshot.checklist.map(
              (item, index) => (
                <li
                  key={item.id}
                  className="text-xs leading-5 text-slate-700"
                >
                  {index + 1}. {item.name}

                  {item.required && (
                    <span className="ml-1 text-red-500">
                      *
                    </span>
                  )}

                  {item.measurementRequired && (
                    <span className="ml-1 text-blue-600">
                      (Yêu cầu chỉ số đo)
                    </span>
                  )}
                </li>
              )
            )}
          </ol>
        </details>
      )}
    </div>
  );
}

function PlanRevisionHistory({
  history,
}: {
  history: PlanRevision[];
}) {
  return (
    <section className={`${card} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-900">
          Lịch sử thay đổi kế hoạch
        </h2>

        <span className="text-xs text-slate-500">
          {history.length} bản ghi
        </span>
      </div>

      {history.length === 0 && (
        <p className="py-4 text-center text-sm text-slate-500">
          Chưa có lịch sử thay đổi.
        </p>
      )}

      {history.map((record) => (
        <div
          key={record.id}
          className="space-y-3 rounded-lg border border-slate-200 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-800">
              {revisionLabels[record.action]}
            </h3>

            <span className="text-xs text-slate-500">
              {formatMaintenanceDate(record.at)}
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <ReadField
              label="Người thực hiện"
              value={record.actor}
            />

            <ReadField
              label="Lý do"
              value={record.reason || "—"}
            />
          </div>

          {record.before && (
            <div className="grid gap-3 border-t border-slate-100 pt-3 md:grid-cols-2">
              <PlanRevisionSnapshot
                title="Trước thay đổi"
                snapshot={record.before}
              />

              <PlanRevisionSnapshot
                title="Sau thay đổi"
                snapshot={record.after}
                changed
              />
            </div>
          )}

          {!record.before && (
            <details className="border-t border-slate-100 pt-3">
              <summary className="cursor-pointer text-sm font-medium text-blue-600">
                Xem thông tin kế hoạch ban đầu
              </summary>

              <div className="mt-3">
                <PlanRevisionSnapshot
                  title="Thông tin khi tạo"
                  snapshot={record.after}
                />
              </div>
            </details>
          )}
        </div>
      ))}
    </section>
  );
}

function PlanDetail({
  plan,
}: {
  plan: MaintenancePlan;
}) {
  const access = useAccess();

  const allWorks = useWorks();

  const works = allWorks
    .filter(
      (work) => work.planCode === plan.planCode
    )
    .sort(
      (a, b) =>
        b.dueDate.localeCompare(a.dueDate)
    );

  const [action, setAction] =
    useState<PlanAction | null>(null);

  const [success, setSuccess] =
    useState("");

  const canManage =
    access.can("maintenance.plan.manage") &&
    plan.status !== "ENDED";

  const asset = findMaintenanceAsset(
    plan.assetId
  );

  const nextDue = getPlanNextDue(
    plan,
    works
  );

  const detailHref =
    `/maintenance/plans/${encodeURIComponent(plan.id)}`;

  function openAction(value: PlanAction) {
    if (!canManage) return;

    if (
      !isPlanActionAllowed(
        plan.status,
        value
      )
    ) {
      return;
    }

    setSuccess("");
    setAction(value);
  }

  return (
    <div className="space-y-5 pb-8">
      <Header
        title="Chi tiết kế hoạch bảo trì"
        description="Thông tin kế hoạch, hạng mục và lịch sử công việc bảo trì định kỳ"
        back="/maintenance/plans"
      />

      <PreviewPanel access={access} />

      <SuccessMessage message={success} />

      {canManage && (
        <div className="flex flex-wrap justify-end gap-2">
          <Link
            className={secondary}
            href={`${detailHref}/edit`}
          >
            <Pencil size={15} />
            Chỉnh sửa
          </Link>

          {isPlanActionAllowed(
            plan.status,
            "PAUSE"
          ) && (
            <button
              type="button"
              onClick={() => openAction("PAUSE")}
              className={secondary}
            >
              <Pause size={16} />
              Tạm dừng
            </button>
          )}

          {isPlanActionAllowed(
            plan.status,
            "RESUME"
          ) && (
            <button
              type="button"
              onClick={() => openAction("RESUME")}
              className={primary}
            >
              <Play size={15} />
              Tiếp tục
            </button>
          )}

          {isPlanActionAllowed(
            plan.status,
            "END"
          ) && (
            <button
              type="button"
              onClick={() => openAction("END")}
              className={danger}
            >
              <Square size={15} />
              Kết thúc
            </button>
          )}
        </div>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-5">
        <section className={`${card} space-y-5 xl:col-span-3`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-900">
              Thông tin chung
            </h2>

            <PlanBadge status={plan.status} />
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <ReadField
              label="Mã kế hoạch"
              value={plan.planCode}
            />

            <ReadField
              label="Tên kế hoạch"
              value={plan.name}
            />

            <ReadField
              label="Chu kỳ"
              value={`${plan.intervalValue} ${
                intervalUnitLabels[plan.intervalUnit]
              }`}
            />

            <ReadField
              label="Ngày áp dụng"
              value={formatMaintenanceDate(
                plan.anchorDate
              )}
            />

            <ReadField
              label="Hạn bảo trì tiếp theo"
              value={
                nextDue
                  ? formatMaintenanceDate(nextDue)
                  : "—"
              }
            />

            <ReadField
              label="Ngày kết thúc"
              value={formatMaintenanceDate(
                plan.endedAt
              )}
            />

            <ReadField
              label="Người tạo"
              value={plan.createdBy}
            />

            <ReadField
              label="Ngày tạo"
              value={formatMaintenanceDate(
                plan.createdAt
              )}
            />

            <ReadField
              label="Phiên bản kế hoạch"
              value={plan.revisionNo}
            />

            {plan.status === "PAUSED" && (
              <ReadField
                label="Thời điểm tạm dừng"
                value={formatMaintenanceDate(
                  plan.pausedAt
                )}
              />
            )}
          </div>

          {plan.status === "PAUSED" && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Kế hoạch đang tạm dừng.
              Không sinh công việc bảo trì mới
              trong thời gian tạm dừng.
            </div>
          )}

          {plan.status === "ENDED" && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
              Kế hoạch đã kết thúc.
              Không thể chỉnh sửa hoặc tiếp tục
              kế hoạch này.
            </div>
          )}
        </section>

        <div className="space-y-5 xl:col-span-2">
          <section className={`${card} space-y-4`}>
            <h2 className="font-semibold text-slate-900">
              Tài sản áp dụng
            </h2>

            {asset ? (
              <>
                <p className="text-sm font-medium text-slate-800">
                  {asset.code} - {asset.name}
                </p>

                <AssetInformation
                  assetId={plan.assetId}
                />
              </>
            ) : (
              <p className="text-sm text-slate-500">
                Chưa có thông tin tài sản.
              </p>
            )}
          </section>

          <ChecklistEditor
            items={plan.checklist}
            onChange={() => {}}
            disabled
          />
        </div>
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 p-5">
          <h2 className="font-semibold text-slate-900">
            Lịch sử sinh công việc
          </h2>

          <span className="text-xs text-slate-500">
            {works.length} công việc
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-left text-sm">
            <thead className="border-y border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                {[
                  "Mã công việc",
                  "Hạn kỳ bảo trì",
                  "Ngày tạo",
                  "Người thực hiện",
                  "Trạng thái",
                  "Tiến độ kỳ hạn",
                  "Thao tác",
                ].map((label) => (
                  <th
                    key={label}
                    scope="col"
                    className="whitespace-nowrap px-4 py-4"
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {works.map((work) => (
                <tr
                  key={work.id}
                  className="hover:bg-slate-50"
                >
                  <td className="whitespace-nowrap px-4 py-4">
                    <Link
                      href={`/maintenance/works/${encodeURIComponent(work.id)}`}
                      className="font-medium text-blue-600 hover:underline"
                    >
                      {work.code}
                    </Link>
                  </td>

                  <td className="whitespace-nowrap px-4 py-4 text-slate-700">
                    {formatMaintenanceDate(
                      work.dueDate
                    )}
                  </td>

                  <td className="whitespace-nowrap px-4 py-4 text-slate-700">
                    {formatMaintenanceDate(
                      work.createdAt
                    )}
                  </td>

                  <td className="px-4 py-4 text-slate-700">
                    {work.assignee ||
                      "Chưa phân công"}
                  </td>

                  <td className="px-4 py-4">
                    <span
                      className={`${badge} ${
                        statusStyles[work.status]
                      }`}
                    >
                      {statusLabels[work.status]}
                    </span>
                  </td>

                  <td className="px-4 py-4">
                    {work.dueStatus ? (
                      <span
                        className={`${badge} ${
                          dueStatusStyles[work.dueStatus]
                        }`}
                      >
                        {
                          dueStatusLabels[
                            work.dueStatus
                          ]
                        }
                      </span>
                    ) : (
                      <span className="text-slate-400">
                        —
                      </span>
                    )}
                  </td>

                  <td className="whitespace-nowrap px-4 py-4">
                    <Link
                      href={`/maintenance/works/${encodeURIComponent(work.id)}`}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline"
                    >
                      <Eye size={15} />
                      Xem chi tiết
                    </Link>
                  </td>
                </tr>
              ))}

              {works.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="p-10 text-center text-sm text-slate-500"
                  >
                    Chưa phát sinh công việc bảo trì.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <PlanRevisionHistory
        history={plan.history}
      />

      {plan.status === "ENDED" && (
        <p className="text-right text-sm text-slate-500">
          Kế hoạch đã kết thúc và không thể mở lại.
        </p>
      )}

      {action && (
        <PlanActionModal
          key={`${plan.id}-${action}`}
          plan={plan}
          action={action}
          actor={access.actor}
          canManage={canManage}
          onClose={() => setAction(null)}
          onSuccess={(message) =>
            setSuccess(message)
          }
        />
      )}
    </div>
  );
}

function PlanDetailScreen() {
  const params = useParams<{ id: string }>();

  const { plans } = useCatalog();

  const plan = plans.find(
    (item) => item.id === params.id
  );

  if (!plan) {
    return <PlanNotFound />;
  }

  return (
    <PlanDetail
      key={plan.id}
      plan={plan}
    />
  );
}

export default function MaintenancePlanDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-center text-sm text-slate-500">
          Đang tải chi tiết kế hoạch bảo trì...
        </div>
      }
    >
      <AssetLayout>
        <PlanDetailScreen />
      </AssetLayout>
    </Suspense>
  );
}