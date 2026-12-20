import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { APP_SIGN_IN_COOKIE, APP_SIGN_IN_MINUTES, appReturnUrl, isChallenge } from "@/server/auth/app-sign-in";
import { oauthProviders, signIn } from "@/server/auth/config";
import { normalizeReferralCode } from "@/server/services/referrals";
import { SECURE_SESSION_COOKIE, SESSION_COOKIE } from "@/lib/auth-cookie";
import { REFERRAL_COOKIE } from "@/lib/referrals";

export const dynamic = "force-dynamic";

/**
 * GET /api/app-sign-in/start?provider=google&challenge=… — the mobile app
 * opens this in a browser tab. See src/server/auth/app-sign-in.ts.
 *
 * Any website session in this browser is ended first. /complete hands the app
 * whoever is signed in, so that has to be someone who signed in just now, and
 * never somebody whose old session was lying around.
 */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const provider = oauthProviders.find((p) => p.id === params.get("provider"));
  const challenge = params.get("challenge");
  if (!provider || !isChallenge(challenge)) return NextResponse.redirect(appReturnUrl({ error: "Unavailable" }));

  const store = await cookies();
  const secure = process.env.NODE_ENV === "production";
  for (const { name } of store.getAll()) {
    if (name.startsWith(SECURE_SESSION_COOKIE)) store.set(name, "", { path: "/", maxAge: 0, httpOnly: true, sameSite: "lax", secure: true });
    else if (name.startsWith(SESSION_COOKIE)) store.set(name, "", { path: "/", maxAge: 0, httpOnly: true, sameSite: "lax" });
  }
  store.set(APP_SIGN_IN_COOKIE, challenge, { path: "/", maxAge: APP_SIGN_IN_MINUTES * 60, httpOnly: true, sameSite: "lax", secure });
  // As /r/:code does, so an account made here is credited to the friend who invited them.
  const ref = normalizeReferralCode(params.get("ref") ?? "");
  if (ref) store.set(REFERRAL_COOKIE, ref, { path: "/", maxAge: 60 * 60 * 24 * 30, httpOnly: true, sameSite: "lax", secure });

  // Google would otherwise sign the last account in without asking.
  const url: string = await signIn(provider.id, { redirectTo: "/api/app-sign-in/complete", redirect: false }, provider.id === "google" ? { prompt: "select_account" } : undefined);
  return NextResponse.redirect(url);
}
