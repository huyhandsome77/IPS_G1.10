"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";

import {
  categories as defaultCategories,
  models as defaultModels,
  locations as defaultLocations,
  conditionLabels,
  specLabels as defaultSpecLabels,
  type Asset,
  type Condition,
} from "./mockData";
import {
  AssetApiClientError,
  type UICategoryOption,
  type UILocationOption,
  type UIModelOption,
} from "@/types/asset";

type AssetFormProps = {
  existingAssets: Asset[];
  onSave: (
    asset: Asset,
    selectedCategoryOption?: UICategoryOption
  ) => Promise<void> | void;
  catalogCategories?: UICategoryOption[];
  catalogModels?: UIModelOption[];
  catalogLocations?: UILocationOption[];
  catalogSpecLabels?: Record<string, string>;
};

type FormErrors = Record<string, string>;

const inputClass =
  "h-10 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#334155] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

const disabledClass =
  "h-10 w-full rounded-md border border-[#CBD5E1] bg-[#F1F5F9] px-3 text-sm text-[#64748B]";

const labelClass =
  "mb-1.5 block text-sm font-medium text-[#334155]";

export default function AssetForm({
  existingAssets,
  onSave,
  catalogCategories,
  catalogModels,
  catalogLocations,
  catalogSpecLabels,
}: AssetFormProps) {
  const categories: UICategoryOption[] =
    catalogCategories && catalogCategories.length > 0
      ? catalogCategories
      : defaultCategories.map((c) => ({
          ...c,
          code: `CAT_${c.id}`,
          specDefinitionIds: {},
          specLabels: defaultSpecLabels,
        }));

  const models: UIModelOption[] =
    catalogModels && catalogModels.length > 0
      ? catalogModels
      : defaultModels.map((m) => ({
          ...m,
          code: null,
        }));

  const locations: UILocationOption[] =
    catalogLocations && catalogLocations.length > 0
      ? catalogLocations
      : defaultLocations;

  const specLabels: Record<string, string> = {
    ...defaultSpecLabels,
    ...(catalogSpecLabels || {}),
  };

  const parentCategories = [
    ...new Set(categories.map((category) => category.parent)),
  ];

  const [assetCode, setAssetCode] = useState("");
  const [assetName, setAssetName] = useState("");
  const [parentCategory, setParentCategory] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [modelId, setModelId] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [locationId, setLocationId] = useState("");
  const [condition, setCondition] =
    useState<Condition>("UNKNOWN");

  const [specifications, setSpecifications] = useState<
    Record<string, string>
  >({});

  const [errors, setErrors] = useState<FormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  const selectedCategory = categories.find(
    (category) => category.id === Number(categoryId)
  );

  const availableCategories = categories.filter(
    (category) => category.parent === parentCategory
  );

  const availableModels = models.filter(
    (model) => model.categoryId === Number(categoryId)
  );

  const selectedModel = models.find(
    (model) => model.id === Number(modelId)
  );

  const selectedLocation = locations.find(
    (location) => location.id === Number(locationId)
  );

  // Đổi nhóm tài sản thì xóa các lựa chọn phụ thuộc
  function changeParentCategory(value: string) {
    setParentCategory(value);
    setCategoryId("");
    setModelId("");
    setSpecifications({});
    setErrors({});
    setSubmitError("");
  }

  function changeCategory(value: string) {
    setCategoryId(value);
    setModelId("");
    setSpecifications({});
    setErrors({});
    setSubmitError("");
  }

  function updateSpecification(key: string, value: string) {
    setSpecifications((previous) => ({
      ...previous,
      [key]: value,
    }));

    setErrors((previous) => ({
      ...previous,
      [`spec.${key}`]: "",
    }));
  }

  function clearError(field: string) {
    setErrors((previous) => ({
      ...previous,
      [field]: "",
    }));

    setSubmitError("");
  }

  function errorText(field: string) {
    return errors[field] ? (
      <p
        className="mt-1 text-xs text-red-600"
        role="alert"
      >
        {errors[field]}
      </p>
    ) : null;
  }

  // Kiểm tra dữ liệu trước khi lưu
  function validate(): FormErrors {
    const nextErrors: FormErrors = {};

    const normalizedCode = assetCode.trim().toUpperCase();
    const normalizedName = assetName.trim();
    const normalizedSerial = serialNumber.trim();

    if (!normalizedCode) {
      nextErrors.asset_code = "Vui lòng nhập mã tài sản.";
    } else if (normalizedCode.length > 50) {
      nextErrors.asset_code = "Mã tối đa 50 ký tự.";
    } else if (
      existingAssets.some(
        (asset) =>
          asset.asset_code.trim().toUpperCase() ===
          normalizedCode
      )
    ) {
      nextErrors.asset_code =
        "Mã tài sản đã tồn tại trong hệ thống.";
    }

    if (!normalizedName) {
      nextErrors.asset_name = "Vui lòng nhập tên tài sản.";
    } else if (normalizedName.length > 200) {
      nextErrors.asset_name = "Tên tối đa 200 ký tự.";
    }

    if (!parentCategory) {
      nextErrors.parent_category =
        "Vui lòng chọn nhóm tài sản.";
    }

    if (!selectedCategory) {
      nextErrors.category_id =
        "Vui lòng chọn loại thiết bị.";
    }

    if (!selectedModel) {
      nextErrors.model_id = "Vui lòng chọn Model.";
    }

    if (normalizedSerial.length > 150) {
      nextErrors.serial_number = "Serial tối đa 150 ký tự.";
    } else if (
      normalizedSerial &&
      existingAssets.some(
        (asset) =>
          (asset.serial_number ?? "").trim().toUpperCase() ===
          normalizedSerial.toUpperCase()
      )
    ) {
      nextErrors.serial_number =
        "Số serial đã tồn tại trên một tài sản khác.";
    }

    if (selectedCategory) {
      for (const key of selectedCategory.required) {
        if (!specifications[key]?.trim()) {
          nextErrors[`spec.${key}`] =
            `Vui lòng nhập ${
              (specLabels[key] ?? key).toLowerCase()
            }.`;
        }
      }
    }

    return nextErrors;
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (isSubmitting) return;

    setSubmitError("");

    const nextErrors = validate();
    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      document
        .getElementById("asset-form-top")
        ?.scrollIntoView({
          behavior: "smooth",
        });

      return;
    }

    if (!selectedCategory || !selectedModel) return;

    const newAsset: Asset = {
      id: window.crypto.randomUUID(),

      asset_code: assetCode.trim().toUpperCase(),
      asset_name: assetName.trim(),

      parent_category: selectedCategory.parent,
      category_id: selectedCategory.id,
      category_name: selectedCategory.name,

      model_id: selectedModel.id,
      model_name: selectedModel.name,
      manufacturer: selectedModel.manufacturer,

      serial_number: serialNumber.trim() || null,

      condition_status: condition,
      lifecycle_status: "IN_STOCK",

      location_id: selectedLocation?.id ?? null,
      location_name: selectedLocation?.name ?? null,

      department_name: null,
      custodian_name: null,

      specifications: Object.fromEntries(
        Object.entries(specifications)
          .filter(([, value]) => value.trim())
          .map(([key, value]) => [
            key,
            value.trim(),
          ])
      ),

      created_by: "Người dùng",
      created_at: new Date().toISOString(),
    };

    try {
      setIsSubmitting(true);
      await onSave(newAsset, selectedCategory);
    } catch (error) {
      if (error instanceof AssetApiClientError) {
        if (Object.keys(error.fieldErrors).length > 0) {
          setErrors((previous) => ({
            ...previous,
            ...error.fieldErrors,
          }));
          if (error.fieldErrors.asset_code) {
            document.getElementById("asset-code")?.focus();
          } else if (error.fieldErrors.serial_number) {
            document.getElementById("asset-serial")?.focus();
          }
        } else {
          setSubmitError(error.message);
        }
      } else if (
        error instanceof Error &&
        error.message === "DUPLICATE_ASSET_CODE"
      ) {
        setErrors((previous) => ({
          ...previous,
          asset_code:
            "Mã tài sản đã tồn tại trong hệ thống.",
        }));

        document
          .getElementById("asset-code")
          ?.focus();
      } else {
        setSubmitError(
          error instanceof Error && error.message
            ? error.message
            : "Không thể lưu hồ sơ. Vui lòng thử lại."
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form
      id="asset-form-top"
      autoComplete="off"
      onSubmit={handleSubmit}
      noValidate
      className="space-y-6"
    >
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">
            Thông tin chung
          </h2>

          <span className="text-xs text-[#64748B]">
            <span className="text-red-600">*</span>{" "}
            Bắt buộc
          </span>
        </div>

        <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2">
          <div>
            <label
              htmlFor="asset-code"
              className={labelClass}
            >
              Mã tài sản{" "}
              <span className="text-red-600">*</span>
            </label>

            <input
              id="asset-code"
              name="asset_code"
              type="text"
              value={assetCode}
              onChange={(event) => {
                setAssetCode(event.target.value);
                clearError("asset_code");
              }}
              placeholder="Nhập mã tài sản"
              maxLength={50}
              autoComplete="off"
              aria-invalid={Boolean(errors.asset_code)}
              className={`${inputClass} ${
                errors.asset_code ? "border-red-500" : ""
              }`}
            />

            {errorText("asset_code")}
          </div>

          <div>
            <label
              htmlFor="asset-name"
              className={labelClass}
            >
              Tên tài sản{" "}
              <span className="text-red-600">*</span>
            </label>

            <input
              id="asset-name"
              name="asset_name"
              type="text"
              value={assetName}
              onChange={(event) => {
                setAssetName(event.target.value);
                clearError("asset_name");
              }}
              placeholder="Nhập tên tài sản"
              maxLength={200}
              autoComplete="off"
              aria-invalid={Boolean(errors.asset_name)}
              className={`${inputClass} ${
                errors.asset_name ? "border-red-500" : ""
              }`}
            />

            {errorText("asset_name")}
          </div>

          <div>
            <label
              htmlFor="asset-parent"
              className={labelClass}
            >
              Nhóm tài sản{" "}
              <span className="text-red-600">*</span>
            </label>

            <select
              id="asset-parent"
              value={parentCategory}
              onChange={(event) =>
                changeParentCategory(event.target.value)
              }
              className={`${inputClass} ${
                errors.parent_category
                  ? "border-red-500"
                  : ""
              }`}
            >
              <option value="">
                Chọn nhóm tài sản
              </option>

              {parentCategories.map((parent) => (
                <option key={parent} value={parent}>
                  {parent}
                </option>
              ))}
            </select>

            {errorText("parent_category")}
          </div>

          <div>
            <label
              htmlFor="asset-category"
              className={labelClass}
            >
              Loại thiết bị{" "}
              <span className="text-red-600">*</span>
            </label>

            <select
              id="asset-category"
              value={categoryId}
              onChange={(event) =>
                changeCategory(event.target.value)
              }
              disabled={!parentCategory}
              className={`${
                !parentCategory
                  ? disabledClass
                  : inputClass
              } ${
                errors.category_id ? "border-red-500" : ""
              }`}
            >
              <option value="">
                {parentCategory
                  ? "Chọn loại thiết bị"
                  : "Chọn nhóm tài sản trước"}
              </option>

              {availableCategories.map((category) => (
                <option
                  key={category.id}
                  value={category.id}
                >
                  {category.name}
                </option>
              ))}
            </select>

            {errorText("category_id")}
          </div>

          <div>
            <label
              htmlFor="asset-model"
              className={labelClass}
            >
              Model{" "}
              <span className="text-red-600">*</span>
            </label>

            <select
              id="asset-model"
              value={modelId}
              onChange={(event) => {
                setModelId(event.target.value);
                clearError("model_id");
              }}
              disabled={!categoryId}
              className={`${
                !categoryId
                  ? disabledClass
                  : inputClass
              } ${
                errors.model_id ? "border-red-500" : ""
              }`}
            >
              <option value="">
                {categoryId
                  ? "Chọn Model"
                  : "Chọn loại thiết bị trước"}
              </option>

              {availableModels.map((model) => (
                <option
                  key={model.id}
                  value={model.id}
                >
                  {model.name}
                </option>
              ))}
            </select>

            {errorText("model_id")}
          </div>

          <div>
            <label
              htmlFor="manufacturer"
              className={labelClass}
            >
              Nhà sản xuất
            </label>

            <input
              id="manufacturer"
              type="text"
              readOnly
              value={selectedModel?.manufacturer ?? ""}
              placeholder="Tự động hiển thị theo Model"
              className={disabledClass}
            />
          </div>

          <div>
            <label
              htmlFor="asset-serial"
              className={labelClass}
            >
              Số serial
            </label>

            <input
              id="asset-serial"
              name="serial_number"
              type="text"
              value={serialNumber}
              onChange={(event) => {
                setSerialNumber(event.target.value);
                clearError("serial_number");
              }}
              maxLength={150}
              autoComplete="off"
              placeholder="Nhập số serial nếu có"
              className={`${inputClass} ${
                errors.serial_number ? "border-red-500" : ""
              }`}
            />

            {errorText("serial_number")}
          </div>

          <div>
            <label
              htmlFor="asset-location"
              className={labelClass}
            >
              Vị trí ban đầu
            </label>

            <select
              id="asset-location"
              value={locationId}
              onChange={(event) =>
                setLocationId(event.target.value)
              }
              className={inputClass}
            >
              <option value="">
                Chọn vị trí lưu giữ (nếu có)
              </option>

              {locations.map((location) => (
                <option
                  key={location.id}
                  value={location.id}
                >
                  {location.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="asset-condition"
              className={labelClass}
            >
              Tình trạng kỹ thuật{" "}
              <span className="text-red-600">*</span>
            </label>

            <select
              id="asset-condition"
              value={condition}
              onChange={(event) =>
                setCondition(
                  event.target.value as Condition
                )
              }
              className={inputClass}
            >
              {(
                Object.entries(conditionLabels) as [
                  Condition,
                  string,
                ][]
              ).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <p className={labelClass}>
              Trạng thái vòng đời
            </p>

            <div
              className={`${disabledClass} flex items-center gap-3`}
            >
              <span className="rounded-full bg-slate-200 px-3 py-1 text-xs">
                Chưa phân bổ
              </span>

              <span className="text-xs">
                Hệ thống tự thiết lập
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-[#E2E8F0] bg-white p-5">
        <h2 className="mb-5 text-lg font-semibold">
          Thông số kỹ thuật
        </h2>

        {!selectedCategory ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-4 text-center text-sm text-[#64748B]">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#94A3B8"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <path d="M12 11v5" />
              <path
                d="M12 8h.01"
                strokeWidth="2.8"
              />
            </svg>

            <p>
              Vui lòng chọn loại thiết bị để hiển thị
              các thông số kỹ thuật tương ứng.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2">
            {selectedCategory.specs.map((key) => {
              const required =
                selectedCategory.required.includes(key);

              return (
                <div key={key}>
                  <label
                    htmlFor={`spec-${key}`}
                    className={labelClass}
                  >
                    {specLabels[key] ?? key}

                    {required && (
                      <span className="text-red-600">
                        {" "}*
                      </span>
                    )}
                  </label>

                  <input
                    id={`spec-${key}`}
                    type="text"
                    value={specifications[key] ?? ""}
                    onChange={(event) =>
                      updateSpecification(
                        key,
                        event.target.value
                      )
                    }
                    autoComplete="off"
                    placeholder={`Nhập ${(
                      specLabels[key] ?? key
                    ).toLowerCase()}`}
                    aria-invalid={Boolean(
                      errors[`spec.${key}`]
                    )}
                    className={`${inputClass} ${
                      errors[`spec.${key}`]
                        ? "border-red-500"
                        : ""
                    }`}
                  />

                  {errorText(`spec.${key}`)}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {submitError && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          {submitError}
        </div>
      )}

      <div className="flex justify-end gap-3 pb-4">
        <Link
          href="/assets"
          aria-disabled={isSubmitting}
          onClick={(event) => {
            if (isSubmitting) {
              event.preventDefault();
            }
          }}
          className={`inline-flex h-10 items-center rounded-md border border-[#CBD5E1] bg-white px-6 text-sm text-[#334155] ${
            isSubmitting
              ? "pointer-events-none opacity-50"
              : "hover:bg-slate-50"
          }`}
        >
          Hủy
        </Link>

        <button
          type="submit"
          disabled={isSubmitting}
          className="min-w-[145px] rounded-md bg-[#2563EB] px-6 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {isSubmitting
            ? "Đang lưu..."
            : "Lưu hồ sơ"}
        </button>
      </div>
    </form>
  );
}
