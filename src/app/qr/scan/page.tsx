"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CameraOff,
  Keyboard,
  Loader2,
  QrCode,
  RefreshCw,
} from "lucide-react";
import {
  BrowserQRCodeReader,
  type IScannerControls,
} from "@zxing/browser";

import AssetLayout from "@/components/assets/AssetLayout";
import ManualLookupModal from "@/components/qr/ManualLookupModal";
import { getQRPath } from "@/components/qr/qrRepository";
import { hasPermission } from "@/lib/api/auth";

type CameraStatus =
  | "starting"
  | "scanning"
  | "denied"
  | "unavailable"
  | "error";

function QRScanContent() {
  const router = useRouter();

  const videoRef = useRef<HTMLVideoElement>(null);
  const scannedRef = useRef(false);

  const [status, setStatus] = useState<CameraStatus>("starting");
  const [errorMessage, setErrorMessage] = useState("");
  const [restartKey, setRestartKey] = useState(0);
  const [isManualOpen, setIsManualOpen] = useState(false);

  const backHref = hasPermission("asset.qr.read") ? "/qr" : "/assets";

  const restartCamera = useCallback(() => {
    scannedRef.current = false;
    setStatus("starting");
    setErrorMessage("");
    setRestartKey((key) => key + 1);
  }, []);

  useEffect(() => {
    const videoElement = videoRef.current;
    if (!videoElement) return;

    const video: HTMLVideoElement = videoElement;

    let disposed = false;
    let controls: IScannerControls | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let navigating = false;

    scannedRef.current = false;

    const reader = new BrowserQRCodeReader(undefined, {
      delayBetweenScanAttempts: 300,
      delayBetweenScanSuccess: 1000,
    });

    function releaseVideo() {
      const stream = video.srcObject;

      if (stream instanceof MediaStream) {
        stream.getTracks().forEach((track) => track.stop());
      }

      video.srcObject = null;
    }

    function stopSession() {
      controls?.stop();
      releaseVideo();
    }

    async function startCamera() {
      if (disposed) return;

      setStatus("starting");
      setErrorMessage("");

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setStatus("unavailable");
          setErrorMessage(
            "Trình duyệt không hỗ trợ camera hoặc đang chạy trên kết nối chưa phải HTTPS."
          );
          return;
        }

        const newControls = await reader.decodeFromConstraints(
          {
            audio: false,
            video: {
              facingMode: { ideal: "environment" },
            },
          },
          video,
          (result) => {
            if (
              disposed ||
              navigating ||
              scannedRef.current ||
              !result
            ) {
              return;
            }

            const scannedText = result.getText().trim();
            if (!scannedText) return;

            scannedRef.current = true;
            navigating = true;

            const path = getQRPath(scannedText, window.location.origin);

            controls?.stop();

            if (path) {
              router.push(path);
            } else {
              router.push("/qr/invalid");
            }
          }
        );

        controls = newControls;

        if (disposed || navigating || scannedRef.current) {
          newControls.stop();

          if (disposed) {
            releaseVideo();
          }

          return;
        }

        setStatus("scanning");
      } catch (error) {
        if (disposed || navigating) return;

        const cameraError =
          error instanceof Error ? error : new Error("Không xác định");

        if (
          cameraError.name === "NotAllowedError" ||
          cameraError.name === "PermissionDeniedError"
        ) {
          setStatus("denied");
          setErrorMessage(
            "Bạn chưa cấp quyền sử dụng camera. Hãy cho phép camera trong trình duyệt hoặc tra cứu bằng mã tài sản."
          );
        } else if (
          cameraError.name === "NotFoundError" ||
          cameraError.name === "DevicesNotFoundError"
        ) {
          setStatus("unavailable");
          setErrorMessage(
            "Không tìm thấy camera trên thiết bị. Bạn có thể nhập mã tài sản để tra cứu thay thế."
          );
        } else if (
          cameraError.name === "NotReadableError" ||
          cameraError.name === "TrackStartError"
        ) {
          setStatus("error");
          setErrorMessage(
            "Camera đang được ứng dụng khác sử dụng. Hãy đóng ứng dụng đó rồi thử lại."
          );
        } else {
          setStatus("error");
          setErrorMessage(
            `Không thể khởi động camera: ${cameraError.message}`
          );
        }
      }
    }

    timer = setTimeout(() => {
      if (!disposed) {
        void startCamera();
      }
    }, 250);

    return () => {
      disposed = true;

      if (timer !== null) {
        clearTimeout(timer);
      }

      stopSession();
    };
  }, [restartKey, router]);

  const isStarting = status === "starting";
  const isScanning = status === "scanning";
  const hasError =
    status === "denied" ||
    status === "unavailable" ||
    status === "error";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">Quét QR</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Quét tem QR để tra cứu thông tin tài sản trong phạm vi được cấp
          </p>
        </div>

        <Link
          href={backHref}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50"
        >
          <ArrowLeft size={16} />
          Quay lại
        </Link>
      </div>

      <section className="rounded-lg border border-[#E2E8F0] bg-white p-6 md:p-8">
        <div className="mx-auto max-w-[600px]">
          <div className="relative aspect-[6/4.6] overflow-hidden rounded-lg bg-[#242424]">
            <video
              key={restartKey}
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className={`absolute inset-0 h-full w-full object-cover ${
                isScanning ? "opacity-100" : "opacity-0"
              }`}
            />

            {!hasError && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <div className="relative h-[220px] w-[220px] max-w-[65%]">
                  <span className="absolute left-0 top-0 h-8 w-8 rounded-tl-lg border-l-[3px] border-t-[3px] border-white" />
                  <span className="absolute right-0 top-0 h-8 w-8 rounded-tr-lg border-r-[3px] border-t-[3px] border-white" />
                  <span className="absolute bottom-0 left-0 h-8 w-8 rounded-bl-lg border-b-[3px] border-l-[3px] border-white" />
                  <span className="absolute bottom-0 right-0 h-8 w-8 rounded-br-lg border-b-[3px] border-r-[3px] border-white" />
                </div>

                <p className="mt-7 text-center text-sm text-white">
                  Đưa tem QR vào khung để quét
                </p>
              </div>
            )}

            {isStarting && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#242424]/90 text-white">
                <Loader2 size={36} className="mb-4 animate-spin" />
                <p className="text-sm">Đang khởi động camera...</p>
              </div>
            )}

            {hasError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-8 text-center text-white">
                <CameraOff size={48} />

                <p className="text-base font-semibold">
                  Không thể sử dụng camera
                </p>

                <p className="max-w-[420px] text-sm text-slate-300">
                  {errorMessage}
                </p>

                <div className="flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    onClick={restartCamera}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
                  >
                    <RefreshCw size={16} />
                    Thử lại
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsManualOpen(true)}
                    className="inline-flex items-center gap-2 rounded-lg border border-white/30 bg-white/10 px-5 py-2.5 text-sm font-medium text-white hover:bg-white/20"
                  >
                    <Keyboard size={16} />
                    Nhập mã tài sản
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="inline-flex items-center gap-2 text-sm text-[#64748B]">
              <Camera size={16} />

              {isScanning
                ? "Camera đang hoạt động và tự động nhận diện mã QR."
                : isStarting
                  ? "Đang kết nối camera..."
                  : "Camera chưa hoạt động."}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsManualOpen(true)}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#2563EB] bg-white px-4 text-sm font-medium text-[#2563EB] hover:bg-blue-50"
              >
                <Keyboard size={15} />
                Nhập mã tài sản
              </button>

              <button
                type="button"
                onClick={restartCamera}
                disabled={isStarting}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 text-sm text-[#334155] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw size={15} />
                Khởi động lại
              </button>
            </div>
          </div>

          <div className="mt-4 flex items-start gap-3 rounded-lg border border-blue-100 bg-blue-50 p-4 text-sm text-[#1D4ED8]">
            <QrCode size={18} className="mt-0.5 shrink-0" />
            <p>
              Đặt mã QR của tài sản trong khung quét. Bạn cũng có thể dùng
              camera điện thoại quét trực tiếp hoặc bấm{" "}
              <strong>Nhập mã tài sản</strong> nếu tem bị mờ.
            </p>
          </div>

          {hasError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800"
            >
              <AlertCircle size={18} className="shrink-0" />
              <p>
                Nếu camera vẫn không hoạt động, hãy kiểm tra quyền camera trên
                trình duyệt (yêu cầu HTTPS hoặc localhost) hoặc sử dụng nút{" "}
                <strong>Nhập mã tài sản</strong> để tra cứu thay thế.
              </p>
            </div>
          )}
        </div>
      </section>

      <ManualLookupModal
        open={isManualOpen}
        onClose={() => setIsManualOpen(false)}
      />
    </div>
  );
}

export default function QRScanPage() {
  return (
    <AssetLayout>
      <QRScanContent />
    </AssetLayout>
  );
}
