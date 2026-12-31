export type DateTimeKind = "date" | "datetime" | "time";
export type DateTimeFormatId = string;

export interface DateTimeFormatPreset {
  id: DateTimeFormatId;
  label: string;
}

export const DATE_FORMATS: DateTimeFormatPreset[] = [
  { id: "iso", label: "2026-12-31" },
  { id: "de", label: "31.12.2026" },
  { id: "gb", label: "31/12/2026" },
  { id: "us", label: "12/31/2026" },
  { id: "locale-short", label: "31.12.2026" },
  { id: "locale-long", label: "full date" },
];

export const DATETIME_FORMATS: DateTimeFormatPreset[] = [
  { id: "iso-local", label: "2026-12-31 14:05:09" },
  { id: "de", label: "31.12.2026 14:05" },
  { id: "de-seconds", label: "31.12.2026 14:05:09" },
  { id: "locale", label: "31.12.2026, 14:05" },
  { id: "gb", label: "31/12/2026 14:05" },
];

export const TIME_FORMATS: DateTimeFormatPreset[] = [
  { id: "h24", label: "14:05:09" },
  { id: "h24-short", label: "14:05" },
  { id: "h12", label: "02:05:09 PM" },
  { id: "h12-short", label: "02:05 PM" },
];

export const DATE_TIME_DEFAULT_FORMATS: Record<DateTimeKind, DateTimeFormatId> = {
  date: "de",
  datetime: "de",
  time: "h24",
};

export const defaultDateTimeFormat = (kind: DateTimeKind): DateTimeFormatId => DATE_TIME_DEFAULT_FORMATS[kind];

export const dateTimeFormatsForKind = (kind: DateTimeKind): DateTimeFormatPreset[] =>
  kind === "date" ? DATE_FORMATS : kind === "datetime" ? DATETIME_FORMATS : TIME_FORMATS;

export interface TimeZoneOption {
  id: string;
  label: string;
}

export const TIME_ZONES: TimeZoneOption[] = [
  { id: "", label: "Local (browser)" },
  { id: "Europe/Berlin", label: "Europe/Berlin" },
  { id: "Europe/London", label: "Europe/London" },
  { id: "UTC", label: "UTC" },
  { id: "America/New_York", label: "America/New_York" },
  { id: "America/Chicago", label: "America/Chicago" },
  { id: "America/Los_Angeles", label: "America/Los_Angeles" },
  { id: "Asia/Shanghai", label: "Asia/Shanghai" },
  { id: "Asia/Tokyo", label: "Asia/Tokyo" },
  { id: "Australia/Sydney", label: "Australia/Sydney" },
];

export const localTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";

/** Default for new date/time objects: VITE_DEFAULT_TIMEZONE (build-time) if set, else the browser's zone. */
export const defaultTimeZone = (): string => import.meta.env?.VITE_DEFAULT_TIMEZONE || localTimeZone();

const resolveTimeZone = (timeZone?: string): string => (timeZone ? timeZone : localTimeZone());

const pad2 = (v: number): string => String(v).padStart(2, "0");
const pad4 = (v: number): string => String(v).padStart(4, "0");

type ZonedParts = {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
  dayPeriod?: string;
};

const zonedParts = (date: Date, timeZone: string, hourCycle: "h23" | "h12" = "h23"): ZonedParts => {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle,
  });
  const parts: Partial<ZonedParts> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") {
      (parts as Record<string, string>)[part.type] = part.value;
    }
  }
  return parts as ZonedParts;
};

const numericParts = (parts: ZonedParts): { y: number; m: number; d: number; h: number; mi: number; s: number } => ({
  y: Number(parts.year),
  m: Number(parts.month),
  d: Number(parts.day),
  h: Number(parts.hour),
  mi: Number(parts.minute),
  s: Number(parts.second),
});

export function formatDateTime(
  date: Date,
  kind: DateTimeKind,
  formatId: DateTimeFormatId,
  locale = "de-DE",
  timeZone?: string,
): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return "";
  }

  const zone = resolveTimeZone(timeZone);

  if (kind === "date") {
    const p = numericParts(zonedParts(date, zone));
    const y = pad4(p.y);
    const m = pad2(p.m);
    const d = pad2(p.d);
    switch (formatId) {
      case "iso":
        return `${y}-${m}-${d}`;
      case "de":
        return `${d}.${m}.${y}`;
      case "gb":
        return `${d}/${m}/${y}`;
      case "us":
        return `${m}/${d}/${y}`;
      case "locale-short":
        return new Intl.DateTimeFormat(locale, {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          timeZone: zone,
        }).format(date);
      case "locale-long":
        return new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: zone }).format(date);
      default:
        return `${d}.${m}.${y}`;
    }
  }

  if (kind === "datetime") {
    const p = numericParts(zonedParts(date, zone));
    const y = pad4(p.y);
    const m = pad2(p.m);
    const d = pad2(p.d);
    const h = pad2(p.h);
    const minute = pad2(p.mi);
    const s = pad2(p.s);
    switch (formatId) {
      case "iso-local":
        return `${y}-${m}-${d} ${h}:${minute}:${s}`;
      case "de":
        return `${d}.${m}.${y} ${h}:${minute}`;
      case "de-seconds":
        return `${d}.${m}.${y} ${h}:${minute}:${s}`;
      case "locale":
        return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: zone }).format(
          date,
        );
      case "gb":
        return `${d}/${m}/${y} ${h}:${minute}`;
      default:
        return `${d}.${m}.${y} ${h}:${minute}`;
    }
  }

  // time
  if (formatId === "h12" || formatId === "h12-short") {
    const parts = zonedParts(date, zone, "h12");
    const period = parts.dayPeriod ?? "";
    return formatId === "h12"
      ? `${parts.hour}:${parts.minute}:${parts.second} ${period}`
      : `${parts.hour}:${parts.minute} ${period}`;
  }
  const p = numericParts(zonedParts(date, zone));
  const h = pad2(p.h);
  const minute = pad2(p.mi);
  const s = pad2(p.s);
  switch (formatId) {
    case "h24":
      return `${h}:${minute}:${s}`;
    case "h24-short":
      return `${h}:${minute}`;
    default:
      return `${h}:${minute}:${s}`;
  }
}

