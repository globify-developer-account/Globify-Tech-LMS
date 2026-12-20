import { describe, expect, it } from "vitest";
import { JOIN_OPENS_MINUTES, REMINDER_LEAD_MINUTES, canJoin, classClock, classDay, classPhase, classTimeLabel, meetingLink, durationLabel, isPlaceholderEmail, joinOpensAt, reminderIsDue, reminderWindow, startsInPhrase, templateText } from "@/lib/live-classes";
import { formatDateTime } from "@/lib/utils";

const MIN = 60_000;
// Monday 21 December 2026, 6:00 pm to 8:00 pm in Pakistan (UTC+5).
const startsAt = new Date("2026-12-21T13:00:00.000Z");
const endsAt = new Date("2026-12-21T15:00:00.000Z");
const at = (minutesFromStart: number) => startsAt.getTime() + minutesFromStart * MIN;
const scheduled = { startsAt, endsAt, status: "SCHEDULED" };

describe("where a live class is in its life", () => {
  it("is upcoming until the join window opens, then open, live and ended by the clock", () => {
    expect(classPhase(scheduled, at(-JOIN_OPENS_MINUTES - 1))).toBe("upcoming");
    expect(classPhase(scheduled, at(-JOIN_OPENS_MINUTES))).toBe("open");
    expect(classPhase(scheduled, at(-1))).toBe("open");
    expect(classPhase(scheduled, at(0))).toBe("live");
    expect(classPhase(scheduled, at(120))).toBe("live");
    expect(classPhase(scheduled, at(121))).toBe("ended");
  });

  it("accepts dates as ISO strings, as the browser receives them", () => {
    expect(classPhase({ startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), status: "SCHEDULED" }, at(30))).toBe("live");
  });

  it("lets the teacher's status win over the clock", () => {
    expect(classPhase({ ...scheduled, status: "CANCELLED" }, at(30))).toBe("cancelled");
    expect(classPhase({ ...scheduled, status: "COMPLETED" }, at(30))).toBe("ended");
    // Started early by the teacher: students can get in before the start time.
    expect(classPhase({ ...scheduled, status: "LIVE" }, at(-25))).toBe("live");
    // Running over is still live, but a class nobody ended does not stay live for ever.
    expect(classPhase({ ...scheduled, status: "LIVE" }, at(150))).toBe("live");
    expect(classPhase({ ...scheduled, status: "LIVE" }, at(120 + 121))).toBe("ended");
  });

  it("allows joining only while the room is open or the class is live", () => {
    expect((["upcoming", "open", "live", "ended", "cancelled"] as const).filter(canJoin)).toEqual(["open", "live"]);
    expect(joinOpensAt(startsAt).getTime()).toBe(at(-JOIN_OPENS_MINUTES));
  });
});

describe("reminder timing", () => {
  it("is due from 30 minutes before the start until shortly after it", () => {
    expect(reminderIsDue(scheduled, at(-REMINDER_LEAD_MINUTES - 1))).toBe(false);
    expect(reminderIsDue(scheduled, at(-REMINDER_LEAD_MINUTES))).toBe(true);
    expect(reminderIsDue(scheduled, at(-5))).toBe(true);
    // The server was asleep and woke up just after the start: still worth sending.
    expect(reminderIsDue(scheduled, at(9))).toBe(true);
    expect(reminderIsDue(scheduled, at(10))).toBe(false);
  });

  it("is never due for a class that is over or cancelled", () => {
    expect(reminderIsDue({ ...scheduled, status: "CANCELLED" }, at(-10))).toBe(false);
    expect(reminderIsDue({ ...scheduled, status: "COMPLETED" }, at(-10))).toBe(false);
    expect(reminderIsDue({ ...scheduled, status: "LIVE" }, at(-10))).toBe(true);
  });

  it("asks the database for exactly the classes that are due", () => {
    const now = at(-REMINDER_LEAD_MINUTES);
    const { after, until } = reminderWindow(now);
    expect(startsAt.getTime() > after.getTime() && startsAt.getTime() <= until.getTime()).toBe(true);
    const tooEarly = reminderWindow(at(-REMINDER_LEAD_MINUTES - 1));
    expect(startsAt.getTime() <= tooEarly.until.getTime()).toBe(false);
  });

  it("says how soon the class is in plain words", () => {
    expect(startsInPhrase(startsAt, at(-30))).toBe("starts in about 30 minutes");
    expect(startsInPhrase(startsAt, at(-12))).toBe("starts in about 12 minutes");
    expect(startsInPhrase(startsAt, at(0))).toBe("is starting now");
    expect(startsInPhrase(startsAt, at(6))).toBe("started 6 minutes ago");
  });
});

