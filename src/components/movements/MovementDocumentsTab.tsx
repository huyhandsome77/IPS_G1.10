
"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import {
  getMovementDocuments,
  subscribeMovementStore,
  type MovementDocumentRecord,
} from "@/components/movements/movementRepository";

const PAGE_SIZE = 10;

const fieldClass =
  "h-9 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-[13px] text-[#334155] outline-none focus:border-[#2563EB]";

const typeLabels: Record<string, string> = {
  TRANSFER: "Điều chuyển",
  RECALL: "Thu hồi",
  RELOCATE: "Thay đổi vị trí",
  RETIRE: "Ngừng sử dụng",
};

const statusColors: Record<string, string> = {
  PENDING_HANDOVER: "bg-amber-100 text-amber-700",
  PENDING_RECEIPT: "bg-blue-100 text-blue-700",
  REJECTED: "bg-red-100 text-red-700",
  PENDING_RECONCILIATION: "bg-red-100 text-red-700",
  COMPLETED: "bg-green-100 text-green-700",
  CANCELLED: "bg-slate-100 text-slate-500",
};

const statusLabels: Record<string, string> = {
  PENDING_HANDOVER: "Chờ bàn giao",
  PENDING_RECEIPT: "Chờ tiếp nhận",
  REJECTED: "Chưa tiếp nhận",
  PENDING_RECONCILIATION: "Chờ đối chiếu",
  COMPLETED: "Hoàn tất",
  CANCELLED: "Đã hủy",
};

type MovementDocument = {
  id: string;
  code: string;
  assetCode: string;
  assetName: string;
  type: string;
  createdAt: string;
  status: string;
  departmentName: string | null;
  receiverName: string | null;
};

function formatDate(value: string) {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleDateString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
  });
}

function getDateTime(value: string) {
  const date = new Date(value);

  if (!Number.isNaN(date.getTime())) {
    return date.getTime();
  }

  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})/);

  if (match) {
    const [, day, month, year] = match;
    return new Date(
      Number(year),
      Number(month) - 1,
      Number(day)
    ).getTime();
  }

  return Number.NaN;
}

function mapDocument(
  document: MovementDocumentRecord
): MovementDocument {
  return {
    id: document.id,
    code: document.code,
    assetCode: document.assetCode,
    assetName: document.assetName,
    type: document.type,
    createdAt: document.createdAt,
    status: document.status,
    departmentName: document.departmentName,
    receiverName: document.receiverName,
  };
}

