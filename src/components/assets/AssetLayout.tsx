"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Fragment,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import LoginForm from "@/components/auth/LoginForm";
import NotificationBell from "@/components/notifications/NotificationBell";

import {
  fetchCurrentUser,
  getStoredAuthSession,
  hasAllPermissions,
  hasAnyPermission,
  isRouteAllowed,
  logoutSession,
  subscribeAuthSession,
  type AuthSession,
} from "@/lib/api/auth";

type IconName =
  | "dashboard"
  | "asset"
  | "handover"
  | "transfer"
  | "qr"
  | "inventory"
  | "maintenance"
  | "repair"
  | "report"
  | "notification"
  | "category"
  | "users";

type MenuItem = {
  icon: IconName;
  label: string;
  href: string;
  requiredAnyPermissions?: readonly string[];
};

type MenuGroup = {
  title: string;
  items: MenuItem[];
};

const groups: MenuGroup[] = [
  {
    title: "",
    items: [
      {
        icon: "dashboard",
        label: "Tổng quan",
        href: "/",
      },
    ],
  },
  {
    title: "Quản lý tài sản",
    items: [
      {
        icon: "asset",
        label: "Hồ sơ tài sản",
        href: "/assets",
        requiredAnyPermissions: ["asset.read"],
      },
      {
        icon: "handover",
        label: "Phân bổ và bàn giao",
        href: "/allocations",
        requiredAnyPermissions: [
          "asset.allocation.read",
          "asset.allocation.create",
          "asset.handover.read",
          "asset.handover.receive",
        ],
      },
      {
        icon: "transfer",
        label: "Luân chuyển tài sản",
        href: "/movements",
        requiredAnyPermissions: [
          "asset.transfer.read",
          "asset.transfer.create",
          "asset.transfer.receive",
          "asset.recovery.read",
          "asset.recovery.create",
          "asset.recovery.receive",
          "asset.relocation.create",
          "asset.movement.history.read",
        ],
      },
      {
        icon: "qr",
        label: "QR Code",
        href: "/qr",
        requiredAnyPermissions: ["asset.read"],
      },
      {
        icon: "inventory",
        label: "Kiểm kê",
        href: "",
      },
    ],
  },
  {
    title: "Quản lý kỹ thuật",
    items: [
      {
        icon: "maintenance",
        label: "Bảo trì",
        href: "/maintenance",
        requiredAnyPermissions: [
          "maintenance.read",
          "maintenance.plan.manage",
          "maintenance.progress.read",
          "maintenance.work.read",
          "maintenance.inspection.create",
          "maintenance.work.create",
          "maintenance.work.assign",
          "maintenance.work.cancel",
          "maintenance.work.replace",
          "maintenance.work.execute",
          "maintenance.result.create",
        ],
      },
      {
        icon: "repair",
        label: "Sửa chữa",
        href: "/repairs",
        requiredAnyPermissions: [
          "repair.read",
          "repair.create",
          "repair.claim",
          "repair.assign",
          "repair.execute",
          "repair.edit",
          "repair.observe",
          "repair.observe.exclude",
          "repair.coordinate",
          "repair.cancel",
          "repair.result.create",
          "repair.assessment.update",
        ],
      },
    ],
  },
  {
    title: "Giám sát",
    items: [
      {
        icon: "report",
        label: "Báo cáo và thống kê",
        href: "",
      },
      {
        icon: "notification",
        label: "Thông báo và cảnh báo",
        href: "/notifications",
      },
    ],
  },
  {
    title: "Quản trị",
    items: [
      {
        icon: "category",
        label: "Danh mục",
        href: "",
      },
      {
        icon: "users",
        label: "Quản lý quyền",
        href: "/permissions",
      },
    ],
  },
];

