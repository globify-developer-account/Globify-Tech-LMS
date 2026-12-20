import "server-only";
import { prisma } from "@/server/db/prisma";
import { log } from "@/server/log";

/**
 * One-time set-up, asked for by the owner on 20 December 2026: switch the app
 * sign-up offer on for the AI Chatbot Course.
 *
 * It runs when the production server starts, because the live database can
 * only be reached from the server itself. It saves the same two settings the
 * form in Admin → Settings → "App sign-up offer" saves (the switch and the
 * course), and leaves a marker in the audit log. Because of the marker it
 * never runs a second time: an admin who switches the offer off later, or
 * picks another course, keeps that choice through every restart.
 *
 * Settings are read through a five-minute cache, so the offer shows up in the
 * app a few minutes after the start.
 *
 * Once the marker exists in production, this file, its tests and its call in
 * instrumentation.ts can be deleted.
 */

const MARKER_TYPE = "Setup";
const NOTE = "Switched on at the owner's request";
const ENABLED = "offers.appSignupEnabled";
const COURSE = "offers.appSignupCourseSlug";

export const APP_OFFER_ON = {
  /** The audit entry that says this set-up has been done. */
  marker: "app-offer-on-2026-12",
  courseSlug: "ai-chatbot-course",
};

export type OfferOnSetup = typeof APP_OFFER_ON;

/**
 * `switched-on`: the two settings were saved now. `done-before`: the marker is
 * there, nothing to do. `in-the-way`: the course is not published, or an admin
 * has already picked a different course for the offer, so nothing was saved.
 */
export type SwitchOnResult = "switched-on" | "done-before" | "in-the-way";

export async function switchAppOfferOn(setup: OfferOnSetup = APP_OFFER_ON): Promise<SwitchOnResult> {
  const [marker, course, chosen] = await Promise.all([
    prisma.auditLog.findFirst({ where: { entityType: MARKER_TYPE, entityId: setup.marker }, select: { id: true } }),
    prisma.course.findFirst({ where: { slug: setup.courseSlug, status: "PUBLISHED", deletedAt: null }, select: { id: true } }),
    prisma.setting.findUnique({ where: { key: COURSE }, select: { value: true } }),
  ]);
  if (marker) return "done-before";
  if (!course) return "in-the-way";
  const chosenSlug = typeof chosen?.value === "string" ? chosen.value.trim().toLowerCase() : "";
  if (chosenSlug && chosenSlug !== setup.courseSlug) return "in-the-way";

  const values = { [ENABLED]: true, [COURSE]: setup.courseSlug };
  await prisma.$transaction(
    async (tx) => {
      for (const [key, value] of Object.entries(values)) {
        await tx.setting.upsert({ where: { key }, update: { value }, create: { key, value, group: "offers" } });
      }
      await tx.auditLog.createMany({
        data: [
          { action: "settings.update", entityType: "Setting", after: { ...values, note: NOTE } },
          { action: "setup.app_offer_on", entityType: MARKER_TYPE, entityId: setup.marker, after: { ...values, note: NOTE } },
        ],
      });
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
  return "switched-on";
}

/** The start-up call. It never throws, so it can never stop the server from starting. */
export async function setUpAppOfferOn(): Promise<void> {
  try {
    const result = await switchAppOfferOn();
    if (result !== "done-before") log.info("app offer switch-on", { result });
  } catch (error) {
    log.warn("app offer switch-on did not run", { error: (error as Error).message });
  }
}
