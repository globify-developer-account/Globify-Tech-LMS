import { handle, jsonOk } from "@/lib/api/respond";
import { getFaqs, getPublicInstructors, getPublishedPage } from "@/server/services/cms";
import { ABOUT_HERO, ABOUT_SECTIONS } from "@/config/about";
import { site } from "@/config/site";

export const dynamic = "force-dynamic";

type Data = Record<string, unknown>;

/**
 * GET /api/v1/about — the About page for the mobile app: the same sections the
 * website shows (Admin → Pages → About), in order, plus how to reach the institute.
 * Sections the app has no layout for (galleries, video, blog…) are left out.
 */
export const GET = handle(async () => {
  const page = await getPublishedPage("about");
  const own = page?.sections.length ? page.sections : null;
  const sections = await Promise.all(
    (own ?? ABOUT_SECTIONS).map(async (s) => {
      const d = (s.data ?? {}) as Data;
      switch (s.type) {
        case "HERO":
          return { id: s.id, type: s.type, eyebrow: d.eyebrow ?? null, title: [d.headline, d.headline2].filter(Boolean).join(" "), subtitle: d.subheadline ?? null };
        case "TEXT":
          return { id: s.id, type: s.type, eyebrow: d.eyebrow ?? null, title: d.title ?? null, body: d.body ?? "" };
        case "STATS":
        case "FEATURES":
        case "TIMELINE":
          return { id: s.id, type: s.type, eyebrow: d.eyebrow ?? null, title: d.title ?? null, subtitle: d.subtitle ?? null, items: d.items ?? [] };
        case "INSTRUCTOR_GRID": {
          const people = await getPublicInstructors(Number(d.limit ?? 4), d.featuredOnly !== false);
          return {
            id: s.id,
            type: s.type,
            title: d.title ?? null,
            subtitle: d.subtitle ?? null,
            items: people.map((i) => ({ id: i.id, slug: i.slug, name: i.user.name, title: i.title, avatar: i.user.avatar?.url ?? null, expertise: i.expertise.slice(0, 3), courseCount: i.courses.filter((c) => c.course.status === "PUBLISHED").length })),
          };
        }
        case "FAQ": {
          const faqs = await getFaqs(String(d.group ?? "general"), Number(d.limit ?? 8));
          return { id: s.id, type: s.type, title: d.title ?? null, items: faqs.map((f) => ({ id: f.id, question: f.question, answer: f.answer })) };
        }
        case "CTA":
          return { id: s.id, type: s.type, title: d.title ?? null, subtitle: d.subtitle ?? null };
        default:
          return null;
      }
    }),
  );
  return jsonOk({
    hero: own ? null : ABOUT_HERO,
    sections: sections.filter((s) => s !== null),
    contact: { ...site.contact },
    social: { ...site.social },
  });
});
