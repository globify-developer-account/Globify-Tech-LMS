import "server-only";
import { prisma } from "@/server/db/prisma";
import { log } from "@/server/log";

/**
 * One-time set-up, asked for by the owner on 20 December 2026: the course the
 * app sign-up offer gives away, with its weekend batch.
 *
 * It runs when the production server starts, because the live database can
 * only be reached from the server itself. It writes what the admin panel
 * writes when a course is created, published and given a batch, in one
 * transaction, and leaves a marker in the audit log. Because of the marker it
 * never runs a second time, also not after an admin renames, archives or
 * deletes the course. It does not switch the offer on: that stays in
 * Admin → Settings → "App sign-up offer".
 *
 * Once the marker exists in production, this file, its test and its call in
 * instrumentation.ts can be deleted.
 */

const MARKER_TYPE = "Setup";
const NOTE = "Set up for the app sign-up offer at the owner's request";

export const APP_OFFER_COURSE = {
  /** The audit entry that says this set-up has been done. */
  marker: "app-offer-course-2026-12",
  categorySlug: "ai-data",
  course: {
    slug: "ai-chatbot-course",
    title: "AI Chatbot Course",
    subtitle: "Weekend classes for one month",
    shortDescription: "Learn to build an AI chatbot in four weekends of live online classes, on Saturdays and Sundays.",
    description:
      "<p>A one-month weekend course. In live online classes every Saturday and Sunday you learn how AI chatbots work and build one of your own, step by step, with an instructor.</p><p>It starts from the basics.</p>",
    level: "BEGINNER" as const,
    mode: "LIVE_ONLINE" as const,
    durationWeeks: 4,
    hoursPerWeek: 4,
    language: "en",
    price: 15000,
    currency: "PKR",
    outcomes: [
      "Understand how AI chatbots work and where businesses use them",
      "Write instructions that keep a chatbot helpful and on topic",
      "Build a working chatbot and connect it to your own content",
      "Test it, improve it and get it ready for real users",
    ],
  },
  // A course cannot be published without a module.
  module: { title: "Live weekend classes", description: "Eight live classes over four weekends." },
  batch: {
    code: "AICB-JAN27",
    name: "Weekend batch · January 2027",
    mode: "LIVE_ONLINE" as const,
    capacity: 100,
    startDate: new Date("2027-01-09"),
    endDate: new Date("2027-01-31"),
    status: "OPEN" as const,
    timezone: "Asia/Karachi",
  },
  /** 0 is Sunday. */
  schedule: [
    { dayOfWeek: 6, startTime: "11:00", endTime: "13:00" },
    { dayOfWeek: 0, startTime: "11:00", endTime: "13:00" },
  ],
};

export type OfferCourseSetup = typeof APP_OFFER_COURSE;

/**
 * `created`: the course and batch were written now. `done-before`: the marker
 * is there, nothing to do. `in-the-way`: a course with this slug or a batch
 * with this code already exists, or the category is missing, so nothing was
 * written.
 */
export type SetupResult = "created" | "done-before" | "in-the-way";

export async function ensureAppOfferCourse(setup: OfferCourseSetup = APP_OFFER_COURSE): Promise<SetupResult> {
  const [marker, course, batch, category] = await Promise.all([
    prisma.auditLog.findFirst({ where: { entityType: MARKER_TYPE, entityId: setup.marker }, select: { id: true } }),
    prisma.course.findUnique({ where: { slug: setup.course.slug }, select: { id: true } }),
    prisma.batch.findUnique({ where: { code: setup.batch.code }, select: { id: true } }),
    prisma.category.findUnique({ where: { slug: setup.categorySlug }, select: { id: true } }),
  ]);
  if (marker) return "done-before";
  if (course || batch || !category) return "in-the-way";

  await prisma.$transaction(
    async (tx) => {
      const created = await tx.course.create({
        data: { ...setup.course, categoryId: category.id, status: "PUBLISHED", publishedAt: new Date(), completionRules: { create: {} } },
      });
      await tx.courseModule.create({ data: { courseId: created.id, title: setup.module.title, description: setup.module.description, order: 0 } });
      const newBatch = await tx.batch.create({ data: { ...setup.batch, courseId: created.id, schedule: { create: setup.schedule } } });
      await tx.auditLog.createMany({
        data: [
          { action: "course.create", entityType: "Course", entityId: created.id, after: { title: created.title, note: NOTE } },
          { action: "course.published", entityType: "Course", entityId: created.id, after: { status: "PUBLISHED", note: NOTE } },
          { action: "batch.create", entityType: "Batch", entityId: newBatch.id, after: { code: newBatch.code, status: newBatch.status, note: NOTE } },
          { action: "setup.app_offer_course", entityType: MARKER_TYPE, entityId: setup.marker, after: { courseId: created.id, batchId: newBatch.id, note: NOTE } },
        ],
      });
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
  return "created";
}

/** The start-up call. It never throws, so it can never stop the server from starting. */
export async function setUpAppOfferCourse(): Promise<void> {
  try {
    const result = await ensureAppOfferCourse();
    if (result !== "done-before") log.info("app offer course set-up", { result });
  } catch (error) {
    // Two server processes starting together: the slug is unique, so the second one lands here.
    log.warn("app offer course set-up did not run", { error: (error as Error).message });
  }
}
