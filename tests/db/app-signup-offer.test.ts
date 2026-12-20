import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, dbAvailable, disconnect, TEST_DATABASE_URL, uniq } from "./setup-db";

/**
 * The app sign-up offer against a real database: the offer's settings, the
 * batch a new sign-up lands in, and the free enrolment itself, through the same
 * services the sign-up routes call. Only the messages are stubbed.
 */

// Outside Next there is no data cache, so settings are read straight from the table.
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn, revalidateTag: () => {} }));
// Real rows, no real messages: an enrolment normally notifies the student.
vi.mock("@/server/services/notifications", async (original) => ({ ...(await original<Record<string, unknown>>()), notify: vi.fn(async () => {}) }));

const suite = dbAvailable ? describe : describe.skip;
const DAY = 86_400_000;
const KEYS = ["offers.appSignupEnabled", "offers.appSignupCourseSlug", "offers.appSignupHeadline", "offers.appSignupDetails", "offers.appSignupEndsOn"];

suite("app sign-up offer on a real database", () => {
  let offers: typeof import("@/server/services/app-signup-offer");
  let users: typeof import("@/server/services/users");
  let appDb: typeof import("@/server/db/prisma");
  let previous: Array<{ key: string; value: unknown; group: string }> = [];
  let courseId = "";
  let firstBatch = "";
  let secondBatch = "";
  const userIds: string[] = [];
  const slug = uniq("offer-course");

  const set = (key: string, value: string | boolean) => db().setting.upsert({ where: { key }, update: { value }, create: { key, value, group: "offers" } });

  async function signUp() {
    const { user, profile } = await users.createStudentAccount({ name: "Offer Tester", email: `${uniq("offer")}@example.com`, password: "Sign-up-offer-1!", isTestData: true });
    userIds.push(user.id);
    return { userId: user.id, studentId: profile.id };
  }

  beforeAll(async () => {
    // The services use the application's own client, which reads DATABASE_URL.
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    offers = await import("@/server/services/app-signup-offer");
    users = await import("@/server/services/users");
    appDb = await import("@/server/db/prisma");

    previous = (await db().setting.findMany({ where: { key: { in: KEYS } } })).map((s) => ({ key: s.key, value: s.value, group: s.group }));
    const course = await db().course.create({ data: { slug, title: "Offer test course", status: "PUBLISHED", publishedAt: new Date(), price: 15000, isTestData: true } });
    courseId = course.id;
    const first = await db().batch.create({
      data: {
        code: uniq("OFFER-A").toUpperCase(),
        name: "Weekend batch",
        courseId,
        mode: "LIVE_ONLINE",
        capacity: 1,
        status: "OPEN",
        startDate: new Date(Date.now() + 5 * DAY),
        endDate: new Date(Date.now() + 35 * DAY),
        isTestData: true,
        schedule: { create: [{ dayOfWeek: 6, startTime: "10:00", endTime: "12:00" }, { dayOfWeek: 0, startTime: "10:00", endTime: "12:00" }] },
      },
    });
    const second = await db().batch.create({
      data: { code: uniq("OFFER-B").toUpperCase(), name: "Next weekend batch", courseId, capacity: 5, status: "PLANNED", startDate: new Date(Date.now() + 12 * DAY), isTestData: true },
    });
    firstBatch = first.id;
    secondBatch = second.id;
    await set("offers.appSignupEnabled", true);
    // Typed by an admin, so not always in the slug's own case.
    await set("offers.appSignupCourseSlug", `  ${slug.toUpperCase()} `);
    await set("offers.appSignupEndsOn", "");
    // Loading the services and writing the set-up rows can take a while on a busy machine.
  }, 60_000);

  afterAll(async () => {
    if (courseId) {
      await db().setting.deleteMany({ where: { key: { in: KEYS } } });
      for (const s of previous) await db().setting.create({ data: { key: s.key, value: s.value as never, group: s.group } });
      await db().course.delete({ where: { id: courseId } });
      await db().user.deleteMany({ where: { id: { in: userIds } } });
    }
    await appDb?.prisma.$disconnect();
    await disconnect();
  });

  it("offers the course with the first batch that has room", async () => {
    const state = await offers.appSignupOfferState();
    expect(state.live).toBe(true);
    if (!state.live) return;
    expect(state.offer.course.id).toBe(courseId);
    expect(state.offer.batch?.id).toBe(firstBatch);
    expect(state.offer.batch?.seatsLeft).toBe(1);
    expect(state.offer.batch?.schedule.map((s) => s.dayOfWeek).sort()).toEqual([0, 6]);
  });

  it("enrols a new sign-up in that batch with nothing to pay, once", async () => {
    const { userId, studentId } = await signUp();
    const granted = await offers.grantAppSignupOffer(userId);
    expect(granted).toMatchObject({ courseId, slug, batchId: firstBatch });

    const enrollment = await db().enrollment.findUniqueOrThrow({ where: { studentId_courseId: { studentId, courseId } } });
    expect(enrollment.batchId).toBe(firstBatch);
    expect(enrollment.status).toBe("ACTIVE");
    expect(await db().batchStudent.count({ where: { batchId: firstBatch, studentId, leftAt: null } })).toBe(1);
    expect(await db().invoice.count({ where: { studentId } })).toBe(0);
    expect(await db().auditLog.count({ where: { entityType: "Enrollment", entityId: enrollment.id, actorId: userId } })).toBe(1);
    expect(await offers.offerCourseOf(userId, courseId)).toMatchObject({ fromOffer: true, batch: { id: firstBatch, name: "Weekend batch" } });

    expect(await offers.grantAppSignupOffer(userId)).toBeNull();
    expect(await db().enrollment.count({ where: { studentId } })).toBe(1);
  });

  it("moves to the next batch when the first is full", async () => {
    const offer = await offers.getAppSignupOffer();
    expect(offer?.batch?.id).toBe(secondBatch);
    expect(offer?.batch?.seatsLeft).toBe(5);
    const { userId } = await signUp();
    expect((await offers.grantAppSignupOffer(userId))?.batchId).toBe(secondBatch);
  });

  it("still gives the course when no batch has room", async () => {
    await db().batch.update({ where: { id: secondBatch }, data: { status: "CANCELLED" } });
    expect((await offers.getAppSignupOffer())?.batch).toBeNull();
    const { userId, studentId } = await signUp();
    expect(await offers.grantAppSignupOffer(userId)).toMatchObject({ courseId, batchId: null });
    expect((await db().enrollment.findUniqueOrThrow({ where: { studentId_courseId: { studentId, courseId } } })).batchId).toBeNull();
    expect(await offers.offerCourseOf(userId, courseId)).toEqual({ fromOffer: true, batch: null });
  });

  it("leaves an account made before the app sign-in alone", async () => {
    const { userId, studentId } = await signUp();
    await db().user.update({ where: { id: userId }, data: { createdAt: new Date(Date.now() - 2 * 3_600_000) } });
    expect(await offers.grantAppSignupOffer(userId, { newAccountMinutes: 30 })).toBeNull();
    expect(await db().enrollment.count({ where: { studentId } })).toBe(0);
    expect(await offers.offerCourseOf(userId, courseId)).toBeNull();
  });

  it("does not call the course a gift for a student who has it another way", async () => {
    const { userId, studentId } = await signUp();
    const { enrollStudent } = await import("@/server/services/enrollments");
    await enrollStudent({ studentId, courseId, source: "ADMISSION", isTestData: true });
    expect(await offers.offerCourseOf(userId, courseId)).toEqual({ fromOffer: false, batch: null });
    expect(await offers.grantAppSignupOffer(userId)).toBeNull();
  });

  it("gives nothing once the offer is switched off", async () => {
    await set("offers.appSignupEnabled", false);
    expect(await offers.appSignupOfferState()).toEqual({ live: false, reason: "switched-off" });
    const { userId, studentId } = await signUp();
    expect(await offers.grantAppSignupOffer(userId)).toBeNull();
    expect(await db().enrollment.count({ where: { studentId } })).toBe(0);
  });

  // The one-time switch-on that runs when the server starts (src/server/setup/app-offer-on.ts).
  it("the one-time switch-on saves the switch and the course, and stays out of the way afterwards", async () => {
    const switchOn = await import("@/server/setup/app-offer-on");
    const both = ["offers.appSignupEnabled", "offers.appSignupCourseSlug"];
    await db().setting.deleteMany({ where: { key: { in: both } } });
    const mine = { marker: uniq("switch-on-test"), courseSlug: slug };

    expect(await switchOn.switchAppOfferOn(mine)).toBe("switched-on");
    const rows = await db().setting.findMany({ where: { key: { in: both } }, orderBy: { key: "asc" } });
    expect(rows.map((r) => [r.key, r.value, r.group])).toEqual([
      ["offers.appSignupCourseSlug", slug, "offers"],
      ["offers.appSignupEnabled", true, "offers"],
    ]);
    const state = await offers.appSignupOfferState();
    expect(state.live).toBe(true);
    if (state.live) expect(state.offer.course.id).toBe(courseId);
    expect(await db().auditLog.count({ where: { entityType: "Setup", entityId: mine.marker } })).toBe(1);

    // An admin switches the offer off later: a restart must not switch it back on.
    await set("offers.appSignupEnabled", false);
    expect(await switchOn.switchAppOfferOn(mine)).toBe("done-before");
    expect(await offers.appSignupOfferState()).toEqual({ live: false, reason: "switched-off" });
  });

  it("the one-time switch-on leaves another course an admin picked alone, and waits for a published course", async () => {
    const switchOn = await import("@/server/setup/app-offer-on");
    const value = async (key: string) => (await db().setting.findUniqueOrThrow({ where: { key } })).value;
    await set("offers.appSignupEnabled", false);
    await set("offers.appSignupCourseSlug", "some-other-course");
    expect(await switchOn.switchAppOfferOn({ marker: uniq("switch-on-test"), courseSlug: slug })).toBe("in-the-way");
    expect(await value("offers.appSignupCourseSlug")).toBe("some-other-course");
    expect(await value("offers.appSignupEnabled")).toBe(false);

    await set("offers.appSignupCourseSlug", "");
    expect(await switchOn.switchAppOfferOn({ marker: uniq("switch-on-test"), courseSlug: uniq("no-such-course") })).toBe("in-the-way");
    expect(await value("offers.appSignupEnabled")).toBe(false);
  });
});
