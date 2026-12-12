"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import {
  businessStateColors,
  businessStateLabels,
  fetchRecoveries,
  fetchTransfers,
  transactionTypeLabels,
  type ApiMovementTicketDto,
  type MovementBusinessState,
} from "@/lib/api/movements";

const PAGE_SIZE = 10;

const fieldClass =
  "h-9 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-[13px] text-[#334155] outline-none focus:border-[#2563EB]";

function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

export default function MovementDocumentsTab() {
  const router = useRouter();

  const [documents, setDocuments] = useState<ApiMovementTicketDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [keyword, setKeyword] = useState("");
  const [type, setType] = useState<"" | "TRANSFER" | "RECOVERY">("");
  const [stateFilter, setStateFilter] = useState<"" | MovementBusinessState>("");
  const [department, setDepartment] = useState("");
  const [receiver, setReceiver] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    let mounted = true;

    async function load() {
      setLoading(true);
      setError("");
      try {
        const [transfersRes, recoveriesRes] = await Promise.allSettled([
          fetchTransfers({ limit: 100 }),
          fetchRecoveries({ limit: 100 }),
        ]);

        if (!mounted) return;

        const combined: ApiMovementTicketDto[] = [];
        const errors: string[] = [];

        if (transfersRes.status === "fulfilled") {
          combined.push(...transfersRes.value);
        } else {
          errors.push(
            transfersRes.reason instanceof Error
              ? transfersRes.reason.message
              : "Không thể tải danh sách điều chuyển."
          );
        }

        if (recoveriesRes.status === "fulfilled") {
          combined.push(...recoveriesRes.value);
        } else {
          errors.push(
            recoveriesRes.reason instanceof Error
              ? recoveriesRes.reason.message
              : "Không thể tải danh sách thu hồi."
          );
        }

        combined.sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );

        setDocuments(combined);
        if (combined.length === 0 && errors.length === 2) {
          setError(errors[0]);
        }
      } catch (err) {
        if (!mounted) return;
        setError(
          err instanceof Error
            ? err.message
            : "Không thể tải danh sách phiếu biến động."
        );
      } finally {
        if (mounted) setLoading(false);
      }
    }

    void load();
    return () => {
      mounted = false;
    };
  }, [reloadKey]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const doc of documents) {
      const name =
        doc.to?.department?.departmentName ||
        doc.from?.department?.departmentName;
      if (name) set.add(name);
    }
    return Array.from(set).sort();
  }, [documents]);

  const receivers = useMemo(() => {
    const set = new Set<string>();
    for (const doc of documents) {
      const name =
        doc.expectedReceiver?.fullName ||
        doc.designatedRecipient?.fullName ||
        doc.to?.custodian?.fullName;
      if (name) set.add(name);
    }
    return Array.from(set).sort();
  }, [documents]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const fromMs = fromDate ? new Date(`${fromDate}T00:00:00+07:00`).getTime() : null;
    const toMs = toDate ? new Date(`${toDate}T23:59:59+07:00`).getTime() : null;

    return documents.filter((doc) => {
      const deptName =
        doc.to?.department?.departmentName ||
        doc.from?.department?.departmentName ||
        "";
      const recvName =
        doc.expectedReceiver?.fullName ||
        doc.designatedRecipient?.fullName ||
        doc.to?.custodian?.fullName ||
        "";

      const matchKw =
        !kw ||
        doc.transactionCode.toLowerCase().includes(kw) ||
        (doc.assetCode ?? "").toLowerCase().includes(kw) ||
        (doc.assetName ?? "").toLowerCase().includes(kw) ||
        deptName.toLowerCase().includes(kw) ||
        recvName.toLowerCase().includes(kw);

      const matchType = !type || doc.transactionType === type;
      const matchState = !stateFilter || doc.businessState === stateFilter;
      const matchDept = !department || deptName === department;
      const matchRecv = !receiver || recvName === receiver;

      const createdMs = new Date(doc.createdAt).getTime();
      const matchFrom = fromMs === null || createdMs >= fromMs;
      const matchTo = toMs === null || createdMs <= toMs;

      return (
        matchKw &&
        matchType &&
        matchState &&
        matchDept &&
        matchRecv &&
        matchFrom &&
        matchTo
      );
    });
  }, [documents, keyword, type, stateFilter, department, receiver, fromDate, toDate]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  function handleReset() {
    setKeyword("");
    setType("");
    setStateFilter("");
    setDepartment("");
    setReceiver("");
    setFromDate("");
    setToDate("");
    setPage(1);
  }

  function openDetail(doc: ApiMovementTicketDto) {
    if (doc.transactionType === "RECOVERY") {
      router.push(`/movements/recalls/${encodeURIComponent(doc.id)}`);
    } else {
      router.push(`/movements/transfers/${encodeURIComponent(doc.id)}`);
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
          <input
            type="text"
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm theo mã phiếu, mã/tên tài sản..."
            className={fieldClass}
          />

          <select
            value={type}
            onChange={(e) => {
              setType(e.target.value as "" | "TRANSFER" | "RECOVERY");
              setPage(1);
            }}
            className={fieldClass}
          >
            <option value="">Tất cả loại phiếu</option>
            <option value="TRANSFER">Điều chuyển</option>
            <option value="RECOVERY">Thu hồi</option>
          </select>

          <select
            value={stateFilter}
            onChange={(e) => {
              setStateFilter(e.target.value as "" | MovementBusinessState);
              setPage(1);
            }}
            className={fieldClass}
          >
            <option value="">Tất cả trạng thái</option>
            <option value="AWAITING_HANDOVER">Chờ bàn giao</option>
            <option value="AWAITING_RECEIPT">Chờ tiếp nhận</option>
            <option value="AWAITING_RECONCILIATION">Chờ đối chiếu</option>
            <option value="COMPLETED">Hoàn tất</option>
            <option value="CANCELLED">Đã hủy</option>
          </select>

          <select
            value={department}
            onChange={(e) => {
              setDepartment(e.target.value);
              setPage(1);
            }}
            className={fieldClass}
          >
            <option value="">Tất cả đơn vị</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            value={receiver}
            onChange={(e) => {
              setReceiver(e.target.value);
              setPage(1);
            }}
            className={fieldClass}
          >
            <option value="">Tất cả người nhận</option>
            {receivers.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label="Từ ngày"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className={fieldClass}
          />

          <input
            type="date"
            aria-label="Đến ngày"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            className={fieldClass}
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="h-9 rounded-md border border-[#CBD5E1] bg-white px-3 text-[13px] font-medium text-[#334155] hover:bg-slate-50"
            >
              Đặt lại
            </button>
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              className="h-9 rounded-md bg-[#2563EB] px-3 text-[13px] font-medium text-white hover:bg-blue-700"
            >
              Làm mới
            </button>
          </div>
        </div>
      </section>

      {loading ? (
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
          Đang tải danh sách phiếu biến động...
        </div>
      ) : error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-white p-8 text-center"
        >
          <p className="text-sm text-red-600">{error}</p>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="mt-4 rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Thử lại
          </button>
        </div>
      ) : (
        <section className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
            <h2 className="text-base font-semibold text-[#0F172A]">
              Danh sách phiếu biến động
            </h2>
            <span className="text-xs text-[#64748B]">
              {filtered.length} phiếu
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] border-collapse text-left text-[13px]">
              <thead className="bg-[#F1F5F9] text-[#334155]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Mã phiếu</th>
                  <th className="px-4 py-3 font-semibold">Loại nghiệp vụ</th>
                  <th className="px-4 py-3 font-semibold">Tài sản</th>
                  <th className="px-4 py-3 font-semibold">Đơn vị / Đích</th>
                  <th className="px-4 py-3 font-semibold">Người nhận chỉ định</th>
                  <th className="px-4 py-3 font-semibold">Thời điểm lập</th>
                  <th className="px-4 py-3 text-center font-semibold">Trạng thái</th>
                  <th className="px-4 py-3 text-center font-semibold">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {pageItems.map((doc) => {
                  const destText = [
                    doc.to?.department?.departmentName,
                    doc.to?.location?.locationName,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  const recvName =
                    doc.expectedReceiver?.fullName ||
                    doc.designatedRecipient?.fullName ||
                    doc.to?.custodian?.fullName ||
                    "—";

                  return (
                    <tr
                      key={doc.id}
                      className="border-b border-[#E2E8F0] hover:bg-slate-50"
                    >
                      <td className="px-4 py-3.5 font-semibold text-[#2563EB]">
                        <button
                          type="button"
                          onClick={() => openDetail(doc)}
                          className="text-left hover:underline"
                        >
                          {doc.transactionCode}
                        </button>
                      </td>
                      <td className="px-4 py-3.5 text-[#334155]">
                        {transactionTypeLabels[doc.transactionType] ||
                          doc.transactionType}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-[#0F172A]">
                          {doc.assetCode || "—"}
                        </p>
                        <p className="text-xs text-[#64748B]">
                          {doc.assetName || "—"}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-[#334155]">
                        {destText || "—"}
                      </td>
                      <td className="px-4 py-3.5 text-[#334155]">
                        {recvName}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-[#334155]">
                        {formatDateTime(doc.createdAt)}
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <span
                          className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${
                            businessStateColors[doc.businessState]
                          }`}
                        >
                          {businessStateLabels[doc.businessState]}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <button
                          type="button"
                          onClick={() => openDetail(doc)}
                          className="font-medium text-[#2563EB] hover:underline"
                        >
                          Xem chi tiết
                        </button>
                      </td>
                    </tr>
                  );
                })}

                {pageItems.length === 0 && (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-14 text-center text-sm text-[#64748B]"
                    >
                      Chưa có phiếu biến động nào phù hợp điều kiện lọc.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-[#E2E8F0] px-5 py-3 text-xs text-[#64748B]">
              <span>
                Trang {safePage} / {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded border border-[#CBD5E1] px-2.5 py-1 text-[#334155] hover:bg-slate-50 disabled:opacity-40"
                >
                  Trước
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded border border-[#CBD5E1] px-2.5 py-1 text-[#334155] hover:bg-slate-50 disabled:opacity-40"
                >
                  Sau
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
