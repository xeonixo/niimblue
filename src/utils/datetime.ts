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

const pad2 = (v: number): string => String(v).padStart(2, "0");
const pad4 = (v: number): string => String(v).padStart(4, "0");

const dateParts = (date: Date): { y: string; m: string; d: string } => ({
  y: pad4(date.getFullYear()),
  m: pad2(date.getMonth() + 1),
  d: pad2(date.getDate()),
});

const timeParts = (date: Date): { h: string; m: string; s: string } => ({
  h: pad2(date.getHours()),
  m: pad2(date.getMinutes()),
  s: pad2(date.getSeconds()),
});

const h12Parts = (date: Date): { h: string; m: string; s: string; period: string } => {
  const hours = date.getHours() % 12 || 12;
  return {
    h: pad2(hours),
    m: pad2(date.getMinutes()),
    s: pad2(date.getSeconds()),
    period: date.getHours() < 12 ? "AM" : "PM",
  };
};

export function formatDateTime(date: Date, kind: DateTimeKind, formatId: DateTimeFormatId, locale = "de-DE"): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return "";
  }

  const { y, m, d } = dateParts(date);
  const { h, m: minute, s } = timeParts(date);

  if (kind === "date") {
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
        return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
      case "locale-long":
        return new Intl.DateTimeFormat(locale, { dateStyle: "full" }).format(date);
      default:
        return `${d}.${m}.${y}`;
    }
  }

  if (kind === "datetime") {
    switch (formatId) {
      case "iso-local":
        return `${y}-${m}-${d} ${h}:${minute}:${s}`;
      case "de":
        return `${d}.${m}.${y} ${h}:${minute}`;
      case "de-seconds":
        return `${d}.${m}.${y} ${h}:${minute}:${s}`;
      case "locale":
        return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date);
      case "gb":
        return `${d}/${m}/${y} ${h}:${minute}`;
      default:
        return `${d}.${m}.${y} ${h}:${minute}`;
    }
  }

  // time
  const h12 = h12Parts(date);
  switch (formatId) {
    case "h24":
      return `${h}:${minute}:${s}`;
    case "h24-short":
      return `${h}:${minute}`;
    case "h12":
      return `${h12.h}:${h12.m}:${h12.s} ${h12.period}`;
    case "h12-short":
      return `${h12.h}:${h12.m} ${h12.period}`;
    default:
      return `${h}:${minute}:${s}`;
  }
}

const validDate = (date: Date): boolean => !Number.isNaN(date.getTime());

export function parseDateTimeInput(value: string, kind: DateTimeKind): Date | undefined {
  const v = value.trim();
  if (!v) {
    return undefined;
  }

  if (kind === "date") {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!match) {
      return undefined;
    }
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return validDate(date) &&
      date.getFullYear() === Number(match[1]) &&
      date.getMonth() === Number(match[2]) - 1 &&
      date.getDate() === Number(match[3])
      ? date
      : undefined;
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
    return new Date(1970, 0, 1, hours, minutes, seconds);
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
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), hours, minutes, seconds);
  return validDate(date) &&
    date.getFullYear() === Number(match[1]) &&
    date.getMonth() === Number(match[2]) - 1 &&
    date.getDate() === Number(match[3])
    ? date
    : undefined;
}

export function formatForInput(date: Date, kind: DateTimeKind): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return "";
  }
  const { y, m, d } = dateParts(date);
  const { h, m: minute, s } = timeParts(date);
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
