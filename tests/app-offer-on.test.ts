import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The one-time switch-on of the app sign-up offer, without a database: what it
 * decides from what it finds, what it saves, and that the start-up call can
 * never stop the server. The rows themselves are checked in tests/db.
 */

const found = { marker: null as object | null, course: { id: "course-1" } as object | null, chosen: null as { value: unknown } | null };
const upserts: Array<{ key: string; value: unknown; group: string }> = [];
const audits: Array<{ action: string; entityType: string; entityId?: string }> = [];
let failWith: Error | null = null;

vi.mock("@/server/db/prisma", () => {
  const tx = {
    setting: {
      upsert: vi.fn(async (args: { where: { key: string }; create: { value: unknown; group: string } }) => {
        upserts.push({ key: args.where.key, value: args.create.value, group: args.create.group });
      }),
    },
    auditLog: {
      createMany: vi.fn(async (args: { data: typeof audits }) => {
        audits.push(...args.data);
      }),
    },
  };
  return {
    prisma: {
      auditLog: { findFirst: vi.fn(async () => found.marker) },
      course: { findFirst: vi.fn(async () => found.course) },
      setting: { findUnique: vi.fn(async () => found.chosen) },
      $transaction: vi.fn(async (run: (client: typeof tx) => Promise<void>) => {
        if (failWith) throw failWith;
        await run(tx);
      }),
    },
  };
});

import { APP_OFFER_ON, setUpAppOfferOn, switchAppOfferOn } from "@/server/setup/app-offer-on";

beforeEach(() => {
  found.marker = null;
  found.course = { id: "course-1" };
  found.chosen = null;
  upserts.length = 0;
  audits.length = 0;
  failWith = null;
});

describe("one-time switch-on of the app sign-up offer", () => {
  it("saves the switch and the course, and nothing else", async () => {
    expect(await switchAppOfferOn()).toBe("switched-on");
    expect(upserts).toEqual([
      { key: "offers.appSignupEnabled", value: true, group: "offers" },
      { key: "offers.appSignupCourseSlug", value: "ai-chatbot-course", group: "offers" },
    ]);
    expect(audits.map((a) => a.action)).toEqual(["settings.update", "setup.app_offer_on"]);
    expect(audits[1]).toMatchObject({ entityType: "Setup", entityId: APP_OFFER_ON.marker });
  });

  it("also when an admin saved the form before with the offer off and no course", async () => {
    found.chosen = { value: "" };
    expect(await switchAppOfferOn()).toBe("switched-on");
    expect(upserts).toHaveLength(2);
  });

  it("does nothing once the marker exists, so an admin who switches it off keeps it off", async () => {
    found.marker = { id: "audit-1" };
    expect(await switchAppOfferOn()).toBe("done-before");
    expect(upserts).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it("saves nothing while the course is not published", async () => {
    found.course = null;
    expect(await switchAppOfferOn()).toBe("in-the-way");
    expect(upserts).toHaveLength(0);
  });

  it("saves nothing over a different course an admin has picked", async () => {
    found.chosen = { value: " Digital-Marketing-Mastery " };
    expect(await switchAppOfferOn()).toBe("in-the-way");
    expect(upserts).toHaveLength(0);
    found.chosen = { value: "AI-Chatbot-Course" };
    expect(await switchAppOfferOn()).toBe("switched-on");
  });

  it("the start-up call never throws, also when the database is down", async () => {
    failWith = new Error("Can't reach database server");
    await expect(setUpAppOfferOn()).resolves.toBeUndefined();
    expect(upserts).toHaveLength(0);
  });
});
