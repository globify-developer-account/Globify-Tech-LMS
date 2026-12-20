import { beforeEach, describe, expect, it, vi } from "vitest";

// Who may come in through Google or Facebook, against a stand-in database.
// The risky case is an address that already has an account here.

const db = vi.hoisted(() => ({
  account: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
}));
vi.mock("@/server/db/prisma", () => ({ prisma: db }));

import { authorizeOAuthSignIn, provenEmail } from "@/server/auth/oauth";

const NOT_LINKED = "/sign-in?error=OAuthAccountNotLinked";
const NO_EMAIL = "/sign-in?error=OAuthNoEmail";

const gmail = { email: "Sara.Khan@gmail.com", email_verified: true };
const google = (profile: Record<string, unknown> = gmail, email: string | null = "sara.khan@gmail.com") => authorizeOAuthSignIn({ provider: "google", providerAccountId: "g-1", email, profile });
const facebook = (email: string | null = "sara.khan@gmail.com") => authorizeOAuthSignIn({ provider: "facebook", providerAccountId: "f-1", email, profile: { id: "f-1", name: "Sara Khan", email } });

/** An account that already uses the address the newcomer arrives with. */
const existingAccount = (over: Partial<{ status: string; emailVerifiedAt: Date | null; passwordHash: string | null; accounts: number }> = {}) =>
  db.user.findUnique.mockResolvedValue({ status: over.status ?? "ACTIVE", emailVerifiedAt: over.emailVerifiedAt ?? null, passwordHash: over.passwordHash ?? null, _count: { accounts: over.accounts ?? 0 } });

beforeEach(() => {
  vi.clearAllMocks();
  db.account.findUnique.mockResolvedValue(null);
  db.user.findUnique.mockResolvedValue(null);
});

describe("which address a provider proves", () => {
  it("trusts Google for Gmail and Workspace addresses", () => {
    expect(provenEmail("google", gmail)).toBe("sara.khan@gmail.com");
    expect(provenEmail("google", { email: "sara@school.edu.pk", email_verified: true, hd: "school.edu.pk" })).toBe("sara@school.edu.pk");
  });

  it("does not trust Google for other mailboxes, or when it says the address is unverified", () => {
    expect(provenEmail("google", { email: "sara@yahoo.com", email_verified: true })).toBeNull();
    expect(provenEmail("google", { email: "sara.khan@gmail.com", email_verified: false })).toBeNull();
    expect(provenEmail("google", { email: "sara.khan@gmail.com" })).toBeNull();
  });

  it("never trusts Facebook", () => {
    expect(provenEmail("facebook", { email: "sara.khan@gmail.com", email_verified: true })).toBeNull();
  });
});

describe("signing in with Google or Facebook", () => {
  it("lets a new student in, to be created", async () => {
    expect(await google()).toBe(true);
    expect(await facebook()).toBe(true);
    expect(db.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { email: "sara.khan@gmail.com" } }));
  });

  it("refuses when the provider gives no email", async () => {
    expect(await facebook(null)).toBe(NO_EMAIL);
    expect(db.account.findUnique).not.toHaveBeenCalled();
  });

  it("refuses a Google account whose address Google has not verified", async () => {
    expect(await google({ email: "sara.khan@gmail.com", email_verified: false })).toBe(NO_EMAIL);
  });

  it("lets a returning user in, unless the account is suspended", async () => {
    db.account.findUnique.mockResolvedValue({ user: { status: "ACTIVE" } });
    expect(await facebook()).toBe(true);
    expect(db.account.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { provider_providerAccountId: { provider: "facebook", providerAccountId: "f-1" } } }));
    expect(db.user.findUnique).not.toHaveBeenCalled();

    db.account.findUnique.mockResolvedValue({ user: { status: "SUSPENDED" } });
    expect(await google()).toBe(false);
  });
});

describe("an address that already has an account", () => {
  it("joins Google to an account whose address was confirmed", async () => {
    existingAccount({ emailVerifiedAt: new Date(), passwordHash: "hash" });
    expect(await google()).toBe(true);
  });

  it("joins Google to an account nobody can sign in to yet", async () => {
    existingAccount(); // made from an application: no password, nothing linked
    expect(await google()).toBe(true);
  });

  it("does not join an unconfirmed account that has a password: whoever set it never proved the address", async () => {
    existingAccount({ passwordHash: "hash" });
    expect(await google()).toBe(NOT_LINKED);
  });

  it("does not join an unconfirmed account that Facebook already signs in to", async () => {
    existingAccount({ accounts: 1 });
    expect(await google()).toBe(NOT_LINKED);
  });

  it("does not join when Google is not the authority for the address", async () => {
    existingAccount({ emailVerifiedAt: new Date() });
    expect(await google({ email: "sara@yahoo.com", email_verified: true }, "sara@yahoo.com")).toBe(NOT_LINKED);
  });

  it("never joins through Facebook", async () => {
    existingAccount({ emailVerifiedAt: new Date() });
    expect(await facebook()).toBe(NOT_LINKED);
    existingAccount();
    expect(await facebook()).toBe(NOT_LINKED);
  });

  it("refuses a suspended account outright", async () => {
    existingAccount({ status: "SUSPENDED", emailVerifiedAt: new Date() });
    expect(await google()).toBe(false);
  });
});