const validDate = (date: Date): boolean => !Number.isNaN(date.getTime());

/** Offset (wall clock minus UTC, in ms) of `timeZone` at the given instant, via formatToParts of a probe date. */
const zoneOffsetMs = (date: Date, timeZone: string): number => {
  const p = numericParts(zonedParts(date, timeZone));
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(date.getTime() / 1000) * 1000;
};

/** Instant whose wall-clock components in `timeZone` are the given ones. */
const wallTimeToDate = (y: number, m: number, d: number, h: number, mi: number, s: number, timeZone: string): Date => {
  const guess = Date.UTC(y, m - 1, d, h, mi, s);
  const offset = zoneOffsetMs(new Date(guess), timeZone);
  let instant = guess - offset;
  const refined = zoneOffsetMs(new Date(instant), timeZone);
  if (refined !== offset) {
    instant = guess - refined;
  }
  return new Date(instant);
};

const matchesWallTime = (
  date: Date,
  timeZone: string,
  expected: { y: number; m: number; d: number; h: number; mi: number; s: number },
): boolean => {
  const p = numericParts(zonedParts(date, timeZone));
  return (
    p.y === expected.y &&
    p.m === expected.m &&
    p.d === expected.d &&
    p.h === expected.h &&
    p.mi === expected.mi &&
    p.s === expected.s
  );
};

export function parseDateTimeInput(value: string, kind: DateTimeKind, timeZone?: string): Date | undefined {
  const v = value.trim();
  if (!v) {
    return undefined;
  }
  const zone = resolveTimeZone(timeZone);

  if (kind === "date") {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!match) {
      return undefined;
    }
    const expected = { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]), h: 0, mi: 0, s: 0 };
    const date = wallTimeToDate(expected.y, expected.m, expected.d, expected.h, expected.mi, expected.s, zone);
    return validDate(date) && matchesWallTime(date, zone, expected) ? date : undefined;
  }

  if (kind === "time") {
    const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(v);
    if (!match) {
      return undefined;
    }
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    const seconds = match[3] === undefined ? 0 : Number(match[3]);
    if (hours > 23 || minutes > 59 || seconds > 59) {
      return undefined;
    }
    // Anchor at today's date in the zone, then set the time components in that zone.
    const today = numericParts(zonedParts(new Date(), zone));
    const date = wallTimeToDate(today.y, today.m, today.d, hours, minutes, seconds, zone);
    return validDate(date) &&
      matchesWallTime(date, zone, { y: today.y, m: today.m, d: today.d, h: hours, mi: minutes, s: seconds })
      ? date
      : undefined;
  }

  // datetime-local: YYYY-MM-DDTHH:mm[:ss]
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(v);
  if (!match) {
    return undefined;
  }
  const hours = Number(match[4]);
  const minutes = Number(match[5]);
  const seconds = match[6] === undefined ? 0 : Number(match[6]);
  if (hours > 23 || minutes > 59 || seconds > 59) {
    return undefined;
  }
  const expected = { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]), h: hours, mi: minutes, s: seconds };
  const date = wallTimeToDate(expected.y, expected.m, expected.d, expected.h, expected.mi, expected.s, zone);
  return validDate(date) && matchesWallTime(date, zone, expected) ? date : undefined;
}

export function formatForInput(date: Date, kind: DateTimeKind, timeZone?: string): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return "";
  }
  const p = numericParts(zonedParts(date, resolveTimeZone(timeZone)));
  const y = pad4(p.y);
  const m = pad2(p.m);
  const d = pad2(p.d);
  const h = pad2(p.h);
  const minute = pad2(p.mi);
  const s = pad2(p.s);
  if (kind === "date") {
    return `${y}-${m}-${d}`;
  }
  if (kind === "time") {
    return `${h}:${minute}:${s}`;
  }
  return `${y}-${m}-${d}T${h}:${minute}:${s}`;
}

/** Structural canvas type so this module stays free of a fabric import. */
export interface DateTimeCanvasLike {
  getObjects(): Array<unknown>;
}

/** Refresh live date/time objects (recursing into groups); returns whether any text changed. */
export function refreshLiveDateTimes(canvas: DateTimeCanvasLike): boolean {
  let changed = false;

  const visit = (obj: unknown): void => {
    if (obj === null || typeof obj !== "object") {
      return;
    }
    const anyObj = obj as {
      dateTimeKind?: unknown;
      dateTimeLive?: unknown;
      text?: unknown;
      refreshDateTime?: () => void;
      getObjects?: () => Array<unknown>;
    };
    if (anyObj.dateTimeKind !== undefined && anyObj.dateTimeLive && typeof anyObj.refreshDateTime === "function") {
      const before = anyObj.text;
      anyObj.refreshDateTime();
      if (anyObj.text !== before) {
        changed = true;
      }
    }
    if (typeof anyObj.getObjects === "function") {
      for (const child of anyObj.getObjects()) {
        visit(child);
      }
    }
  };

  for (const obj of canvas.getObjects()) {
    visit(obj);
  }
  return changed;
}
