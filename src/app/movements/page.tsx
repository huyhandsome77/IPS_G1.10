
"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createPortal } from "react-dom";

import AssetLayout from "@/components/assets/AssetLayout";
import MovementDocumentsTab from "@/components/movements/MovementDocumentsTab";
import { fetchAssetsList } from "@/lib/api/assets";
import {
  getMovementDocuments,
  getMovementAssets,
  subscribeMovementStore,
} from "@/components/movements/movementRepository";
import {
  getMovementActionWarning,
  relocateLocations,
  retireAuthorities,
  saveRelocatePreview,
  saveRetirePreview,
} from "@/components/movements/movementActionMockData";

import type {
  UIAsset,
  ConditionStatus,
  LifecycleStatus,
} from "@/types/asset";

type MovementType = "" | "transfer" | "recall" | "relocate" | "retire";
type TabType = "assets" | "documents";

type Filters = {
  keyword: string;
  movement: MovementType;
  category: string;
  department: string;
  location: string;
  custodian: string;
};

const emptyFilters: Filters = {
  keyword: "",
  movement: "",
  category: "",
  department: "",
  location: "",
  custodian: "",
};

const PAGE_SIZE = 10;

const conditionLabels: Record<ConditionStatus, string> = {
  UNKNOWN: "Chưa đánh giá",
  GOOD: "Bình thường",
  DEGRADED: "Cần kiểm tra",
  BROKEN: "Hư hỏng",
};

const conditionColors: Record<ConditionStatus, string> = {
  UNKNOWN: "bg-slate-100 text-slate-600",
  GOOD: "bg-green-100 text-green-700",
  DEGRADED: "bg-amber-100 text-amber-700",
  BROKEN: "bg-red-100 text-red-700",
};

const lifecycleLabels: Record<LifecycleStatus, string> = {
  IN_STOCK: "Chưa phân bổ",
  IN_USE: "Đang sử dụng",
  RETIRED: "Ngừng sử dụng",
  LOST: "Thất lạc",
};

const lifecycleColors: Record<LifecycleStatus, string> = {
  IN_STOCK: "bg-slate-100 text-slate-600",
  IN_USE: "bg-blue-100 text-blue-700",
  RETIRED: "bg-slate-100 text-slate-600",
  LOST: "bg-red-100 text-red-700",
};

const fieldClass =
  "h-9 w-full rounded-md border border-[#CBD5E1] " +
  "bg-white px-3 text-[13px] text-[#334155] " +
  "outline-none focus:border-[#2563EB]";


const RESET_ASSET_CODES_KEY = "ips_g110_fr03_reset_asset_codes";

