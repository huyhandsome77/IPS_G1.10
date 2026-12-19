"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

import type { QRAsset } from "./qrTypes";
import {
  getQRMetadata,
  getQRErrorMessage,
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
  printWindow?: Window | null;
}

function escapeHTML(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function printQRLabel(
  qrImage: string,
  asset: QRAsset,
  printWindow: Window
) {
  const code = escapeHTML(asset.asset_code);
  const name = escapeHTML(asset.asset_name);

  printWindow.document.open();
  printWindow.document.write(`
    <!DOCTYPE html>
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
            background: white;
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
            width: 23mm;
            height: 23mm;
            object-fit: contain;
            flex-shrink: 0;
          }

          .info {
            flex: 1;
            min-width: 0;
            font-family: Arial, sans-serif;
            color: black;
            overflow-wrap: anywhere;
          }

          .code {
            display: block;
            margin-bottom: 2mm;
            font-size: 9pt;
            font-weight: bold;
          }

          .name {
            display: block;
            font-size: 7pt;
            line-height: 1.3;
          }
        </style>
      </head>
      <body>
        <div class="label">
          <img id="qr-image" src="${qrImage}" alt="QR" />
          <div class="info">
            <strong class="code">${code}</strong>
            <span class="name">${name}</span>
          </div>
        </div>
      </body>
    </html>
  `);
  printWindow.document.close();

  const image = printWindow.document.getElementById(
    "qr-image"
  ) as HTMLImageElement | null;

  let started = false;

  const startPrint = () => {
    if (started || printWindow.closed) return;

    started = true;
    printWindow.focus();
    printWindow.print();
  };

  if (image?.complete) {
    startPrint();
  } else if (image) {
    image.onload = startPrint;
    image.onerror = startPrint;
  }
}

export default function QRPreview({
  asset,
  onClose,
  printImmediately = false,
  printWindow = null,
}: QRPreviewProps) {
  const [qrImage, setQrImage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function loadQR() {
      setLoading(true);
      setError("");
      setQrImage("");

      try {
        const metadata = await getQRMetadata(
          asset.id,
          window.location.origin
        );

        const image = await QRCode.toDataURL(metadata.qrUrl, {
          width: 400,
          margin: 2,
          errorCorrectionLevel: "H",
          color: {
            dark: "#000000",
            light: "#FFFFFF",
          },
        });

        if (!cancelled) {
          setQrImage(image);
        }
      } catch (err) {
        if (!cancelled) {
          setError(getQRErrorMessage(err));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadQR();

    return () => {
      cancelled = true;
    };
  }, [asset.id]);

  useEffect(() => {
    if (
      !printImmediately ||
      !qrImage ||
      loading ||
      error ||
      !printWindow ||
      printWindow.closed
    ) {
      return;
    }

    printQRLabel(qrImage, asset, printWindow);
    onClose();
  }, [
    printImmediately,
    qrImage,
    loading,
    error,
    printWindow,
    asset,
    onClose,
  ]);

  function handlePrint() {
    if (!qrImage || loading || error) return;

    const newWindow = window.open(
      "",
      "_blank",
      "width=600,height=450"
    );

    if (!newWindow) {
      setError("Trình duyệt đã chặn cửa sổ in.");
      return;
    }

    printQRLabel(qrImage, asset, newWindow);
  }

  return (
    <>
      {!printImmediately && (
        <QRModal
          title="Xem tem QR tài sản"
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
                className={qrStyles.primaryButton}
                onClick={handlePrint}
                disabled={loading || Boolean(error) || !qrImage}
              >
                In tem QR
              </button>
            </>
          }
        >
          {loading ? (
            <QRLoading message="Đang tải tem QR..." />
          ) : error ? (
            <div
              role="alert"
              className="rounded-lg bg-red-50 p-4 text-sm text-red-700"
            >
              {error}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-6 sm:flex-row">
              <div className="shrink-0 rounded-lg border border-slate-200 bg-white p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrImage}
                  alt={`Mã QR của tài sản ${asset.asset_code}`}
                  width={200}
                  height={200}
                />
              </div>

              <div className="w-full min-w-0">
                <QRAssetInfo asset={asset} />
              </div>
            </div>
          )}
        </QRModal>
      )}

      {printImmediately && error && (
        <div
          role="alert"
          className="fixed bottom-5 right-5 z-[100] rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 shadow-lg"
        >
          {error}
          <button
            type="button"
            onClick={onClose}
            className="ml-3 font-semibold underline"
          >
            Đóng
          </button>
        </div>
      )}
    </>
  );
}
