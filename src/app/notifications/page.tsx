"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Search,
  CheckCheck,
  ClipboardCheck,
  ArrowLeftRight,
  Wrench,
  ClipboardList,
  Info,
  ChevronLeft,
  ChevronRight,
  Inbox,
} from "lucide-react";

import AssetLayout from "@/components/assets/AssetLayout";
import {
  mockNotifications,
  type NotificationItem,
  type NotificationType,
} from "@/components/notifications/notificationMockData";
import {
  useNotificationReadIds,
  markNotificationRead,
  markAllNotificationsRead,
} from "@/components/notifications/NotificationBell";

type FilterType = "all" | "unread" | "read";

const PAGE_SIZE = 8;

function NotificationIcon({ type }: { type: NotificationType }) {
  const props = { size: 20, strokeWidth: 1.8 };

  switch (type) {
    case "handover":
      return <ClipboardCheck {...props} />;
    case "transfer":
      return <ArrowLeftRight {...props} />;
    case "maintenance":
      return <Wrench {...props} />;
    case "inventory":
      return <ClipboardList {...props} />;
    default:
      return <Info {...props} />;
  }
}

function formatDate(dateString: string) {
  return new Date(dateString).toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function NotificationsContent() {
  const router = useRouter();
  const readIds = useNotificationReadIds();

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterType>("all");
  const [page, setPage] = useState(1);

  const unreadCount = mockNotifications.filter(
    (item) => !readIds.includes(item.id)
  ).length;

  const filteredNotifications = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    return [...mockNotifications]
      .filter((item) => {
        const isRead = readIds.includes(item.id);

        if (filter === "unread" && isRead) return false;
        if (filter === "read" && !isRead) return false;

        if (!keyword) return true;

        return (
          item.title.toLowerCase().includes(keyword) ||
          item.message.toLowerCase().includes(keyword) ||
          item.id.toLowerCase().includes(keyword)
        );
      })
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() -
          new Date(a.createdAt).getTime()
      );
  }, [search, filter, readIds]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredNotifications.length / PAGE_SIZE)
  );

  const currentPage = Math.min(page, totalPages);

  const visibleNotifications = filteredNotifications.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  function changeFilter(value: FilterType) {
    setFilter(value);
    setPage(1);
  }

  function handleNotificationClick(item: NotificationItem) {
    markNotificationRead(item.id);

    if (item.href) {
      router.push(item.href);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#0F172A]">
            Thông báo
          </h1>

          <p className="mt-1 text-sm text-[#64748B]">
            Theo dõi các hoạt động và cập nhật mới nhất
            trong hệ thống quản lý tài sản.
          </p>
        </div>

        <button
          type="button"
          onClick={markAllNotificationsRead}
          disabled={unreadCount === 0}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <CheckCheck size={17} />
          Đánh dấu tất cả đã đọc
        </button>
      </div>

      <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] p-5">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                {
                  value: "all",
                  label: "Tất cả",
                  count: mockNotifications.length,
                },
                {
                  value: "unread",
                  label: "Chưa đọc",
                  count: unreadCount,
                },
                {
                  value: "read",
                  label: "Đã đọc",
                  count: mockNotifications.length - unreadCount,
                },
              ] as const
            ).map((tab) => {
              const active = filter === tab.value;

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
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Tìm kiếm thông báo..."
              className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-white pl-10 pr-3 text-sm text-[#0F172A] outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100"
            />
          </div>
        </div>

        {visibleNotifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-5 py-20 text-center">
            <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[#F1F5F9] text-[#94A3B8]">
              {search.trim() ? (
                <Search size={30} />
              ) : (
                <Inbox size={30} />
              )}
            </span>

            <h2 className="text-base font-semibold text-[#334155]">
              Không có thông báo
            </h2>

            <p className="mt-2 max-w-sm text-sm text-[#64748B]">
              {search.trim()
                ? "Không tìm thấy thông báo phù hợp với từ khóa của bạn."
                : filter === "unread"
                  ? "Bạn đã đọc tất cả thông báo."
                  : "Hiện chưa có thông báo nào trong danh sách này."}
            </p>
          </div>
        ) : (
          <div>
            {visibleNotifications.map((item) => {
              const isRead = readIds.includes(item.id);

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNotificationClick(item)}
                  className={`flex w-full items-start gap-4 border-b border-[#F1F5F9] px-5 py-5 text-left transition-colors last:border-b-0 hover:bg-[#F8FAFC] ${
                    isRead ? "bg-white" : "bg-[#EFF6FF]/70"
                  }`}
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#DBEAFE] text-[#2563EB]">
                    <NotificationIcon type={item.type} />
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
                      {formatDate(item.createdAt)}
                    </span>
                  </span>

                  {!isRead && (
                    <span className="mt-3 h-2.5 w-2.5 shrink-0 rounded-full bg-[#2563EB]" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {filteredNotifications.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] px-5 py-4">
            <p className="text-xs text-[#64748B]">
              Hiển thị{" "}
              {(currentPage - 1) * PAGE_SIZE + 1}–
              {Math.min(
                currentPage * PAGE_SIZE,
                filteredNotifications.length
              )}{" "}
              trong {filteredNotifications.length} thông báo
            </p>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setPage((value) => Math.max(1, value - 1))
                }
                disabled={currentPage === 1}
                aria-label="Trang trước"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#CBD5E1] text-[#334155] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft size={17} />
              </button>

              <span className="px-2 text-sm text-[#334155]">
                {currentPage} / {totalPages}
              </span>

              <button
                type="button"
                onClick={() =>
                  setPage((value) =>
                    Math.min(totalPages, value + 1)
                  )
                }
                disabled={currentPage === totalPages}
                aria-label="Trang sau"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#CBD5E1] text-[#334155] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight size={17} />
              </button>
            </div>
          </div>
        )}
      </section>

      <p className="flex items-center gap-2 text-xs text-[#94A3B8]">
        <Bell size={14} />
        Dữ liệu thông báo hiện đang được mô phỏng để kiểm thử giao diện.
      </p>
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
