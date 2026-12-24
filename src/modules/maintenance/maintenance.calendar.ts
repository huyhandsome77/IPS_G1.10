import { scheduleError } from "./maintenance.errors";
import type { BusinessDate, MaintenanceInterval, LocalOccurrenceIndex } from "./maintenance.types";

export const MAX_COORDINATE = BigInt(2147483647);
export const MIN_DATE = "0001-01-01" as BusinessDate;
export const MAX_DATE = "9999-12-31" as BusinessDate;
export const MAX_DAY = 3652059;

export function coordinate(value: unknown): bigint {
  if (typeof value !== "bigint" || value < BigInt(1) || value > MAX_COORDINATE)
    scheduleError("INDEX_OUT_OF_RANGE", "Expected a positive Prisma Int coordinate represented as bigint.");
  return value;
}
export const isLeapYear = (year: number): boolean => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
const monthLength = (y: number, m: number): number => [31, isLeapYear(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];

export function businessDate(input: unknown): BusinessDate {
  if (typeof input !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input))
    scheduleError("INVALID_DATE", "Expected canonical YYYY-MM-DD.");
  const y = Number(input.slice(0, 4)), m = Number(input.slice(5, 7)), d = Number(input.slice(8));
  if (y < 1 || y > 9999 || m < 1 || m > 12 || d < 1 || d > monthLength(y, m))
    scheduleError("INVALID_DATE", "Date is outside the supported Gregorian calendar.");
  return input as BusinessDate;
}

export function dayNumber(date: BusinessDate): number {
  businessDate(date);
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7)), d = Number(date.slice(8));
  const p = y - 1;
  let n = 365 * p + Math.floor(p / 4) - Math.floor(p / 100) + Math.floor(p / 400) + d;
  for (let month = 1; month < m; month++) n += monthLength(y, month);
  return n;
}

export function dateFromDay(n: number): BusinessDate {
  if (!Number.isInteger(n) || n < 1 || n > MAX_DAY) scheduleError("CALENDAR_EXHAUSTED", "Gregorian date range exhausted.");
  let lo = 1, hi = 9999;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2), p = mid - 1;
    const start = 365 * p + Math.floor(p / 4) - Math.floor(p / 100) + Math.floor(p / 400) + 1;
    if (start <= n) lo = mid; else hi = mid - 1;
  }
  const p = lo - 1;
  let remaining = n - (365 * p + Math.floor(p / 4) - Math.floor(p / 100) + Math.floor(p / 400)), month = 1;
  while (remaining > monthLength(lo, month)) remaining -= monthLength(lo, month++);
  return `${String(lo).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(remaining).padStart(2, "0")}` as BusinessDate;
}

export const dayDifference = (from: BusinessDate, through: BusinessDate): number => dayNumber(through) - dayNumber(from);
export function addDays(date: BusinessDate, days: number): BusinessDate {
  if (!Number.isSafeInteger(days)) scheduleError("INDEX_OUT_OF_RANGE", "Unsafe day arithmetic.");
  const ordinal = dayNumber(date);
  if (days > MAX_DAY - ordinal || days < 1 - ordinal) scheduleError("CALENDAR_EXHAUSTED", "Gregorian date range exhausted.");
  return dateFromDay(ordinal + days);
}

export function validateInterval(interval: MaintenanceInterval): void {
  if (!interval || !Number.isInteger(interval.value) || interval.value < 1 || interval.value > 1000
    || !["DAY", "WEEK", "MONTH", "YEAR"].includes(interval.unit))
    scheduleError("INVALID_INTERVAL", "Interval must be DAY/WEEK/MONTH/YEAR and integer 1–1000.");
}

export function maxOccurrence(anchor: BusinessDate, interval: MaintenanceInterval): bigint {
  businessDate(anchor); validateInterval(interval);
  const y = Number(anchor.slice(0, 4)), m = Number(anchor.slice(5, 7));
  if (interval.unit === "YEAR") return BigInt(Math.floor((9999 - y) / interval.value));
  if (interval.unit === "MONTH") return BigInt(Math.floor(((9999 - y) * 12 + 12 - m) / interval.value));
  return BigInt(Math.floor((MAX_DAY - dayNumber(anchor)) / (interval.value * (interval.unit === "WEEK" ? 7 : 1))));
}