function SidebarIcon({
  name,
}: {
  name: IconName;
}) {
  const commonProps = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  switch (name) {
    case "dashboard":
      return (
        <svg {...commonProps}>
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
        </svg>
      );

    case "asset":
      return (
        <svg {...commonProps}>
          <path d="M12 2 21 7v10l-9 5-9-5V7l9-5Z" />
          <path d="m3.3 7.2 8.7 5 8.7-5" />
          <path d="M12 12.2V22" />
        </svg>
      );

    case "handover":
      return (
        <svg {...commonProps}>
          <rect x="4" y="5" width="16" height="16" rx="2" />
          <path d="M9 3h6v4H9z" />
          <path d="m8 14 3 3 5-6" />
        </svg>
      );

    case "transfer":
      return (
        <svg {...commonProps}>
          <path d="M4 7h16" />
          <path d="m16 3 4 4-4 4" />
          <path d="M20 17H4" />
          <path d="m8 13-4 4 4 4" />
        </svg>
      );

    case "qr":
      return (
        <svg {...commonProps}>
          <rect x="2" y="2" width="8" height="8" rx="1" />
          <rect x="14" y="2" width="8" height="8" rx="1" />
          <rect x="2" y="14" width="8" height="8" rx="1" />
          <path d="M5 5h2v2H5z" />
          <path d="M17 5h2v2h-2z" />
          <path d="M5 17h2v2H5z" />
          <path d="M14 14h3v3h-3z" />
          <path d="M21 14v4" />
          <path d="M14 21h3" />
          <path d="M18 19h3v2h-3" />
        </svg>
      );

    case "inventory":
      return (
        <svg {...commonProps}>
          <path d="m3 6 2 2 3-3" />
          <path d="M11 7h10" />
          <path d="m3 13 2 2 3-3" />
          <path d="M11 14h10" />
          <path d="m3 20 2 2 3-3" />
          <path d="M11 21h10" />
        </svg>
      );

    case "maintenance":
      return (
        <svg {...commonProps}>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M7 3v4M17 3v4M3 10h18" />
          <circle cx="12" cy="15" r="3" />
          <path d="M12 13v2l1.5 1" />
        </svg>
      );

    case "repair":
      return (
        <svg {...commonProps}>
          <path d="M14.7 6.3a5 5 0 0 0-6.4 6.4L3 17.6a2.4 2.4 0 0 0 3.4 3.4l5.3-5.3a5 5 0 0 0 6.4-6.4l-3.2 3.2-3.4-3.4z" />
        </svg>
      );

    case "report":
      return (
        <svg {...commonProps}>
          <path d="M4 20V11" />
          <path d="M9 20V6" />
          <path d="M14 20v-9" />
          <path d="M19 20V3" />
          <path d="M2 20h20" />
        </svg>
      );

    case "notification":
      return (
        <svg {...commonProps}>
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
          <path d="M10 21h4" />
        </svg>
      );

    case "category":
      return (
        <svg {...commonProps}>
          <ellipse cx="12" cy="5" rx="8" ry="3" />
          <path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5" />
          <path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
        </svg>
      );

    case "users":
      return (
        <svg {...commonProps}>
          <circle cx="9" cy="8" r="4" />
          <path d="M2 21v-2a7 7 0 0 1 14 0v2" />
          <path d="M17 5a4 4 0 0 1 0 7" />
          <path d="M19 15a6 6 0 0 1 3 5v1" />
        </svg>
      );
  }
}

function UserAvatar() {
  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#45627F] bg-[#254766]"
    >
      <svg
        width="23"
        height="23"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#E2E8F0"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="8" r="3.5" />

        <path d="M5 20v-1.5a7 7 0 0 1 14 0V20" />
      </svg>
    </span>
  );
}

function LoginGate({
  pathname,
  onSuccess,
}: {
  pathname: string;
  onSuccess: (session: AuthSession) => void;
}) {
  const loginHref =
    pathname && pathname !== "/login"
      ? `/login?next=${encodeURIComponent(pathname)}`
      : "/login";

  return (
    <section className="mx-auto mt-8 max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h1 className="mb-2 text-xl font-bold text-slate-900">
        Đăng nhập hệ thống
      </h1>

      <p className="mb-6 text-sm text-slate-500">
        Sử dụng tài khoản nội bộ để tiếp tục.
      </p>

      <LoginForm onSuccess={onSuccess} />

      <Link
        href={loginHref}
        className="mt-4 block text-center text-xs text-blue-600 hover:underline"
      >
        Mở trang đăng nhập
      </Link>
    </section>
  );
}

