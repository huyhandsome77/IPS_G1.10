"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  CalendarClock,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Wrench,
} from "lucide-react";

import {
  getStoredAuthSession,
  subscribeAuthSession,
  type AuthSession,
} from "@/lib/api/auth";
import {
  emitNotificationsChanged,
  fetchMaintenanceDeadlineAlerts,
  fetchNotifications,
  fetchRepairAttentionAlerts,
  fetchUnreadNotificationCount,
  formatNotificationRelativeTime,
  getNotificationIconKind,
  markAllNotificationsReadApi,
  markNotificationReadApi,
  resolveNotificationHref,
  subscribeNotificationsChanged,
  type MaintenanceDeadlineAlertItem,
  type NotificationDto,
  type RepairAttentionAlertItem,
} from "@/lib/api/notifications";

const getServerAuthSnapshot = (): AuthSession | null => null;

function NotificationIcon({ eventType }: { eventType: string }) {
  const iconProps = { size: 18, strokeWidth: 1.8 };
  const kind = getNotificationIconKind(eventType);

  switch (kind) {
    case "handover":
      return <ClipboardCheck {...iconProps} />;
    case "transfer":
      return <ArrowLeftRight {...iconProps} />;
    case "recovery":
      return <RotateCcw {...iconProps} />;
    case "maintenance_work":
    case "repair":
      return <Wrench {...iconProps} />;
    case "maintenance_alert":
      return <AlertTriangle {...iconProps} />;
    case "maintenance_completed":
      return <CheckCircle2 {...iconProps} />;
    default:
      return <Info {...iconProps} />;
  }
}

function getNotificationIconTone(eventType: string): string {
  const kind = getNotificationIconKind(eventType);
  if (kind === "maintenance_alert") return "bg-amber-100 text-amber-700";
  if (kind === "maintenance_completed") return "bg-emerald-100 text-emerald-700";
  return "bg-[#DBEAFE] text-[#2563EB]";
}

interface BellInnerProps {
  userId: string;
  canReadMaintenance: boolean;
  canReadRepair: boolean;
  canReadAsset: boolean;
}

