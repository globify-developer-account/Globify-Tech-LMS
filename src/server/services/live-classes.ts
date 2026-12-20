import "server-only";
import { Prisma, type NotificationChannel } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { AppError } from "@/server/errors";
import { env } from "@/config/env";
import { site } from "@/config/site";
import { log } from "@/server/log";
import type { LiveClassInput } from "@/lib/validation/delivery";
import { liveClassProvider } from "@/server/providers/live-class";
import { notify } from "./notifications";
import { enqueue } from "@/server/jobs";
import { REMINDER_LEAD_MINUTES, classTimeLabel, isPlaceholderEmail, meetingLink, reminderWindow, startsInPhrase, templateText } from "@/lib/live-classes";

export async function scheduleLiveClass(input: LiveClassInput, hostId: string) {
  const host = await prisma.user.findUnique({ where: { id: hostId }, select: { email: true } });
  let meeting = { provider: input.provider, meetingId: input.meetingId || null, joinUrl: input.meetingUrl || null, passcode: input.meetingPasscode || null };
  if (!meeting.joinUrl && input.provider !== "MANUAL") {
    const attendeeEmails = input.provider === "GOOGLE_MEET" ? (await classStudents(input.courseId, input.batchId ?? null)).map((s) => s.email) : undefined;
    const created = await liveClassProvider(input.provider).createMeeting({ title: input.title, startsAt: input.startsAt, endsAt: input.endsAt, hostEmail: host?.email, description: input.description, attendeeEmails });
    meeting = { provider: created.provider, meetingId: created.meetingId, joinUrl: created.joinUrl, passcode: created.passcode };
  }
  const liveClass = await prisma.liveClass.create({
    data: {
      courseId: input.courseId,
      batchId: input.batchId ?? null,
      lessonId: input.lessonId ?? null,
      hostId,
      title: input.title,
      description: input.description || null,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      provider: meeting.provider,
      meetingUrl: meeting.joinUrl,
      meetingId: meeting.meetingId,
      meetingPasscode: meeting.passcode,
    },
  });
  await notifyStudents(liveClass.id, "scheduled");
  // The reminder 30 minutes before the start is sent by `sendDueClassReminders`.
  return liveClass;
}

export async function updateLiveClass(id: string, input: { status?: "SCHEDULED" | "LIVE" | "COMPLETED" | "CANCELLED"; notes?: string; recordingUrl?: string; recordingMediaId?: string | null; transcript?: string }) {
  const existing = await prisma.liveClass.findUnique({ where: { id } });
  if (!existing) throw AppError.notFound("Live class");
  const updated = await prisma.liveClass.update({
    where: { id },
    data: { status: input.status ?? undefined, notes: input.notes ?? undefined, transcript: input.transcript || undefined },
  });
  if (input.recordingUrl || input.recordingMediaId) {
    await prisma.liveClassRecording.create({ data: { liveClassId: id, url: input.recordingUrl || null, mediaId: input.recordingMediaId ?? null } });
  }
  if (input.status === "CANCELLED" && existing.status !== "CANCELLED") {
    if (existing.meetingId && (existing.provider === "ZOOM" || existing.provider === "GOOGLE_MEET")) await liveClassProvider(existing.provider).cancelMeeting(existing.meetingId).catch(() => undefined);
    await notifyStudents(id, "cancelled");
  }
  if (input.status === "COMPLETED" && (input.transcript || input.notes)) await enqueue("liveclass.summarize", { liveClassId: id });
  return updated;
}

/* ── Who a class is for ─────────────────────────────────────────────────── */

export interface Person {
  userId: string;
  name: string;
  email: string;
}

const activeUser = { status: "ACTIVE", deletedAt: null } as const;
const person = { select: { id: true, name: true, email: true } } as const;

const unique = (people: Array<{ id: string; name: string; email: string }>): Person[] => [...new Map(people.map((u) => [u.id, { userId: u.id, name: u.name, email: u.email }])).values()];

