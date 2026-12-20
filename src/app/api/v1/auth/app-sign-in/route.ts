import { z } from "zod";
import { handle, jsonOk, readJson } from "@/lib/api/respond";
import { redeemAppSignInCode } from "@/server/auth/app-sign-in";
import { enforceRateLimit } from "@/server/rate-limit";
import { grantAppSignupOfferSafely } from "@/server/services/app-signup-offer";

export const dynamic = "force-dynamic";

const NEW_ACCOUNT_MINUTES = 30;

const schema = z.object({ code: z.string().min(20).max(200), verifier: z.string().min(43).max(128) });

/**
 * POST /api/v1/auth/app-sign-in — the last step of Google or Facebook sign-in
 * in the mobile app: the code from the browser and the app's secret, for the
 * same response as /api/v1/auth/token.
 */
export const POST = handle(async (req) => {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  await enforceRateLimit(`app-sign-in:${ip}`, 10, 60);
  const { code, verifier } = schema.parse(await readJson(req));
  const session = await redeemAppSignInCode(code, verifier);
  // An account Google or Facebook made a moment ago, for this app: that is a sign-up in the app.
  // The whole browser round trip fits in 12 minutes (start cookie 10, code 2).
  await grantAppSignupOfferSafely(session.user.id, { newAccountMinutes: NEW_ACCOUNT_MINUTES });
  return jsonOk(session);
});
