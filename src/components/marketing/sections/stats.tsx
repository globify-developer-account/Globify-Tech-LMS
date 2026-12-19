import { CountUp, Reveal, RevealGroup, RevealItem } from "../motion";

export interface StatsData {
  title?: string;
  items: Array<{ value: string; label: string; hint?: string }>;
}

export function StatsSection({ data }: { data: StatsData }) {
  return (
    <section className="relative overflow-hidden border-y border-border bg-bg-subtle py-16 md:py-20">
      <div className="glow-brand pointer-events-none absolute inset-0" aria-hidden />
      <div className="container-x relative">
        {data.title ? (
          <Reveal className="mb-10">
            <p className="eyebrow">{data.title}</p>
          </Reveal>
        ) : null}
        <RevealGroup className="grid grid-cols-2 gap-y-10 md:grid-cols-4">
          {data.items.map((s) => (
            <RevealItem key={s.label} className="flex flex-col gap-2 pe-4 md:border-s md:border-border md:ps-8 md:first:border-s-0 md:first:ps-0">
              <span className="text-[clamp(2.5rem,5vw,4.25rem)] leading-none font-extrabold tracking-tighter text-fg">
                <CountUp value={s.value} />
              </span>
              <span className="text-sm font-medium text-fg">{s.label}</span>
              {s.hint ? <span className="text-caption text-fg-subtle">{s.hint}</span> : null}
            </RevealItem>
          ))}
        </RevealGroup>
      </div>
    </section>
  );
}
