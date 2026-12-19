"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, Printer, RefreshCw } from "lucide-react";

import type { QRAsset, QRMetadata } from "./qrTypes";
import {
  getQRErrorMessage,
  getQRImageBlob,
  getQRMetadata,
} from "./qrRepository";
import {
  QRAssetInfo,
  QRLoading,
  QRModal,
  qrStyles,
} from "./Shared";

interface QRPreviewProps {
  asset: QRAsset;
  onClose: () => void;
  printImmediately?: boolean;
}

function escapeHTML(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatCreatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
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

/**
 * In tem QR (khổ đề xuất 50×40 mm theo BA-03: hình QR SVG sắc nét + mã + tên tài sản)
 * Sử dụng iframe ẩn để không bị chặn popup trên trình duyệt/mobile và luôn giải phóng Blob URL.
 */
function printQrViaIframe(
  blobUrl: string,
  asset: QRAsset,
  onDone?: () => void
) {
  const code = escapeHTML(asset.asset_code);
  const name = escapeHTML(asset.asset_name);

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
      URL.revokeObjectURL(blobUrl);
      onDone?.();
    }, 1000);
  };

  const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    cleanup();
    return;
  }

  doc.open();
  doc.write(`<!DOCTYPE html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <title>Tem QR - ${code}</title>
    <style>
      @page {
        size: 50mm 40mm;
        margin: 0;
      }
      * {
        box-sizing: border-box;
      }
      html, body {
        width: 50mm;
        height: 40mm;
        margin: 0;
        padding: 0;
        overflow: hidden;
        background: #ffffff;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .label {
        display: flex;
        align-items: center;
        width: 50mm;
        height: 40mm;
        padding: 2mm;
        gap: 2mm;
        page-break-after: avoid;
        break-after: avoid;
      }
      .label img {
        width: 24mm;
        height: 24mm;
        object-fit: contain;
        flex-shrink: 0;
      }
      .info {
        flex: 1;
        min-width: 0;
        font-family: Arial, sans-serif;
        color: #000000;
        overflow-wrap: anywhere;
      }
      .code {
        display: block;
        margin-bottom: 1.5mm;
        font-size: 9pt;
        font-weight: 700;
        line-height: 1.2;
      }
      .name {
        display: block;
        font-size: 7pt;
        line-height: 1.25;
        display: -webkit-box;
        -webkit-line-clamp: 3;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
    </style>
  </head>
  <body>
    <div class="label">
      <img id="qr-print-img" src="${blobUrl}" alt="Tem QR ${code}" />
      <div class="info">
        <strong class="code">${code}</strong>
        <span class="name">${name}</span>
      </div>
    </div>
  </body>
</html>`);
  doc.close();

  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    win.onafterprint = cleanup;
    win.focus();
    win.print();
    // Dự phòng nếu trình duyệt không phát sự kiện afterprint
    window.setTimeout(cleanup, 60000);
  };

  const img = doc.getElementById("qr-print-img") as HTMLImageElement | null;
  if (!img || img.complete) {
    window.setTimeout(triggerPrint, 80);
  } else {
    img.onload = () => window.setTimeout(triggerPrint, 80);
    img.onerror = cleanup;
  }
}