const emptySubscribe = () => () => {};

const getServerAuthSnapshot =
  (): AuthSession | null => null;

export default function AssetLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F7FA] p-6 text-sm text-slate-500">
          Đang tải dữ liệu...
        </div>
      }
    >
      <AssetLayoutContent>
        {children}
      </AssetLayoutContent>
    </Suspense>
  );
}

function AssetLayoutContent({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();

  const session = useSyncExternalStore(
    subscribeAuthSession,
    getStoredAuthSession,
    getServerAuthSnapshot
  );

  const isAuthChecked = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [isLoggingOut, setIsLoggingOut] =
    useState(false);

  const accessToken =
    session?.accessToken ?? null;

  useEffect(() => {
    if (!accessToken) return;

    fetchCurrentUser().catch(() => {
      // Nếu token hết hạn, authorizedFetch sẽ tự động refresh hoặc xóa phiên.
    });
  }, [accessToken]);

  async function handleLogout() {
    if (isLoggingOut) return;

    setIsLoggingOut(true);

    try {
      await logoutSession();
    } finally {
      setIsLoggingOut(false);
    }
  }

  const isCreatePage =
    pathname === "/assets/new";

  const isDetailPage =
    pathname.startsWith("/assets/") &&
    !isCreatePage;

  const isAllocationPage =
    pathname === "/allocations" ||
    pathname.startsWith("/allocations/");

  const isHandoverPage =
    pathname === "/handovers" ||
    pathname.startsWith("/handovers/");

  const isMovementPage =
    pathname === "/movements" ||
    pathname.startsWith("/movements/");

  const isQRPage =
    pathname === "/qr" ||
    pathname.startsWith("/qr/");

  const isNotificationPage =
    pathname === "/notifications" ||
    pathname.startsWith("/notifications/");

  const isMaintenancePage =
    pathname === "/maintenance" ||
    pathname.startsWith("/maintenance/");

  const isRepairPage =
    pathname === "/repairs" ||
    pathname.startsWith("/repairs/");

  const maintenancePageName =
    pathname === "/maintenance"
      ? "Danh sách công việc bảo trì"
      : pathname === "/maintenance/plans"
        ? "Danh sách kế hoạch bảo trì"
        : pathname === "/maintenance/plans/new"
          ? "Tạo kế hoạch bảo trì"
          : pathname.startsWith("/maintenance/plans/") &&
              pathname.endsWith("/edit")
            ? "Chỉnh sửa kế hoạch bảo trì"
            : pathname.startsWith("/maintenance/plans/")
              ? "Chi tiết kế hoạch bảo trì"
              : pathname === "/maintenance/periods"
                ? "Theo dõi kỳ hạn & tiến độ"
                : pathname.startsWith("/maintenance/periods/")
                  ? "Chi tiết kỳ bảo trì"
                  : pathname === "/maintenance/works/new"
                    ? "Tạo công việc phát sinh"
                    : pathname.endsWith("/results/new")
                      ? "Ghi nhận kết quả bảo trì"
                      : pathname.startsWith("/maintenance/works/")
                        ? "Chi tiết công việc bảo trì"
                        : pathname.startsWith("/maintenance/results/")
                          ? "Chi tiết kết quả bảo trì"
                          : pathname.startsWith("/maintenance/inspections/")
                            ? "Chi tiết kiểm tra tình trạng"
                            : "Quản lý bảo trì";

  const repairPageName =
    pathname === "/repairs"
      ? "Danh sách phiếu sửa chữa"
      : pathname === "/repairs/new"
        ? "Tạo phiếu sửa chữa"
        : /^\/repairs\/[^/]+\/results\/new\/?$/.test(pathname)
          ? "Ghi nhận kết quả sửa chữa"
          : pathname.startsWith("/repairs/") &&
              pathname.endsWith("/edit")
            ? "Chỉnh sửa phiếu sửa chữa"
            : pathname.startsWith("/repairs/")
              ? "Chi tiết phiếu sửa chữa"
              : "Quản lý sửa chữa";

  const pageName =
    pathname === "/permissions"
      ? "Quản lý quyền"
      : isMaintenancePage
        ? maintenancePageName
        : isRepairPage
          ? repairPageName
          : isMovementPage
            ? pathname === "/movements"
              ? "Quản lý biến động"
              : pathname === "/movements/transfers/new"
                ? "Tạo phiếu điều chuyển"
                : pathname.startsWith("/movements/transfers/")
                  ? "Chi tiết phiếu điều chuyển"
                  : pathname === "/movements/recalls/new"
                    ? "Tạo phiếu thu hồi"
                    : pathname.startsWith("/movements/recalls/")
                      ? "Chi tiết phiếu thu hồi"
                      : "Chi tiết phiếu biến động"
            : isAllocationPage
              ? pathname === "/allocations"
                ? "Chọn tài sản phân bổ"
                : pathname === "/allocations/new"
                  ? "Tạo phân bổ"
                  : "Chi tiết phân bổ"
              : isHandoverPage
                ? pathname === "/handovers"
                  ? "Danh sách phiếu bàn giao"
                  : pathname === "/handovers/new"
                    ? "Tạo phiếu bàn giao"
                    : pathname === "/handovers/history"
                      ? "Lịch sử phân bổ / bàn giao"
                      : "Chi tiết phiếu bàn giao"
                : isCreatePage
                  ? "Ghi nhận tài sản"
                  : isDetailPage
                    ? "Chi tiết hồ sơ tài sản"
                    : "Hồ sơ tài sản";

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-[#0F172A]">
      <aside className="fixed inset-y-0 left-0 z-30 flex w-[260px] flex-col bg-[#102237] px-3 text-white max-md:w-[72px]">
        <div className="shrink-0 border-b border-slate-600/50 px-3 py-5 max-md:px-1">
          <Link
            href="/assets"
            className="block text-[22px] font-bold leading-tight tracking-wide max-md:text-xs"
          >
            GTEL OTS
          </Link>

          <p className="mt-1.5 text-[12px] text-slate-400 max-md:hidden">
            Quản lý tài sản và thiết bị
          </p>
        </div>

        <nav
          aria-label="Điều hướng chức năng"
          className="min-h-0 flex-1 overflow-y-auto py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {groups.map(
            (group, groupIndex) => (
              <div
                key={groupIndex}
                className="mb-3"
              >
                {group.title && (
                  <div className="mb-1.5 flex items-center gap-3 px-3 max-md:hidden">
                    <span className="whitespace-nowrap text-[12px] font-semibold text-slate-400">
                      {group.title}
                    </span>

                    <span className="h-px flex-1 bg-slate-600/60" />
                  </div>
                )}

                <div className="space-y-0.5">
                  {group.items
                    .filter((item) => {
                      if (
                        !item.requiredAnyPermissions ||
                        !session ||
                        !Array.isArray(
                          session.permissions
                        )
                      ) {
                        return true;
                      }

                      return hasAnyPermission(
                        item.requiredAnyPermissions,
                        session.permissions
                      );
                    })
                    .map((item) => {
                      const canManageQr =
                        Array.isArray(
                          session?.permissions
                        ) &&
                        hasAllPermissions(
                          [
                            "asset.read",
                            "asset.qr.read",
                          ],
                          session.permissions
                        );

                      const effectiveHref =
                        item.href === "/qr" &&
                        Array.isArray(
                          session?.permissions
                        ) &&
                        !canManageQr
                          ? "/qr/scan"
                          : item.href;

                      const effectiveLabel =
                        item.href === "/qr" &&
                        Array.isArray(
                          session?.permissions
                        ) &&
                        !canManageQr
                          ? "Quét QR"
                          : item.label;

                      const active =
                        (item.href === "/assets" &&
                          pathname.startsWith("/assets")) ||
                        (item.href === "/allocations" &&
                          (isAllocationPage ||
                            isHandoverPage)) ||
                        (item.href === "/movements" &&
                          isMovementPage) ||
                        (item.href === "/qr" &&
                          isQRPage) ||
                        (item.href === "/maintenance" &&
                          isMaintenancePage) ||
                        (item.href === "/repairs" &&
                          isRepairPage) ||
                        (item.href === "/notifications" &&
                          isNotificationPage) ||
                        (item.href === "/permissions" &&
                          pathname === "/permissions");

                      const itemClass = `flex min-h-9 items-center gap-3 rounded-md px-3 text-[14px] transition-colors ${
                        active
                          ? "bg-[#214D83] font-semibold text-white"
                          : "text-slate-200"
                      }`;

                      const content = (
                        <>
                          <span
                            aria-hidden="true"
                            className="flex h-5 w-5 shrink-0 items-center justify-center"
                          >
                            <SidebarIcon
                              name={item.icon}
                            />
                          </span>

                          <span className="max-md:hidden">
                            {effectiveLabel}
                          </span>
                        </>
                      );

                      return effectiveHref ? (
                        <Link
                          key={item.label}
                          href={effectiveHref}
                          className={`${itemClass} hover:bg-[#214D83]`}
                          title={effectiveLabel}
                        >
                          {content}
                        </Link>
                      ) : (
                        <div
                          key={item.label}
                          className={`${itemClass} cursor-default opacity-75`}
                          title={`${effectiveLabel} (chưa triển khai)`}
                        >
                          {content}
                        </div>
                      );
                    })}
                </div>
              </div>
            )
          )}
        </nav>

        <div className="shrink-0 border-t border-slate-600/50 px-2 py-3">
          <div className="flex items-center gap-3">
            <UserAvatar />

            <div className="min-w-0 flex-1 max-md:hidden">
              <p className="truncate text-[14px] font-semibold leading-5 text-white">
                {session?.user.fullName ||
                  "Chưa đăng nhập"}
              </p>

              <p className="truncate text-[12px] leading-4 text-slate-400">
                {session?.user.email ||
                  "Quản lý tài sản"}
              </p>
            </div>

            {session && (
              <button
                type="button"
                onClick={handleLogout}
                disabled={isLoggingOut}
                title="Đăng xuất"
                aria-label="Đăng xuất"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-300 transition-colors hover:bg-[#214D83] hover:text-white disabled:opacity-50 max-md:hidden"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" />
                  <path d="M14 16l4-4-4-4" />
                  <path d="M9 12h9" />
                </svg>
              </button>
            )}
          </div>
        </div>
      </aside>

      <div className="ml-[260px] min-w-0 max-md:ml-[72px]">
        <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b border-[#E2E8F0] bg-white px-6 max-sm:px-3">
          <nav
            aria-label="Đường dẫn"
            className="flex min-w-0 items-center gap-2 truncate text-[13px]"
          >
            <Link
              href="/"
              className="text-[#64748B] hover:text-blue-600"
            >
              Tổng quan
            </Link>

            <span className="text-[#94A3B8]">
              ›
            </span>

            {isMaintenancePage ? (
              pathname === "/maintenance" ? (
                <span className="truncate font-semibold">
                  Bảo trì
                </span>
              ) : (
                <>
                  <Link
                    href="/maintenance"
                    className="text-[#64748B] hover:text-blue-600"
                  >
                    Bảo trì
                  </Link>

                  <span className="text-[#94A3B8]">
                    ›
                  </span>

                  <span className="truncate font-semibold">
                    {maintenancePageName}
                  </span>
                </>
              )
            ) : isRepairPage ? (
              pathname === "/repairs" ? (
                <span className="truncate font-semibold">
                  Sửa chữa
                </span>
              ) : (
                <>
                  <Link
                    href="/repairs"
                    className="text-[#64748B] hover:text-blue-600"
                  >
                    Sửa chữa
                  </Link>

                  <span className="text-[#94A3B8]">
                    ›
                  </span>

                  <span className="truncate font-semibold">
                    {repairPageName}
                  </span>
                </>
              )
            ) : isNotificationPage ? (
              <span className="truncate font-semibold">
                Thông báo và cảnh báo
              </span>
            ) : isQRPage ? (
              pathname === "/qr" ? (
                <span className="truncate font-semibold">
                  Quản lý mã QR tài sản
                </span>
              ) : (
                <>
                  {Array.isArray(
                    session?.permissions
                  ) &&
                  hasAllPermissions(
                    [
                      "asset.read",
                      "asset.qr.read",
                    ],
                    session.permissions
                  ) ? (
                    <Link
                      href="/qr"
                      className="text-[#64748B] hover:text-blue-600"
                    >
                      Quản lý mã QR tài sản
                    </Link>
                  ) : (
                    <span className="text-[#64748B]">
                      QR Code
                    </span>
                  )}

                  <span className="text-[#94A3B8]">
                    ›
                  </span>

                  <span className="truncate font-semibold">
                    {pathname === "/qr/scan"
                      ? "Quét mã QR"
                      : "Kết quả tra cứu QR"}
                  </span>
                </>
              )
            ) : isMovementPage ? (
              pathname === "/movements" ? (
                <span className="truncate font-semibold">
                  Luân chuyển tài sản
                </span>
              ) : (
                <>
                  <Link
                    href="/movements"
                    className="text-[#64748B] hover:text-blue-600"
                  >
                    Luân chuyển tài sản
                  </Link>

                  <span className="text-[#94A3B8]">
                    ›
                  </span>

                  <span className="truncate font-semibold">
                    {pageName}
                  </span>
                </>
              )
            ) : isAllocationPage || isHandoverPage ? (
              <>
                <Link
                  href="/allocations"
                  className="text-[#64748B] hover:text-blue-600"
                >
                  Phân bổ và bàn giao
                </Link>

                <span className="text-[#94A3B8]">
                  ›
                </span>

                <span className="truncate font-semibold">
                  {pageName}
                </span>
              </>
            ) : isCreatePage || isDetailPage ? (
              <>
                <Link
                  href="/assets"
                  className="text-[#64748B] hover:text-blue-600"
                >
                  Hồ sơ tài sản
                </Link>

                <span className="text-[#94A3B8]">
                  ›
                </span>

                <span className="truncate font-semibold">
                  {pageName}
                </span>
              </>
            ) : (
              <span className="font-semibold">
                {pageName}
              </span>
            )}
          </nav>

          {session ? (
            <NotificationBell />
          ) : (
            <div className="h-10 w-10" />
          )}
        </header>

        <main className="min-h-[calc(100vh-72px)] px-4 py-6 sm:px-6">
          <div className="mx-auto w-full max-w-[1280px]">
            {!isAuthChecked ? (
              <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
                Đang kiểm tra phiên đăng nhập...
              </div>
            ) : !session ? (
              <LoginGate
                pathname={pathname}
                onSuccess={() => {}}
              />
            ) : !Array.isArray(
                session.permissions
              ) ? (
              <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
                Đang tải quyền truy cập RBAC...
              </div>
            ) : !isRouteAllowed(
                pathname,
                session.permissions
              ) ? (
              <section
                role="alert"
                className="mx-auto mt-8 max-w-xl rounded-xl border border-red-200 bg-white p-8 text-center shadow-sm"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-red-600">
                  HTTP 403 · Không đủ quyền truy cập
                </p>

                <h1 className="mt-2 text-xl font-bold text-[#0F172A]">
                  Tài khoản không có quyền truy cập chức năng này
                </h1>

                <p className="mt-2 text-sm text-[#64748B]">
                  Theo ma trận phân quyền RBAC của hệ thống (G1GO-76),
                  tài khoản{" "}
                  <strong>
                    {session.user.fullName}
                  </strong>{" "}
                  chưa được cấp quyền thực hiện thao tác hoặc xem lộ trình{" "}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">
                    {pathname}
                  </code>
                  .
                </p>

                <div className="mt-5 flex flex-wrap justify-center gap-3">
                  {session.permissions.includes(
                    "asset.read"
                  ) && (
                    <Link
                      href="/assets"
                      className="rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                    >
                      Về Hồ sơ tài sản
                    </Link>
                  )}

                  <button
                    type="button"
                    onClick={handleLogout}
                    className="rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-medium text-[#334155] hover:bg-slate-50"
                  >
                    Đổi tài khoản
                  </button>
                </div>
              </section>
            ) : (
              <Fragment key={session.user.id}>
                {children}
              </Fragment>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
