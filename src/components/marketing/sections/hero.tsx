import Link from "next/link";
import { ArrowRight, ArrowUpRight, PlayCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlowRim } from "@/components/ui/glow-rim";
import { cn } from "@/lib/utils";
import { posterImage } from "@/config/course-posters";
import { AutoScroll, AutoScrollToggle, AutoScrollTrack } from "../auto-scroll";

export interface HeroData {
  eyebrow?: string;
  headline: string;
  headline2?: string;
  subheadline?: string;
  primaryCta?: { label: string; href: string };
  secondaryCta?: { label: string; href: string };
  variant?: "cinematic" | "minimal" | "split";
  /** Shows the tilted poster board beside the headline, and the row of all courses under it. */
  show3d?: boolean;
  mediaUrl?: string | null;
}

/** A course poster on the hero. Plain data, resolved by the section renderer. */
export interface HeroPosterItem {
  slug: string;
  title: string;
  duration: string;
  /** The course page when the course is in the catalogue, otherwise the catalogue itself. */
  href: string;
}

// Board order: posters 1, 2, 3, 6, 4, 5, so no column repeats a background colour.
const BOARD_ORDER = [0, 1, 2, 5, 3, 4];

export function HeroSection({ data, stats, posters = [] }: { data: HeroData; stats?: Array<{ value: string; label: string }>; posters?: HeroPosterItem[] }) {
  const minimal = data.variant === "minimal";
  const lines = [data.headline, data.headline2].filter(Boolean) as string[];
  const showPosters = !minimal && data.show3d !== false && posters.length > 0;
  const showBoard = showPosters || (!minimal && !!data.mediaUrl);

  return (
    // As the first thing on a page, the hero slides up under the floating header (72px tall).
    <section className={cn("relative overflow-hidden first:-mt-18", minimal ? "py-20 first:pt-38 md:py-28 md:first:pt-46" : "pt-12 pb-16 first:pt-30 md:pt-20 md:pb-24 md:first:pt-38")}>
      <div className="hero-glow pointer-events-none absolute inset-0 [mask-image:linear-gradient(to_bottom,black_55%,transparent)]" aria-hidden />
      {showBoard ? <HeroArcs /> : null}
      <div className={cn("container-x relative grid items-center gap-x-10 gap-y-14", minimal ? "text-center" : showBoard && "lg:grid-cols-12")}>
        <div className={cn("flex flex-col gap-7", minimal ? "mx-auto max-w-3xl items-center" : "lg:col-span-7")}>
          {data.eyebrow ? <p className="eyebrow w-fit rounded-full border border-border-strong bg-surface/60 px-3.5 py-2 text-fg">{data.eyebrow}</p> : null}
          <h1 className="text-display text-fg">
            {lines.map((line, i) => (
              <span key={i} className={cn("block", i === lines.length - 1 && lines.length > 1 && "gradient-text pb-[0.08em]")}>
                {line}
              </span>
            ))}
          </h1>
          {data.subheadline ? <p className="max-w-xl text-body-lg text-fg-muted md:text-xl md:leading-relaxed">{data.subheadline}</p> : null}
          <div className="flex flex-wrap items-center gap-3">
            {data.primaryCta ? (
              <Button asChild size="lg" glow>
                <Link href={data.primaryCta.href}>
                  {data.primaryCta.label} <ArrowRight className="rtl:rotate-180" />
                </Link>
              </Button>
            ) : null}
            {data.secondaryCta ? (
              <Button asChild size="lg" variant="secondary" glow="hover">
                <Link href={data.secondaryCta.href}>
                  <PlayCircle /> {data.secondaryCta.label}
                </Link>
              </Button>
            ) : null}
          </div>
          {stats?.length ? (
            <dl className="mt-2 grid w-full grid-cols-2 gap-y-6 border-t border-border pt-7 sm:grid-cols-4">
              {stats.slice(0, 4).map((s) => (
                <div key={s.label} className="flex flex-col gap-1.5 sm:border-s sm:border-border sm:ps-5 sm:first:border-s-0 sm:first:ps-0">
                  <dt className="order-2 text-caption text-fg-muted">{s.label}</dt>
                  <dd className="order-1 text-h2 tabular-nums text-fg">{s.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
        {showBoard ? <HeroBoard posters={showPosters ? posters : []} mediaUrl={data.mediaUrl} /> : null}
      </div>
      {showPosters ? <PosterRail posters={posters} /> : null}
    </section>
  );
}

/** Thin orbit lines behind the board, with one violet arc. */
function HeroArcs() {
  return (
    <svg aria-hidden viewBox="0 0 800 800" fill="none" className="pointer-events-none absolute -end-[12%] top-[38%] hidden h-[110%] max-h-[1100px] -translate-y-1/2 text-fg lg:block rtl:-scale-x-100">
      {[190, 270, 350, 430].map((r, i) => (
        <circle key={r} cx="500" cy="400" r={r} stroke="currentColor" strokeOpacity={0.08 - i * 0.015} />
      ))}
      <path d="M 163 268 A 362 362 0 0 1 548 41" stroke="var(--accent-3)" strokeOpacity="0.6" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * The board: six course posters on a glass panel turned in 3D (see .tilt-board
 * in globals.css). Each poster opens its course. With a hero image set in the
 * CMS, the image takes the panel instead.
 */
function HeroBoard({ posters, mediaUrl }: { posters: HeroPosterItem[]; mediaUrl?: string | null }) {
  const onBoard = BOARD_ORDER.map((i) => posters[i]).filter((p): p is HeroPosterItem => !!p);
  return (
    <div className="tilt-stage relative lg:col-span-5">
      <div className="tilt-board glass relative rounded-[22px] p-3 lg:w-[128%]">
        <div className="flex items-center gap-3 px-1.5 pt-0.5 pb-3">
          <span className="flex gap-1.5" aria-hidden>
            <i className="size-2 rounded-full bg-fg/25" />
            <i className="size-2 rounded-full bg-fg/25" />
            <i className="size-2 rounded-full bg-fg/25" />
          </span>
          <span className="text-label text-fg-muted">{posters.length ? `${posters.length} courses` : "Globify Tech"}</span>
          <Link href="/courses" className="text-label ms-auto inline-flex items-center gap-1 rounded-full border border-border-strong px-2.5 py-1.5 text-accent-2 transition-colors hover:text-fg">
            All courses <ArrowUpRight className="size-3 rtl:-scale-x-100" />
          </Link>
        </div>
        {mediaUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={mediaUrl} alt="" className="aspect-[4/3] w-full rounded-[14px] object-cover" />
        ) : (
          <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {onBoard.map((p, i) => (
              <li key={p.slug} className={cn(i >= 4 && "hidden sm:block")}>
                <Link href={p.href} className="group block overflow-hidden rounded-[14px] ring-1 ring-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img {...posterImage(p)} sizes="(min-width: 1024px) 220px, 32vw" alt={`${p.title}, ${p.duration}`} className="aspect-[4/5] w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * Every course poster in one row, numbered as the institute numbers them. The row drifts
 * sideways on its own and joins end to start; it still scrolls, swipes and drags by hand.
 */
function PosterRail({ posters }: { posters: HeroPosterItem[] }) {
  return (
    <AutoScroll>
      <div className="relative mt-16 md:mt-24">
        <div className="container-x flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-3">
            <p className="eyebrow">{posters.length} courses</p>
            <h2 className="text-h2 text-fg">Pick the skill you want to earn from.</h2>
          </div>
          <div className="flex items-center gap-2">
            <AutoScrollToggle pauseLabel="Pause the moving courses" playLabel="Play the moving courses" />
            <Button asChild variant="secondary" glow="hover">
              <Link href="/courses">
                All courses <ArrowUpRight className="rtl:-scale-x-100" />
              </Link>
            </Button>
          </div>
        </div>
        {/* Room above and below the row, so the light round each poster is not cut off. */}
        <AutoScrollTrack
          className="mt-5 scroll-px-(--rail-pad) ps-(--rail-pad) pt-3 pb-5 [--rail-pad:1rem] sm:[--rail-pad:1.5rem] lg:[--rail-pad:max(2rem,calc((100vw-var(--container))/2+2rem))]"
          listClassName="gap-4 pe-4"
        >
          {posters.map((p, i) => (
            <li key={p.slug} className="w-[60vw] max-w-[248px] shrink-0 snap-start">
              <Link href={p.href} className="group flex flex-col gap-3 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
                <div className="relative rounded-2xl">
                  <div className="overflow-hidden rounded-2xl border border-border transition-[border-color,box-shadow] duration-200 group-hover:border-border-strong group-hover:shadow-[var(--shadow-card-hover)]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img {...posterImage(p)} sizes="248px" alt="" loading="lazy" decoding="async" draggable={false} className="aspect-[4/5] w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
                  </div>
                  {/* Each poster starts a little later than the one before, so the light passes down the row. */}
                  <GlowRim size="card" duration={7} phase={(i % 5) / 5} />
                </div>
                <div className="flex flex-col gap-1.5 px-1">
                  <span className="text-label text-fg-subtle">
                    Course {String(i + 1).padStart(2, "0")} / {posters.length}
                  </span>
                  <span className="text-[15px] leading-snug font-semibold tracking-tight text-fg transition-colors group-hover:text-accent">{p.title}</span>
                  <span className="text-caption text-fg-muted">{p.duration}</span>
                </div>
              </Link>
            </li>
          ))}
        </AutoScrollTrack>
      </div>
    </AutoScroll>
  );
}
