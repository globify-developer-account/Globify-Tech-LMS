import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, dbAvailable, disconnect, TEST_DATABASE_URL, uniq } from "./setup-db";

/**
 * The one-time set-up of the app sign-up offer's course, against a real
 * database. It runs with its own slug, batch code and marker, so it never
 * touches a course that is already there.
 */

const suite = dbAvailable ? describe : describe.skip;

suite("one-time set-up of the app offer's course on a real database", () => {
  let setup: typeof import("@/server/setup/app-offer-course");
  let appDb: typeof import("@/server/db/prisma");
  let mine: import("@/server/setup/app-offer-course").OfferCourseSetup;

  const courseRow = () =>
    db().course.findUnique({
      where: { slug: mine.course.slug },
      include: { modules: true, completionRules: true, batches: { include: { schedule: true } } },
    });

  beforeAll(async () => {
    // The set-up uses the application's own client, which reads DATABASE_URL.
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    setup = await import("@/server/setup/app-offer-course");
    appDb = await import("@/server/db/prisma");
    mine = {
      ...setup.APP_OFFER_COURSE,
      marker: uniq("setup-test"),
      course: { ...setup.APP_OFFER_COURSE.course, slug: uniq("setup-test-course") },
      batch: { ...setup.APP_OFFER_COURSE.batch, code: uniq("SETUP").toUpperCase() },
    };
  }, 60_000);

  afterAll(async () => {
    if (mine) await db().course.deleteMany({ where: { slug: mine.course.slug } });
    await appDb?.prisma.$disconnect();
    await disconnect();
  });

  it("creates the course the way the admin panel does: published, with a module, completion rules and an open weekend batch", async () => {
    expect(await setup.ensureAppOfferCourse(mine)).toBe("created");

    const course = await courseRow();
    expect(course).not.toBeNull();
    if (!course) return;
    expect(course.status).toBe("PUBLISHED");
    expect(course.publishedAt).not.toBeNull();
    expect(Number(course.price)).toBe(15000);
    expect(course.discountPrice).toBeNull();
    expect(course.mode).toBe("LIVE_ONLINE");
    expect(course.durationWeeks).toBe(4);
    expect(course.modules.map((m) => m.title)).toEqual(["Live weekend classes"]);
    expect(course.completionRules).toHaveLength(1);

    expect(course.batches).toHaveLength(1);
    const batch = course.batches[0];
    expect(batch.code).toBe(mine.batch.code);
    expect(batch.status).toBe("OPEN");
    expect(batch.capacity).toBe(100);
    expect(batch.schedule.map((s) => s.dayOfWeek).sort()).toEqual([0, 6]);
    expect(batch.schedule.every((s) => s.startTime === "11:00" && s.endTime === "13:00")).toBe(true);

    const actions = (await db().auditLog.findMany({ where: { entityId: { in: [course.id, batch.id, mine.marker] } }, select: { action: true } })).map((a) => a.action).sort();
    expect(actions).toEqual(["batch.create", "course.create", "course.published", "setup.app_offer_course"]);
  });

  it("does nothing the second time", async () => {
    expect(await setup.ensureAppOfferCourse(mine)).toBe("done-before");
    expect(await db().course.count({ where: { slug: mine.course.slug } })).toBe(1);
    expect(await db().batch.count({ where: { code: mine.batch.code } })).toBe(1);
  });

  it("leaves a course that is already there alone, whatever the marker says", async () => {
    const fresh = { ...mine, marker: uniq("setup-test") };
    const before = await courseRow();
    expect(await setup.ensureAppOfferCourse(fresh)).toBe("in-the-way");
    const after = await courseRow();
    expect(after?.updatedAt.getTime()).toBe(before?.updatedAt.getTime());
    expect(await db().auditLog.count({ where: { entityType: "Setup", entityId: fresh.marker } })).toBe(0);
  });

  it("does not bring the course back after an admin deletes it", async () => {
    await db().course.delete({ where: { slug: mine.course.slug } });
    expect(await setup.ensureAppOfferCourse(mine)).toBe("done-before");
    expect(await db().course.count({ where: { slug: mine.course.slug } })).toBe(0);
    expect(await db().batch.count({ where: { code: mine.batch.code } })).toBe(0);
  });

});
