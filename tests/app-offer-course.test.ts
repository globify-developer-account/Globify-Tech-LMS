import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The one-time set-up of the app sign-up offer's course, without a database:
 * what it decides from what it finds, and that the start-up call can never
 * stop the server. The rows themselves are checked in tests/db.
 */

const found = { marker: null as object | null, course: null as object | null, batch: null as object | null, category: { id: "cat-1" } as object | null };
const transaction = vi.fn(async () => undefined);

vi.mock("@/server/db/prisma", () => ({
  prisma: {
    auditLog: { findFirst: vi.fn(async () => found.marker) },
    course: { findUnique: vi.fn(async () => found.course) },
    batch: { findUnique: vi.fn(async () => found.batch) },
    category: { findUnique: vi.fn(async () => found.category) },
    $transaction: (...args: unknown[]) => transaction(...(args as [])),
  },
}));

import { APP_OFFER_COURSE, ensureAppOfferCourse, setUpAppOfferCourse } from "@/server/setup/app-offer-course";

beforeEach(() => {
  found.marker = null;
  found.course = null;
  found.batch = null;
  found.category = { id: "cat-1" };
  transaction.mockReset();
  transaction.mockResolvedValue(undefined);
});

describe("one-time set-up of the app offer's course", () => {
  it("writes when nothing is there yet", async () => {
    expect(await ensureAppOfferCourse()).toBe("created");
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it("does nothing once the marker exists, even if the course has been deleted since", async () => {
    found.marker = { id: "audit-1" };
    expect(await ensureAppOfferCourse()).toBe("done-before");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("writes nothing when the slug, the batch code or the category is in the way", async () => {
    found.course = { id: "course-1" };
    expect(await ensureAppOfferCourse()).toBe("in-the-way");
    found.course = null;
    found.batch = { id: "batch-1" };
    expect(await ensureAppOfferCourse()).toBe("in-the-way");
    found.batch = null;
    found.category = null;
    expect(await ensureAppOfferCourse()).toBe("in-the-way");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("the start-up call never throws, also when the database is down or another process got there first", async () => {
    transaction.mockRejectedValue(new Error("Unique constraint failed on the fields: (`slug`)"));
    await expect(setUpAppOfferCourse()).resolves.toBeUndefined();
    found.marker = null;
    transaction.mockRejectedValue(new Error("Can't reach database server"));
    await expect(setUpAppOfferCourse()).resolves.toBeUndefined();
  });

  it("the batch is four weekends: it starts on a Saturday, ends on a Sunday, with Saturday and Sunday classes", () => {
    const { batch, schedule, course } = APP_OFFER_COURSE;
    expect(batch.startDate.getUTCDay()).toBe(6);
    expect(batch.endDate.getUTCDay()).toBe(0);
    expect((batch.endDate.getTime() - batch.startDate.getTime()) / 86_400_000).toBe(22);
    expect(schedule.map((s) => s.dayOfWeek).sort()).toEqual([0, 6]);
    expect(course.durationWeeks).toBe(4);
    expect(course.slug).toBe("ai-chatbot-course");
  });

  it("does not switch the offer on", async () => {
    const source = await import("node:fs").then((fs) => fs.readFileSync("src/server/setup/app-offer-course.ts", "utf8"));
    expect(source).not.toMatch(/setting\.(create|update|upsert)/);
  });
});
