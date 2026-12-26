"use client";

import { useEffect, useRef, useState } from "react";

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

  return new Date(
    `${year}-${month}-${day}T${hour}:${minute}:00+07:00`
  );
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
}: DateTimePickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [viewDate, setViewDate] = useState(
    () => new Date()
  );

  const [selectedDate, setSelectedDate] = useState("");
  const [selectedHour, setSelectedHour] = useState("00");
  const [selectedMinute, setSelectedMinute] = useState("00");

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
      new Date(year, month, index - firstDay + 1)
  );

  const today = getDateValue(new Date());

  const displayValue = formatValue(value, dateOnly);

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

  // Giới hạn khoảng ngày khi lọc dữ liệu.
  function isDateAllowed(dateValue: string) {
    if (min && dateValue < min) return false;
    if (max && dateValue > max) return false;

    return true;
  }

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
  }, [isOpen]);

  function handleOpen() {
    if (disabled) return;

    if (isOpen) {
      setIsOpen(false);
      return;
    }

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

    const date = getVietnamDate(value) || new Date();
    const parts = getVietnamDateParts(date);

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
    const dateValue = dateOnly
      ? getCalendarDateValue(date)
      : getDateValue(date);

    if (!isDateAllowed(dateValue)) return;

    setSelectedDate(dateValue);
    setViewDate(date);
  }

  function handleToday() {
    if (!isDateAllowed(today)) return;

    const date = new Date();
    const parts = getVietnamDateParts(date);

    const calendarDate = new Date(
      parts.year,
      parts.month - 1,
      parts.day
    );

    setSelectedDate(
      `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`
    );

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
      !isDateAllowed(selectedDate)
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

  const navigationClass =
    "flex h-8 w-8 items-center justify-center rounded-md text-[#64748B] hover:bg-slate-100 hover:text-[#2563EB]";

  const selectClass =
    "h-10 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#334155] outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100";

  const popupClass = dateOnly
    ? "top-full left-0 mt-2 w-[320px] max-w-[calc(100vw-2rem)]"
    : "bottom-full right-0 mb-2 w-[340px] max-w-full";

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
          id={`${id}-picker`}
          role="dialog"
          aria-label={dialogLabel}
          className={`absolute z-50 rounded-lg border border-[#E2E8F0] bg-white p-4 shadow-lg ${popupClass}`}
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="Tháng trước"
              onClick={() => handleMonthChange(-1)}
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
              onClick={() => handleMonthChange(1)}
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
              const dateValue = dateOnly
                ? getCalendarDateValue(date)
                : getDateValue(date);

              const isSelected =
                dateValue === selectedDate;

              const isToday = dateValue === today;

              const isCurrentMonth =
                date.getMonth() === month;

              const isDisabled =
                !isDateAllowed(dateValue);

              return (
                <button
                  key={dateValue}
                  type="button"
                  disabled={isDisabled}
                  aria-label={date.toLocaleDateString("vi-VN")}
                  aria-pressed={isSelected}
                  aria-current={
                    isToday ? "date" : undefined
                  }
                  onClick={() => handleDateChange(date)}
                  title={
                    isDisabled
                      ? "Ngày không nằm trong khoảng cho phép"
                      : undefined
                  }
                  className={`flex h-9 items-center justify-center rounded-md text-sm transition-colors ${
                    isDisabled
                      ? "cursor-not-allowed text-slate-300 line-through"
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
                    setSelectedHour(event.target.value)
                  }
                  className={selectClass}
                >
                  {hours.map((hour) => (
                    <option key={hour} value={hour}>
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
                    setSelectedMinute(event.target.value)
                  }
                  className={selectClass}
                >
                  {minutes.map((minute) => (
                    <option key={minute} value={minute}>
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
                disabled={!isDateAllowed(today)}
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
                disabled={
                  !selectedDate ||
                  !isDateAllowed(selectedDate)
                }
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