import "server-only";
import { prisma } from "@/server/db/prisma";
import { getSetting } from "@/server/services/settings";
import { COURSE_CARD_SELECT, type CourseCardData } from "@/server/services/courses";
import { enrollStudent } from "@/server/services/enrollments";
import { audit } from "@/server/audit";
import { log } from "@/server/log";

/**
 * The app sign-up offer: everyone who creates their account in the mobile app
 * while the offer is on gets one course free, in its next batch that still has
 * room.
 *
 * It is set up in Admin → Settings → App sign-up offer. The course and its
 * batches are ordinary ones (Admin → Courses, Admin → Batches): the course
 * keeps its normal price for everybody else, and the weekend timetable is the
 * batch's schedule.
 */
export interface OfferClasses {
  id: string;
  code: string;
  name: string;
  mode: string;
  startDate: Date;
  endDate: Date | null;
  schedule: Array<{ dayOfWeek: number; startTime: string; endTime: string }>;
}

export interface OfferBatch extends OfferClasses {
  seatsLeft: number;
}

export interface AppSignupOffer {
  headline: string;
  details: string;
  /** The offer's last day in Pakistan time (YYYY-MM-DD), or null when it has no end. */
  endsOn: string | null;
  course: CourseCardData;
  /** The batch a new sign-up joins, or null when none is open: they are enrolled and placed later. */
  batch: OfferBatch | null;
}

export type OfferOffReason = "switched-off" | "no-course" | "bad-end-date" | "ended" | "course-not-published";
export type AppSignupOfferState = { live: true; offer: AppSignupOffer } | { live: false; reason: OfferOffReason };

const DAY = 86_400_000;

/** The last moment of a YYYY-MM-DD day in Pakistan (UTC+5, no daylight saving), or null when it isn't a date. */
export function offerEnd(endsOn: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) return null;
  const end = new Date(`${endsOn}T23:59:59.999+05:00`);
  // "2026-02-31" parses in some engines by rolling over; only a real calendar day counts.
  const sameDay = !Number.isNaN(end.getTime()) && new Date(end.getTime() + 5 * 3_600_000).toISOString().slice(0, 10) === endsOn;
  return sameDay ? end : null;
}

/** The offer as it stands now, or why it is not running (shown to admins in Settings). */
export async function appSignupOfferState(now: Date = new Date()): Promise<AppSignupOfferState> {
  const [enabled, slugSetting, headline, details, endSetting] = await Promise.all([
    getSetting("offers.appSignupEnabled") as Promise<boolean>,
    getSetting("offers.appSignupCourseSlug") as Promise<string>,
    getSetting("offers.appSignupHeadline") as Promise<string>,
    getSetting("offers.appSignupDetails") as Promise<string>,
    getSetting("offers.appSignupEndsOn") as Promise<string>,
  ]);
  if (!enabled) return { live: false, reason: "switched-off" };
  const slug = String(slugSetting ?? "").trim().toLowerCase();
  if (!slug) return { live: false, reason: "no-course" };
  const endsOn = String(endSetting ?? "").trim();
  if (endsOn) {
    // A date nobody can read means nobody knows when the giveaway stops: keep it off until it is fixed.
    const end = offerEnd(endsOn);
    if (!end) return { live: false, reason: "bad-end-date" };
    if (end < now) return { live: false, reason: "ended" };
  }
  const course = await prisma.course.findFirst({ where: { slug, status: "PUBLISHED", deletedAt: null }, select: COURSE_CARD_SELECT });
  if (!course) return { live: false, reason: "course-not-published" };

  // The same batches the course page lists as open for joining.
  const batches = await prisma.batch.findMany({
    where: { courseId: course.id, status: { in: ["OPEN", "PLANNED"] }, deletedAt: null, startDate: { gte: new Date(now.getTime() - 7 * DAY) } },
    orderBy: { startDate: "asc" },
    take: 8,
    select: {
      id: true,
      code: true,
      name: true,
      mode: true,
      capacity: true,
      startDate: true,
      endDate: true,
      schedule: { select: { dayOfWeek: true, startTime: true, endTime: true } },
      _count: { select: { students: { where: { leftAt: null } } } },
    },
  });
  const open = batches.find((b) => b._count.students < b.capacity);
  const batch: OfferBatch | null = open
    ? { id: open.id, code: open.code, name: open.name, mode: open.mode, startDate: open.startDate, endDate: open.endDate, seatsLeft: open.capacity - open._count.students, schedule: open.schedule }
    : null;
  return { live: true, offer: { headline: String(headline ?? "").trim(), details: String(details ?? "").trim(), endsOn: endsOn || null, course, batch } };
}

