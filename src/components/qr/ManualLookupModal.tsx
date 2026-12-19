"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";

import {
  lookupAssetCode,
  getQRErrorMessage,
} from "@/components/qr/qrRepository";

interface ManualLookupModalProps {
  open: boolean;
  onClose: () => void;
}

export default function ManualLookupModal({
  open,
  onClose,
}: ManualLookupModalProps) {
  const router = useRouter();

  const [assetCode, setAssetCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Reset form khi đóng popup
  // Chỉ đóng popup khi nhấn phím ESC
  useEffect(() => {
    if (!open) {
      setAssetCode("");
      setError("");
      return;
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener("keydown", handleEscape);
    };
  }, [open, onClose]);

  // Tra cứu tài sản bằng mã nhập thủ công
  async function handleLookup(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (loading) return;

    const code = assetCode.trim();

    if (!code) {
      setError("Vui lòng nhập mã tài sản.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const asset = await lookupAssetCode(code);

      // Chuyển đến màn hình thông tin tài sản 05.4
      // Không chuyển thẳng đến hồ sơ tài sản
      router.push(
        `/qr/manual?assetCode=${encodeURIComponent(
          asset.asset_code
        )}`
      );

      onClose();
    } catch (err) {
      setError(getQRErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(event) => {
        // Chỉ đóng khi nhấn vào vùng nền tối
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="manual-lookup-title"
        className="w-full max-w-[395px] rounded-lg bg-white p-4 shadow-xl"
      >
        {/* Tiêu đề popup */}
        <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
          <h2
            id="manual-lookup-title"
            className="text-base font-semibold text-[#0F172A]"
          >
            Tra cứu bằng mã tài sản
          </h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng popup"
            className="text-[#64748B] hover:text-[#0F172A]"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form nhập mã tài sản */}
        <form onSubmit={handleLookup}>
          <div className="px-5 py-7">
            <label
              htmlFor="manual-asset-code"
              className="sr-only"
            >
              Mã tài sản
            </label>

            <input
              id="manual-asset-code"
              type="text"
              value={assetCode}
              onChange={(event) => {
                setAssetCode(event.target.value);
                setError("");
              }}
              placeholder="Nhập mã tài sản (VD: TS-0001)"
              autoFocus
              disabled={loading}
              className="h-10 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm outline-none focus:border-[#2563EB] disabled:bg-slate-50"
            />

            {/* Hiển thị lỗi nếu nhập sai */}
            {error && (
              <p
                role="alert"
                className="mt-2 text-sm text-red-600"
              >
                {error}
              </p>
            )}
          </div>

          {/* Nút thao tác */}
          <div className="flex justify-end gap-3 pb-1">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="h-9 rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50 disabled:opacity-60"
            >
              Hủy
            </button>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {loading && (
                <Loader2
                  size={15}
                  className="animate-spin"
                />
              )}
              Tra cứu
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
