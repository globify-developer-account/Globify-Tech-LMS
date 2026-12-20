/**
 * Timing rules for live classes, shared by the server (reminders, joining)
 * and the browser (countdowns). Pure functions only, so they can be tested
 * without a database.
 */

/** Students and teachers are reminded this long before a class starts. */
export const REMINDER_LEAD_MINUTES = 30;
/** The Join button unlocks this long before the start time. */
export const JOIN_OPENS_MINUTES = 15;
/** A class that was missed by the reminder job is still reminded this long after it started. */
export const REMINDER_LATE_GRACE_MINUTES = 10;
/** A class the teacher never ended stops counting as live this long after its end time. */
const OVERRUN_MINUTES = 120;

const MINUTE = 60_000;
const TIME_ZONE = "Asia/Karachi";

export type LiveClassStatusValue = "SCHEDULED" | "LIVE" | "COMPLETED" | "CANCELLED";

export interface ClassTiming {
  startsAt: Date | string;
  endsAt: Date | string;
  status: LiveClassStatusValue | string;
}

/**
 * Where a class is in its life, from the clock and the teacher's status:
 * - upcoming: too early to join
 * - open: the Join button is unlocked, the class has not started
 * - live: in session
 * - ended / cancelled
 */
export type ClassPhase = "upcoming" | "open" | "live" | "ended" | "cancelled";

const ms = (d: Date | string) => (typeof d === "string" ? new Date(d) : d).getTime();

export function classPhase(c: ClassTiming, now: number): ClassPhase {
  if (c.status === "CANCELLED") return "cancelled";
  if (c.status === "COMPLETED") return "ended";
  const starts = ms(c.startsAt);
  const ends = ms(c.endsAt);
  // "Go live" pressed by the teacher wins over the clock, within reason.
  if (c.status === "LIVE") return now <= ends + OVERRUN_MINUTES * MINUTE ? "live" : "ended";
  if (now > ends) return "ended";
  if (now >= starts) return "live";
  if (now >= starts - JOIN_OPENS_MINUTES * MINUTE) return "open";
  return "upcoming";
}

export const canJoin = (phase: ClassPhase) => phase === "open" || phase === "live";

/** When the Join button unlocks. */
export const joinOpensAt = (startsAt: Date | string) => new Date(ms(startsAt) - JOIN_OPENS_MINUTES * MINUTE);

/** "2 days", "3 h 20 min", "12 min", "under a minute" for a positive gap. */
export function durationLabel(gapMs: number): string {
  const minutes = Math.floor(Math.max(0, gapMs) / MINUTE);
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day" : `${days} days`;
}

/** Whether a class is in the stretch where its "starting soon" reminder goes out. */
export function reminderIsDue(c: { startsAt: Date; status: string }, now: number): boolean {
  if (c.status !== "SCHEDULED" && c.status !== "LIVE") return false;
  const starts = c.startsAt.getTime();
  return starts <= now + REMINDER_LEAD_MINUTES * MINUTE && starts > now - REMINDER_LATE_GRACE_MINUTES * MINUTE;
}

/** The window of start times the reminder job looks at, for the database query. */
export function reminderWindow(now: number): { after: Date; until: Date } {
  return { after: new Date(now - REMINDER_LATE_GRACE_MINUTES * MINUTE), until: new Date(now + REMINDER_LEAD_MINUTES * MINUTE) };
}

/** "starts in about 30 minutes", "is starting now", "started 4 minutes ago". */
export function startsInPhrase(startsAt: Date, now: number): string {
  const minutes = Math.round((startsAt.getTime() - now) / MINUTE);
  if (minutes > 1) return `starts in about ${minutes} minutes`;
  if (minutes >= -1) return "is starting now";
  return `started ${-minutes} minutes ago`;
}

/**
 * A class time as people in Pakistan read it: "6:00 pm, Mon 21 Dec".
 * Built from parts so the result does not depend on the server's time zone or
 * on how a particular ICU version spaces "pm".
 */
export function classTimeLabel(date: Date | string): string {
  const p = timeParts(date);
  return `${p.clock}, ${p.day}`;
}

/** The time of day alone: "6:00 pm". */
export const classClock = (date: Date | string): string => timeParts(date).clock;

/** The day alone: "Mon 21 Dec". */
export const classDay = (date: Date | string): string => timeParts(date).day;

function timeParts(date: Date | string): { clock: string; day: string } {
  const d = typeof date === "string" ? new Date(date) : date;
  const parts = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: TIME_ZONE }).formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((x) => x.type === type)?.value ?? "";
  return { clock: `${get("hour")}:${get("minute")} ${get("dayPeriod").toLowerCase().replace(/[^a-z]/g, "")}`, day: `${get("weekday")} ${get("day")} ${get("month")}` };
}

/**
 * The meeting link as a web address a browser can be sent to, or null when it
 * is not one. Teachers paste links by hand, so "meet.google.com/abc-defg-hij"
 * without the https:// is common, and anything that is not a web address
 * (a "javascript:" link, for one) must never be followed.
 */
export function meetingLink(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  try {
    const link = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    return (link.protocol === "https:" || link.protocol === "http:") && link.hostname.includes(".") ? link.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Text safe to put in a WhatsApp template variable: Meta rejects new lines,
 * tabs and runs of more than four spaces.
 */
export function templateText(value: string, max = 120): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean || "-";
}

/**
 * Whether an address is one of the sign-in names made up for imported
 * students (name.1234@our-own-domain). Those are not mailboxes, and mail sent
 * to them bounces, which counts against the sending account.
 */
export function isPlaceholderEmail(email: string, ownDomain: string): boolean {
  return !!ownDomain && email.trim().toLowerCase().endsWith(`@${ownDomain.toLowerCase()}`);
}