function applyCompletedMovementUpdates(source: UIAsset[]): UIAsset[] {
  // Đọc danh sách tài sản được khôi phục thủ công.
  let resetAssetCodes = new Set<string>();

  try {
    const raw = localStorage.getItem(RESET_ASSET_CODES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];

    if (Array.isArray(parsed)) {
      resetAssetCodes = new Set(
        parsed.filter((code): code is string => typeof code === "string")
      );
    }
  } catch {
    resetAssetCodes = new Set();
  }

  // Lấy dữ liệu tài sản đã lưu trong Movement Repository.
  const movementAssets = getMovementAssets();

  const resetAssets = new Map(
    movementAssets
      .filter((asset) => resetAssetCodes.has(asset.asset_code))
      .map((asset) => [asset.asset_code, asset])
  );

  const completedDocuments = getMovementDocuments()
    .filter((document) => document.status === "COMPLETED")
    .sort(
      (a, b) =>
        new Date(a.updatedAt).getTime() -
        new Date(b.updatedAt).getTime()
    );

  const updates = new Map<string, Partial<UIAsset>>();

  for (const document of completedDocuments) {
    const assetCode = document.assetCode;

    // Không ghi đè tài sản đã được reset.
    if (resetAssetCodes.has(assetCode)) continue;

    const details = document.details;

    if (!details || typeof details !== "object") continue;

    const record = details as Record<string, unknown>;
    const assetId = String(document.assetId);

    if (document.type === "TRANSFER") {
      const destination = record.destination;

      if (!destination || typeof destination !== "object") continue;

      const target = destination as Record<string, unknown>;

      updates.set(assetId, {
        department_name:
          typeof target.department === "string"
            ? target.department
            : null,
        custodian_name:
          typeof target.receiver === "string"
            ? target.receiver
            : null,
        location_name:
          typeof target.location === "string"
            ? target.location
            : null,
        lifecycle_status: "IN_USE",
      });
    }

    if (document.type === "RECALL") {
      const warehouse = record.warehouse;

      if (!warehouse || typeof warehouse !== "object") continue;

      const target = warehouse as Record<string, unknown>;

      updates.set(assetId, {
        department_id: null,
        department_name: null,
        custodian_id: null,
        custodian_name: null,
        location_name:
          typeof target.name === "string"
            ? target.name
            : null,
        lifecycle_status: "IN_STOCK",
      });
    }

    if (document.type === "RELOCATE") {
      const newLocation = record.newLocation;

      if (!newLocation || typeof newLocation !== "object") continue;

      const target = newLocation as Record<string, unknown>;

      updates.set(assetId, {
        location_name:
          typeof target.name === "string" ? target.name : null,
      });
    }

    if (document.type === "RETIRE") {
      updates.set(assetId, {
        lifecycle_status: "RETIRED",
      });
    }
  }

  return source.map((asset) => {
    // Ưu tiên dữ liệu reset đã được lưu trong Repository.
    const resetAsset = resetAssets.get(asset.asset_code);

    if (resetAsset) {
      return {
        ...asset,
        condition_status: resetAsset.condition_status,
        lifecycle_status: resetAsset.lifecycle_status,
        location_id: resetAsset.location_id,
        location_name: resetAsset.location_name,
        department_id: resetAsset.department_id,
        department_name: resetAsset.department_name,
        custodian_id: resetAsset.custodian_id,
        custodian_name: resetAsset.custodian_name,
      };
    }

    const changes = updates.get(String(asset.id));

    return changes ? { ...asset, ...changes } : asset;
  });
}


function getActionWarning(
  asset: UIAsset,
  action: Exclude<MovementType, "">
): string | null {
  const inUse = asset.lifecycle_status === "IN_USE";
  const hasCustodian = Boolean(
    asset.custodian_id || asset.custodian_name
  );

  if (action === "transfer") {
    if (!inUse || !hasCustodian) {
      return "Tài sản phải đang sử dụng và có người phụ trách.";
    }

    if (asset.condition_status === "BROKEN") {
      return "Không được điều chuyển tài sản hư hỏng.";
    }

    if (
      asset.condition_status === "UNKNOWN" ||
      asset.condition_status === "DEGRADED"
    ) {
      return "Cần kiểm tra thực tế trước khi giao.";
    }
  }

  if (action === "recall") {
    if (!inUse || !hasCustodian) {
      return "Tài sản phải đang sử dụng và có người phụ trách.";
    }
  }

  if (action === "relocate" || action === "retire") {
    return getMovementActionWarning(asset, action);
  }

  return null;
}

