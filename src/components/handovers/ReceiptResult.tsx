
import {
  InfoField,
  Notice,
  formatDateTime,
} from "@/components/handovers/HandoverInfo";

import {
  allocationConditionLabels,
  type Handover,
} from "@/components/allocations/mockData";

type ReceiptResultProps = {
  handover: Handover;
};

export default function ReceiptResult({
  handover,
}: ReceiptResultProps) {
  const isReceived =
    handover.status === "COMPLETED" &&
    handover.receipt_result === "RECEIVED";

  const isNotReceived =
    handover.receipt_result === "NOT_RECEIVED";

  return (
    <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
      <h2 className="border-b border-[#E2E8F0] pb-3 text-lg font-semibold text-[#0F172A]">
        Kết quả tiếp nhận
      </h2>

      <div className="mt-4">
        {isReceived ? (
          <Notice variant="success">
            Đã xác nhận tiếp nhận thành công.
            Trách nhiệm quản lý tài sản đã được cập nhật
            trong dữ liệu mô phỏng.
          </Notice>
        ) : isNotReceived ? (
          <Notice variant="error">
            Đã ghi nhận kết quả chưa tiếp nhận.
            Trách nhiệm quản lý tài sản chưa được chuyển
            sang bên nhận.
          </Notice>
        ) : (
          <Notice variant="error">
            Phiếu bàn giao đã hủy hoặc không còn hiệu lực.
          </Notice>
        )}
      </div>

      <div className="mt-6 grid grid-cols-3 gap-x-8 gap-y-6 px-5 pb-5 max-lg:grid-cols-2 max-sm:grid-cols-1">
        <InfoField label="Kết quả tiếp nhận">
          <span
            className={
              isReceived
                ? "text-green-700"
                : "text-red-700"
            }
          >
            {isReceived
              ? "Đã tiếp nhận"
              : isNotReceived
                ? "Chưa tiếp nhận"
                : "Đã hủy"}
          </span>
        </InfoField>

        <InfoField label="Người xác nhận">
          {handover.receipt_result
            ? handover.custodian_name
            : "—"}
        </InfoField>

        <InfoField label="Thời điểm xác nhận">
          {formatDateTime(handover.responded_at)}
        </InfoField>

        <InfoField label="Đơn vị tiếp nhận">
          {handover.target_type === "DEPARTMENT"
            ? handover.department_name || "—"
            : "Không áp dụng"}
        </InfoField>

        {isNotReceived ? (
          <InfoField label="Lý do chưa tiếp nhận">
            {handover.receipt_note || "—"}
          </InfoField>
        ) : (
          <InfoField label="Tình trạng thực tế khi nhận">
            {handover.condition_after
              ? allocationConditionLabels[handover.condition_after]
              : "Không ghi nhận thông tin tình trạng"}
          </InfoField>
        )}

        <InfoField label="Trách nhiệm quản lý tài sản">
          <span
            className={
              isReceived
                ? "text-green-700"
                : "text-[#64748B]"
            }
          >
            {isReceived
              ? "Đã chuyển sang bên nhận (demo)"
              : "Chưa chuyển sang bên nhận"}
          </span>
        </InfoField>

        {isReceived && handover.receipt_note && (
          <div className="col-span-full">
            <InfoField label="Ghi chú">
              {handover.receipt_note}
            </InfoField>
          </div>
        )}
      </div>
    </section>
  );
}
