import { handle, jsonOk } from "@/lib/api/respond";
import { getPublishedProgramBySlug } from "@/server/services/cms";
import { courseCardJson } from "@/server/api/course-card";
import { AppError } from "@/server/errors";
import { toNumber } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** GET /api/v1/programs/:slug — one published program with its courses in order. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ slug: string }> }) => {
  const { slug } = await ctx.params;
  const p = await getPublishedProgramBySlug(slug);
  if (!p) throw AppError.notFound("Program");
  return jsonOk({
    id: p.id,
    slug: p.slug,
    title: p.title,
    subtitle: p.subtitle,
    description: p.description,
    outcomes: p.outcomes,
    durationWeeks: p.durationWeeks,
    price: p.price == null ? null : toNumber(p.price),
    currency: p.currency,
    artwork: p.artwork?.url ?? null,
    artworkKey: p.courses[0]?.category?.artworkKey ?? null,
    courses: p.courses.map(courseCardJson),
  });
});
