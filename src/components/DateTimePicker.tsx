
"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

type DateTimePickerProps = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string;
  dateOnly?: boolean;
  clearable?: boolean;
  minDate?: string;
  maxDate?: string;
  disableFuture?: boolean;
  placement?: "top" | "bottom";
};

const weekdays = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

const TIME_ZONE = "Asia/Ho_Chi_Minh";

const hours = Array.from(
  { length: 24 },
  (_, index) => String(index).padStart(2, "0")
);

const minutes = Array.from(
  { length: 60 },
  (_, index) => String(index).padStart(2, "0")
);

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function getVietnamDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value])
  );

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
  };
}

function getDateValue(date: Date) {
  const parts = getVietnamDateParts(date);

  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

function getCalendarDateValue(date: Date) {
  return `${date.getFullYear()}-${pad(
    date.getMonth() + 1
  )}-${pad(date.getDate())}`;
}

function parseDateOnly(value: string): Date | null {
  const match = value.match(
    /^(\d{4})-(\d{2})-(\d{2})$/
  );

  if (!match) return null;

  const [, year, month, day] = match;

  const date = new Date(
    Number(year),
    Number(month) - 1,
    Number(day)
  );

  return getCalendarDateValue(date) === value
    ? date
    : null;
}

function getVietnamDate(value: string): Date | null {
  if (!value) return null;

  const hasTimezone =
    /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);

  if (hasTimezone) {
    const date = new Date(value);

    return Number.isNaN(date.getTime())
      ? null
      : date;
  }

  const match = value.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/
  );

  if (!match) return null;

  const [, year, month, day, hour, minute] = match;

  const date = new Date(
    `${year}-${month}-${day}T${hour}:${minute}:00+07:00`
  );

  return Number.isNaN(date.getTime())
    ? null
    : date;
}

function formatValue(
  value: string,
  dateOnly: boolean
) {
  if (dateOnly) {
    const date = parseDateOnly(value);

    if (!date) return "";

    return `${pad(date.getDate())}/${pad(
      date.getMonth() + 1
    )}/${date.getFullYear()}`;
  }

  const date = getVietnamDate(value);

  if (!date) return "";

  const parts = getVietnamDateParts(date);

  return `${pad(parts.day)}/${pad(parts.month)}/${
    parts.year
  } ${pad(parts.hour)}:${pad(parts.minute)}`;
}