export default function MovementDocumentsTab() {
  const router = useRouter();

  const [documents, setDocuments] = useState<MovementDocument[]>([]);
  const [loading, setLoading] = useState(true);

  const [keyword, setKeyword] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [department, setDepartment] = useState("");
  const [receiver, setReceiver] = useState("");
  const [period, setPeriod] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [applied, setApplied] = useState({
    keyword: "",
    type: "",
    status: "",
    department: "",
    receiver: "",
    period: "",
    fromDate: "",
    toDate: "",
  });

  const [page, setPage] = useState(1);

  useEffect(() => {
    function loadDocuments() {
      const records = getMovementDocuments();
      setDocuments(records.map(mapDocument));
      setLoading(false);
    }

    loadDocuments();

    return subscribeMovementStore(loadDocuments);
  }, []);

  const departments = useMemo(
    () =>
      Array.from(
        new Set(
          documents
            .map((item) => item.departmentName)
            .filter((item): item is string => Boolean(item))
        )
      ).sort(),
    [documents]
  );

  const receivers = useMemo(
    () =>
      Array.from(
        new Set(
          documents
            .map((item) => item.receiverName)
            .filter((item): item is string => Boolean(item))
        )
      ).sort(),
    [documents]
  );

  const statuses = useMemo(
    () => Array.from(new Set(documents.map((item) => item.status))),
    [documents]
  );

  const filteredDocuments = useMemo(() => {
    return documents.filter((item) => {
      const search = applied.keyword.trim().toLowerCase();

      if (
        search &&
        ![item.code, item.assetCode, item.assetName].some(
          (value) => value.toLowerCase().includes(search)
        )
      ) {
        return false;
      }

      if (applied.type && item.type !== applied.type) {
        return false;
      }

      if (applied.status && item.status !== applied.status) {
        return false;
      }

      if (
        applied.department &&
        item.departmentName !== applied.department
      ) {
        return false;
      }

      if (
        applied.receiver &&
        item.receiverName !== applied.receiver
      ) {
        return false;
      }

      if (applied.period) {
        const created = getDateTime(item.createdAt);

        if (Number.isNaN(created)) return false;

        if (applied.period === "custom") {
          if (
            applied.fromDate &&
            created <
              new Date(
                `${applied.fromDate}T00:00:00`
              ).getTime()
          ) {
            return false;
          }

          if (
            applied.toDate &&
            created >
              new Date(
                `${applied.toDate}T23:59:59.999`
              ).getTime()
          ) {
            return false;
          }
        } else {
          const days = Number(applied.period);

          const start = new Date();
          start.setHours(0, 0, 0, 0);
          start.setDate(start.getDate() - days + 1);

          if (created < start.getTime()) return false;
        }
      }

      return true;
    });
  }, [documents, applied]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredDocuments.length / PAGE_SIZE)
  );

  const currentPage = Math.min(page, totalPages);

  const displayedDocuments = filteredDocuments.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  function handleSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setApplied({
      keyword,
      type,
      status,
      department,
      receiver,
      period,
      fromDate,
      toDate,
    });

    setPage(1);
  }

  function handleReset() {
    setKeyword("");
    setType("");
    setStatus("");
    setDepartment("");
    setReceiver("");
    setPeriod("");
    setFromDate("");
    setToDate("");

    setApplied({
      keyword: "",
      type: "",
      status: "",
      department: "",
      receiver: "",
      period: "",
      fromDate: "",
      toDate: "",
    });

    setPage(1);
  }

  // Điều hướng đến trang chi tiết theo loại phiếu.
  // Giữ nguyên route Điều chuyển và Thu hồi hiện tại.
  function handleViewDetail(document: MovementDocument) {
    const id = encodeURIComponent(document.id);

    switch (document.type) {
      case "TRANSFER":
        router.push(`/movements/transfers/${id}`);
        break;

      case "RECALL":
        router.push(`/movements/recalls/${id}`);
        break;

      case "RELOCATE":
      case "RETIRE":
        router.push(`/movements/documents/${id}`);
        break;

      default:
        console.warn(
          "Loại phiếu chưa hỗ trợ:",
          document.type
        );
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <form onSubmit={handleSearch}>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <input
              aria-label="Tìm mã phiếu hoặc tài sản"
              type="text"
              placeholder="Tìm mã phiếu, mã tài sản..."
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              className={fieldClass}
            />

            <select
              aria-label="Loại biến động"
              value={type}
              onChange={(event) => setType(event.target.value)}
              className={fieldClass}
            >
              <option value="">Tất cả loại biến động</option>
              <option value="TRANSFER">Điều chuyển</option>
              <option value="RECALL">Thu hồi</option>
              <option value="RELOCATE">Thay đổi vị trí</option>
              <option value="RETIRE">Ngừng sử dụng</option>
            </select>

            <select
              aria-label="Trạng thái phiếu"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className={fieldClass}
            >
              <option value="">Tất cả trạng thái</option>
              {statuses.map((item) => (
                <option key={item} value={item}>
                  {statusLabels[item] || item}
                </option>
              ))}
            </select>

            <select
              aria-label="Đơn vị"
              value={department}
              onChange={(event) => setDepartment(event.target.value)}
              className={fieldClass}
            >
              <option value="">Tất cả đơn vị</option>
              {departments.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>

            <select
              aria-label="Người nhận"
              value={receiver}
              onChange={(event) => setReceiver(event.target.value)}
              className={fieldClass}
            >
              <option value="">Tất cả người nhận</option>
              {receivers.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>

            <select
              aria-label="Khoảng thời gian"
              value={period}
              onChange={(event) => setPeriod(event.target.value)}
              className={fieldClass}
            >
              <option value="">Khoảng thời gian</option>
              <option value="7">7 ngày gần đây</option>
              <option value="30">30 ngày gần đây</option>
              <option value="90">90 ngày gần đây</option>
              <option value="custom">Tùy chọn</option>
            </select>
          </div>

          {period === "custom" && (
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-slate-600">
                  Từ ngày
                </label>
                <input
                  type="date"
                  value={fromDate}
                  max={toDate || undefined}
                  onChange={(event) => setFromDate(event.target.value)}
                  className={fieldClass}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-600">
                  Đến ngày
                </label>
                <input
                  type="date"
                  value={toDate}
                  min={fromDate || undefined}
                  onChange={(event) => setToDate(event.target.value)}
                  className={fieldClass}
                />
              </div>
            </div>
          )}

          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="h-9 min-w-28 rounded-md border border-slate-300 px-4 text-sm text-slate-700 hover:bg-slate-50"
            >
              Đặt lại
            </button>

            <button
              type="submit"
              className="h-9 min-w-32 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700"
            >
              Tìm kiếm
            </button>
          </div>
        </form>
      </section>

      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-[13px]">
            <thead className="bg-[#F1F5F9] text-[#475569]">
              <tr>
                {[
                  "Mã phiếu",
                  "Tài sản",
                  "Loại biến động",
                  "Ngày lập",
                  "Trạng thái",
                  "Thao tác",
                ].map((heading) => (
                  <th
                    key={heading}
                    className="px-4 py-3 font-semibold"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {displayedDocuments.map((item) => (
                <tr
                  key={item.id}
                  className="border-t border-slate-200"
                >
                  <td className="px-4 py-3 font-medium text-[#2563EB]">
                    {item.code}
                  </td>

                  <td className="px-4 py-3">
                    <p className="font-medium text-[#2563EB]">
                      {item.assetCode}
                    </p>
                    <p className="mt-1 text-slate-700">
                      {item.assetName}
                    </p>
                  </td>

                  <td className="px-4 py-3">
                    {typeLabels[item.type] || item.type}
                  </td>

                  <td className="px-4 py-3">
                    {formatDate(item.createdAt)}
                  </td>

                  <td className="px-4 py-3">
                    <span
                      className={`inline-block rounded-full px-3 py-1 text-xs ${
                        statusColors[item.status] ||
                        "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {statusLabels[item.status] || item.status}
                    </span>
                  </td>

                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleViewDetail(item)}
                      className="text-[#2563EB] hover:underline"
                    >
                      Xem chi tiết
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Đang tải danh sách phiếu...
          </div>
        ) : filteredDocuments.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Chưa có phiếu biến động hoặc không tìm thấy kết quả phù hợp.
          </div>
        ) : null}

        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-4 text-xs text-slate-500">
          <span>
            {filteredDocuments.length === 0
              ? "0 phiếu"
              : `Hiển thị ${
                  (currentPage - 1) * PAGE_SIZE + 1
                }–${Math.min(
                  currentPage * PAGE_SIZE,
                  filteredDocuments.length
                )} trong ${filteredDocuments.length} phiếu`}
          </span>

          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Trang trước"
              disabled={currentPage === 1}
              onClick={() =>
                setPage((value) => Math.max(1, value - 1))
              }
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E2E8F0] bg-white text-[#64748B] disabled:opacity-40"
            >
              ‹
            </button>

            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[#2563EB] text-sm font-medium text-white">
              {currentPage}
            </span>

            <button
              type="button"
              aria-label="Trang sau"
              disabled={currentPage >= totalPages}
              onClick={() =>
                setPage((value) => value + 1)
              }
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E2E8F0] bg-white text-[#64748B] disabled:opacity-40"
            >
              ›
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
