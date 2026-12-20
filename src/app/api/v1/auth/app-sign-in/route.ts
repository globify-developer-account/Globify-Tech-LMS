import { z } from "zod";
import { handle, jsonOk, readJson } from "@/lib/api/respond";
import { redeemAppSignInCode } from "@/server/auth/app-sign-in";
import { enforceRateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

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
  return jsonOk(await redeemAppSignInCode(code, verifier));
});
