
"use client";

import {
  Suspense,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useParams, useRouter } from "next/navigation";

import AssetLayout from "@/components/assets/AssetLayout";
import {
  getMovementDocumentById,
  subscribeMovementStore,
  type MovementDocumentRecord,
} from "@/components/movements/movementRepository";

const statusLabels: Record<string, string> = {
  PENDING_HANDOVER: "Chờ bàn giao",
  PENDING_RECEIPT: "Chờ tiếp nhận",
  REJECTED: "Chưa tiếp nhận",
  PENDING_RECONCILIATION: "Chờ đối chiếu",
  COMPLETED: "Hoàn tất",
  CANCELLED: "Đã hủy",
};

const statusColors: Record<string, string> = {
  PENDING_HANDOVER: "bg-amber-100 text-amber-700",
  PENDING_RECEIPT: "bg-blue-100 text-blue-700",
  REJECTED: "bg-red-100 text-red-700",
  PENDING_RECONCILIATION: "bg-red-100 text-red-700",
  COMPLETED: "bg-green-100 text-green-700",
  CANCELLED: "bg-slate-100 text-slate-600",
};

type DataObject = Record<string, unknown>;

function asObject(value: unknown): DataObject {
  if (
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  ) {
    return value as DataObject;
  }

  return {};
}

function getText(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }

  return "—";
}

function formatDate(value?: string | null): string {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

function InfoItem({
  label,
  value,
}: {
  label: string;
  value: unknown;
}) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 break-words text-sm font-medium text-slate-800">
        {getText(value)}
      </p>
    </div>
  );
}

function DetailSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5">
      <h2 className="mb-4 border-b border-slate-200 pb-3 text-sm font-semibold text-slate-800">
        {title}
      </h2>
      {children}
    </section>
  );
}

function MovementDocumentDetailContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();

  const [document, setDocument] =
    useState<MovementDocumentRecord | null>(null);

  const [loading, setLoading] = useState(true);

  useEffect(() => {
    function loadDocument() {
      const record = getMovementDocumentById(params.id);
      setDocument(record);
      setLoading(false);
    }

    loadDocument();

    return subscribeMovementStore(loadDocument);
  }, [params.id]);

  function handleBack() {
    router.push("/movements");
  }

  if (loading) {
    return (
      <AssetLayout>
        <div className="p-10 text-center text-sm text-slate-500">
          Đang tải thông tin phiếu...
        </div>
      </AssetLayout>
    );
  }

  if (!document) {
    return (
      <AssetLayout>
        <section className="mx-auto max-w-4xl rounded-lg border border-slate-200 bg-white p-8 text-center">
          <h1 className="text-xl font-semibold text-slate-800">
            Không tìm thấy phiếu biến động
          </h1>

          <p className="mt-2 text-sm text-slate-500">
            Phiếu không tồn tại hoặc không còn trong dữ liệu preview.
          </p>

          <button
            type="button"
            onClick={handleBack}
            className="mt-5 rounded-md bg-[#2563EB] px-5 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Quay lại danh sách
          </button>
        </section>
      </AssetLayout>
    );
  }

  if (
    document.type !== "RELOCATE" &&
    document.type !== "RETIRE"
  ) {
    return (
      <AssetLayout>
        <section className="rounded-lg border border-slate-200 bg-white p-8 text-center">
          <p className="text-sm text-slate-700">
            Loại phiếu này không thuộc trang chi tiết hiện tại.
          </p>

          <button
            type="button"
            onClick={handleBack}
            className="mt-4 rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700"
          >
            Quay lại
          </button>
        </section>
      </AssetLayout>
    );
  }

  const details = asObject(document.details);
  const asset = asObject(details.asset);

  const isRelocate = document.type === "RELOCATE";

  const previousLocation = asObject(details.previousLocation);
  const newLocation = asObject(details.newLocation);

  const previous = asObject(details.previous);
  const authority = asObject(details.authority);

  return (
    <AssetLayout>
      <div className="mx-auto max-w-6xl space-y-5 pb-8">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-[26px] font-bold text-[#0F172A]">
              {isRelocate
                ? "Chi tiết phiếu thay đổi vị trí"
                : "Chi tiết phiếu ngừng sử dụng"}
            </h1>

            <div className="mt-2 flex flex-wrap items-center gap-3">
              <span className="text-sm text-slate-600">
                {document.code}
              </span>

              <span
                className={`rounded-full px-3 py-1 text-xs font-medium ${
                  statusColors[document.status] ??
                  "bg-slate-100 text-slate-600"
                }`}
              >
                {statusLabels[document.status] ??
                  document.status}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleBack}
            className="h-9 min-w-24 rounded-md border border-slate-300 bg-white px-4 text-sm text-slate-700 hover:bg-slate-50"
          >
            Quay lại
          </button>
        </header>

        {/* Asset information */}
        <DetailSection title="Thông tin tài sản">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-4">
            <InfoItem
              label="Mã tài sản"
              value={asset.code ?? document.assetCode}
            />

            <InfoItem
              label="Tên tài sản"
              value={asset.name ?? document.assetName}
            />

            <InfoItem
              label="Loại biến động"
              value={
                isRelocate
                  ? "Thay đổi vị trí"
                  : "Ngừng sử dụng"
              }
            />

            <InfoItem
              label="Ngày lập phiếu"
              value={formatDate(document.createdAt)}
            />
          </div>
        </DetailSection>

        {/* RELOCATE */}
        {isRelocate && (
          <>
            <DetailSection title="Thông tin thay đổi vị trí">
              <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-[1fr_auto_1fr]">
                <div className="rounded-md border border-slate-200 bg-slate-50 p-4">
                  <h3 className="mb-4 text-sm font-semibold text-slate-700">
                    Vị trí hiện tại
                  </h3>

                  <InfoItem
                    label="Vị trí"
                    value={previousLocation.name}
                  />
                </div>

                <div className="text-center text-2xl text-slate-400">
                  →
                </div>

                <div className="rounded-md border border-blue-200 bg-blue-50/50 p-4">
                  <h3 className="mb-4 text-sm font-semibold text-blue-700">
                    Vị trí mới
                  </h3>

                  <InfoItem
                    label="Vị trí"
                    value={newLocation.name}
                  />
                </div>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-3">
                <InfoItem
                  label="Đơn vị"
                  value={details.department}
                />

                <InfoItem
                  label="Người phụ trách"
                  value={details.custodian}
                />

                <InfoItem
                  label="Người lập phiếu"
                  value={details.createdBy ?? document.createdBy}
                />
              </div>
            </DetailSection>

            <DetailSection title="Thông tin xác nhận">
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <InfoItem
                  label="Lý do thay đổi"
                  value={details.reason}
                />

                <InfoItem
                  label="Xác nhận di chuyển thực tế và thông báo người phụ trách"
                  value={
                    details.confirmedMovedAndNotified === true
                      ? "Đã xác nhận"
                      : "Chưa xác nhận"
                  }
                />
              </div>
            </DetailSection>
          </>
        )}

        {/* RETIRE */}
        {!isRelocate && (
          <>
            <DetailSection title="Thông tin tài sản trước khi ngừng sử dụng">
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                <InfoItem
                  label="Trạng thái vòng đời trước đó"
                  value={
                    previous.lifecycleStatus === "IN_STOCK"
                      ? "Chưa phân bổ"
                      : previous.lifecycleStatus
                  }
                />

                <InfoItem
                  label="Đơn vị"
                  value={previous.department}
                />

                <InfoItem
                  label="Người phụ trách"
                  value={previous.custodian}
                />

                <InfoItem
                  label="Vị trí lưu giữ"
                  value={previous.location}
                />
              </div>
            </DetailSection>

            <DetailSection title="Thông tin quyết định ngừng sử dụng">
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <InfoItem
                  label="Người có thẩm quyền"
                  value={authority.name}
                />

                <InfoItem
                  label="Căn cứ quyết định"
                  value={details.decisionBasis}
                />

                <InfoItem
                  label="Mã người có thẩm quyền"
                  value={authority.id}
                />

                <InfoItem
                  label="Người lập phiếu"
                  value={details.createdBy ?? document.createdBy}
                />
              </div>

              <div className="mt-5">
                <InfoItem
                  label="Lý do ngừng sử dụng"
                  value={details.reason}
                />
              </div>
            </DetailSection>

            <DetailSection title="Thông tin xác nhận">
              <InfoItem
                label="Đối chiếu thực tế"
                value={
                  details.confirmedPhysicalCheck === true
                    ? "Đã xác nhận đối chiếu thực tế"
                    : "Chưa xác nhận"
                }
              />
            </DetailSection>
          </>
        )}

        {/* Completion */}
        {document.status === "COMPLETED" && (
          <div className="rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
            {isRelocate
              ? "Phiếu thay đổi vị trí đã được hoàn tất."
              : "Phiếu ngừng sử dụng đã được ghi nhận hoàn tất."}
          </div>
        )}

        <p className="text-xs text-slate-400">
          Thông tin được hiển thị từ dữ liệu preview hiện tại.
        </p>
      </div>
    </AssetLayout>
  );
}

export default function MovementDocumentDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="p-10 text-center text-sm text-slate-500">
          Đang tải trang chi tiết...
        </div>
      }
    >
      <MovementDocumentDetailContent />
    </Suspense>
  );
}
