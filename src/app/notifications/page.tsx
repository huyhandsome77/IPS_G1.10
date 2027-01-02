"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarClock,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Inbox,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Wrench,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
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
  formatNotificationDateTime,
  getNotificationIconKind,
  markAllNotificationsReadApi,
  markNotificationReadApi,
  resolveNotificationHref,
  subscribeNotificationsChanged,
  type MaintenanceDeadlineAlertItem,
  type NotificationDto,
  type NotificationPagination,
  type NotificationReadStatus,
  type RepairAttentionAlertItem,
} from "@/lib/api/notifications";

const PAGE_SIZE = 8;
const getServerAuth = (): AuthSession | null => null;

function NotificationIcon({ eventType }: { eventType: string }) {
  const props = { size: 20, strokeWidth: 1.8 };
  const kind = getNotificationIconKind(eventType);

  switch (kind) {
    case "handover":
      return <ClipboardCheck {...props} />;
    case "transfer":
      return <ArrowLeftRight {...props} />;
    case "recovery":
      return <RotateCcw {...props} />;
    case "maintenance_work":
    case "repair":
      return <Wrench {...props} />;
    case "maintenance_alert":
      return <AlertTriangle {...props} />;
    case "maintenance_completed":
      return <CheckCircle2 {...props} />;
    default:
      return <Info {...props} />;
  }
}

function getNotificationIconTone(eventType: string): string {
  const kind = getNotificationIconKind(eventType);
  if (kind === "maintenance_alert") return "bg-amber-100 text-amber-700";
  if (kind === "maintenance_completed") return "bg-emerald-100 text-emerald-700";
  return "bg-[#DBEAFE] text-[#2563EB]";
}

