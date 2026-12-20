import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CourseCard } from "@/components/lms/course-card";
import type { CourseCardData } from "@/server/services/courses";
import { RevealGroup, RevealItem } from "../motion";
import { SectionIntro } from "./features";

export function CourseGridSection({ data, courses }: { data: { title?: string; subtitle?: string; ctaLabel?: string }; courses: CourseCardData[] }) {
  if (!courses.length) return null;
  return (
    <section className="py-20 md:py-28">
      <div className="container-x">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <SectionIntro eyebrow="Courses" title={data.title ?? "Featured courses"} subtitle={data.subtitle} className="mb-0 md:mb-0" />
          <Button asChild variant="secondary" glow="hover" className="mb-2 hidden md:inline-flex">
            <Link href="/courses">
              {data.ctaLabel ?? "View all courses"} <ArrowUpRight className="rtl:-scale-x-100" />
            </Link>
          </Button>
        </div>
        <RevealGroup className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((c, i) => (
            <RevealItem key={c.id}>
              {/* Each card starts its light a little later than the one before. */}
              <CourseCard course={c} className="h-full" glow glowPhase={(i % 3) / 3} />
            </RevealItem>
          ))}
        </RevealGroup>
        <div className="mt-8 md:hidden">
          <Button asChild variant="secondary" glow="hover" className="w-full">
            <Link href="/courses">{data.ctaLabel ?? "View all courses"}</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
