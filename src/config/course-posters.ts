/**
 * The Globify course posters, in the order the institute numbers its courses.
 *
 * Each poster is two files in public/courses: <slug>.webp (1080×1350) and
 * <slug>-sm.webp (540×675). A course whose slug is listed here uses its poster
 * as its artwork everywhere on the site.
 *
 * `also` names courses in today's catalogue that a poster stands in for. The
 * catalogue still holds the earlier demo courses; once it is switched to these
 * fourteen, every `also` can be removed.
 */
export interface CoursePoster {
  slug: string;
  title: string;
  tagline: string;
  duration: string;
  also?: string[];
}

export const COURSE_POSTERS: CoursePoster[] = [
  { slug: "full-stack-web-development", title: "Full-Stack Web Development", tagline: "Build the whole web, front to back.", duration: "6 months" },
  { slug: "ai-automation-mastery", title: "AI & Automation Mastery", tagline: "Let AI do the busywork for you.", duration: "3 months", also: ["ai-for-business-professionals"] },
  { slug: "python-programming-and-data", title: "Python Programming & Data", tagline: "Turn raw data into real answers.", duration: "4 months", also: ["data-analytics-with-python"] },
  { slug: "wordpress-and-woocommerce", title: "WordPress & WooCommerce", tagline: "Launch websites and stores that sell.", duration: "2 months" },
  { slug: "advanced-digital-marketing", title: "Advanced Digital Marketing", tagline: "Get seen. Get clicks. Get clients.", duration: "4 months", also: ["digital-marketing-mastery"] },
  { slug: "amazon-va-and-fba", title: "Amazon VA & FBA", tagline: "Manage Amazon stores like a pro.", duration: "3 months" },
  { slug: "shopify-and-dropshipping", title: "Shopify & Dropshipping", tagline: "Open an online store, no warehouse needed.", duration: "2 months", also: ["ecommerce-and-shopify"] },
  { slug: "tiktok-shop-and-creator-commerce", title: "TikTok Shop & Creator Commerce", tagline: "Turn your scrolls into sales.", duration: "6 weeks" },
  { slug: "professional-graphic-designing", title: "Professional Graphic Designing", tagline: "Designs that stop the scroll.", duration: "4 months", also: ["graphic-design-for-social"] },
  { slug: "video-editing-and-motion-graphics", title: "Video Editing & Motion Graphics", tagline: "Cut it. Move it. Make it pop.", duration: "3 months" },
  { slug: "ui-ux-design-with-figma", title: "UI/UX Design with Figma", tagline: "Design apps people love to use.", duration: "3 months", also: ["ui-ux-design"] },
  { slug: "canva-mastery-for-business", title: "Canva Mastery for Business", tagline: "Pro-level designs for your business.", duration: "4 weeks" },
  { slug: "freelancing-mastery", title: "Freelancing Mastery", tagline: "Your skills. Your clients. Your rules.", duration: "2 months", also: ["freelancing-accelerator"] },
  { slug: "office-automation-and-ai-productivity", title: "Office Automation & AI Productivity", tagline: "Work smarter with AI at your desk.", duration: "6 weeks" },
];

const BY_SLUG = new Map<string, CoursePoster>(COURSE_POSTERS.flatMap((p) => [[p.slug, p] as const, ...(p.also ?? []).map((s) => [s, p] as const)]));

/** The poster for a course slug, if it has one. */
export function posterFor(slug: string | null | undefined): CoursePoster | undefined {
  return slug ? BY_SLUG.get(slug) : undefined;
}

/** The poster files of a course for the mobile API, as site paths, or null when it has no poster. */
export function posterFiles(slug: string | null | undefined): { small: string; large: string } | null {
  const poster = posterFor(slug);
  return poster ? { small: `/courses/${poster.slug}-sm.webp`, large: `/courses/${poster.slug}.webp` } : null;
}

/** Attributes for an <img> showing a poster: the small file on phones, the large one elsewhere. */
export function posterImage(poster: { slug: string }): { src: string; srcSet: string; width: number; height: number } {
  return { src: `/courses/${poster.slug}.webp`, srcSet: `/courses/${poster.slug}-sm.webp 540w, /courses/${poster.slug}.webp 1080w`, width: 1080, height: 1350 };
}
