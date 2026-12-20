import { handle, jsonOk } from "@/lib/api/respond";
import { listPublishedCourses, getCatalogFacets } from "@/server/services/courses";
import { courseCardJson } from "@/server/api/course-card";

export const dynamic = "force-dynamic";

/** GET /api/v1/courses — public catalogue for the mobile app. */
export const GET = handle(async (req) => {
  const p = new URL(req.url).searchParams;
  const [result, facets] = await Promise.all([
    listPublishedCourses({
      q: p.get("q") ?? undefined,
      category: p.get("category") ?? undefined,
      skill: p.get("skill") ?? undefined,
      level: (p.get("level") as "BEGINNER") ?? undefined,
      mode: (p.get("mode") as "HYBRID") ?? undefined,
      sort: (p.get("sort") as "popular") ?? undefined,
      page: Number(p.get("page") ?? 1) || 1,
      pageSize: Math.min(50, Number(p.get("pageSize") ?? 12) || 12),
    }),
    p.get("facets") === "1" ? getCatalogFacets() : null,
  ]);
  return jsonOk(
    result.items.map(courseCardJson),
    { page: result.page, pageSize: result.pageSize, total: result.total, ...(facets ? { facets } : {}) },
  );
});
