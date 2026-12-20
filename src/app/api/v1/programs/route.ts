import { handle, jsonOk } from "@/lib/api/respond";
import { getPublishedPrograms } from "@/server/services/cms";
import { posterFiles } from "@/config/course-posters";
import { toNumber } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** GET /api/v1/programs — published programs for the mobile app. */
export const GET = handle(async () => {
  const programs = await getPublishedPrograms(24);
  return jsonOk(
    programs.map((p) => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      subtitle: p.subtitle,
      outcomes: p.outcomes,
      durationWeeks: p.durationWeeks,
      price: p.price == null ? null : toNumber(p.price),
      currency: p.currency,
      artwork: p.artwork?.url ?? null,
      artworkKey: p.courses[0]?.course.category?.artworkKey ?? null,
      courses: p.courses.map(({ course: c }) => ({ slug: c.slug, title: c.title, poster: posterFiles(c.slug), artworkKey: c.category?.artworkKey ?? null })),
    })),
  );
});
