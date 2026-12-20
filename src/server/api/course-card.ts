import { posterFiles } from "@/config/course-posters";
import { toNumber } from "@/lib/utils";
import type { CourseCardData } from "@/server/services/courses";

/** A course as the mobile app shows it in lists. Used by the catalogue and by programs. */
export function courseCardJson(c: CourseCardData) {
  return {
    id: c.id,
    slug: c.slug,
    title: c.title,
    subtitle: c.subtitle,
    shortDescription: c.shortDescription,
    level: c.level,
    mode: c.mode,
    durationWeeks: c.durationWeeks,
    price: toNumber(c.price),
    discountPrice: c.discountPrice ? toNumber(c.discountPrice) : null,
    currency: c.currency,
    rating: toNumber(c.ratingAvg),
    ratingCount: c.ratingCount,
    studentCount: c.studentCount,
    artwork: c.artwork?.url ?? null,
    poster: posterFiles(c.slug),
    artworkKey: c.category?.artworkKey ?? null,
    category: c.category ? { id: c.category.id, slug: c.category.slug, name: c.category.name } : null,
    instructors: c.instructors.map((i) => ({ id: i.instructor.id, name: i.instructor.user.name, title: i.instructor.title, avatar: i.instructor.user.avatar?.url ?? null })),
    skills: c.skills.map((s) => s.skill.name),
  };
}
