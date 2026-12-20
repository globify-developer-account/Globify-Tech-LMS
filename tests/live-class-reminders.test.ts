import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

// The reminder job against a stand-in database: who is told, through which
// channels, and that a class is reminded once however often the job runs.

const db = vi.hoisted(() => ({
  liveClass: { findMany: vi.fn(), findUnique: vi.fn() },
  webhookEvent: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  batchStudent: { findMany: vi.fn() },
  enrollment: { findMany: vi.fn() },
  batch: { findUnique: vi.fn() },
  instructorCourse: { findMany: vi.fn() },
  instructorProfile: { findUnique: vi.fn() },
  user: { findMany: vi.fn() },
}));
const notify = vi.hoisted(() => vi.fn<(input: Record<string, unknown>) => Promise<undefined>>(async () => undefined));
const settings = vi.hoisted(() => ({ template: undefined as string | undefined }));

vi.mock("@/server/db/prisma", () => ({ prisma: db }));
vi.mock("@/server/services/notifications", () => ({ notify }));
vi.mock("@/server/jobs", () => ({ enqueue: vi.fn() }));
vi.mock("@/server/providers/live-class", () => ({ liveClassProvider: vi.fn() }));
vi.mock("@/server/log", () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock("@/config/env", () => ({ env: () => ({ WHATSAPP_CLASS_REMINDER_TEMPLATE: settings.template, WHATSAPP_TEMPLATE_LANGUAGE: "en" }) }));

import { sendDueClassReminders } from "@/server/services/live-classes";

const now = new Date("2026-12-21T12:30:00.000Z"); // 5:30 pm in Pakistan
const startsAt = new Date("2026-12-21T13:00:00.000Z"); // 6:00 pm
const KEY = `class-reminder:class-1:${startsAt.toISOString()}`;

const ali = { id: "u-ali", name: "Ali Raza", email: "ali.raza.4521@globifytech.com" }; // made-up sign-in address
const sara = { id: "u-sara", name: "Sara Khan", email: "sara.khan@gmail.com" };
const teacher = { id: "u-teacher", name: "Faisal Nadeem", email: "faisal@globifytech.com" };

function aBatchClassIsDue() {
  db.liveClass.findMany.mockResolvedValue([{ id: "class-1", startsAt }]);
  db.liveClass.findUnique.mockResolvedValue({ id: "class-1", title: "React  fundamentals", startsAt, courseId: "course-1", batchId: "batch-1", hostId: "u-admin", course: { title: "Full Stack Web Development" }, batch: { name: "Evening A" } });
  db.batchStudent.findMany.mockResolvedValue([{ student: { user: ali } }, { student: { user: sara } }]);
  db.batch.findUnique.mockResolvedValue({ instructor: { userId: teacher.id } });
  db.instructorProfile.findUnique.mockResolvedValue(null); // the admin who scheduled it does not teach
  db.user.findMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) => [teacher, { id: "u-admin", name: "Admin", email: "admin@globifytech.com" }].filter((u) => where.id.in.includes(u.id)));
}

const sentTo = (userId: string) => notify.mock.calls.map((c) => c[0]).find((input) => input.userId === userId) as Record<string, unknown> & { fallback: { title: string; body: string }; channels: string[]; whatsappTemplate?: { name: string; language: string; params: string[] } };

beforeEach(() => {
  vi.clearAllMocks();
  settings.template = undefined;
  db.webhookEvent.findMany.mockResolvedValue([]);
  db.webhookEvent.create.mockResolvedValue({ id: "claim-1" });
  db.webhookEvent.update.mockResolvedValue({});
  db.instructorCourse.findMany.mockResolvedValue([]);
  db.enrollment.findMany.mockResolvedValue([]);
});