describe("the meeting link a student is sent to", () => {
  it("keeps a proper link and completes one pasted without https://", () => {
    expect(meetingLink("https://meet.google.com/abc-defg-hij")).toBe("https://meet.google.com/abc-defg-hij");
    expect(meetingLink("  meet.google.com/abc-defg-hij ")).toBe("https://meet.google.com/abc-defg-hij");
    expect(meetingLink("https://zoom.us/j/123?pwd=x")).toBe("https://zoom.us/j/123?pwd=x");
  });

  it("refuses anything that is not a web address", () => {
    expect(meetingLink("javascript:alert(1)")).toBeNull();
    expect(meetingLink("data:text/html,hi")).toBeNull();
    expect(meetingLink("ask the teacher")).toBeNull();
    expect(meetingLink("")).toBeNull();
    expect(meetingLink(null)).toBeNull();
  });
});

describe("how times are written", () => {
  it("writes a class time in Pakistan time, whatever the server's clock", () => {
    expect(classTimeLabel(startsAt)).toBe("6:00 pm, Mon 21 Dec");
    // 8:30 pm UTC on the 21st is already half past one on the 22nd in Pakistan.
    expect(classTimeLabel("2026-12-21T20:30:00.000Z")).toBe("1:30 am, Tue 22 Dec");
  });

  it("writes the clock and the day the same way on the dashboard as in the reminder", () => {
    expect(classClock(startsAt)).toBe("6:00 pm");
    expect(classDay(startsAt)).toBe("Mon 21 Dec");
    // Midday and midnight are where 12-hour clocks go wrong.
    expect(classClock("2026-12-21T07:00:00.000Z")).toBe("12:00 pm");
    expect(classClock("2026-12-21T19:05:00.000Z")).toBe("12:05 am");
  });

  it("formats dates across the site in Pakistan time", () => {
    expect(formatDateTime(startsAt)).toBe("21 Dec, 18:00");
    expect(formatDateTime("2026-12-21T20:30:00.000Z")).toBe("22 Dec, 01:30");
  });

  it("writes gaps the way a countdown reads", () => {
    expect(durationLabel(20_000)).toBe("under a minute");
    expect(durationLabel(12 * MIN)).toBe("12 min");
    expect(durationLabel(60 * MIN)).toBe("1 h");
    expect(durationLabel(134 * MIN)).toBe("2 h 14 min");
    expect(durationLabel(26 * 60 * MIN)).toBe("1 day");
    expect(durationLabel(3 * 24 * 60 * MIN)).toBe("3 days");
    expect(durationLabel(-5 * MIN)).toBe("under a minute");
  });
});

describe("text that goes into messages", () => {
  it("cleans WhatsApp template variables, which may not hold new lines or long gaps", () => {
    expect(templateText("React   fundamentals\n\tlive session ")).toBe("React fundamentals live session");
    expect(templateText("")).toBe("-");
    expect(templateText("x".repeat(200)).length).toBe(120);
  });

  it("recognises the sign-in addresses made up for imported students", () => {
    expect(isPlaceholderEmail("ali.raza.4521@globifytech.com", "globifytech.com")).toBe(true);
    expect(isPlaceholderEmail(" Ali.Raza@GlobifyTech.com ", "globifytech.com")).toBe(true);
    expect(isPlaceholderEmail("ali@gmail.com", "globifytech.com")).toBe(false);
    expect(isPlaceholderEmail("ali@notglobifytech.com", "globifytech.com")).toBe(false);
    expect(isPlaceholderEmail("ali@globifytech.com", "")).toBe(false);
  });
});
