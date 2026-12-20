import Link from "next/link";
import { ArrowRight, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Reveal } from "../motion";

export interface CtaData {
  title: string;
  subtitle?: string;
  primaryCta: { label: string; href: string };
  secondaryCta?: { label: string; href: string };
  /** "light" is a plain panel; the others add the brand glow and rings. */
  variant?: "gradient" | "dark" | "light";
}

export function CtaSection({ data }: { data: CtaData }) {
  const plain = data.variant === "light";
  return (
    <section className="py-20 md:py-28">
      <div className="container-x">
        <Reveal className="relative overflow-hidden rounded-[28px] border border-border-strong bg-surface px-6 py-16 text-center md:px-12 md:py-24">
          {plain ? null : (
            <>
              <div className="glow-brand pointer-events-none absolute inset-0" aria-hidden />
              <CtaRings />
            </>
          )}
          <div className="relative mx-auto flex max-w-3xl flex-col items-center gap-6">
            <h2 className="text-h1 text-fg md:text-[clamp(2.5rem,5vw,4rem)]">{data.title}</h2>
            {data.subtitle ? <p className="max-w-xl text-body-lg text-fg-muted">{data.subtitle}</p> : null}
            <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
              <Button asChild size="lg" glow>
                <Link href={data.primaryCta.href}>
                  {data.primaryCta.label} <ArrowRight className="rtl:rotate-180" />
                </Link>
              </Button>
              {data.secondaryCta ? (
                <Button asChild size="lg" variant="secondary" glow="hover">
                  <Link href={data.secondaryCta.href}>
                    <MessageCircle /> {data.secondaryCta.label}
                  </Link>
                </Button>
              ) : null}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/** Concentric rounded frames behind the text, blue at the centre fading to violet. */
function CtaRings() {
  return (
    <svg aria-hidden viewBox="0 0 1200 480" preserveAspectRatio="xMidYMid slice" fill="none" className="pointer-events-none absolute inset-0 size-full">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <rect key={i} x={300 - i * 74} y={120 - i * 50} width={600 + i * 148} height={240 + i * 100} rx={46 + i * 18} stroke={i < 3 ? "var(--accent)" : "var(--accent-3)"} strokeOpacity={0.3 - i * 0.045} />
      ))}
    </svg>
  );
}
