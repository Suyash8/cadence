import { SCHEDULER_CONSTANTS } from "./constants";

export interface LocalTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
}

/**
 * Extracts year, month, day, and hour (0..23) in an IANA timezone from numeric epoch ms
 * without referencing wall-clock Date.
 */
export function getLocalTimeParts(epochMs: number, timeZone: string): LocalTimeParts {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    });
  } catch (err) {
    if (err instanceof RangeError) {
      formatter = new Intl.DateTimeFormat("en-US", {
        timeZone: "UTC",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        hourCycle: "h23",
      });
    } else {
      throw err;
    }
  }
  const parts = formatter.formatToParts(epochMs);
  let year = 1970;
  let month = 1;
  let day = 1;
  let hour = 0;

  for (const part of parts) {
    if (part.type === "year") year = Number(part.value);
    else if (part.type === "month") month = Number(part.value);
    else if (part.type === "day") day = Number(part.value);
    else if (part.type === "hour") hour = Number(part.value) % 24;
  }
  return { year, month, day, hour };
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

function decrementCalendarDay(
  year: number,
  month: number,
  day: number,
): { year: number; month: number; day: number } {
  if (day > 1) {
    return { year, month, day: day - 1 };
  }
  if (month > 1) {
    const prevMonth = month - 1;
    return { year, month: prevMonth, day: daysInMonth(year, prevMonth) };
  }
  return { year: year - 1, month: 12, day: 31 };
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/**
 * Computes the logical YYYY-MM-DD date key using timezone and rollover_hour (default 04:00).
 */
export function getLocalDateKey(
  epochMs: number,
  timeZone: string,
  rolloverHour: number = SCHEDULER_CONSTANTS.DEFAULT_ROLLOVER_HOUR,
): string {
  const parts = getLocalTimeParts(epochMs, timeZone);
  const adjusted =
    parts.hour < rolloverHour
      ? decrementCalendarDay(parts.year, parts.month, parts.day)
      : { year: parts.year, month: parts.month, day: parts.day };
  return `${adjusted.year}-${pad2(adjusted.month)}-${pad2(adjusted.day)}`;
}

/**
 * Pure Gregorian Julian Day Number for exact day arithmetic without Date.
 */
function toJulianDayNumber(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

export function parseLocalDateKey(dateKey: string): { year: number; month: number; day: number } {
  const [yStr, mStr, dStr] = dateKey.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    throw new Error(`Invalid local date key: ${dateKey}`);
  }
  return { year, month, day };
}

export function incrementLocalDate(localDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
    throw new Error(`Invalid local date key: ${localDate}`);
  }
  const { year, month, day } = parseLocalDateKey(localDate);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new Error(`Invalid local date key: ${localDate}`);
  }
  const dim = daysInMonth(year, month);
  if (day < dim) {
    return `${year}-${pad2(month)}-${pad2(day + 1)}`;
  }
  if (month < 12) {
    return `${year}-${pad2(month + 1)}-01`;
  }
  return `${year + 1}-01-01`;
}

export function daysBetweenLocalDates(earlierDateKey: string, laterDateKey: string): number {
  const a = parseLocalDateKey(earlierDateKey);
  const b = parseLocalDateKey(laterDateKey);
  return toJulianDayNumber(b.year, b.month, b.day) - toJulianDayNumber(a.year, a.month, a.day);
}
