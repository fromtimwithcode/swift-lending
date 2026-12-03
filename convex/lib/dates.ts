import { ConvexError } from "convex/values";

const BUSINESS_TIME_ZONE = "America/Chicago";

export function parseUsDate(value: string): Date | null {
  const match = value.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;

  const month = Number(match[1]);
  const day = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(year, month - 1, day);

  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }

  return date;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Days since 1970-01-01 for a calendar date, independent of the process time zone. */
export function parseUsDayNumber(value: string): number | null {
  const match = value.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;

  const month = Number(match[1]);
  const day = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return date.getTime() / MS_PER_DAY;
}

export function formatUsDayNumber(dayNumber: number) {
  const date = new Date(dayNumber * MS_PER_DAY);
  return `${String(date.getUTCMonth() + 1).padStart(2, "0")}/${String(date.getUTCDate()).padStart(2, "0")}/${date.getUTCFullYear()}`;
}

export function formatUsDate(date: Date) {
  return `${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}/${date.getFullYear()}`;
}

export function getBusinessDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value])
  );
  return new Date(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day)
  );
}

export function getMaturityDate(closeDate: string, termMonths: number) {
  const date = parseUsDate(closeDate);
  if (!date || !Number.isInteger(termMonths) || termMonths < 1) return "";

  const targetMonth = date.getMonth() + termMonths;
  const lastDay = new Date(date.getFullYear(), targetMonth + 1, 0).getDate();
  return formatUsDate(
    new Date(
      date.getFullYear(),
      targetMonth,
      Math.min(date.getDate(), lastDay)
    )
  );
}

export function validateUsDate(value: string, label: string, options?: { allowFuture?: boolean }) {
  const date = parseUsDate(value);
  if (!date) {
    throw new ConvexError(`${label} must be a valid date in MM/DD/YYYY format`);
  }

  if (!options?.allowFuture && date > new Date()) {
    throw new ConvexError(`${label} cannot be in the future`);
  }

  return date;
}