function NotificationsContent() {
  const router = useRouter();
  const session = useSyncExternalStore(
    subscribeAuthSession,
    getStoredAuthSession,
    getServerAuth
  );
  const perms = Array.isArray(session?.permissions) ? session.permissions : [];
  const canReadMaintenance = perms.includes("maintenance.read");
  const canReadRepair = perms.includes("repair.read");
  const canReadAsset = perms.includes("asset.read");

  const [statusFilter, setStatusFilter] =
    useState<NotificationReadStatus>("ALL");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");

  const [items, setItems] = useState<NotificationDto[]>([]);
  const [deadlineAlerts, setDeadlineAlerts] = useState<
    MaintenanceDeadlineAlertItem[]
  >([]);
  const [repairAlerts, setRepairAlerts] = useState<
    RepairAttentionAlertItem[]
  >([]);
  const [pagination, setPagination] = useState<NotificationPagination>({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });
  const [allCount, setAllCount] = useState<number>(0);
  const [unreadCount, setUnreadCount] = useState<number>(0);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [markingAll, setMarkingAll] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    return subscribeNotificationsChanged(() => {
      setRefreshTick((t) => t + 1);
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadInbox() {
      setLoading(true);
      setLoadError("");

      try {
        const listPromise = fetchNotifications({
          page,
          limit: PAGE_SIZE,
          status: statusFilter,
          signal: controller.signal,
        });
        const unreadPromise = fetchUnreadNotificationCount(controller.signal);
        const totalAllPromise =
          statusFilter === "ALL"
            ? Promise.resolve(null)
            : fetchNotifications({
                page: 1,
                limit: 1,
                status: "ALL",
                signal: controller.signal,
              });

        const [listRes, unread, allRes, alerts, rAlerts] = await Promise.all([
          listPromise,
          unreadPromise,
          totalAllPromise,
          canReadMaintenance
            ? fetchMaintenanceDeadlineAlerts({
                includeAsset: canReadAsset,
                limitPerStatus: 10,
                signal: controller.signal,
              }).catch(() => [])
            : Promise.resolve([]),
          canReadRepair
            ? fetchRepairAttentionAlerts({
                limit: 10,
                signal: controller.signal,
              }).catch(() => [])
            : Promise.resolve([]),
        ]);

        if (!active) return;
        setDeadlineAlerts(alerts);
        setRepairAlerts(rAlerts);

        // Nếu đang ở trang vượt quá totalPages (vd: vừa đánh dấu đọc mục cuối trang UNREAD)
        if (
          listRes.pagination.totalPages > 0 &&
          page > listRes.pagination.totalPages
        ) {
          setPage(listRes.pagination.totalPages);
          return;
        }
        if (listRes.pagination.totalPages === 0 && page > 1) {
          setPage(1);
          return;
        }

        setItems(listRes.data);
        setPagination(listRes.pagination);
        setUnreadCount(unread);
        setAllCount(
          statusFilter === "ALL"
            ? listRes.pagination.total
            : (allRes?.pagination.total ?? 0)
        );
      } catch (err) {
        if (!active) return;
        if (err instanceof Error && err.name === "AbortError") return;
        setLoadError(
          err instanceof Error
            ? err.message
            : "Không thể tải danh sách thông báo."
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadInbox();

    return () => {
      active = false;
      controller.abort();
    };
  }, [page, statusFilter, refreshTick, canReadMaintenance, canReadRepair, canReadAsset]);

  // Lọc cục bộ trên trang hiện tại khi người dùng gõ từ khóa
  const visibleNotifications = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return items;

    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(keyword) ||
        item.message.toLowerCase().includes(keyword) ||
        item.id.toLowerCase().includes(keyword) ||
        item.referenceId.toLowerCase().includes(keyword)
    );
  }, [items, search]);

  const readCount = Math.max(0, allCount - unreadCount);
  const displayTotalPages = Math.max(1, pagination.totalPages);
  const rangeStart =
    pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const rangeEnd = Math.min(
    pagination.page * pagination.limit,
    pagination.total
  );

  function changeFilter(value: NotificationReadStatus) {
    setStatusFilter(value);
    setPage(1);
    setActionError("");
  }

  async function handleMarkAllRead() {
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
  }

  async function handleNotificationClick(item: NotificationDto) {
    if (markingId === item.id) return;

    setActionError("");

    if (item.readAt === null) {
      setMarkingId(item.id);
      try {
        const updated = await markNotificationReadApi(item.id);
        setItems((current) =>
          current.map((entry) =>
            entry.id === item.id ? { ...entry, readAt: updated.readAt } : entry
          )
        );
        emitNotificationsChanged();
      } catch (err) {
        setActionError(
          err instanceof Error
            ? err.message
            : "Không thể đánh dấu thông báo đã đọc."
        );
        setMarkingId(null);
        return;
      } finally {
        setMarkingId(null);
      }
    }

    const targetHref = resolveNotificationHref(item);
    if (targetHref) {
      router.push(targetHref);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">Thông báo</h1>

          <p className="mt-1 text-sm text-[#64748B]">
            Theo dõi các thông báo nghiệp vụ phân bổ, bàn giao, điều chuyển,
            thu hồi, bảo trì và sửa chữa thiết bị dành cho tài khoản của bạn.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleMarkAllRead()}
          disabled={unreadCount === 0 || markingAll}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {markingAll ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <CheckCheck size={17} />
          )}
          Đánh dấu tất cả đã đọc
        </button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {actionError}
        </div>
      )}

      {deadlineAlerts.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-amber-200 bg-amber-50/50">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 px-5 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
              <CalendarClock size={18} />
              Cảnh báo kỳ hạn bảo trì ({deadlineAlerts.length}) — Sắp hạn / Đến hạn / Quá hạn
            </div>
            <Link
              href="/maintenance/periods"
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              Mở màn hình kỳ hạn →
            </Link>
          </div>

          <div className="divide-y divide-amber-100">
            {deadlineAlerts.map((alert) => (
              <button
                key={alert.key}
                type="button"
                onClick={() => router.push(alert.href)}
                className="flex w-full items-start gap-3 px-5 py-3.5 text-left transition-colors hover:bg-amber-100/60"
              >
                <span
                  className={`mt-0.5 inline-flex shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold ${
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
                  <span className="block text-sm font-semibold text-slate-900">
                    {alert.title}
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-600">
                    {alert.message}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {repairAlerts.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-rose-200 bg-rose-50/50">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rose-200 px-5 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-rose-900">
              <Wrench size={18} />
              Cảnh báo sửa chữa cần chú ý ({repairAlerts.length}) — Khẩn cấp / Cần điều phối
            </div>
            <Link
              href="/repairs"
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              Mở quản lý sửa chữa →
            </Link>
          </div>

          <div className="divide-y divide-rose-100">
            {repairAlerts.map((alert) => (
              <button
                key={alert.key}
                type="button"
                onClick={() => router.push(alert.href)}
                className="flex w-full items-start gap-3 px-5 py-3.5 text-left transition-colors hover:bg-rose-100/60"
              >
                <span className="mt-0.5 inline-flex shrink-0 rounded-md bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                  {alert.eventCode}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-slate-900">
                    {alert.title}
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-600">
                    {alert.message}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] p-5">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { value: "ALL", label: "Tất cả", count: allCount },
                { value: "UNREAD", label: "Chưa đọc", count: unreadCount },
                { value: "READ", label: "Đã đọc", count: readCount },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.value;

              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => changeFilter(tab.value)}
                  className={`inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors ${
                    active
                      ? "bg-[#EFF6FF] text-[#2563EB]"
                      : "text-[#64748B] hover:bg-slate-100"
                  }`}
                >
                  {tab.label}

                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                      active
                        ? "bg-[#DBEAFE] text-[#1D4ED8]"
                        : "bg-[#F1F5F9] text-[#64748B]"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-[280px]">
            <Search
              size={17}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]"
            />

            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Lọc nhanh trên trang này..."
              aria-label="Lọc nhanh thông báo trên trang hiện tại"
              className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-white pl-10 pr-3 text-sm text-[#0F172A] outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100"
            />
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-3 px-5 py-20 text-sm text-[#64748B]">
            <Loader2 size={22} className="animate-spin text-[#2563EB]" />
            Đang tải hộp thư thông báo...
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="flex flex-col items-center justify-center gap-3 px-5 py-16 text-center text-sm text-red-600"
          >
            <p>{loadError}</p>
            <button
              type="button"
              onClick={() => setRefreshTick((t) => t + 1)}
              className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-medium text-red-700 hover:bg-red-50"
            >
              <RefreshCw size={14} />
              Thử lại
            </button>
          </div>
        ) : visibleNotifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-5 py-20 text-center">
            <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[#F1F5F9] text-[#94A3B8]">
              {search.trim() ? <Search size={30} /> : <Inbox size={30} />}
            </span>

            <h2 className="text-base font-semibold text-[#334155]">
              Không có thông báo
            </h2>

            <p className="mt-2 max-w-sm text-sm text-[#64748B]">
              {search.trim()
                ? "Không tìm thấy thông báo phù hợp trên trang hiện tại."
                : statusFilter === "UNREAD"
                  ? "Bạn đã đọc tất cả thông báo."
                  : "Hiện chưa có thông báo nào trong hộp thư của bạn."}
            </p>
          </div>
        ) : (
          <div>
            {visibleNotifications.map((item) => {
              const isRead = item.readAt !== null;
              const isBusy = markingId === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleNotificationClick(item)}
                  className={`flex w-full items-start gap-4 border-b border-[#F1F5F9] px-5 py-5 text-left transition-colors last:border-b-0 hover:bg-[#F8FAFC] disabled:opacity-60 ${
                    isRead ? "bg-white" : "bg-[#EFF6FF]/70"
                  }`}
                >
                  <span
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${getNotificationIconTone(
                      item.eventType
                    )}`}
                  >
                    <NotificationIcon eventType={item.eventType} />
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[14px] ${
                          isRead
                            ? "font-medium text-[#334155]"
                            : "font-semibold text-[#0F172A]"
                        }`}
                      >
                        {item.title}
                      </span>

                      {!isRead && (
                        <span className="rounded-full bg-[#DBEAFE] px-2 py-0.5 text-[10px] font-semibold text-[#1D4ED8]">
                          Mới
                        </span>
                      )}
                    </span>

                    <span className="mt-1 block text-[13px] leading-6 text-[#64748B]">
                      {item.message}
                    </span>

                    <span className="mt-2 block text-xs text-[#94A3B8]">
                      {formatNotificationDateTime(item.createdAt)}
                    </span>
                  </span>

                  {!isRead && (
                    <span
                      aria-label="Chưa đọc"
                      className="mt-3 h-2.5 w-2.5 shrink-0 rounded-full bg-[#2563EB]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {!loading && !loadError && pagination.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] px-5 py-4">
            <p className="text-xs text-[#64748B]">
              Hiển thị {rangeStart}–{rangeEnd} trong {pagination.total} thông
              báo
            </p>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((value) => Math.max(1, value - 1))}
                disabled={pagination.page <= 1}
                aria-label="Trang trước"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#CBD5E1] text-[#334155] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft size={17} />
              </button>

              <span className="px-2 text-sm text-[#334155]">
                {pagination.page} / {displayTotalPages}
              </span>

              <button
                type="button"
                onClick={() =>
                  setPage((value) => Math.min(displayTotalPages, value + 1))
                }
                disabled={pagination.page >= displayTotalPages}
                aria-label="Trang sau"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#CBD5E1] text-[#334155] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight size={17} />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export default function NotificationsPage() {
  return (
    <AssetLayout>
      <NotificationsContent />
    </AssetLayout>
  );
}