export default function DateTimePicker({
  id,
  value,
  onChange,
  disabled = false,
  error = "",
  dateOnly = false,
  clearable = false,
  minDate,
  maxDate,
  disableFuture = false,
  placement,
}: DateTimePickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [floating, setFloating] = useState(false);

  const [viewDate, setViewDate] = useState(
    () => new Date()
  );

  const [selectedDate, setSelectedDate] =
    useState("");

  const [selectedHour, setSelectedHour] =
    useState("00");

  const [selectedMinute, setSelectedMinute] =
    useState("00");

  const [, setClockTick] = useState(0);

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();

  const firstDay =
    (new Date(year, month, 1).getDay() + 6) % 7;

  const daysInMonth = new Date(
    year,
    month + 1,
    0
  ).getDate();

  const totalCells =
    Math.ceil((firstDay + daysInMonth) / 7) * 7;

  const calendarDays = Array.from(
    { length: totalCells },
    (_, index) =>
      new Date(
        year,
        month,
        index - firstDay + 1
      )
  );

  const now = new Date();

  const today = getDateValue(now);

  const currentParts =
    getVietnamDateParts(now);

  const displayValue =
    formatValue(value, dateOnly);

  const dialogLabel = dateOnly
    ? "Chọn ngày"
    : "Chọn ngày và giờ";

  const min =
    dateOnly && minDate && parseDateOnly(minDate)
      ? minDate
      : undefined;

  const max =
    dateOnly && maxDate && parseDateOnly(maxDate)
      ? maxDate
      : undefined;

  const canGoNextMonth =
    !disableFuture ||
    year * 12 + month <
      currentParts.year * 12 +
        currentParts.month -
        1;

  function isDateAllowed(dateValue: string) {
    if (!dateValue) return false;

    if (min && dateValue < min) {
      return false;
    }

    if (max && dateValue > max) {
      return false;
    }

    if (
      disableFuture &&
      dateValue > getDateValue(new Date())
    ) {
      return false;
    }

    return true;
  }

  function isTimeAllowed(
    dateValue: string,
    hour: string,
    minute: string
  ) {
    if (dateOnly || !disableFuture) {
      return true;
    }

    const date = getVietnamDate(
      `${dateValue}T${hour}:${minute}`
    );

    if (!date) return false;

    return date.getTime() <= Date.now();
  }

  function isHourAllowed(hour: string) {
    return isTimeAllowed(
      selectedDate,
      hour,
      "00"
    );
  }

  function isMinuteAllowed(minute: string) {
    return isTimeAllowed(
      selectedDate,
      selectedHour,
      minute
    );
  }

  useEffect(() => {
    if (!isOpen || !disableFuture) return;

    const timer = window.setInterval(() => {
      setClockTick((current) => current + 1);
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [isOpen, disableFuture]);

  // Tính vị trí lịch khi hiển thị trong modal.
  useLayoutEffect(() => {
    if (!isOpen || !floating || disabled) return;

    const popup = popupRef.current;
    const anchor = buttonRef.current;

    if (!popup || !anchor) return;

    function positionPopup() {
      if (!popup || !anchor) return;

      const margin = 12;
      const gap = 8;

      const viewportWidth =
        document.documentElement.clientWidth;

      const viewportHeight =
        document.documentElement.clientHeight;

      const anchorRect =
        anchor.getBoundingClientRect();

      const popupRect =
        popup.getBoundingClientRect();

      const fitsAbove =
        anchorRect.top - gap - margin >=
        popupRect.height;

      const fitsBelow =
        viewportHeight -
          margin -
          anchorRect.bottom -
          gap >=
        popupRect.height;

      const preferAbove =
        placement === "top" ||
        (placement === undefined && !dateOnly);

      let above = preferAbove;

      if (
        preferAbove &&
        !fitsAbove &&
        fitsBelow
      ) {
        above = false;
      } else if (
        !preferAbove &&
        !fitsBelow &&
        fitsAbove
      ) {
        above = true;
      } else if (!fitsAbove && !fitsBelow) {
        above =
          anchorRect.top >
          viewportHeight - anchorRect.bottom;
      }

      const preferredTop = above
        ? anchorRect.top - gap - popupRect.height
        : anchorRect.bottom + gap;

      const preferredLeft = dateOnly
        ? anchorRect.left
        : anchorRect.right - popupRect.width;

      const top = Math.max(
        margin,
        Math.min(
          preferredTop,
          viewportHeight -
            popupRect.height -
            margin
        )
      );

      const left = Math.max(
        margin,
        Math.min(
          preferredLeft,
          viewportWidth -
            popupRect.width -
            margin
        )
      );

      popup.style.top = `${top}px`;
      popup.style.left = `${left}px`;
      popup.style.visibility = "visible";
    }

    popup.showPopover();

    positionPopup();

    const observer = new ResizeObserver(
      positionPopup
    );

    observer.observe(popup);
    observer.observe(anchor);

    window.addEventListener(
      "resize",
      positionPopup
    );

    window.addEventListener(
      "scroll",
      positionPopup,
      true
    );

    return () => {
      observer.disconnect();

      window.removeEventListener(
        "resize",
        positionPopup
      );

      window.removeEventListener(
        "scroll",
        positionPopup,
        true
      );

      if (
        popup.isConnected &&
        popup.matches(":popover-open")
      ) {
        popup.hidePopover();
      }
    };
  }, [
    isOpen,
    floating,
    disabled,
    placement,
    dateOnly,
  ]);

  useEffect(() => {
    if (!isOpen) return;

    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(
          event.target as Node
        )
      ) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (floating) {
          event.preventDefault();
          event.stopPropagation();
        }

        setIsOpen(false);
        buttonRef.current?.focus();
      }
    }

    document.addEventListener(
      "mousedown",
      handleClickOutside
    );

    document.addEventListener(
      "keydown",
      handleKeyDown
    );

    return () => {
      document.removeEventListener(
        "mousedown",
        handleClickOutside
      );

      document.removeEventListener(
        "keydown",
        handleKeyDown
      );
    };
  }, [isOpen, floating]);

  function handleOpen() {
    if (disabled) return;

    if (isOpen) {
      setIsOpen(false);
      return;
    }

    setFloating(
      Boolean(
        containerRef.current?.closest("dialog[open]")
      ) &&
        typeof HTMLElement.prototype.showPopover ===
          "function"
    );

    if (dateOnly) {
      let dateValue = parseDateOnly(value)
        ? value
        : today;

      if (min && dateValue < min) {
        dateValue = min;
      }

      if (max && dateValue > max) {
        dateValue = max;
      }

      if (
        disableFuture &&
        dateValue > today
      ) {
        dateValue = today;
      }

      const date = parseDateOnly(dateValue);

      if (!date) return;

      setViewDate(date);

      setSelectedDate(
        isDateAllowed(dateValue)
          ? dateValue
          : ""
      );

      setIsOpen(true);
      return;
    }

    let date =
      getVietnamDate(value) || new Date();

    if (
      disableFuture &&
      date.getTime() > Date.now()
    ) {
      date = new Date();
    }

    const parts =
      getVietnamDateParts(date);

    const calendarDate = new Date(
      parts.year,
      parts.month - 1,
      parts.day
    );

    setViewDate(calendarDate);

    setSelectedDate(
      `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`
    );

    setSelectedHour(pad(parts.hour));
    setSelectedMinute(pad(parts.minute));

    setIsOpen(true);
  }

  function handleMonthChange(amount: number) {
    if (
      amount > 0 &&
      !canGoNextMonth
    ) {
      return;
    }

    setViewDate(
      (current) =>
        new Date(
          current.getFullYear(),
          current.getMonth() + amount,
          1
        )
    );
  }

  function handleDateChange(date: Date) {
    const dateValue =
      dateOnly || disableFuture
        ? getCalendarDateValue(date)
        : getDateValue(date);

    if (!isDateAllowed(dateValue)) {
      return;
    }

    setSelectedDate(dateValue);
    setViewDate(date);

    if (
      disableFuture &&
      !dateOnly &&
      !isTimeAllowed(
        dateValue,
        selectedHour,
        selectedMinute
      )
    ) {
      const parts =
        getVietnamDateParts(new Date());

      setSelectedHour(pad(parts.hour));
      setSelectedMinute(pad(parts.minute));
    }
  }

  function handleHourChange(hour: string) {
    if (!isHourAllowed(hour)) return;

    setSelectedHour(hour);

    if (
      disableFuture &&
      !isTimeAllowed(
        selectedDate,
        hour,
        selectedMinute
      )
    ) {
      const parts =
        getVietnamDateParts(new Date());

      setSelectedMinute(pad(parts.minute));
    }
  }

  function handleMinuteChange(minute: string) {
    if (!isMinuteAllowed(minute)) return;

    setSelectedMinute(minute);
  }

  function handleToday() {
    const date = new Date();

    const todayValue =
      getDateValue(date);

    if (!isDateAllowed(todayValue)) return;

    const parts =
      getVietnamDateParts(date);

    const calendarDate = new Date(
      parts.year,
      parts.month - 1,
      parts.day
    );

    setSelectedDate(todayValue);
    setViewDate(calendarDate);

    setSelectedHour(pad(parts.hour));
    setSelectedMinute(pad(parts.minute));
  }

  function handleCancel() {
    setIsOpen(false);
    buttonRef.current?.focus();
  }

  function handleClear() {
    onChange("");
    setIsOpen(false);
    buttonRef.current?.focus();
  }

  function handleApply() {
    if (
      !selectedDate ||
      !isDateAllowed(selectedDate) ||
      !isTimeAllowed(
        selectedDate,
        selectedHour,
        selectedMinute
      )
    ) {
      return;
    }

    onChange(
      dateOnly
        ? selectedDate
        : `${selectedDate}T${selectedHour}:${selectedMinute}`
    );

    setIsOpen(false);
    buttonRef.current?.focus();
  }

  const canApply =
    Boolean(selectedDate) &&
    isDateAllowed(selectedDate) &&
    isTimeAllowed(
      selectedDate,
      selectedHour,
      selectedMinute
    );

  const navigationClass =
    "flex h-8 w-8 items-center justify-center rounded-md text-[#64748B] hover:bg-slate-100 hover:text-[#2563EB] disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent";

  const selectClass =
    "h-10 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#334155] outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100";

  const openAbove =
    placement === "top" ||
    (placement === undefined && !dateOnly);

  const popupClass = `${
    openAbove
      ? "bottom-full mb-2"
      : "top-full mt-2"
  } ${
    dateOnly
      ? "left-0 w-[320px] max-w-[calc(100vw-2rem)]"
      : "right-0 w-[340px] max-w-full"
  }`;

  return (
    <div
      ref={containerRef}
      className="relative"
    >
      <button
        ref={buttonRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-controls={
          isOpen ? `${id}-picker` : undefined
        }
        aria-describedby={
          error ? `${id}-error` : undefined
        }
        aria-invalid={Boolean(error)}
        onClick={handleOpen}
        className={`flex h-10 w-full items-center justify-between rounded-md border bg-white px-3 text-left text-sm outline-none focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-50 ${
          error
            ? "border-red-500"
            : isOpen
              ? "border-[#2563EB]"
              : "border-[#CBD5E1]"
        }`}
      >
        <span
          className={
            displayValue
              ? "text-[#334155]"
              : "text-[#94A3B8]"
          }
        >
          {displayValue || dialogLabel}
        </span>

        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          className="shrink-0 text-[#64748B]"
        >
          <rect
            x="3"
            y="5"
            width="18"
            height="16"
            rx="2"
          />

          <path d="M7 3v4M17 3v4M3 10h18" />
        </svg>
      </button>

      {isOpen && !disabled && (
        <div
          ref={popupRef}
          id={`${id}-picker`}
          role="dialog"
          aria-label={dialogLabel}
          popover={floating ? "manual" : undefined}
          style={
            floating
              ? {
                  position: "fixed",
                  inset: "auto",
                  margin: 0,
                  visibility: "hidden",
                  maxHeight: "calc(100dvh - 24px)",
                  overflowY: "auto",
                }
              : undefined
          }
          className={`z-50 rounded-lg border border-[#E2E8F0] bg-white p-4 shadow-lg ${
            floating
              ? dateOnly
                ? "w-[320px] max-w-[calc(100vw-24px)]"
                : "w-[340px] max-w-[calc(100vw-24px)]"
              : `absolute ${popupClass}`
          }`}
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="Tháng trước"
              onClick={() =>
                handleMonthChange(-1)
              }
              className={navigationClass}
            >
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>

            <p className="text-sm font-semibold text-[#0F172A]">
              Tháng {month + 1}, {year}
            </p>

            <button
              type="button"
              aria-label="Tháng sau"
              disabled={!canGoNextMonth}
              onClick={() =>
                handleMonthChange(1)
              }
              className={navigationClass}
            >
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1">
            {weekdays.map((day) => (
              <div
                key={day}
                className="flex h-8 items-center justify-center text-xs font-medium text-[#64748B]"
              >
                {day}
              </div>
            ))}

            {calendarDays.map((date) => {
              const dateValue =
                dateOnly || disableFuture
                  ? getCalendarDateValue(date)
                  : getDateValue(date);

              const isSelected =
                dateValue === selectedDate;

              const isToday =
                dateValue === today;

              const isCurrentMonth =
                date.getMonth() === month;

              const isDisabled =
                !isDateAllowed(dateValue);

              return (
                <button
                  key={dateValue}
                  type="button"
                  disabled={isDisabled}
                  aria-label={
                    date.toLocaleDateString("vi-VN")
                  }
                  aria-pressed={isSelected}
                  aria-current={
                    isToday ? "date" : undefined
                  }
                  onClick={() =>
                    handleDateChange(date)
                  }
                  title={
                    isDisabled
                      ? "Ngày không nằm trong khoảng cho phép"
                      : undefined
                  }
                  className={`flex h-9 items-center justify-center rounded-md text-sm transition-colors ${
                    isDisabled
                      ? "cursor-not-allowed text-slate-300"
                      : isSelected
                        ? "bg-[#2563EB] font-medium text-white"
                        : isToday
                          ? "border border-[#2563EB] font-medium text-[#2563EB] hover:bg-blue-50"
                          : isCurrentMonth
                            ? "text-[#334155] hover:bg-slate-100"
                            : "text-[#CBD5E1] hover:bg-slate-50"
                  }`}
                >
                  {date.getDate()}
                </button>
              );
            })}
          </div>

          {!dateOnly && (
            <div className="mt-4 border-t border-[#E2E8F0] pt-4">
              <p className="mb-3 text-sm font-medium text-[#334155]">
                Thời gian
              </p>

              <div className="flex items-center gap-3">
                <select
                  aria-label="Giờ"
                  value={selectedHour}
                  onChange={(event) =>
                    handleHourChange(
                      event.target.value
                    )
                  }
                  className={selectClass}
                >
                  {hours.map((hour) => (
                    <option
                      key={hour}
                      value={hour}
                      disabled={
                        !isHourAllowed(hour)
                      }
                    >
                      {hour} giờ
                    </option>
                  ))}
                </select>

                <span className="text-[#64748B]">
                  :
                </span>

                <select
                  aria-label="Phút"
                  value={selectedMinute}
                  onChange={(event) =>
                    handleMinuteChange(
                      event.target.value
                    )
                  }
                  className={selectClass}
                >
                  {minutes.map((minute) => (
                    <option
                      key={minute}
                      value={minute}
                      disabled={
                        !isMinuteAllowed(minute)
                      }
                    >
                      {minute} phút
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {dateOnly && (min || max) && (
            <p className="mt-3 text-xs text-slate-500">
              {min && max
                ? `Từ ${formatValue(min, true)} đến ${formatValue(max, true)}`
                : min
                  ? `Từ ngày ${formatValue(min, true)} trở đi`
                  : `Đến ngày ${formatValue(max ?? "", true)}`}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={
                  !isDateAllowed(today)
                }
                onClick={handleToday}
                className="text-sm font-medium text-[#2563EB] hover:underline disabled:cursor-not-allowed disabled:text-slate-300"
              >
                Hôm nay
              </button>

              {clearable && value && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="text-sm font-medium text-[#64748B] hover:text-red-600"
                >
                  Xóa
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCancel}
                className="h-8 rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#334155] hover:bg-slate-50"
              >
                Hủy
              </button>

              <button
                type="button"
                disabled={!canApply}
                onClick={handleApply}
                className="h-8 rounded-md bg-[#2563EB] px-4 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="mt-1.5 text-xs text-red-600"
        >
          {error}
        </p>
      )}
    </div>
  );
}
