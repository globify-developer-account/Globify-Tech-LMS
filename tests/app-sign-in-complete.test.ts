import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// GET /api/app-sign-in/complete: the last stop in the browser when someone
// signs in to the mobile app with Google or Facebook. It sends them back to
// the app with a one-time code, or with the reason there is none.

type Row = { id: string; identifier: string; tokenHash: string; purpose: string; userId: string | null; expires: Date; usedAt: Date | null };
const rows = vi.hoisted(() => [] as Row[]);
const ids = vi.hoisted(() => ({ next: 0 }));
vi.mock("@/server/db/prisma", () => ({
  prisma: {
    verificationToken: {
      create: async ({ data }: { data: Omit<Row, "id" | "usedAt"> }) => void rows.push({ id: `t-${ids.next++}`, usedAt: null, ...data }),
      deleteMany: async () => ({ count: 0 }),
      findUnique: async ({ where }: { where: { tokenHash: string } }) => structuredClone(rows.find((r) => r.tokenHash === where.tokenHash) ?? null),
      updateMany: async ({ where, data }: { where: { id: string }; data: { usedAt: Date } }) => {
        const hit = rows.filter((r) => r.id === where.id && r.usedAt === null);
        hit.forEach((r) => Object.assign(r, data));
        return { count: hit.length };
      },
    },
  },
}));
vi.mock("@/server/api/mobile-token", () => ({ issueMobileToken: async (userId: string) => ({ token: `session-of-${userId}` }) }));

// The browser's cookies, and who is signed in on the website.
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    delete: (name: string) => void jar.delete(name),
  }),
}));
const session = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/server/auth/session", () => session);
// No Redis here: the limiter counts in memory, as it does on a single server.
vi.mock("@/server/redis", () => ({ getRedis: () => null }));

import { GET } from "@/app/api/app-sign-in/complete/route";
import { APP_SIGN_IN_COOKIE, redeemAppSignInCode } from "@/server/auth/app-sign-in";
import { absoluteUrl } from "@/lib/utils";

const verifier = "v".repeat(43);
const challenge = createHash("sha256").update(verifier).digest("base64url");
// The limiter remembers people between tests, so each test signs in someone new.
let person = 0;
const someone = () => ({ id: `u-${++person}`, email: `student${person}@example.com` });

const complete = async (query = "") => {
  const res = await GET(new Request(`http://localhost/api/app-sign-in/complete${query}`));
  expect(res.status).toBe(307);
  return res.headers.get("location")!;
};

beforeEach(() => {
  rows.length = 0;
  ids.next = 0;
  jar.clear();
  vi.clearAllMocks();
});

describe("GET /api/app-sign-in/complete", () => {
  it("returns to the app with a code that opens that person's session", async () => {
    const user = someone();
    jar.set(APP_SIGN_IN_COOKIE, challenge);
    session.getSession.mockResolvedValue(user);

    const back = new URL(await complete());
    expect(`${back.protocol}//${back.host}`).toBe("globifytech://sign-in");
    expect([...back.searchParams.keys()]).toEqual(["code"]);
    await expect(redeemAppSignInCode(back.searchParams.get("code")!, verifier)).resolves.toEqual({ token: `session-of-${user.id}` });
    // One browser trip gives one code.
    expect(jar.has(APP_SIGN_IN_COOKIE)).toBe(false);
    expect(rows).toHaveLength(1);
  });

  it("stops handing out codes after ten in ten minutes", async () => {
    session.getSession.mockResolvedValue(someone());
    for (let i = 0; i < 10; i++) {
      jar.set(APP_SIGN_IN_COOKIE, challenge);
      expect(await complete()).toMatch(/^globifytech:\/\/sign-in\?code=/);
    }
    expect(rows).toHaveLength(10);

    jar.set(APP_SIGN_IN_COOKIE, challenge);
    expect(await complete()).toBe("globifytech://sign-in?error=RateLimited");
    expect(rows).toHaveLength(10);

    // The limit is per person: someone else is not held up by it.
    session.getSession.mockResolvedValue(someone());
    jar.set(APP_SIGN_IN_COOKIE, challenge);
    expect(await complete()).toMatch(/^globifytech:\/\/sign-in\?code=/);
  });

  it("sends a visit the app did not start to the website's sign-in page", async () => {
    session.getSession.mockResolvedValue(someone());
    expect(await complete()).toBe(absoluteUrl("/sign-in"));
    jar.set(APP_SIGN_IN_COOKIE, "not-a-challenge");
    expect(await complete()).toBe(absoluteUrl("/sign-in"));
    expect(session.getSession).not.toHaveBeenCalled();
    expect(rows).toHaveLength(0);
  });

  it("passes a failed sign-in on to the app, without a code", async () => {
    jar.set(APP_SIGN_IN_COOKIE, challenge);
    session.getSession.mockResolvedValue(someone());
    expect(await complete("?error=OAuthNoEmail")).toBe("globifytech://sign-in?error=OAuthNoEmail");
    expect(rows).toHaveLength(0);
    // What comes back is encoded, so an error can't smuggle in a code.
    jar.set(APP_SIGN_IN_COOKIE, challenge);
    expect(await complete(`?error=${encodeURIComponent("a&code=stolen")}`)).toBe("globifytech://sign-in?error=a%26code%3Dstolen");
  });

  it("says the sign-in failed when nobody ended up signed in", async () => {
    jar.set(APP_SIGN_IN_COOKIE, challenge);
    session.getSession.mockResolvedValue(null);
    expect(await complete()).toBe("globifytech://sign-in?error=Failed");
    expect(rows).toHaveLength(0);
  });
});
