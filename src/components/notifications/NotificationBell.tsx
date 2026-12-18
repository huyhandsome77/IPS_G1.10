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
  Bell,
  CheckCheck,
  ClipboardCheck,
  ArrowLeftRight,
  Wrench,
  ClipboardList,
  Info,
  ExternalLink,
} from "lucide-react";

import {
  mockNotifications,
  type NotificationItem,
  type NotificationType,
} from "./notificationMockData";

const STORAGE_KEY = "hkdn_notification_read_ids";

// Store quản lý trạng thái đã đọc.
let readIdsCache: string[] = [];
let initialized = false;

const listeners = new Set<() => void>();

// Quan trọng: snapshot phải có tham chiếu ổn định.
// Không trả về [] trực tiếp trong getServerSnapshot.
const EMPTY_READ_IDS: string[] = [];

function notifyListeners() {
  listeners.forEach((listener) => listener());
}

function loadReadIds(): string[] {
  if (typeof window === "undefined") {
    return EMPTY_READ_IDS;
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);

    if (!raw) {
      return mockNotifications
        .filter((item) => item.isRead)
        .map((item) => item.id);
    }

    const parsed: unknown = JSON.parse(raw);

    return Array.isArray(parsed)
      ? parsed.filter(
          (id): id is string => typeof id === "string"
        )
      : [];
  } catch {
    return EMPTY_READ_IDS;
  }
}

function ensureInitialized() {
  if (initialized || typeof window === "undefined") {
    return;
  }

  readIdsCache = loadReadIds();
  initialized = true;
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): string[] {
  ensureInitialized();
  return readIdsCache;
}

function getServerSnapshot(): string[] {
  return EMPTY_READ_IDS;
}

export function useNotificationReadIds() {
  return useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  );
}

export function markNotificationRead(id: string) {
  ensureInitialized();

  if (readIdsCache.includes(id)) {
    return;
  }

  readIdsCache = [...readIdsCache, id];

  if (typeof window !== "undefined") {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(readIdsCache)
    );
  }

  notifyListeners();
}

export function markAllNotificationsRead() {
  ensureInitialized();

  readIdsCache = mockNotifications.map((item) => item.id);

  if (typeof window !== "undefined") {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(readIdsCache)
    );
  }

  notifyListeners();
}

function NotificationIcon({
  type,
}: {
  type: NotificationType;
}) {
  const iconProps = {
    size: 18,
    strokeWidth: 1.8,
  };

  switch (type) {
    case "handover":
      return <ClipboardCheck {...iconProps} />;

    case "transfer":
      return <ArrowLeftRight {...iconProps} />;

    case "maintenance":
      return <Wrench {...iconProps} />;

    case "inventory":
      return <ClipboardList {...iconProps} />;

    default:
      return <Info {...iconProps} />;
  }
}

function formatNotificationTime(dateString: string) {
  const date = new Date(dateString);
  const difference = Date.now() - date.getTime();

  if (difference < 0) {
    return date.toLocaleString("vi-VN");
  }

  const minutes = Math.floor(difference / 60000);

  if (minutes < 1) {
    return "Vừa xong";
  }

  if (minutes < 60) {
    return `${minutes} phút trước`;
  }

  const hours = Math.floor(minutes / 60);

  if (hours < 24) {
    return `${hours} giờ trước`;
  }

  const days = Math.floor(hours / 24);

  if (days < 7) {
    return `${days} ngày trước`;
  }

  return date.toLocaleDateString("vi-VN");
}

export default function NotificationBell() {
  const router = useRouter();
  const pathname = usePathname();

  const containerRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [now, setNow] = useState<number | null>(null);

  const readIds = useNotificationReadIds();

  const unreadCount = mockNotifications.filter(
    (item) => !readIds.includes(item.id)
  ).length;

  const recentNotifications = [...mockNotifications]
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() -
        new Date(a.createdAt).getTime()
    )
    .slice(0, 5);

  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    setNow(Date.now());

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

    document.addEventListener(
      "mousedown",
      handleOutsideClick
    );

    document.addEventListener(
      "keydown",
      handleEscape
    );

    return () => {
      document.removeEventListener(
        "mousedown",
        handleOutsideClick
      );

      document.removeEventListener(
        "keydown",
        handleEscape
      );
    };
  }, [isOpen]);

  const handleNotificationClick = useCallback(
    (item: NotificationItem) => {
      markNotificationRead(item.id);
      setIsOpen(false);

      if (item.href) {
        router.push(item.href);
      }
    },
    [router]
  );

  return (
    <div
      ref={containerRef}
      className="relative shrink-0"
    >
      <button
        type="button"
        onClick={() =>
          setIsOpen((value) => !value)
        }
        aria-label={`Thông báo, ${unreadCount} chưa đọc`}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className={`relative flex h-10 w-10 items-center justify-center rounded-lg transition-colors ${
          isOpen
            ? "bg-blue-50 text-[#2563EB]"
            : "text-[#64748B] hover:bg-slate-100"
        }`}
      >
        <Bell size={22} strokeWidth={1.8} />

        {unreadCount > 0 && (
          <span className="absolute right-0.5 top-0.5 flex min-h-[17px] min-w-[17px] items-center justify-center rounded-full border-2 border-white bg-[#EF4444] px-0.5 text-[9px] font-bold leading-none text-white">
            {unreadCount > 9
              ? "9+"
              : unreadCount}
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
              onClick={markAllNotificationsRead}
              disabled={unreadCount === 0}
              title="Đánh dấu tất cả đã đọc"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline disabled:cursor-default disabled:text-[#94A3B8]"
            >
              <CheckCheck size={15} />
              Đã đọc tất cả
            </button>
          </div>

          <div className="max-h-[390px] overflow-y-auto">
            {recentNotifications.length === 0 ? (
              <div className="px-4 py-12 text-center">
                <Bell
                  size={30}
                  className="mx-auto mb-3 text-[#94A3B8]"
                />

                <p className="text-sm text-[#64748B]">
                  Chưa có thông báo nào
                </p>
              </div>
            ) : (
              recentNotifications.map((item) => {
                const isRead = readIds.includes(
                  item.id
                );

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      handleNotificationClick(item)
                    }
                    className={`flex w-full items-start gap-3 border-b border-[#F1F5F9] px-4 py-3 text-left transition-colors hover:bg-[#F8FAFC] ${
                      isRead
                        ? "bg-white"
                        : "bg-[#EFF6FF]"
                    }`}
                  >
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#DBEAFE] text-[#2563EB]">
                      <NotificationIcon
                        type={item.type}
                      />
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
                        {now === null
                          ? ""
                          : formatNotificationTime(
                              item.createdAt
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
