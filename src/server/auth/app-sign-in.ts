import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/server/db/prisma";
import { AppError } from "@/server/errors";
import { issueMobileToken } from "@/server/api/mobile-token";
import { generateToken, hashToken } from "./password";

/**
 * Google and Facebook sign-in for the mobile app.
 *
 * The app opens /api/app-sign-in/start in a browser tab, the person signs in
 * there exactly as on the website, and /complete sends them back to the app
 * with a code. The app trades the code for its session at
 * POST /api/v1/auth/app-sign-in.
 *
 * Any app on a phone can claim the globifytech:// address, so the code alone
 * is worth nothing: it is tied to a secret the app made up before it opened
 * the browser (the "verifier"). Only the secret's hash (the "challenge") ever
 * passes through the browser. A code works once, for two minutes.
 */
export const APP_SIGN_IN_COOKIE = "gt_app_sign_in";
export const APP_SIGN_IN_MINUTES = 10;
const APP_RETURN_URL = "globifytech://sign-in";
const PURPOSE = "APP_SIGN_IN";
const CODE_TTL_MS = 2 * 60_000;

/** A SHA-256 hash in base64url, as the app sends it. */
export const isChallenge = (value: string | null | undefined): value is string => /^[A-Za-z0-9_-]{43}$/.test(value ?? "");

const challengeOf = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");
/** What is stored: it can only be found again with both the code and the right challenge. */
const boundHash = (code: string, challenge: string) => hashToken(`${code}.${challenge}`);

export const appReturnUrl = (params: { code: string } | { error: string }) => `${APP_RETURN_URL}?${new URLSearchParams(params)}`;

/** A code for the app that holds the verifier behind `challenge`. */
export async function issueAppSignInCode(user: { id: string; email: string }, challenge: string): Promise<string> {
  const { token: code } = generateToken();
  const now = Date.now();
  // This person's earlier codes that have run out are no use to anyone; without this they would pile up.
  await prisma.verificationToken.deleteMany({ where: { identifier: user.email, purpose: PURPOSE, userId: user.id, expires: { lt: new Date(now) } } });
  await prisma.verificationToken.create({
    data: { identifier: user.email, tokenHash: boundHash(code, challenge), purpose: PURPOSE, userId: user.id, expires: new Date(now + CODE_TTL_MS) },
  });
  return code;
}

/** Trades a code and its verifier for a mobile session. */
export async function redeemAppSignInCode(code: string, verifier: string) {
  const record = await prisma.verificationToken.findUnique({ where: { tokenHash: boundHash(code, challengeOf(verifier)) } });
  const now = new Date();
  if (!record?.userId || record.purpose !== PURPOSE || record.usedAt || record.expires < now) throw expired();
  // The claim: of two requests with the same code, one gets the session.
  const claimed = await prisma.verificationToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: now } });
  if (claimed.count !== 1) throw expired();
  return issueMobileToken(record.userId);
}

const expired = () => AppError.validation("That sign-in has expired. Please try again.");