function ActionMenu({
  asset,
  onNotice,
  onRelocate,
  onRetire,
}: {
  asset: UIAsset;
  onNotice: (message: string) => void;
  onRelocate: (asset: UIAsset) => void;
  onRetire: (asset: UIAsset) => void;
}) {
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({
    top: 0,
    left: 0,
  });
  const [positioned, setPositioned] = useState(false);

  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;

    const button = buttonRef.current;
    const menu = menuRef.current;

    if (!button || !menu) return;

    const rect = button.getBoundingClientRect();
    const menuWidth = menu.offsetWidth;
    const menuHeight = menu.offsetHeight;

    const gap = 6;
    const margin = 8;

    const spaceBelow =
      window.innerHeight - rect.bottom - margin;

    const spaceAbove = rect.top - margin;

    const openAbove =
      spaceBelow < menuHeight + gap &&
      spaceAbove > spaceBelow;

    const idealTop = openAbove
      ? rect.top - menuHeight - gap
      : rect.bottom + gap;

    const top = Math.max(
      margin,
      Math.min(
        idealTop,
        window.innerHeight - menuHeight - margin
      )
    );

    const left = Math.max(
      margin,
      Math.min(
        rect.right - menuWidth,
        window.innerWidth - menuWidth - margin
      )
    );

    setPosition({ top, left });
    setPositioned(true);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;

      if (
        buttonRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }

      setOpen(false);
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }

    function handleScroll() {
      setOpen(false);
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", handleScroll);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", handleScroll);
    };
  }, [open]);

  const actions: {
    label: string;
    key: Exclude<MovementType, "">;
  }[] = [
    { label: "Điều chuyển", key: "transfer" },
    { label: "Thu hồi", key: "recall" },
    { label: "Thay đổi vị trí", key: "relocate" },
    { label: "Ngừng sử dụng", key: "retire" },
  ];

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Thao tác tài sản ${asset.asset_code}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) {
            setPositioned(false);
          }

          setOpen((previous) => !previous);
        }}
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border p-0 transition-colors ${
          open
            ? "border-blue-200 bg-blue-50 text-blue-600"
            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
        }`}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="5" r="1" />
          <circle cx="12" cy="12" r="1" />
          <circle cx="12" cy="19" r="1" />
        </svg>
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={`Thao tác tài sản ${asset.asset_code}`}
            style={{
              position: "fixed",
              top: position.top,
              left: position.left,
              width: 192,
              zIndex: 9999,
              maxHeight: "calc(100vh - 16px)",
              overflowY: "auto",
              visibility: positioned ? "visible" : "hidden",
            }}
            className="rounded-md border border-slate-200 bg-white py-1 text-left shadow-lg"
          >
            {actions.map((action) => {
              const warning = getActionWarning(
                asset,
                action.key
              );

              return (
                <button
                  key={action.key}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);

                    if (warning) {
                      onNotice(warning);
                      return;
                    }

                    if (action.key === "transfer") {
                      router.push(
                        `/movements/transfers/new?assetId=${encodeURIComponent(asset.id)}`
                      );
                      return;
                    }

                    if (action.key === "recall") {
                      try {
                        sessionStorage.setItem(
                          "fr03_selected_recall_asset",
                          JSON.stringify(asset)
                        );

                        router.push(
                          `/movements/recalls/new?assetId=${encodeURIComponent(asset.id)}`
                        );
                      } catch {
                        onNotice(
                          "Không thể lưu thông tin tài sản được chọn. Vui lòng thử lại."
                        );
                      }
                      return;
                    }

                    if (action.key === "relocate") {
                      onRelocate(asset);
                      return;
                    }

                    if (action.key === "retire") {
                      onRetire(asset);
                    }
                  }}
                  className="w-full px-3 py-2 text-left text-[13px] text-slate-700 hover:bg-blue-50 hover:text-blue-600"
                >
                  <span className="block">
                    {action.label}
                  </span>

                  {warning && (
                    <span className="mt-1 block text-xs text-amber-700">
                      {warning}
                    </span>
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}

export default function MovementsPage() {
  const [assets, setAssets] = useState<UIAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  const [activeTab, setActiveTab] = useState<TabType>("assets");
  const [draft, setDraft] = useState<Filters>({ ...emptyFilters });
  const [filters, setFilters] = useState<Filters>({ ...emptyFilters });
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState("");

  const [selectedActionAsset, setSelectedActionAsset] =
    useState<UIAsset | null>(null);
  const [relocateOpen, setRelocateOpen] = useState(false);
  const [retireOpen, setRetireOpen] = useState(false);
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
  const [actionNotice, setActionNotice] = useState("");

  const [newLocationId, setNewLocationId] = useState("");
  const [relocateReason, setRelocateReason] = useState("");
  const [confirmedMovedAndNotified, setConfirmedMovedAndNotified] =
    useState(false);

  const [retireAuthorityId, setRetireAuthorityId] = useState("");
  const [decisionBasis, setDecisionBasis] = useState("");
  const [retireReason, setRetireReason] = useState("");
  const [confirmedPhysicalCheck, setConfirmedPhysicalCheck] =
    useState(false);

  useEffect(() => {
    let mounted = true;

    async function loadAssets(showLoading = false) {
      if (showLoading) setLoading(true);
      setError("");

      try {
        const data = await fetchAssetsList();

        if (mounted) {
          setAssets(applyCompletedMovementUpdates(data));
        }
      } catch (err: unknown) {
        if (mounted) {
          setError(
            err instanceof Error
              ? err.message
              : "Không tải được danh sách tài sản."
          );
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }

    void loadAssets(true);

    const unsubscribe = subscribeMovementStore(() => {
      void loadAssets();
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [reload]);

  function openRelocateModal(asset: UIAsset) {
    setSelectedActionAsset(asset);
    setNewLocationId("");
    setRelocateReason("");
    setConfirmedMovedAndNotified(false);
    setActionErrors({});
    setActionNotice("");
    setRelocateOpen(true);
  }

  function openRetireModal(asset: UIAsset) {
    setSelectedActionAsset(asset);
    setRetireAuthorityId("");
    setDecisionBasis("");
    setRetireReason("");
    setConfirmedPhysicalCheck(false);
    setActionErrors({});
    setActionNotice("");
    setRetireOpen(true);
  }

  function closeActionModals() {
    setRelocateOpen(false);
    setRetireOpen(false);
    setSelectedActionAsset(null);
    setActionErrors({});
    setActionNotice("");
  }

  function handleRelocateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedActionAsset) return;

    const nextErrors: Record<string, string> = {};
    if (!newLocationId) nextErrors.newLocationId = "Vui lòng chọn vị trí mới.";
    if (!relocateReason.trim()) nextErrors.relocateReason = "Vui lòng nhập lý do thay đổi vị trí.";
    if (!confirmedMovedAndNotified) {
      nextErrors.confirmedMovedAndNotified = "Vui lòng xác nhận đã di chuyển thực tế và thông báo người phụ trách.";
    }

    if (Object.keys(nextErrors).length) {
      setActionErrors(nextErrors);
      return;
    }

    try {
      const document = saveRelocatePreview({
        asset: selectedActionAsset,
        locationId: newLocationId,
        reason: relocateReason,
        confirmedMovedAndNotified,
      });
      closeActionModals();
      setNotice(`Đã thay đổi vị trí tài sản. Mã phiếu: ${document.code}`);
    } catch (error) {
      setActionNotice(
        error instanceof Error ? error.message : "Không thể lưu phiếu thay đổi vị trí."
      );
    }
  }

  function handleRetireSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedActionAsset) return;

    const nextErrors: Record<string, string> = {};
    if (!retireAuthorityId) nextErrors.retireAuthorityId = "Vui lòng chọn người có thẩm quyền.";
    if (!decisionBasis.trim()) nextErrors.decisionBasis = "Vui lòng nhập căn cứ hoặc số quyết định.";
    if (!retireReason.trim()) nextErrors.retireReason = "Vui lòng nhập lý do ngừng sử dụng.";
    if (!confirmedPhysicalCheck) {
      nextErrors.confirmedPhysicalCheck = "Vui lòng xác nhận đã đối chiếu thực tế.";
    }

    if (Object.keys(nextErrors).length) {
      setActionErrors(nextErrors);
      return;
    }

    try {
      const document = saveRetirePreview({
        asset: selectedActionAsset,
        authorityId: retireAuthorityId,
        decisionBasis,
        reason: retireReason,
        confirmedPhysicalCheck,
      });
      closeActionModals();
      setNotice(`Đã ghi nhận ngừng sử dụng tài sản. Mã phiếu: ${document.code}`);
    } catch (error) {
      setActionNotice(
        error instanceof Error ? error.message : "Không thể lưu phiếu ngừng sử dụng."
      );
    }
  }

  const categoryOptions = useMemo(
    () =>
      Array.from(
        new Map(
          assets.map((asset) => [
            String(asset.category_id),
            asset.category_name,
          ])
        ).entries()
      ),
    [assets]
  );

  const departments = useMemo(
    () =>
      Array.from(
        new Set(
          assets
            .map((asset) => asset.department_name)
            .filter((value): value is string => Boolean(value))
        )
      ).sort(),
    [assets]
  );

  const locations = useMemo(
    () =>
      Array.from(
        new Set(
          assets
            .map((asset) => asset.location_name)
            .filter((value): value is string => Boolean(value))
        )
      ).sort(),
    [assets]
  );

  const custodians = useMemo(
    () =>
      Array.from(
        new Set(
          assets
            .map((asset) => asset.custodian_name)
            .filter((value): value is string => Boolean(value))
        )
      ).sort(),
    [assets]
  );

  const filteredAssets = useMemo(() => {
    return assets.filter((asset) => {
      const keyword = filters.keyword.trim().toLocaleLowerCase("vi");

      const matchesKeyword =
        !keyword ||
        [
          asset.asset_code,
          asset.asset_name,
          asset.serial_number ?? "",
        ].some((value) =>
          value.toLocaleLowerCase("vi").includes(keyword)
        );

      if (!matchesKeyword) return false;

      if (
        filters.category &&
        String(asset.category_id) !== filters.category
      ) {
        return false;
      }

      if (
        filters.department &&
        asset.department_name !== filters.department
      ) {
        return false;
      }

      if (
        filters.location &&
        asset.location_name !== filters.location
      ) {
        return false;
      }

      if (
        filters.custodian &&
        asset.custodian_name !== filters.custodian
      ) {
        return false;
      }

      const hasCustodian = Boolean(
        asset.custodian_id || asset.custodian_name
      );

      if (filters.movement === "transfer") {
        return (
          asset.lifecycle_status === "IN_USE" &&
          hasCustodian &&
          asset.condition_status !== "BROKEN"
        );
      }

      if (filters.movement === "recall") {
        return (
          asset.lifecycle_status === "IN_USE" &&
          hasCustodian
        );
      }

      if (filters.movement === "relocate") {
        return (
          asset.lifecycle_status === "IN_USE" ||
          asset.lifecycle_status === "IN_STOCK"
        );
      }

      if (filters.movement === "retire") {
        return (
          asset.lifecycle_status === "IN_STOCK" &&
          !hasCustodian
        );
      }

      return true;
    });
  }, [assets, filters]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredAssets.length / PAGE_SIZE)
  );

  const displayedAssets = filteredAssets.slice(
    (page - 1) * PAGE_SIZE,
    page * PAGE_SIZE
  );

  function renderSelect(
    key: keyof Filters,
    placeholder: string,
    options: [string, string][]
  ) {
    return (
      <select
        aria-label={placeholder}
        value={draft[key]}
        onChange={(event) => {
          setDraft((previous) => ({
            ...previous,
            [key]: event.target.value,
          }));
        }}
        className={fieldClass}
      >
        <option value="">{placeholder}</option>
        {options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    );
  }

  return (
    <AssetLayout>
      <div className="space-y-5">
        <header>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Luân chuyển tài sản
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Quản lý điều chuyển, thu hồi, thay đổi vị trí và
            ngừng sử dụng tài sản.
          </p>
        </header>

        <div
          role="tablist"
          aria-label="Chức năng luân chuyển tài sản"
          className="flex gap-8 border-b border-slate-200 text-sm"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "assets"}
            onClick={() => setActiveTab("assets")}
            className={`border-b-2 pb-2 ${
              activeTab === "assets"
                ? "border-[#2563EB] font-semibold text-[#2563EB]"
                : "border-transparent text-slate-500"
            }`}
          >
            Danh sách tài sản
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "documents"}
            onClick={() => setActiveTab("documents")}
            className={`border-b-2 pb-2 ${
              activeTab === "documents"
                ? "border-[#2563EB] font-semibold text-[#2563EB]"
                : "border-transparent text-slate-500"
            }`}
          >
            Phiếu biến động
          </button>
        </div>

        {activeTab === "documents" ? (
          <MovementDocumentsTab />
        ) : (
          <>
            <section className="rounded-lg border border-slate-200 bg-white p-4">
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  setFilters({ ...draft });
                  setPage(1);
                }}
              >
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <input
                    aria-label="Tìm theo mã, tên hoặc serial"
                    placeholder="Tìm theo mã, tên tài sản..."
                    value={draft.keyword}
                    onChange={(event) =>
                      setDraft((previous) => ({
                        ...previous,
                        keyword: event.target.value,
                      }))
                    }
                    className={fieldClass}
                  />

                  {renderSelect(
                    "movement",
                    "Tất cả loại biến động",
                    [
                      ["transfer", "Điều chuyển"],
                      ["recall", "Thu hồi"],
                      ["relocate", "Thay đổi vị trí"],
                      ["retire", "Ngừng sử dụng"],
                    ]
                  )}

                  {renderSelect(
                    "category",
                    "Tất cả loại thiết bị",
                    categoryOptions
                  )}

                  {renderSelect(
                    "department",
                    "Tất cả đơn vị hiện tại",
                    departments.map((item) => [item, item])
                  )}

                  {renderSelect(
                    "location",
                    "Tất cả vị trí hiện tại",
                    locations.map((item) => [item, item])
                  )}

                  {renderSelect(
                    "custodian",
                    "Tất cả người phụ trách",
                    custodians.map((item) => [item, item])
                  )}
                </div>

                <div className="mt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDraft({ ...emptyFilters });
                      setFilters({ ...emptyFilters });
                      setPage(1);
                    }}
                    className="h-9 min-w-28 rounded-md border border-slate-300 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    Đặt lại
                  </button>

                  <button
                    type="submit"
                    className="h-9 min-w-32 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700"
                  >
                    Tìm kiếm
                  </button>
                </div>
              </form>
            </section>

            {notice && (
              <div
                role="status"
                className="flex items-start justify-between gap-3 rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900"
              >
                <span>{notice}</span>
                <button
                  type="button"
                  aria-label="Đóng thông báo"
                  onClick={() => setNotice("")}
                >
                  ×
                </button>
              </div>
            )}

            <section className="rounded-lg border border-slate-200 bg-white">
              {loading ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  Đang tải danh sách tài sản...
                </div>
              ) : error ? (
                <div
                  role="alert"
                  className="p-10 text-center text-sm"
                >
                  <p className="mb-3 text-red-600">{error}</p>
                  <button
                    type="button"
                    onClick={() => setReload((value) => value + 1)}
                    className="rounded border border-slate-300 px-4 py-2 text-slate-700"
                  >
                    Thử lại
                  </button>
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[920px] text-left text-[13px]">
                      <thead className="bg-[#F1F5F9] text-[#475569]">
                        <tr>
                          {[
                            "Mã / Tên tài sản",
                            "Loại thiết bị",
                            "Đơn vị / Người phụ trách",
                            "Tình trạng kỹ thuật",
                            "Trạng thái vòng đời",
                            "Thao tác",
                          ].map((heading) => (
                            <th
                              key={heading}
                              className={`px-4 py-3 font-semibold ${
                                heading === "Thao tác"
                                  ? "w-[100px] text-center"
                                  : ""
                              }`}
                            >
                              {heading}
                            </th>
                          ))}
                        </tr>
                      </thead>

                      <tbody>
                        {displayedAssets.map((asset) => (
                          <tr
                            key={asset.id}
                            className="border-t border-slate-200"
                          >
                            <td className="px-4 py-3">
                              <Link
                                href={`/assets/${encodeURIComponent(
                                  asset.id
                                )}`}
                                className="font-medium text-[#2563EB] hover:underline"
                              >
                                {asset.asset_code}
                              </Link>

                              <p className="mt-1 text-slate-700">
                                {asset.asset_name}
                              </p>
                            </td>

                            <td className="px-4 py-3">
                              {asset.category_name}
                            </td>

                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-700">
                                {asset.department_name || "Chưa phân bổ"}
                              </p>

                              <p className="mt-1 text-xs text-slate-500">
                                {asset.custodian_name ||
                                  "Chưa có người phụ trách"}
                              </p>
                            </td>

                            <td className="px-4 py-3">
                              <span
                                className={`inline-block rounded-full px-3 py-1 text-xs ${
                                  conditionColors[asset.condition_status]
                                }`}
                              >
                                {conditionLabels[asset.condition_status]}
                              </span>
                            </td>

                            <td className="px-4 py-3">
                              <span
                                className={`inline-block rounded-full px-3 py-1 text-xs ${
                                  lifecycleColors[asset.lifecycle_status]
                                }`}
                              >
                                {lifecycleLabels[asset.lifecycle_status]}
                              </span>
                            </td>

                            <td className="w-[100px] px-4 py-3">
                              <div className="flex items-center justify-center">
                                <ActionMenu
                                  asset={asset}
                                  onNotice={setNotice}
                                  onRelocate={openRelocateModal}
                                  onRetire={openRetireModal}
                                />
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    {filteredAssets.length === 0 && (
                      <p className="py-10 text-center text-sm text-slate-500">
                        Không tìm thấy tài sản phù hợp.
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-200 px-4 py-4 text-xs text-slate-500">
                    <span>
                      {filteredAssets.length === 0
                        ? "0 tài sản"
                        : `Hiển thị ${
                            (page - 1) * PAGE_SIZE + 1
                          }–${Math.min(
                            page * PAGE_SIZE,
                            filteredAssets.length
                          )} trong ${filteredAssets.length} tài sản`}
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Trang trước"
                        disabled={page === 1}
                        onClick={() => setPage((value) => value - 1)}
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E2E8F0] bg-white text-[#64748B] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        ‹
                      </button>

                      <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[#2563EB] text-sm font-medium text-white">
                        {page}
                      </span>

                      <button
                        type="button"
                        aria-label="Trang sau"
                        disabled={page >= totalPages}
                        onClick={() => setPage((value) => value + 1)}
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E2E8F0] bg-white text-[#64748B] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        ›
                      </button>
                    </div>
                  </div>
                </>
              )}
            </section>
          </>
        )}
      </div>

      {(relocateOpen || retireOpen) && selectedActionAsset && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-900/40 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeActionModals();
          }}
        >
          {relocateOpen && (
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="relocate-modal-title"
              className="my-auto w-full max-w-lg rounded-xl bg-white p-5 shadow-xl"
            >
              <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-3">
                <h2 id="relocate-modal-title" className="text-lg font-semibold text-slate-800">
                  Thay đổi vị trí
                </h2>
                <button type="button" onClick={closeActionModals} aria-label="Đóng" className="text-xl text-slate-400 hover:text-slate-700">×</button>
              </div>

              <div className="mb-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-sm font-semibold text-[#2563EB]">
                  {selectedActionAsset.asset_code} – {selectedActionAsset.asset_name}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Người phụ trách: {selectedActionAsset.custodian_name || "Chưa có người phụ trách"}
                  {selectedActionAsset.department_name ? ` • ${selectedActionAsset.department_name}` : ""}
                </p>
              </div>

              <form onSubmit={handleRelocateSubmit} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-[13px] font-medium text-slate-700">Vị trí hiện tại</label>
                    <input readOnly value={selectedActionAsset.location_name || "Chưa cập nhật"} className={fieldClass + " bg-slate-50"} />
                  </div>
                  <div>
                    <label htmlFor="relocate-new-location" className="mb-1.5 block text-[13px] font-medium text-slate-700">Vị trí mới <span className="text-red-500">*</span></label>
                    <select id="relocate-new-location" value={newLocationId} onChange={(event) => { setNewLocationId(event.target.value); setActionErrors((prev) => ({ ...prev, newLocationId: "" })); }} className={fieldClass}>
                      <option value="">Chọn vị trí mới</option>
                      {relocateLocations.map((location) => (
                        <option key={location.id} value={location.id} disabled={location.name === selectedActionAsset.location_name}>
                          {location.name}{location.name === selectedActionAsset.location_name ? " (Hiện tại)" : ""}
                        </option>
                      ))}
                    </select>
                    {actionErrors.newLocationId && <p className="mt-1 text-xs text-red-500">{actionErrors.newLocationId}</p>}
                  </div>
                </div>

                <div>
                  <label htmlFor="relocate-reason" className="mb-1.5 block text-[13px] font-medium text-slate-700">Lý do thay đổi <span className="text-red-500">*</span></label>
                  <textarea id="relocate-reason" rows={3} value={relocateReason} onChange={(event) => { setRelocateReason(event.target.value); setActionErrors((prev) => ({ ...prev, relocateReason: "" })); }} placeholder="Nhập lý do thay đổi vị trí..." className="w-full rounded-md border border-slate-300 px-3 py-2 text-[13px] text-slate-700 outline-none focus:border-[#2563EB]" />
                  {actionErrors.relocateReason && <p className="mt-1 text-xs text-red-500">{actionErrors.relocateReason}</p>}
                </div>

                <div>
                  <label className="flex cursor-pointer items-start gap-2 text-[13px] text-slate-700">
                    <input type="checkbox" checked={confirmedMovedAndNotified} onChange={(event) => { setConfirmedMovedAndNotified(event.target.checked); setActionErrors((prev) => ({ ...prev, confirmedMovedAndNotified: "" })); }} className="mt-0.5 h-4 w-4 accent-[#2563EB]" />
                    <span>Đã di chuyển thực tế và thông báo người phụ trách.</span>
                  </label>
                  {actionErrors.confirmedMovedAndNotified && <p className="mt-1 text-xs text-red-500">{actionErrors.confirmedMovedAndNotified}</p>}
                </div>

                {actionNotice && <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{actionNotice}</div>}

                <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
                  <button type="button" onClick={closeActionModals} className="h-9 min-w-24 rounded-md border border-slate-300 px-4 text-sm text-slate-700">Hủy</button>
                  <button type="submit" className="h-9 min-w-32 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700">Xác nhận</button>
                </div>
              </form>
            </section>
          )}

          {retireOpen && (
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="retire-modal-title"
              className="my-auto w-full max-w-lg rounded-xl bg-white p-5 shadow-xl"
            >
              <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-3">
                <h2 id="retire-modal-title" className="text-lg font-semibold text-slate-800">Ngừng sử dụng tài sản</h2>
                <button type="button" onClick={closeActionModals} aria-label="Đóng" className="text-xl text-slate-400 hover:text-slate-700">×</button>
              </div>

              <div className="mb-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-sm font-semibold text-[#2563EB]">{selectedActionAsset.asset_code} – {selectedActionAsset.asset_name}</p>
                <p className="mt-1 text-xs text-slate-500">{selectedActionAsset.department_name || "Chưa phân bổ"} · {selectedActionAsset.location_name || "Chưa cập nhật"}</p>
              </div>

              <form onSubmit={handleRetireSubmit} className="space-y-4">
                <div>
                  <label htmlFor="retire-authority" className="mb-1.5 block text-[13px] font-medium text-slate-700">Người có thẩm quyền quyết định <span className="text-red-500">*</span></label>
                  <select id="retire-authority" value={retireAuthorityId} onChange={(event) => { setRetireAuthorityId(event.target.value); setActionErrors((prev) => ({ ...prev, retireAuthorityId: "" })); }} className={fieldClass}>
                    <option value="">Chọn người có thẩm quyền</option>
                    {retireAuthorities.map((authority) => <option key={authority.id} value={authority.id}>{authority.name}</option>)}
                  </select>
                  {actionErrors.retireAuthorityId && <p className="mt-1 text-xs text-red-500">{actionErrors.retireAuthorityId}</p>}
                </div>

                <div>
                  <label htmlFor="retire-decision-basis" className="mb-1.5 block text-[13px] font-medium text-slate-700">Căn cứ quyết định <span className="text-red-500">*</span></label>
                  <input id="retire-decision-basis" value={decisionBasis} onChange={(event) => { setDecisionBasis(event.target.value); setActionErrors((prev) => ({ ...prev, decisionBasis: "" })); }} placeholder="Nhập căn cứ hoặc số quyết định..." className={fieldClass} />
                  {actionErrors.decisionBasis && <p className="mt-1 text-xs text-red-500">{actionErrors.decisionBasis}</p>}
                </div>

                <div>
                  <label htmlFor="retire-reason" className="mb-1.5 block text-[13px] font-medium text-slate-700">Lý do ngừng sử dụng <span className="text-red-500">*</span></label>
                  <textarea id="retire-reason" rows={3} value={retireReason} onChange={(event) => { setRetireReason(event.target.value); setActionErrors((prev) => ({ ...prev, retireReason: "" })); }} placeholder="Nhập lý do..." className="w-full rounded-md border border-slate-300 px-3 py-2 text-[13px] text-slate-700 outline-none focus:border-[#2563EB]" />
                  {actionErrors.retireReason && <p className="mt-1 text-xs text-red-500">{actionErrors.retireReason}</p>}
                </div>

                <p className="text-xs text-amber-700">Không thể khôi phục trong phiên bản hiện tại.</p>

                <div>
                  <label className="flex cursor-pointer items-start gap-2 text-[13px] text-slate-700">
                    <input type="checkbox" checked={confirmedPhysicalCheck} onChange={(event) => { setConfirmedPhysicalCheck(event.target.checked); setActionErrors((prev) => ({ ...prev, confirmedPhysicalCheck: "" })); }} className="mt-0.5 h-4 w-4 accent-[#2563EB]" />
                    <span>Đã đối chiếu thực tế và xác nhận ngừng sử dụng.</span>
                  </label>
                  {actionErrors.confirmedPhysicalCheck && <p className="mt-1 text-xs text-red-500">{actionErrors.confirmedPhysicalCheck}</p>}
                </div>

                {actionNotice && <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{actionNotice}</div>}

                <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
                  <button type="button" onClick={closeActionModals} className="h-9 min-w-24 rounded-md border border-slate-300 px-4 text-sm text-slate-700">Hủy</button>
                  <button type="submit" className="h-9 min-w-32 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white hover:bg-blue-700">Xác nhận</button>
                </div>
              </form>
            </section>
          )}
        </div>
      )}
    </AssetLayout>
  );
}
