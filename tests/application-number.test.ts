import { afterEach, describe, expect, it, vi } from "vitest";

// Application numbers. The seed (and older imports) wrote 4-digit numbers while
// the service writes 5: picked by text order, the service handed out the same
// number twice and every application after the first was refused.

vi.mock("@/server/db/prisma", () => ({ prisma: {} }));
vi.mock("@/server/services/users", () => ({}));
vi.mock("@/server/services/enrollments", () => ({}));
vi.mock("@/server/services/finance", () => ({}));
vi.mock("@/server/services/notifications", () => ({}));
vi.mock("@/server/services/crm", () => ({}));
vi.mock("@/server/providers/whatsapp", () => ({ normalizePhone: (p: string) => p }));

import { nextApplicationNumber } from "@/server/services/applications";

/** A database holding these numbers; it answers the way MySQL would, text order included. */
const holding = (numbers: string[]) => ({
  application: {
    findMany: async ({ where }: { where: { number: { startsWith: string } } }) => numbers.filter((n) => n.startsWith(where.number.startsWith)).map((number) => ({ number })),
    findFirst: async ({ where }: { where: { number: { startsWith: string } } }) => {
      const hit = numbers.filter((n) => n.startsWith(where.number.startsWith)).sort().at(-1);
      return hit ? { number: hit } : null;
    },
  },
});
const next = (numbers: string[]) => nextApplicationNumber(holding(numbers) as never);

afterEach(() => vi.useRealTimers());

describe("application numbers", () => {
  it("starts each year at 00001", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-20T08:00:00Z") });
    await expect(next([])).resolves.toBe("APP-2026-00001");
    await expect(next(["APP-2025-00412"])).resolves.toBe("APP-2026-00001");
  });

  it("follows the highest number", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-20T08:00:00Z") });
    await expect(next(["APP-2026-00001", "APP-2026-00002"])).resolves.toBe("APP-2026-00003");
  });

  it("never hands out a number twice when older numbers have fewer digits", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-20T08:00:00Z") });
    const taken = ["APP-2026-0001", "APP-2026-0002"];
    for (let i = 0; i < 4; i++) {
      const number = await next(taken);
      expect(taken).not.toContain(number);
      taken.push(number);
    }
    expect(taken.slice(2)).toEqual(["APP-2026-00003", "APP-2026-00004", "APP-2026-00005", "APP-2026-00006"]);
  });

  it("goes past 99999 without starting again", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-20T08:00:00Z") });
    await expect(next(["APP-2026-99999"])).resolves.toBe("APP-2026-100000");
    await expect(next(["APP-2026-99999", "APP-2026-100000"])).resolves.toBe("APP-2026-100001");
  });
});