function NotificationBellInner({
  userId,
  canReadMaintenance,
  canReadRepair,
  canReadAsset,
}: BellInnerProps) {
  const router = useRouter();
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [items, setItems] = useState<NotificationDto[]>([]);
  const [deadlineAlerts, setDeadlineAlerts] = useState<
    MaintenanceDeadlineAlertItem[]
  >([]);
  const [repairAlerts, setRepairAlerts] = useState<
    RepairAttentionAlertItem[]
  >([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState("");
  const [actionError, setActionError] = useState("");
  const [markingAll, setMarkingAll] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [openedAtMs, setOpenedAtMs] = useState<number>(() => Date.now());
  const [refreshTick, setRefreshTick] = useState(0);

  // Đồng bộ khi có cập nhật từ trang /notifications hoặc các hành động đọc
  useEffect(() => {
    return subscribeNotificationsChanged(() => {
      setRefreshTick((t) => t + 1);
    });
  }, []);

  // Tải số chưa đọc + cảnh báo kỳ hạn bảo trì & sửa chữa khẩn cấp ngay khi mount
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    Promise.all([
      fetchUnreadNotificationCount(controller.signal).catch(() => null),
      canReadMaintenance
        ? fetchMaintenanceDeadlineAlerts({
            includeAsset: canReadAsset,
            limitPerStatus: 3,
            signal: controller.signal,
          }).catch(() => null)
        : Promise.resolve([]),
      canReadRepair
        ? fetchRepairAttentionAlerts({
            limit: 3,
            signal: controller.signal,
          }).catch(() => null)
        : Promise.resolve([]),
    ]).then(([count, alerts, rAlerts]) => {
      if (!active) return;
      if (count !== null) setUnreadCount(count);
      if (alerts !== null) setDeadlineAlerts(alerts);
      if (rAlerts !== null) setRepairAlerts(rAlerts);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [userId, pathname, refreshTick, canReadMaintenance, canReadRepair, canReadAsset]);

  // Tải 5 thông báo gần nhất khi mở dropdown
  useEffect(() => {
    if (!isOpen) return;

    const controller = new AbortController();
    let active = true;

    async function loadRecent() {
      setLoadingList(true);
      setListError("");
      setActionError("");

      try {
        const [listRes, count, alerts, rAlerts] = await Promise.all([
          fetchNotifications({
            page: 1,
            limit: 5,
            status: "ALL",
            signal: controller.signal,
          }),
          fetchUnreadNotificationCount(controller.signal),
          canReadMaintenance
            ? fetchMaintenanceDeadlineAlerts({
                includeAsset: canReadAsset,
                limitPerStatus: 3,
                signal: controller.signal,
              }).catch(() => [])
            : Promise.resolve([]),
          canReadRepair
            ? fetchRepairAttentionAlerts({
                limit: 3,
                signal: controller.signal,
              }).catch(() => [])
            : Promise.resolve([]),
        ]);

        if (!active) return;

        setItems(listRes.data);
        setUnreadCount(count);
        setDeadlineAlerts(alerts);
        setRepairAlerts(rAlerts);
      } catch (err) {
        if (!active) return;
        if (err instanceof Error && err.name === "AbortError") return;
        setListError(
          err instanceof Error
            ? err.message
            : "Không thể tải danh sách thông báo."
        );
      } finally {
        if (active) {
          setLoadingList(false);
        }
      }
    }

    void loadRecent();

    return () => {
      active = false;
      controller.abort();
    };
  }, [isOpen, userId, refreshTick, canReadMaintenance, canReadRepair, canReadAsset]);

  // Đóng dropdown khi bấm ra ngoài hoặc nhấn ESC
  useEffect(() => {
    if (!isOpen) return;

    function handleOutsideClick(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isOpen]);

  const handleToggle = useCallback(() => {
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        setOpenedAtMs(Date.now());
      }
      return next;
    });
  }, []);

  const handleMarkAllRead = useCallback(async () => {
    if (markingAll || unreadCount === 0) return;

    setMarkingAll(true);
    setActionError("");

    try {
      await markAllNotificationsReadApi();
      emitNotificationsChanged();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Không thể đánh dấu tất cả thông báo đã đọc."
      );
    } finally {
      setMarkingAll(false);
    }
  }, [markingAll, unreadCount]);

  const handleNotificationClick = useCallback(
    async (item: NotificationDto) => {
      if (markingId === item.id) return;

      setActionError("");

      if (item.readAt === null) {
        setMarkingId(item.id);
        try {
          const updated = await markNotificationReadApi(item.id);
          setItems((current) =>
            current.map((entry) =>
              entry.id === item.id
                ? { ...entry, readAt: updated.readAt }
                : entry
            )
          );
          emitNotificationsChanged();
        } catch (err) {
          setActionError(
            err instanceof Error
              ? err.message
              : "Không thể cập nhật trạng thái đã đọc."
          );
          setMarkingId(null);
          return;
        } finally {
          setMarkingId(null);
        }
      }

      setIsOpen(false);

      const targetHref = resolveNotificationHref(item);
      if (targetHref) {
        router.push(targetHref);
      } else {
        router.push("/notifications");
      }
    },
    [markingId, router]
  );

  const activeAlertCount = deadlineAlerts.length + repairAlerts.length;
  const totalBadgeCount = unreadCount + activeAlertCount;

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={handleToggle}
        aria-label={`Thông báo, ${unreadCount} chưa đọc, ${activeAlertCount} cảnh báo`}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className={`relative flex h-10 w-10 items-center justify-center rounded-lg transition-colors ${
          isOpen
            ? "bg-blue-50 text-[#2563EB]"
            : "text-[#64748B] hover:bg-slate-100"
        }`}
      >
        <Bell size={22} strokeWidth={1.8} />

        {totalBadgeCount > 0 && (
          <span
            className={`absolute right-0.5 top-0.5 flex min-h-[17px] min-w-[17px] items-center justify-center rounded-full border-2 border-white px-0.5 text-[9px] font-bold leading-none text-white ${
              unreadCount > 0 ? "bg-[#EF4444]" : "bg-amber-600"
            }`}
          >
            {totalBadgeCount > 9 ? "9+" : totalBadgeCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Danh sách thông báo"
          className="absolute right-0 top-[48px] z-50 w-[380px] max-w-[calc(100vw-90px)] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-xl"
        >
          <div className="flex items-center justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3">
            <div>
              <h2 className="text-[16px] font-bold text-[#0F172A]">
                Thông báo
              </h2>

              <p className="mt-0.5 text-xs text-[#64748B]">
                {unreadCount > 0
                  ? `${unreadCount} thông báo chưa đọc`
                  : "Bạn đã đọc tất cả thông báo"}
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleMarkAllRead()}
              disabled={unreadCount === 0 || markingAll}
              title="Đánh dấu tất cả đã đọc"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline disabled:cursor-default disabled:text-[#94A3B8]"
            >
              {markingAll ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <CheckCheck size={15} />
              )}
              Đã đọc tất cả
            </button>
          </div>

          {actionError && (
            <div
              role="alert"
              className="border-b border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700"
            >
              {actionError}
            </div>
          )}

          <div className="max-h-[390px] overflow-y-auto">
            {deadlineAlerts.length > 0 && (
              <div className="border-b border-amber-200 bg-amber-50/70">
                <div className="flex items-center justify-between px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-amber-800">
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarClock size={13} />
                    Cảnh báo kỳ hạn bảo trì ({deadlineAlerts.length})
                  </span>
                  <Link
                    href="/maintenance/periods"
                    onClick={() => setIsOpen(false)}
                    className="text-blue-600 hover:underline"
                  >
                    Xem kỳ hạn
                  </Link>
                </div>

                {deadlineAlerts.slice(0, 4).map((alert) => (
                  <button
                    key={alert.key}
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      router.push(alert.href);
                    }}
                    className="flex w-full items-start gap-2.5 border-t border-amber-100 px-4 py-2.5 text-left transition-colors hover:bg-amber-100/60"
                  >
                    <span
                      className={`mt-0.5 inline-flex shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        alert.severity === "OVERDUE"
                          ? "bg-rose-100 text-rose-700"
                          : alert.severity === "DUE"
                            ? "bg-orange-100 text-orange-700"
                            : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {alert.eventCode}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-slate-900">
                        {alert.title}
                      </span>
                      <span className="block truncate text-[11px] text-slate-600">
                        {alert.message}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}

            {repairAlerts.length > 0 && (
              <div className="border-b border-rose-200 bg-rose-50/70">
                <div className="flex items-center justify-between px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-rose-800">
                  <span className="inline-flex items-center gap-1.5">
                    <Wrench size={13} />
                    Cảnh báo sửa chữa ({repairAlerts.length})
                  </span>
                  <Link
                    href="/repairs"
                    onClick={() => setIsOpen(false)}
                    className="text-blue-600 hover:underline"
                  >
                    Xem sửa chữa
                  </Link>
                </div>

                {repairAlerts.slice(0, 3).map((alert) => (
                  <button
                    key={alert.key}
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      router.push(alert.href);
                    }}
                    className="flex w-full items-start gap-2.5 border-t border-rose-100 px-4 py-2.5 text-left transition-colors hover:bg-rose-100/60"
                  >
                    <span className="mt-0.5 inline-flex shrink-0 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                      {alert.eventCode}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-slate-900">
                        {alert.title}
                      </span>
                      <span className="block truncate text-[11px] text-slate-600">
                        {alert.message}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}

            {loadingList && items.length === 0 ? (
              <div className="flex items-center justify-center gap-2 px-4 py-12 text-sm text-[#64748B]">
                <Loader2 size={18} className="animate-spin text-[#2563EB]" />
                Đang tải thông báo...
              </div>
            ) : listError ? (
              <div
                role="alert"
                className="flex flex-col items-center gap-3 px-4 py-10 text-center text-xs text-red-600"
              >
                <p>{listError}</p>
                <button
                  type="button"
                  onClick={() => setRefreshTick((t) => t + 1)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                >
                  <RefreshCw size={13} />
                  Thử lại
                </button>
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-12 text-center">
                <Bell size={30} className="mx-auto mb-3 text-[#94A3B8]" />
                <p className="text-sm text-[#64748B]">Chưa có thông báo nào</p>
              </div>
            ) : (
              items.map((item) => {
                const isRead = item.readAt !== null;
                const isBusy = markingId === item.id;

                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleNotificationClick(item)}
                    className={`flex w-full items-start gap-3 border-b border-[#F1F5F9] px-4 py-3 text-left transition-colors hover:bg-[#F8FAFC] disabled:opacity-60 ${
                      isRead ? "bg-white" : "bg-[#EFF6FF]"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${getNotificationIconTone(
                        item.eventType
                      )}`}
                    >
                      <NotificationIcon eventType={item.eventType} />
                    </span>

                    <span className="min-w-0 flex-1">
                      <span
                        className={`block text-[13px] leading-5 ${
                          isRead
                            ? "font-medium text-[#334155]"
                            : "font-semibold text-[#0F172A]"
                        }`}
                      >
                        {item.title}
                      </span>

                      <span className="mt-0.5 block text-xs leading-5 text-[#64748B]">
                        {item.message}
                      </span>

                      <span className="mt-1 block text-[11px] text-[#94A3B8]">
                        {formatNotificationRelativeTime(
                          item.createdAt,
                          openedAtMs
                        )}
                      </span>
                    </span>

                    {!isRead && (
                      <span
                        aria-label="Chưa đọc"
                        className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[#2563EB]"
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>

          <Link
            href="/notifications"
            onClick={() => setIsOpen(false)}
            className="flex h-12 items-center justify-center gap-2 border-t border-[#E2E8F0] text-[13px] font-semibold text-[#2563EB] transition-colors hover:bg-blue-50"
          >
            Xem tất cả thông báo
            <ExternalLink size={14} />
          </Link>
        </div>
      )}
    </div>
  );
}

export default function NotificationBell() {
  const session = useSyncExternalStore(
    subscribeAuthSession,
    getStoredAuthSession,
    getServerAuthSnapshot
  );

  if (!session?.user?.id) {
    return null;
  }

  const perms = Array.isArray(session.permissions) ? session.permissions : [];

  // Key theo userId để xóa sạch trạng thái thông báo ngay lập tức khi đổi tài khoản / đăng xuất
  return (
    <NotificationBellInner
      key={session.user.id}
      userId={session.user.id}
      canReadMaintenance={perms.includes("maintenance.read")}
      canReadRepair={perms.includes("repair.read")}
      canReadAsset={perms.includes("asset.read")}
    />
  );
}