export default function QRPreview({
  asset,
  onClose,
  printImmediately = false,
}: QRPreviewProps) {
  const [metadata, setMetadata] = useState<QRMetadata | null>(null);
  const [qrImageUrl, setQrImageUrl] = useState("");
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [loading, setLoading] = useState(true);
  const [downloadingFormat, setDownloadingFormat] = useState<
    "png" | "svg" | null
  >(null);
  const [printing, setPrinting] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const retryLoad = useCallback(() => {
    setReloadKey((k) => k + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let createdObjectUrl = "";

    async function loadQR() {
      setLoading(true);
      setError("");
      setActionError("");
      setMetadata(null);
      setQrImageUrl("");

      try {
        if (printImmediately) {
          const svgResult = await getQRImageBlob(asset.id, {
            format: "svg",
            download: false,
            fallbackCode: asset.asset_code,
            signal: controller.signal,
          });
          if (!active) return;

          const printBlobUrl = URL.createObjectURL(svgResult.blob);
          printQrViaIframe(printBlobUrl, asset);
          onClose();
          return;
        }

        const [meta, pngResult] = await Promise.all([
          getQRMetadata(asset.id, controller.signal),
          getQRImageBlob(asset.id, {
            format: "png",
            download: false,
            fallbackCode: asset.asset_code,
            signal: controller.signal,
          }),
        ]);

        if (!active) return;

        createdObjectUrl = URL.createObjectURL(pngResult.blob);
        setMetadata(meta);
        setQrImageUrl(createdObjectUrl);
      } catch (err) {
        if (!active) return;
        if (err instanceof Error && err.name === "AbortError") return;
        setError(getQRErrorMessage(err));
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadQR();

    return () => {
      active = false;
      controller.abort();
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [asset, printImmediately, onClose, reloadKey]);

  async function handlePrint() {
    if (printing || loading || error) return;

    setPrinting(true);
    setActionError("");

    try {
      const svgResult = await getQRImageBlob(asset.id, {
        format: "svg",
        download: false,
        fallbackCode: asset.asset_code,
      });

      const printBlobUrl = URL.createObjectURL(svgResult.blob);
      printQrViaIframe(printBlobUrl, asset, () => {
        setPrinting(false);
      });
    } catch (err) {
      setActionError(getQRErrorMessage(err));
      setPrinting(false);
    }
  }

  async function handleDownload(format: "png" | "svg") {
    if (downloadingFormat || loading || error) return;

    setDownloadingFormat(format);
    setActionError("");

    try {
      const result = await getQRImageBlob(asset.id, {
        format,
        download: true,
        fallbackCode: asset.asset_code,
      });

      const downloadUrl = URL.createObjectURL(result.blob);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = result.filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 2000);
    } catch (err) {
      setActionError(getQRErrorMessage(err));
    } finally {
      setDownloadingFormat(null);
    }
  }

  if (printImmediately) {
    if (!error) return null;
    return (
      <div
        role="alert"
        className="fixed bottom-5 right-5 z-[100] flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 shadow-lg"
      >
        <span>{error}</span>
        <button
          type="button"
          onClick={onClose}
          className="font-semibold underline"
        >
          Đóng
        </button>
      </div>
    );
  }

  return (
    <QRModal
      title="Xem & in tem QR tài sản"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className={qrStyles.secondaryButton}
            onClick={onClose}
          >
            Đóng
          </button>

          <button
            type="button"
            className={qrStyles.secondaryButton}
            onClick={() => void handleDownload("png")}
            disabled={
              loading ||
              Boolean(error) ||
              !qrImageUrl ||
              downloadingFormat !== null
            }
          >
            <Download size={15} />
            {downloadingFormat === "png" ? "Đang tải..." : "Tải PNG"}
          </button>

          <button
            type="button"
            className={qrStyles.secondaryButton}
            onClick={() => void handleDownload("svg")}
            disabled={
              loading ||
              Boolean(error) ||
              !qrImageUrl ||
              downloadingFormat !== null
            }
          >
            <Download size={15} />
            {downloadingFormat === "svg" ? "Đang tải..." : "Tải SVG"}
          </button>

          <button
            type="button"
            className={qrStyles.primaryButton}
            onClick={() => void handlePrint()}
            disabled={loading || Boolean(error) || !qrImageUrl || printing}
          >
            <Printer size={15} />
            {printing ? "Đang chuẩn bị in..." : "In tem QR"}
          </button>
        </>
      }
    >
      {loading ? (
        <QRLoading message="Đang tải tem QR từ máy chủ..." />
      ) : error ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-5 text-center text-sm text-red-700"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={retryLoad}
            className="inline-flex items-center gap-2 rounded-md border border-red-300 bg-white px-4 py-2 text-xs font-medium text-red-700 hover:bg-red-50"
          >
            <RefreshCw size={14} />
            Thử lại
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col items-center gap-6 sm:flex-row">
            <div className="flex shrink-0 flex-col items-center rounded-lg border border-slate-200 bg-white p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrImageUrl}
                alt={`Mã QR của tài sản ${asset.asset_code}`}
                width={200}
                height={200}
                className="h-[200px] w-[200px] object-contain"
              />
              <span className="mt-2 font-mono text-xs font-semibold text-slate-700">
                {asset.asset_code}
              </span>
            </div>

            <div className="w-full min-w-0">
              <QRAssetInfo asset={asset} />

              {metadata && (
                <p className="mt-2 text-xs text-slate-500">
                  Ngày cấp QR: {formatCreatedAt(metadata.createdAt)} · In lại giữ
                  nguyên mã định danh cố định.
                </p>
              )}
            </div>
          </div>

          {actionError && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
            >
              {actionError}
            </div>
          )}
        </div>
      )}
    </QRModal>
  );
}