export function occurrenceDate(anchor: BusinessDate, interval: MaintenanceInterval, index: LocalOccurrenceIndex): BusinessDate {
  coordinate(index);
  const max = maxOccurrence(anchor, interval);
  if (index > max) scheduleError("CALENDAR_EXHAUSTED", "Occurrence exceeds year 9999.");
  // index <= max bounds this conversion to at most 3,652,058; never convert an unchecked bigint.
  const distance = Number(index) * interval.value;
  if (interval.unit === "DAY" || interval.unit === "WEEK") return addDays(anchor, distance * (interval.unit === "WEEK" ? 7 : 1));
  const y = Number(anchor.slice(0, 4)), m = Number(anchor.slice(5, 7)), d = Number(anchor.slice(8));
  const months = (y - 1) * 12 + m - 1 + distance * (interval.unit === "YEAR" ? 12 : 1);
  const targetYear = Math.floor(months / 12) + 1, targetMonth = months % 12 + 1;
  return `${String(targetYear).padStart(4, "0")}-${String(targetMonth).padStart(2, "0")}-${String(Math.min(d, monthLength(targetYear, targetMonth))).padStart(2, "0")}` as BusinessDate;
}

export function searchOccurrence(anchor: BusinessDate, interval: MaintenanceInterval, bound: BusinessDate,
  mode: "AT_OR_AFTER" | "AFTER" | "AT_OR_BEFORE") {
  businessDate(bound);
  if (!["AT_OR_AFTER", "AFTER", "AT_OR_BEFORE"].includes(mode)) scheduleError("INCONSISTENT_CONTEXT", "Unknown occurrence search mode.");
  const max = maxOccurrence(anchor, interval);
  let lo = BigInt(1), hi = max, found: bigint | null = null, probes = 0;
  while (lo <= hi) {
    const mid = (lo + hi) / BigInt(2), date = occurrenceDate(anchor, interval, mid); probes++;
    const matches = mode === "AT_OR_BEFORE" ? date <= bound : mode === "AFTER" ? date > bound : date >= bound;
    if (matches) { found = mid; if (mode === "AT_OR_BEFORE") lo = mid + BigInt(1); else hi = mid - BigInt(1); }
    else if (mode === "AT_OR_BEFORE") hi = mid - BigInt(1); else lo = mid + BigInt(1);
  }
  return { occurrence: found === null ? null : { occurrenceIndex: found, dueDate: occurrenceDate(anchor, interval, found) }, probes };
}
export const firstOccurrenceOnOrAfter = (a: BusinessDate, i: MaintenanceInterval, b: BusinessDate) => searchOccurrence(a, i, b, "AT_OR_AFTER").occurrence;
export const firstOccurrenceAfter = (a: BusinessDate, i: MaintenanceInterval, b: BusinessDate) => searchOccurrence(a, i, b, "AFTER").occurrence;
export const lastOccurrenceOnOrBefore = (a: BusinessDate, i: MaintenanceInterval, b: BusinessDate) => searchOccurrence(a, i, b, "AT_OR_BEFORE").occurrence;

export function businessDateFromInstant(instant: string): BusinessDate {
  if (typeof instant !== "string") scheduleError("INVALID_INSTANT", "Expected an offset-qualified instant string.");
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(instant);
  if (!m) scheduleError("INVALID_INSTANT", "Instant requires explicit Z or numeric timezone offset.");
  const date = businessDate(m[1]), hour = Number(m[2]), minute = Number(m[3]), second = Number(m[4]);
  const oh = Number(m[6] === "Z" ? 0 : m[8]), om = Number(m[6] === "Z" ? 0 : m[9]);
  if (hour > 23 || minute > 59 || second > 59 || oh > 23 || om > 59)
    scheduleError("INVALID_INSTANT", "Invalid timestamp component.");
  const offset = (oh * 60 + om) * (m[7] === "-" ? -1 : 1);
  const milliseconds = BigInt(dayNumber(date) - 1) * BigInt(86400000) + BigInt(((hour * 60 + minute) * 60 + second) * 1000
    + Number((m[5] ?? "").padEnd(3, "0")) - offset * 60000 + 7 * 3600000);
  const ordinal = (milliseconds >= BigInt(0) ? milliseconds / BigInt(86400000) : (milliseconds - BigInt(86399999)) / BigInt(86400000)) + BigInt(1);
  if (ordinal < BigInt(1) || ordinal > BigInt(MAX_DAY)) scheduleError("CALENDAR_EXHAUSTED", "Business date exceeds supported range.");
  return dateFromDay(Number(ordinal));
}
