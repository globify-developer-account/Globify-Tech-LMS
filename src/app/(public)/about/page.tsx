import type { Metadata } from "next";
import { getPublishedPage } from "@/server/services/cms";
import { renderSections } from "@/components/marketing/section-renderer";
import { PageHero } from "@/components/marketing/page-hero";
import { buildMetadata } from "@/lib/seo";
import { ABOUT_HERO, ABOUT_SECTIONS } from "@/config/about";

export const revalidate = 600;
export const metadata: Metadata = buildMetadata({ title: "About", description: "Globify Tech is a practical, project-first institute in Faisalabad building the careers of tomorrow with AI-powered education.", path: "/about" });

export default async function AboutPage() {
  const page = await getPublishedPage("about");
  if (page?.sections.length) return renderSections(page.sections);
  return (
    <>
      <PageHero eyebrow={ABOUT_HERO.eyebrow} title={ABOUT_HERO.title} description={ABOUT_HERO.description} />
      {await renderSections(ABOUT_SECTIONS)}
    </>
  );
}
