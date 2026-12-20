import { handle, jsonOk } from "@/lib/api/respond";
import { oauthProviders } from "@/server/auth/config";

export const dynamic = "force-dynamic";

/** GET /api/v1/auth/providers — which "Continue with …" buttons the app shows: the same ones as the website. */
export const GET = handle(async () => jsonOk(oauthProviders));
