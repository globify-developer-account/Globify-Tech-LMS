import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { APP_SIGN_IN_COOKIE, appReturnUrl, isChallenge, issueAppSignInCode } from "@/server/auth/app-sign-in";
import { getSession } from "@/server/auth/session";
import { checkRateLimit } from "@/server/rate-limit";
import { absoluteUrl } from "@/lib/utils";

export const dynamic = "force-dynamic";

/**
 * GET /api/app-sign-in/complete — where a sign-in the mobile app started ends,
 * well or not (the sign-in page forwards failures here as ?error=). Returns to
 * the app with a one-time code or the reason.
 */
export async function GET(req: Request) {
  const store = await cookies();
  const challenge = store.get(APP_SIGN_IN_COOKIE)?.value;
  // Not started by the app, or started too long ago.
  if (!isChallenge(challenge)) return NextResponse.redirect(absoluteUrl("/sign-in"));
  store.delete(APP_SIGN_IN_COOKIE);

  const error = new URL(req.url).searchParams.get("error");
  if (error) return NextResponse.redirect(appReturnUrl({ error }));
  const user = await getSession();
  if (!user) return NextResponse.redirect(appReturnUrl({ error: "Failed" }));
  // Each code is a row in the database, and anyone signed in can ask for one.
  const limit = await checkRateLimit(`app-sign-in-complete:${user.id}`, 10, 600);
  if (!limit.allowed) return NextResponse.redirect(appReturnUrl({ error: "RateLimited" }));
  return NextResponse.redirect(appReturnUrl({ code: await issueAppSignInCode(user, challenge) }));
}
