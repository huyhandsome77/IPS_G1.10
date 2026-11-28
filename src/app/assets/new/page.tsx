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

import {
  createAssetProfile,
  fetchAssetCatalogs,
  fetchAssetsList,
} from "@/lib/api/assets";
import type {
  UICategoryOption,
  UILocationOption,
  UIModelOption,
} from "@/types/asset";

export default function NewAssetPage() {
  const router = useRouter();

  const [existingAssets, setExistingAssets] =
    useState<Asset[]>([]);
  const [catalogCategories, setCatalogCategories] = useState<
    UICategoryOption[]
  >([]);
  const [catalogModels, setCatalogModels] = useState<
    UIModelOption[]
  >([]);
  const [catalogLocations, setCatalogLocations] = useState<
    UILocationOption[]
  >([]);
  const [catalogSpecLabels, setCatalogSpecLabels] = useState<
    Record<string, string>
  >({});

  const [isReady, setIsReady] = useState(false);
  const [formVersion, setFormVersion] = useState(0);

  useEffect(() => {
    let isMounted = true;

    async function prepareNewForm() {
      try {
        const [apiAssets, catalogs] = await Promise.all([
          fetchAssetsList(),
          fetchAssetCatalogs(),
        ]);

        if (!isMounted) return;

        setExistingAssets(apiAssets);
        setCatalogCategories(catalogs.categories);
        setCatalogModels(catalogs.models);
        setCatalogLocations(catalogs.locations);
        setCatalogSpecLabels(catalogs.specLabels);
      } catch {
        if (!isMounted) return;
        setExistingAssets(initialAssets);
      } finally {
        if (isMounted) {
          setFormVersion((previous) => previous + 1);
          setIsReady(true);
        }
      }
    }

    prepareNewForm();

    return () => {
      isMounted = false;
    };
  }, []);

  async function handleSave(
    asset: Asset,
    selectedCategoryOption?: UICategoryOption
  ): Promise<void> {
    const createdAsset = await createAssetProfile(
      asset,
      selectedCategoryOption
    );

    router.push(
      `/assets/${encodeURIComponent(createdAsset.id)}?created=1`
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
            catalogCategories={catalogCategories}
            catalogModels={catalogModels}
            catalogLocations={catalogLocations}
            catalogSpecLabels={catalogSpecLabels}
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
