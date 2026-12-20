import "server-only";
import type { Profile } from "next-auth";
import { prisma } from "@/server/db/prisma";

/** Where a refused sign-in lands; the sign-in page turns the code into a sentence. */
const refuse = (code: "OAuthNoEmail" | "OAuthAccountNotLinked") => `/sign-in?error=${code}`;

/**
 * The address a provider proves the person owns, or null.
 *
 * Google is the authority for Gmail and Google Workspace addresses. For any
 * other address it only checked the mailbox once, when the Google account was
 * made. Facebook sends no verification signal at all.
 */
export function provenEmail(provider: string, profile: Profile | null | undefined): string | null {
  if (provider !== "google" || !profile || profile.email_verified !== true || typeof profile.email !== "string") return null;
  const email = profile.email.toLowerCase();
  const workspace = typeof profile.hd === "string" && profile.hd.length > 0;
  return workspace || /@(gmail|googlemail)\.com$/.test(email) ? email : null;
}

/**
 * Decides a Google or Facebook sign-in before Auth.js creates or links
 * anything: true lets it through, false refuses, a string redirects there.
 *
 * The case that needs care is an address that already has an account here but
 * has never signed in with this provider. Letting the newcomer in hands them
 * that account, so it happens only when the provider proves they own the
 * address, and only when nobody else could be sitting in the account: its
 * address was confirmed before, or it has no way to sign in yet (made from an
 * application or by staff, with no password set).
 */
export async function authorizeOAuthSignIn(input: { provider: string; providerAccountId: string; email: string | null | undefined; profile: Profile | null | undefined }): Promise<boolean | string> {
  const email = input.email?.trim().toLowerCase();
  // Facebook withholds the email for phone-only accounts, or when the person declines to share it.
  if (!email) return refuse("OAuthNoEmail");
  if (input.provider === "google" && input.profile?.email_verified !== true) return refuse("OAuthNoEmail");

  const linked = await prisma.account.findUnique({
    where: { provider_providerAccountId: { provider: input.provider, providerAccountId: input.providerAccountId } },
    select: { user: { select: { status: true } } },
  });
  if (linked) return linked.user.status === "ACTIVE";

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { status: true, emailVerifiedAt: true, passwordHash: true, _count: { select: { accounts: true } } },
  });
  if (!existing) return true; // A new student; the adapter creates the account.
  if (existing.status !== "ACTIVE") return false;

  const unclaimed = !existing.passwordHash && existing._count.accounts === 0;
  const safeToJoin = provenEmail(input.provider, input.profile) === email && (existing.emailVerifiedAt !== null || unclaimed);
  return safeToJoin || refuse("OAuthAccountNotLinked");
}
