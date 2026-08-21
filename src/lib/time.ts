/**
 * Every timestamp is stored in UTC. These helpers render it in whichever IANA
 * zone the viewer picked, and convert a wall-clock slot in that zone back to the
 * UTC weekday/minute pair the schema stores.
 */

export const WEEKDAY_LABELS_KO = ["일", "월", "화", "수", "목", "금", "토"] as const;

export function offsetMinutes(zone: string, at: Date): number {
  // Reads the zone's wall clock for `at` and diffs it against UTC.
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = Object.fromEntries(dtf.formatToParts(at).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour === "24" ? "0" : parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return Math.round((asUtc - at.getTime()) / 60_000);
}

export function formatDateTime(iso: string | Date, zone: string): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: zone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatDate(iso: string | Date, zone: string): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("ko-KR", { timeZone: zone, dateStyle: "medium" }).format(date);
}

export function formatTime(iso: string | Date, zone: string): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("ko-KR", { timeZone: zone, timeStyle: "short" }).format(date);
}

export function formatWeekdayTime(iso: string | Date, zone: string): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: zone,
    weekday: "short",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

/** "3일 뒤", "12분 전" — coarse but enough for lesson cards. */
export function formatRelative(iso: string | Date, now: Date = new Date()): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  const diffMs = date.getTime() - now.getTime();
  const abs = Math.abs(diffMs);
  const rtf = new Intl.RelativeTimeFormat("ko", { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 365 * 24 * 3600_000],
    ["month", 30 * 24 * 3600_000],
    ["day", 24 * 3600_000],
    ["hour", 3600_000],
    ["minute", 60_000],
  ];
  for (const [unit, ms] of units) {
    if (abs >= ms) return rtf.format(Math.round(diffMs / ms), unit);
  }
  return "곧";
}

/** Minutes from midnight in `zone` for a UTC instant. */
export function localMinuteOfDay(iso: string | Date, zone: string): number {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = Number(map.hour === "24" ? "0" : map.hour);
  return hour * 60 + Number(map.minute);
}

export function localWeekday(iso: string | Date, zone: string): number {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short" }).format(date);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(name);
}

/**
 * Convert a wall-clock slot in `zone` (weekday + minutes from midnight) to the
 * UTC weekday/minute pair the database stores, anchored on `reference` so the
 * right DST offset is used.
 */
export function localSlotToUtc(
  weekday: number,
  minute: number,
  zone: string,
  reference: Date = new Date(),
): { weekday: number; startMinute: number } {
  // Build the instant for that wall clock in the reference week.
  const anchor = new Date(reference);
  anchor.setUTCHours(0, 0, 0, 0);
  const guess = new Date(
    anchor.getTime() + ((weekday - anchor.getUTCDay() + 7) % 7) * 86_400_000 + minute * 60_000,
  );
  // `guess` is that wall clock read as UTC; shift it by the zone's offset.
  const instant = new Date(guess.getTime() - offsetMinutes(zone, guess) * 60_000);
  return {
    weekday: instant.getUTCDay(),
    startMinute: instant.getUTCHours() * 60 + instant.getUTCMinutes(),
  };
}

/** The inverse of `localSlotToUtc`. */
export function utcSlotToLocal(
  weekday: number,
  startMinute: number,
  zone: string,
  reference: Date = new Date(),
): { weekday: number; minute: number } {
  const anchor = new Date(reference);
  anchor.setUTCHours(0, 0, 0, 0);
  const instant = new Date(
    anchor.getTime() + ((weekday - anchor.getUTCDay() + 7) % 7) * 86_400_000 + startMinute * 60_000,
  );
  return { weekday: localWeekday(instant, zone), minute: localMinuteOfDay(instant, zone) };
}

export function minuteLabel(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** ISO date (YYYY-MM-DD) `days` from today, in UTC. */
export function isoDateIn(days: number, from: Date = new Date()): string {
  const d = new Date(from.getTime() + days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export const COMMON_TIMEZONES = [
  "Asia/Seoul",
  "Asia/Tokyo",
  "Asia/Manila",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
] as const;
