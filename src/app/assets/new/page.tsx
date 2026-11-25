
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

import AssetLayout from "@/components/assets/AssetLayout";
import AssetForm from "@/components/assets/AssetForm";

import {
  initialAssets,
  type Asset,
} from "@/components/assets/mockData";

const STORAGE_KEY = "g1go24_demo_assets";

// Đọc các tài sản được lưu trong phiên demo
function readSavedAssets(): Asset[] {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);

    if (!stored) {
      return [];
    }

    const parsed: unknown = JSON.parse(stored);

    return Array.isArray(parsed)
      ? (parsed as Asset[])
      : [];
  } catch {
    return [];
  }
}

export default function NewAssetPage() {
  const router = useRouter();

  const [existingAssets, setExistingAssets] =
    useState<Asset[]>(initialAssets);

  const [isReady, setIsReady] = useState(false);
  const [formVersion, setFormVersion] = useState(0);

  useEffect(() => {
    function prepareNewForm() {
      const savedAssets = readSavedAssets();

      setExistingAssets([
        ...initialAssets,
        ...savedAssets,
      ]);

      // Tạo lại form để xóa dữ liệu nhập từ lần trước
      setFormVersion((previous) => previous + 1);
      setIsReady(true);
    }

    prepareNewForm();

    // Làm mới form nếu trình duyệt khôi phục trang từ bộ nhớ
    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) {
        prepareNewForm();
      }
    }

    window.addEventListener("pageshow", handlePageShow);

    return () => {
      window.removeEventListener(
        "pageshow",
        handlePageShow
      );
    };
  }, []);

  async function handleSave(asset: Asset): Promise<void> {
    const savedAssets = readSavedAssets();

    const normalizedCode = asset.asset_code
      .trim()
      .toUpperCase();

    const allAssets = [
      ...initialAssets,
      ...savedAssets,
    ];

    // Kiểm tra mã trùng trước khi ghi nhận
    const isDuplicate = allAssets.some(
      (item) =>
        item.asset_code.trim().toUpperCase() ===
        normalizedCode
    );

    if (isDuplicate) {
      throw new Error("DUPLICATE_ASSET_CODE");
    }

    // Giả lập thời gian xử lý lưu hồ sơ
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 700);
    });

    const latestSavedAssets = readSavedAssets();

    // Đọc lại dữ liệu để kiểm tra trước khi lưu
    const duplicateBeforeWrite = [
      ...initialAssets,
      ...latestSavedAssets,
    ].some(
      (item) =>
        item.asset_code.trim().toUpperCase() ===
        normalizedCode
    );

    if (duplicateBeforeWrite) {
      throw new Error("DUPLICATE_ASSET_CODE");
    }

    const updatedAssets = [
      ...latestSavedAssets,
      asset,
    ];

    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(updatedAssets)
    );

    router.push(
      `/assets/${encodeURIComponent(asset.id)}?created=1`
    );
  }

  return (
    <AssetLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-bold text-[#0F172A]">
              Ghi nhận tài sản
            </h1>

            <p className="mt-1 text-sm text-[#64748B]">
              Nhập thông tin để tạo hồ sơ tài sản mới
              trong hệ thống
            </p>
          </div>

          <Link
            href="/assets"
            className="inline-flex h-10 items-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-4 text-sm text-[#334155] hover:bg-slate-50"
          >
            <span aria-hidden="true">←</span>
            Quay lại
          </Link>
        </div>

        {isReady ? (
          <AssetForm
            key={formVersion}
            existingAssets={existingAssets}
            onSave={handleSave}
          />
        ) : (
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
            Đang chuẩn bị biểu mẫu...
          </div>
        )}
      </div>
    </AssetLayout>
  );
}