export async function getAppSignupOffer(now: Date = new Date()): Promise<AppSignupOffer | null> {
  const state = await appSignupOfferState(now);
  return state.live ? state.offer : null;
}

const OFFER_AUDIT_ACTION = "offer.app_signup";

/**
 * This person's place on the offer's course, or null when the course is not
 * theirs: whether the offer gave it to them (someone who paid for the same
 * course has it too), and the batch whose classes they attend, `batch: null`
 * while they are enrolled but not placed yet.
 */
export async function offerCourseOf(userId: string, courseId: string): Promise<{ fromOffer: boolean; batch: OfferClasses | null } | null> {
  const enrollment = await prisma.enrollment.findFirst({
    where: { courseId, student: { userId } },
    select: {
      id: true,
      batch: { select: { id: true, code: true, name: true, mode: true, startDate: true, endDate: true, schedule: { select: { dayOfWeek: true, startTime: true, endTime: true } } } },
    },
  });
  if (!enrollment) return null;
  // An enrolment row does not say how it came about; the audit entry written with the gift does.
  const gift = await prisma.auditLog.findFirst({ where: { entityType: "Enrollment", entityId: enrollment.id, action: OFFER_AUDIT_ACTION }, select: { id: true } });
  return { fromOffer: !!gift, batch: enrollment.batch };
}

export interface GrantedCourse {
  courseId: string;
  slug: string;
  title: string;
  batchId: string | null;
}

/**
 * Gives the offer's course to someone who has just made their account in the
 * app. It does nothing when the offer is off, when the person is not a student
 * or when they already have the course.
 *
 * `newAccountMinutes` limits it to accounts created that recently: a sign-in
 * with Google or Facebook reaches the app after the account exists, and an old
 * account signing in on a new phone has not "signed up in the app".
 */
export async function grantAppSignupOffer(userId: string, opts: { newAccountMinutes?: number; now?: Date } = {}): Promise<GrantedCourse | null> {
  const now = opts.now ?? new Date();
  const offer = await getAppSignupOffer(now);
  if (!offer) return null;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true, studentProfile: { select: { id: true } } } });
  if (!user?.studentProfile) return null;
  if (opts.newAccountMinutes != null && now.getTime() - user.createdAt.getTime() > opts.newAccountMinutes * 60_000) return null;
  const studentId = user.studentProfile.id;
  const existing = await prisma.enrollment.findUnique({ where: { studentId_courseId: { studentId, courseId: offer.course.id } }, select: { id: true } });
  if (existing) return null;

  const batchId = offer.batch?.id ?? null;
  // No invoice is raised: that is what makes it free. The friend who referred
  // this student is rewarded when they first pay for a course, not for a gift.
  const enrollment = await enrollStudent({ studentId, courseId: offer.course.id, batchId, source: "DIRECT", referralReward: false });
  await audit({ actorId: userId, actorRoles: ["STUDENT"], action: OFFER_AUDIT_ACTION, entityType: "Enrollment", entityId: enrollment.id, after: { courseId: offer.course.id, courseSlug: offer.course.slug, batchId } });
  return { courseId: offer.course.id, slug: offer.course.slug, title: offer.course.title, batchId };
}

/** As grantAppSignupOffer, for the sign-up routes: a problem with the offer must never fail a sign-up. */
export async function grantAppSignupOfferSafely(userId: string, opts: { newAccountMinutes?: number } = {}): Promise<GrantedCourse | null> {
  try {
    return await grantAppSignupOffer(userId, opts);
  } catch (error) {
    log.warn("app sign-up offer failed", { userId, error: (error as Error)?.message });
    return null;
  }
}