/** The students a class is for: its batch, or everyone active on the course. Suspended accounts are left out. */
async function classStudents(courseId: string, batchId: string | null): Promise<Person[]> {
  const rows = batchId
    ? await prisma.batchStudent.findMany({ where: { batchId, leftAt: null, student: { user: activeUser } }, select: { student: { select: { user: person } } } })
    : await prisma.enrollment.findMany({ where: { courseId, status: "ACTIVE", student: { user: activeUser } }, select: { student: { select: { user: person } } } });
  return unique(rows.map((r) => r.student.user));
}

/**
 * The teachers of a class: the batch's instructor, or the course's
 * instructors when the class is for the whole course. Whoever scheduled it
 * (the host) counts when they teach themselves, or when nobody else is set,
 * so an admin scheduling for a teacher is not messaged about every class.
 */
async function classTeachers(lc: { hostId: string | null; batchId: string | null; courseId: string }): Promise<Person[]> {
  const ids = new Set<string>();
  if (lc.batchId) {
    const batch = await prisma.batch.findUnique({ where: { id: lc.batchId }, select: { instructor: { select: { userId: true } } } });
    if (batch?.instructor) ids.add(batch.instructor.userId);
  } else {
    const rows = await prisma.instructorCourse.findMany({ where: { courseId: lc.courseId }, select: { instructor: { select: { userId: true } } } });
    for (const r of rows) ids.add(r.instructor.userId);
  }
  if (lc.hostId && !ids.has(lc.hostId)) {
    const hostTeaches = await prisma.instructorProfile.findUnique({ where: { userId: lc.hostId }, select: { id: true } });
    if (hostTeaches || ids.size === 0) ids.add(lc.hostId);
  }
  if (!ids.size) return [];
  return unique(await prisma.user.findMany({ where: { id: { in: [...ids] }, ...activeUser }, ...person }));
}

