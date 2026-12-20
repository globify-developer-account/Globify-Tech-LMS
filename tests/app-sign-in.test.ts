import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Google sign-in from the mobile app: the code that comes back through the
// browser must be useless to anyone but the app that started the sign-in.

type Row = { id: string; identifier: string; tokenHash: string; purpose: string; userId: string | null; expires: Date; usedAt: Date | null };
const rows = vi.hoisted(() => [] as Row[]);
// Ids come from a counter: rows can be deleted, so the table's length would repeat.
const ids = vi.hoisted(() => ({ next: 0 }));
vi.mock("@/server/db/prisma", () => ({
  prisma: {
    verificationToken: {
      create: async ({ data }: { data: Omit<Row, "id" | "usedAt"> }) => void rows.push({ id: `t-${ids.next++}`, usedAt: null, ...data }),
      deleteMany: async ({ where }: { where: { identifier: string; purpose: string; userId: string; expires: { lt: Date } } }) => {
        const gone = rows.filter((r) => r.identifier === where.identifier && r.purpose === where.purpose && r.userId === where.userId && r.expires < where.expires.lt);
        for (const r of gone) rows.splice(rows.indexOf(r), 1);
        return { count: gone.length };
      },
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

import { appReturnUrl, isChallenge, issueAppSignInCode, redeemAppSignInCode } from "@/server/auth/app-sign-in";

const verifier = "v".repeat(43);
const challenge = createHash("sha256").update(verifier).digest("base64url");
const sara = { id: "u-sara", email: "sara.khan@gmail.com" };

beforeEach(() => {
  rows.length = 0;
  ids.next = 0;
  vi.useRealTimers();
});

describe("signing in to the app through the browser", () => {
  it("gives the app that started it a session", async () => {
    const code = await issueAppSignInCode(sara, challenge);
    await expect(redeemAppSignInCode(code, verifier)).resolves.toEqual({ token: "session-of-u-sara" });
  });

  it("gives nothing to another app that caught the code", async () => {
    const code = await issueAppSignInCode(sara, challenge);
    await expect(redeemAppSignInCode(code, "x".repeat(43))).rejects.toMatchObject({ code: "VALIDATION" });
    // The challenge passes through the browser, so it must not work in place of the secret.
    await expect(redeemAppSignInCode(code, challenge)).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("accepts a code once, even when two requests race", async () => {
    const code = await issueAppSignInCode(sara, challenge);
    const results = await Promise.allSettled([redeemAppSignInCode(code, verifier), redeemAppSignInCode(code, verifier)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(redeemAppSignInCode(code, verifier)).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("refuses a code after two minutes", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-21T10:00:00Z") });
    const code = await issueAppSignInCode(sara, challenge);
    vi.setSystemTime(new Date("2026-12-21T10:02:01Z"));
    await expect(redeemAppSignInCode(code, verifier)).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("does not accept a password-reset or email token as a sign-in code", async () => {
    const code = await issueAppSignInCode(sara, challenge);
    rows[0]!.purpose = "PASSWORD_RESET";
    await expect(redeemAppSignInCode(code, verifier)).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("keeps the code itself out of the database", async () => {
    const code = await issueAppSignInCode(sara, challenge);
    expect(JSON.stringify(rows)).not.toContain(code);
  });

  it("clears a person's run-out codes when they sign in again, and nothing else", async () => {
    const omar = { id: "u-omar", email: "omar.farooq@gmail.com" };
    const lastId = () => rows.at(-1)!.id;

    vi.useFakeTimers({ now: new Date("2026-12-21T10:00:00Z") });
    const old = await issueAppSignInCode(sara, challenge);
    const oldId = lastId();
    await issueAppSignInCode(omar, challenge);
    const omarId = lastId();
    rows.push({ id: "reset-1", identifier: sara.email, tokenHash: "reset-hash", purpose: "PASSWORD_RESET", userId: sara.id, expires: new Date("2026-12-01T00:00:00Z"), usedAt: null });

    vi.setSystemTime(new Date("2026-12-21T10:01:30Z"));
    const live = await issueAppSignInCode(sara, challenge);
    const liveId = lastId();
    // Nothing had run out yet, so nothing was removed.
    expect(rows.map((r) => r.id)).toEqual([oldId, omarId, "reset-1", liveId]);

    // 10:02:30: the 10:00 codes have run out, the 10:01:30 one has a minute left.
    vi.setSystemTime(new Date("2026-12-21T10:02:30Z"));
    const fresh = await issueAppSignInCode(sara, challenge);
    expect(rows.map((r) => r.id)).toEqual([omarId, "reset-1", liveId, lastId()]);

    await expect(redeemAppSignInCode(old, verifier)).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(redeemAppSignInCode(live, verifier)).resolves.toEqual({ token: "session-of-u-sara" });
    await expect(redeemAppSignInCode(fresh, verifier)).resolves.toEqual({ token: "session-of-u-sara" });
  });

  it("only starts with a real challenge, and encodes what it sends back", () => {
    expect(isChallenge(challenge)).toBe(true);
    for (const bad of [null, "", "short", `${challenge}=`, `${challenge.slice(0, 42)};`]) expect(isChallenge(bad)).toBe(false);
    expect(appReturnUrl({ error: "a&code=stolen" })).toBe("globifytech://sign-in?error=a%26code%3Dstolen");
  });
});
