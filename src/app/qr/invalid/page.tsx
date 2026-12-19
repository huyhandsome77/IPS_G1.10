"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Keyboard,
  ScanLine,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import ManualLookupModal from "@/components/qr/ManualLookupModal";

function QRInvalidContent() {
  // Trạng thái đóng/mở popup tra cứu thủ công
  const [isManualOpen, setIsManualOpen] = useState(false);

  return (
    <div className="space-y-4">
      {/* Tiêu đề trang */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Quét QR
          </h1>

          <p className="mt-1 text-sm text-[#64748B]">
            Kết quả tra cứu tài sản bằng mã QR
          </p>
        </div>

        <Link
          href="/qr"
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
        >
          <ArrowLeft size={16} />
          Quay lại
        </Link>
      </div>

      {/* Màn hình QR không hợp lệ */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-6 md:p-10">
        <div className="mx-auto flex min-h-[420px] max-w-[750px] flex-col items-center justify-center rounded-lg bg-red-50 px-6 py-10 text-center">
          <AlertCircle
            size={54}
            strokeWidth={1.7}
            className="text-red-600"
          />

          <h2 className="mt-5 text-xl font-semibold text-red-700">
            Không tra cứu được tài sản
          </h2>

          <p className="mt-4 max-w-[480px] text-sm leading-6 text-red-600">
            Mã QR không hợp lệ hoặc không thuộc hệ thống quản lý tài sản.
            Vui lòng kiểm tra lại mã QR và thử lại.
          </p>

          {/* Nút thao tác */}
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <Link
              href="/qr/scan"
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#2563EB] bg-white px-5 text-sm font-medium text-[#2563EB] hover:bg-blue-50"
            >
              <ScanLine size={17} />
              Quét lại
            </Link>

            <button
              type="button"
              onClick={() => setIsManualOpen(true)}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#2563EB] bg-white px-5 text-sm font-medium text-[#2563EB] hover:bg-blue-50"
            >
              <Keyboard size={17} />
              Nhập mã tài sản để tra cứu
            </button>
          </div>
        </div>
      </section>

      {/* Popup tra cứu bằng mã tài sản  */}
      <ManualLookupModal
        open={isManualOpen}
        onClose={() => setIsManualOpen(false)}
      />
    </div>
  );
}

export default function QRInvalidPage() {
  return (
    <AssetLayout>
      <QRInvalidContent />
    </AssetLayout>
  );
}