/** Students' sign-in addresses made up by the import are not mailboxes, so nothing is emailed to them. */
const OWN_DOMAIN = site.contact.email.split("@")[1] ?? "";
function channelsFor(p: Person, role: "student" | "teacher", channels: NotificationChannel[]): NotificationChannel[] {
  return role === "student" && isPlaceholderEmail(p.email, OWN_DOMAIN) ? channels.filter((c) => c !== "EMAIL") : channels;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
/** Emails, WhatsApp messages and pushes of one send are spaced out: the email service accepts two a second. */
const PACE_MS = 600;

async function notifyStudents(liveClassId: string, kind: "scheduled" | "cancelled") {
  const lc = await prisma.liveClass.findUnique({ where: { id: liveClassId }, select: { id: true, title: true, startsAt: true, courseId: true, batchId: true, course: { select: { title: true } }, batch: { select: { name: true } } } });
  if (!lc) return;
  const students = await classStudents(lc.courseId, lc.batchId);
  const when = classTimeLabel(lc.startsAt);
  const group = lc.batch ? `${lc.course.title} · ${lc.batch.name}` : lc.course.title;
  const title = kind === "scheduled" ? `Live class scheduled: ${lc.title}` : `Cancelled: ${lc.title}`;
  const body = kind === "scheduled" ? `${group} · ${when}. You'll get a reminder ${REMINDER_LEAD_MINUTES} minutes before it starts.` : `The live class on ${when} has been cancelled.`;
  // No WhatsApp here: the only approved template says "your class starts soon".
  const channels: NotificationChannel[] = kind === "scheduled" ? ["IN_APP", "PUSH"] : ["IN_APP", "PUSH", "EMAIL"];
  let i = 0;
  for (const s of students) {
    await notify({
      userId: s.userId,
      event: "CLASS_REMINDER",
      channels: channelsFor(s, "student", channels),
      data: { title: lc.title, when, course: lc.course.title, liveClassId: lc.id },
      href: kind === "scheduled" ? `/student/live-classes/${lc.id}` : "/student/live-classes",
      fallback: { title, body },
      delayMs: i++ * PACE_MS,
    });
  }
}

/* ── Reminders before a class ───────────────────────────────────────────── */

/**
 * Reminders are recorded in the event ledger (`webhook_events`), the table
 * that already makes payment and WhatsApp events happen once. Its unique key
 * is the claim: whoever creates the row sends the reminder. The start time is
 * part of the key, so a class moved to a new time is reminded again.
 */
const REMINDER_PROVIDER = "SCHEDULER";
const reminderKey = (c: { id: string; startsAt: Date }) => `class-reminder:${c.id}:${c.startsAt.toISOString()}`;

/**
 * Sends the "starting soon" reminder for every class that begins within the
 * next 30 minutes and has not been reminded yet: email, WhatsApp, push and an
 * in-app notice, to its students and its teachers.
 *
 * Safe to call as often as you like and from several processes at once: a
 * class is claimed in the ledger before anything is sent.
 */
export async function sendDueClassReminders(now = new Date()): Promise<{ classes: number; students: number; teachers: number }> {
  const total = { classes: 0, students: 0, teachers: 0 };
  const { after, until } = reminderWindow(now.getTime());
  const due = await prisma.liveClass.findMany({
    where: { status: { in: ["SCHEDULED", "LIVE"] }, startsAt: { gt: after, lte: until } },
    orderBy: { startsAt: "asc" },
    take: 50,
    select: { id: true, startsAt: true },
  });
  if (!due.length) return total;
  const claimed = await prisma.webhookEvent.findMany({ where: { provider: REMINDER_PROVIDER, providerEventId: { in: due.map(reminderKey) } }, select: { providerEventId: true } });
  const done = new Set(claimed.map((e) => e.providerEventId));

  for (const c of due) {
    const key = reminderKey(c);
    if (done.has(key)) continue;
    const payload = { liveClassId: c.id, startsAt: c.startsAt.toISOString() };
    let claim: { id: string };
    try {
      claim = await prisma.webhookEvent.create({ data: { provider: REMINDER_PROVIDER, providerEventId: key, type: "liveclass.reminder", payload }, select: { id: true } });
    } catch (error) {
      // Another process got there first.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
      throw error;
    }
    try {
      const sent = await remindClass(c.id, now);
      await prisma.webhookEvent.update({ where: { id: claim.id }, data: { processedAt: new Date(), payload: { ...payload, ...sent } } });
      total.classes += 1;
      total.students += sent.students;
      total.teachers += sent.teachers;
    } catch (error) {
      const message = (error as Error).message;
      log.error("class reminder failed", { liveClassId: c.id, error: message });
      await prisma.webhookEvent.update({ where: { id: claim.id }, data: { error: message.slice(0, 500) } }).catch(() => undefined);
    }
  }
  if (total.classes) log.info("class reminders sent", total);
  return total;
}

/** When the reminder of each class went out, for the classes that have had one. */
export async function classRemindersSent(classes: Array<{ id: string; startsAt: Date }>): Promise<Map<string, Date>> {
  if (!classes.length) return new Map();
  const idByKey = new Map(classes.map((c) => [reminderKey(c), c.id]));
  const rows = await prisma.webhookEvent.findMany({ where: { provider: REMINDER_PROVIDER, providerEventId: { in: [...idByKey.keys()] }, processedAt: { not: null } }, select: { providerEventId: true, processedAt: true } });
  const sent = new Map<string, Date>();
  for (const r of rows) {
    const id = idByKey.get(r.providerEventId);
    if (id && r.processedAt) sent.set(id, r.processedAt);
  }
  return sent;
}

/** Everyone a class's reminder goes to. Someone who teaches the class is not also counted as a student. */
export async function classAudience(lc: { courseId: string; batchId: string | null; hostId: string | null }): Promise<{ students: Person[]; teachers: Person[] }> {
  const [everyone, teachers] = await Promise.all([classStudents(lc.courseId, lc.batchId), classTeachers(lc)]);
  const teaching = new Set(teachers.map((t) => t.userId));
  return { students: everyone.filter((s) => !teaching.has(s.userId)), teachers };
}

async function remindClass(liveClassId: string, now: Date): Promise<{ students: number; teachers: number }> {
  const lc = await prisma.liveClass.findUnique({ where: { id: liveClassId }, select: { id: true, title: true, startsAt: true, courseId: true, batchId: true, hostId: true, course: { select: { title: true } }, batch: { select: { name: true } } } });
  if (!lc) return { students: 0, teachers: 0 };
  const { students, teachers } = await classAudience(lc);

  const when = classTimeLabel(lc.startsAt);
  const group = lc.batch ? `${lc.course.title} · ${lc.batch.name}` : lc.course.title;
  const title = `${lc.title} ${startsInPhrase(lc.startsAt, now.getTime())}`;
  const e = env();
  const template = e.WHATSAPP_CLASS_REMINDER_TEMPLATE;
  const channels: NotificationChannel[] = ["IN_APP", "EMAIL", "WHATSAPP", "PUSH"];

  let i = 0;
  const send = (p: Person, role: "student" | "teacher") =>
    notify({
      userId: p.userId,
      event: "CLASS_REMINDER",
      channels: channelsFor(p, role, channels),
      data: { title: lc.title, when, course: lc.course.title, liveClassId: lc.id },
      href: role === "student" ? `/student/live-classes/${lc.id}` : "/instructor/live-classes",
      fallback: {
        title,
        body:
          role === "student"
            ? `Your live class for ${group} is at ${when}. Sign in to your Globify Tech dashboard and press Join class.`
            : `You are teaching ${group} at ${when}. ${students.length} student${students.length === 1 ? " has" : "s have"} been reminded. Open Live classes in your dashboard and press Start class.`,
      },
      ctaLabel: role === "student" ? "Join class" : "Open live classes",
      // {{1}} first name, {{2}} class, {{3}} course and batch, {{4}} time. The template text is in .env.production.example.
      whatsappTemplate: template ? { name: template, language: e.WHATSAPP_TEMPLATE_LANGUAGE, params: [templateText(firstName(p.name), 40), templateText(lc.title), templateText(group), when] } : undefined,
      delayMs: i++ * PACE_MS,
    });
  // One person's reminder failing must not cost everyone after them theirs.
  const reached = { student: 0, teacher: 0 };
  const sendTo = async (p: Person, role: "student" | "teacher") => {
    try {
      await send(p, role);
      reached[role] += 1;
    } catch (error) {
      log.error("class reminder not sent", { liveClassId: lc.id, userId: p.userId, error: (error as Error).message });
    }
  };
  for (const t of teachers) await sendTo(t, "teacher");
  for (const s of students) await sendTo(s, "student");
  return { students: reached.student, teachers: reached.teacher };
}

/* ── Students ───────────────────────────────────────────────────────────── */

/** The classes a student may attend: their batches', and course-wide classes of courses they are active on. */
async function studentScope(studentId: string): Promise<Prisma.LiveClassWhereInput> {
  const [memberships, enrollments] = await Promise.all([
    prisma.batchStudent.findMany({ where: { studentId, leftAt: null }, select: { batchId: true } }),
    prisma.enrollment.findMany({ where: { studentId, status: "ACTIVE" }, select: { courseId: true } }),
  ]);
  return { OR: [{ batchId: { in: memberships.map((m) => m.batchId) } }, { batchId: null, courseId: { in: enrollments.map((e) => e.courseId) } }] };
}

const studentInclude = (studentId: string) =>
  ({ course: { select: { id: true, title: true } }, batch: { select: { code: true, name: true } }, host: { select: { name: true } }, recordings: { include: { media: true } }, attendance: { where: { studentId } } }) satisfies Prisma.LiveClassInclude;

export async function liveClassesForStudent(studentId: string) {
  return prisma.liveClass.findMany({ where: await studentScope(studentId), orderBy: { startsAt: "asc" }, include: studentInclude(studentId) });
}

/** One class, or null when it does not exist or is not this student's. */
export async function liveClassForStudent(liveClassId: string, studentId: string) {
  return prisma.liveClass.findFirst({ where: { AND: [{ id: liveClassId }, await studentScope(studentId)] }, include: studentInclude(studentId) });
}

export async function joinLiveClass(liveClassId: string, studentId: string) {
  const lc = await prisma.liveClass.findUnique({ where: { id: liveClassId }, select: { id: true, meetingUrl: true, batchId: true, courseId: true, startsAt: true, status: true } });
  if (!lc) throw AppError.notFound("Live class");
  if (lc.batchId) {
    const member = await prisma.batchStudent.findUnique({ where: { batchId_studentId: { batchId: lc.batchId, studentId } } });
    if (!member || member.leftAt) throw AppError.forbidden("You're not part of this batch.");
  } else {
    const enrolled = await prisma.enrollment.findUnique({ where: { studentId_courseId: { studentId, courseId: lc.courseId } } });
    if (enrolled?.status !== "ACTIVE") throw AppError.forbidden("You're not enrolled in this course.");
  }
  if (lc.status === "CANCELLED") throw AppError.validation("This class was cancelled.");
  const link = meetingLink(lc.meetingUrl);
  if (!link) throw AppError.unavailable("The meeting link hasn't been added yet.");
  await prisma.liveClassAttendance.upsert({ where: { liveClassId_studentId: { liveClassId, studentId } }, update: {}, create: { liveClassId, studentId } });
  if (lc.batchId && Math.abs(Date.now() - lc.startsAt.getTime()) < 3 * 60 * 60 * 1000) {
    const day = new Date(Date.UTC(lc.startsAt.getUTCFullYear(), lc.startsAt.getUTCMonth(), lc.startsAt.getUTCDate()));
    await prisma.attendance.upsert({
      where: { batchId_sessionDate_studentId: { batchId: lc.batchId, sessionDate: day, studentId } },
      update: {},
      create: { batchId: lc.batchId, sessionDate: day, studentId, status: "PRESENT", method: "STUDENT_PORTAL", liveClassId },
    });
  }
  return link;
}

/* ── Teachers ───────────────────────────────────────────────────────────── */

export async function liveClassesForInstructor(instructorId: string | null, all = false) {
  return prisma.liveClass.findMany({
    where: all ? {} : { OR: [{ batch: { instructorId: instructorId ?? "" } }, { course: { instructors: { some: { instructorId: instructorId ?? "" } } } }] },
    orderBy: { startsAt: "desc" },
    take: 100,
    include: { course: { select: { id: true, title: true } }, batch: { select: { id: true, code: true, name: true, _count: { select: { students: { where: { leftAt: null } } } } } }, recordings: true, _count: { select: { attendance: true } } },
  });
}

/**
 * The teacher opens the meeting room. Doing so from half an hour before the
 * start until the end marks the class live, which unlocks Join for students.
 */
export async function startLiveClass(liveClassId: string): Promise<string> {
  const lc = await prisma.liveClass.findUnique({ where: { id: liveClassId }, select: { id: true, meetingUrl: true, status: true, startsAt: true, endsAt: true } });
  if (!lc) throw AppError.notFound("Live class");
  if (lc.status === "CANCELLED") throw AppError.validation("This class was cancelled.");
  const link = meetingLink(lc.meetingUrl);
  if (!link) throw AppError.unavailable("This class has no meeting link yet.");
  const now = Date.now();
  if (lc.status === "SCHEDULED" && now >= lc.startsAt.getTime() - REMINDER_LEAD_MINUTES * 60_000 && now <= lc.endsAt.getTime()) {
    await prisma.liveClass.update({ where: { id: lc.id }, data: { status: "LIVE" } });
  }
  return link;
}
