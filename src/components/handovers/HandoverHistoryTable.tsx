
import Link from "next/link";

import { formatDateTime } from "@/components/handovers/HandoverInfo";

import type {
  Allocation,
  TransactionStatus,
} from "@/components/allocations/mockData";

export type HistoryEvent = {
  id: string;
  transactionId: string;
  occurredAt: string;
  action: string;
  relatedParty: string;
  status: TransactionStatus;
  statusLabel: string;
  detailUrl: string;
};

type HandoverHistoryTableProps = {
  transactions: Allocation[];
};

const statusColors: Record<TransactionStatus, string> = {
  DRAFT: "bg-amber-100 text-amber-700",
  PENDING: "bg-amber-100 text-amber-700",
  COMPLETED: "bg-green-100 text-green-700",
  CANCELLED: "bg-red-100 text-red-700",
};

// Dựng lại các mốc giao nhận từ dữ liệu giao dịch demo
function buildHistoryEvents(
  transactions: Allocation[]
): HistoryEvent[] {
  const events: HistoryEvent[] = [];

  transactions.forEach((transaction) => {
    const allocationUrl =
      `/allocations/${encodeURIComponent(transaction.id)}`;

    const handoverUrl =
      `/handovers/${encodeURIComponent(transaction.id)}`;

    const receiver = [
      transaction.custodian_name,
      transaction.department_name,
    ]
      .filter(Boolean)
      .join(" / ");

    events.push({
      id: `${transaction.id}-allocation`,
      transactionId: transaction.id,
      occurredAt: transaction.created_at,
      action: "Phân bổ",
      relatedParty: receiver || "—",
      status: "DRAFT",
      statusLabel: "Chờ bàn giao",
      detailUrl: allocationUrl,
    });

    if (transaction.handover_at && transaction.handover_by) {
      events.push({
        id: `${transaction.id}-handover`,
        transactionId: transaction.id,
        occurredAt: transaction.handover_at,
        action: "Bàn giao",
        relatedParty: `${
          transaction.handover_by_name || "—"
        } → ${transaction.custodian_name || "—"}`,
        status: "PENDING",
        statusLabel: "Chờ tiếp nhận",
        detailUrl: handoverUrl,
      });
    }

    if (
      transaction.responded_at &&
      transaction.receipt_result
    ) {
      const isReceived =
        transaction.receipt_result === "RECEIVED";

      events.push({
        id: `${transaction.id}-receipt`,
        transactionId: transaction.id,
        occurredAt: transaction.responded_at,
        action: "Xác nhận tiếp nhận",
        relatedParty: receiver || "—",
        status: isReceived ? "COMPLETED" : "CANCELLED",
        statusLabel: isReceived
          ? "Đã tiếp nhận"
          : "Chưa tiếp nhận",
        detailUrl: handoverUrl,
      });
    }
  });

  return events.sort(
    (a, b) =>
      Date.parse(b.occurredAt) - Date.parse(a.occurredAt)
  );
}

export default function HandoverHistoryTable({
  transactions,
}: HandoverHistoryTableProps) {
  const events = buildHistoryEvents(transactions);

  return (
    <section className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
      <div className="px-5 pb-2 pt-5">
        <h2 className="border-b border-[#E2E8F0] pb-3 text-lg font-semibold text-[#0F172A]">
          Lịch sử phân bổ / bàn giao
        </h2>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] border-collapse text-left text-[13px]">
          <thead className="bg-[#F1F5F9] text-[#334155]">
            <tr>
              <th className="w-[16%] px-5 py-3.5 font-semibold">
                Thời điểm
              </th>

              <th className="w-[19%] px-5 py-3.5 font-semibold">
                Nghiệp vụ
              </th>

              <th className="w-[28%] px-5 py-3.5 font-semibold">
                Người / đơn vị liên quan
              </th>

              <th className="w-[25%] px-5 py-3.5 text-center font-semibold">
                Trạng thái tại thời điểm ghi nhận
              </th>

              <th className="w-[12%] px-5 py-3.5 text-center font-semibold">
                Thao tác
              </th>
            </tr>
          </thead>

          <tbody>
            {events.map((event) => (
              <tr
                key={event.id}
                className="border-b border-[#E2E8F0] transition-colors hover:bg-slate-50"
              >
                <td className="whitespace-nowrap px-5 py-5 text-[#334155]">
                  {formatDateTime(event.occurredAt)}
                </td>

                <td className="px-5 py-5 text-[#334155]">
                  {event.action}
                </td>

                <td className="px-5 py-5 text-[#334155]">
                  {event.relatedParty}
                </td>

                <td className="px-5 py-5 text-center">
                  <span
                    className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${
                      statusColors[event.status]
                    }`}
                  >
                    {event.statusLabel}
                  </span>
                </td>

                <td className="px-5 py-5 text-center">
                  <Link
                    href={event.detailUrl}
                    className="whitespace-nowrap font-medium text-[#2563EB] hover:underline"
                  >
                    Xem chi tiết
                  </Link>
                </td>
              </tr>
            ))}

            {events.length === 0 && (
              <tr>
                <td
                  colSpan={5}
                  className="px-5 py-16 text-center text-sm text-[#64748B]"
                >
                  Tài sản chưa có lịch sử phân bổ / bàn giao.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="px-5 py-4 text-[13px] text-[#64748B]">
        {events.length} sự kiện · Trạng thái thể hiện tại thời điểm ghi nhận.
      </div>
    </section>
  );
}