describe("reminders 30 minutes before a live class", () => {
  it("does nothing when no class is about to start", async () => {
    db.liveClass.findMany.mockResolvedValue([]);
    expect(await sendDueClassReminders(now)).toEqual({ classes: 0, students: 0, teachers: 0 });
    expect(db.webhookEvent.create).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("looks only at classes starting within the next half hour", async () => {
    db.liveClass.findMany.mockResolvedValue([]);
    await sendDueClassReminders(now);
    const where = db.liveClass.findMany.mock.calls[0][0].where;
    expect(where.status).toEqual({ in: ["SCHEDULED", "LIVE"] });
    expect(where.startsAt.lte).toEqual(new Date("2026-12-21T13:00:00.000Z"));
    expect(where.startsAt.gt).toEqual(new Date("2026-12-21T12:20:00.000Z"));
  });

  it("tells the batch's students and its teacher, but not the admin who scheduled it", async () => {
    aBatchClassIsDue();
    expect(await sendDueClassReminders(now)).toEqual({ classes: 1, students: 2, teachers: 1 });
    expect(notify.mock.calls.map((c) => c[0].userId)).toEqual([teacher.id, ali.id, sara.id]);
  });

  it("sends email and WhatsApp, and skips email for made-up student addresses", async () => {
    aBatchClassIsDue();
    await sendDueClassReminders(now);
    expect(sentTo(sara.id).channels).toEqual(["IN_APP", "EMAIL", "WHATSAPP", "PUSH"]);
    expect(sentTo(ali.id).channels).toEqual(["IN_APP", "WHATSAPP", "PUSH"]);
    // A teacher's address at our own domain is a real mailbox.
    expect(sentTo(teacher.id).channels).toEqual(["IN_APP", "EMAIL", "WHATSAPP", "PUSH"]);
  });

  it("says when the class is and where to go", async () => {
    aBatchClassIsDue();
    await sendDueClassReminders(now);
    const student = sentTo(sara.id);
    expect(student.fallback.title).toBe("React  fundamentals starts in about 30 minutes");
    expect(student.fallback.body).toContain("6:00 pm, Mon 21 Dec");
    expect(student.fallback.body).toContain("Full Stack Web Development · Evening A");
    expect(student.href).toBe("/student/live-classes/class-1");
    expect(student.ctaLabel).toBe("Join class");
    const t = sentTo(teacher.id);
    expect(t.fallback.body).toContain("2 students have been reminded");
    expect(t.href).toBe("/instructor/live-classes");
  });

  it("uses the approved WhatsApp template when one is configured", async () => {
    aBatchClassIsDue();
    await sendDueClassReminders(now);
    expect(sentTo(sara.id).whatsappTemplate).toBeUndefined();

    vi.clearAllMocks();
    db.webhookEvent.findMany.mockResolvedValue([]);
    db.webhookEvent.create.mockResolvedValue({ id: "claim-2" });
    settings.template = "class_reminder";
    aBatchClassIsDue();
    await sendDueClassReminders(now);
    expect(sentTo(sara.id).whatsappTemplate).toEqual({ name: "class_reminder", language: "en", params: ["Sara", "React fundamentals", "Full Stack Web Development · Evening A", "6:00 pm, Mon 21 Dec"] });
  });

  it("spaces the messages out so the email service is not flooded", async () => {
    aBatchClassIsDue();
    await sendDueClassReminders(now);
    expect(notify.mock.calls.map((c) => c[0].delayMs)).toEqual([0, 600, 1200]);
  });

  it("records the reminder, so the class is not reminded twice", async () => {
    aBatchClassIsDue();
    await sendDueClassReminders(now);
    expect(db.webhookEvent.create.mock.calls[0][0].data).toMatchObject({ provider: "SCHEDULER", providerEventId: KEY, type: "liveclass.reminder" });
    expect(db.webhookEvent.update.mock.calls[0][0]).toMatchObject({ where: { id: "claim-1" }, data: { payload: { liveClassId: "class-1", students: 2, teachers: 1 } } });

    // The next run, a minute later, finds the record.
    vi.clearAllMocks();
    aBatchClassIsDue();
    db.webhookEvent.findMany.mockResolvedValue([{ providerEventId: KEY }]);
    expect(await sendDueClassReminders(new Date(now.getTime() + 60_000))).toEqual({ classes: 0, students: 0, teachers: 0 });
    expect(db.webhookEvent.create).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("stands back when another server process claims the class first", async () => {
    aBatchClassIsDue();
    db.webhookEvent.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" }));
    expect(await sendDueClassReminders(now)).toEqual({ classes: 0, students: 0, teachers: 0 });
    expect(notify).not.toHaveBeenCalled();
  });

  it("keeps the failure on record when sending breaks", async () => {
    aBatchClassIsDue();
    db.liveClass.findUnique.mockRejectedValue(new Error("database went away"));
    expect(await sendDueClassReminders(now)).toEqual({ classes: 0, students: 0, teachers: 0 });
    expect(db.webhookEvent.update.mock.calls[0][0].data).toEqual({ error: "database went away" });
  });

  it("still reminds everyone else when one person's reminder fails", async () => {
    aBatchClassIsDue();
    notify.mockImplementation(async (input) => {
      if (input.userId === ali.id) throw new Error("no such user");
      return undefined;
    });
    // The teacher and Sara are reached; Ali is not, and the count says so.
    expect(await sendDueClassReminders(now)).toEqual({ classes: 1, students: 1, teachers: 1 });
    expect(sentTo(sara.id)).toBeDefined();
    expect(db.webhookEvent.update.mock.calls[0][0].data).toMatchObject({ payload: { students: 1, teachers: 1 } });
    notify.mockImplementation(async () => undefined);
  });

  it("reminds a teacher who scheduled their own course-wide class, and every active student of the course", async () => {
    db.liveClass.findMany.mockResolvedValue([{ id: "class-1", startsAt }]);
    db.liveClass.findUnique.mockResolvedValue({ id: "class-1", title: "Office hours", startsAt, courseId: "course-1", batchId: null, hostId: teacher.id, course: { title: "Full Stack Web Development" }, batch: null });
    db.enrollment.findMany.mockResolvedValue([{ student: { user: sara } }]);
    db.instructorCourse.findMany.mockResolvedValue([]);
    db.instructorProfile.findUnique.mockResolvedValue({ id: "instructor-1" });
    db.user.findMany.mockResolvedValue([teacher]);
    expect(await sendDueClassReminders(now)).toEqual({ classes: 1, students: 1, teachers: 1 });
    expect(db.batchStudent.findMany).not.toHaveBeenCalled();
    expect(sentTo(sara.id).fallback.body).toContain("Your live class for Full Stack Web Development is at");
  });
});
