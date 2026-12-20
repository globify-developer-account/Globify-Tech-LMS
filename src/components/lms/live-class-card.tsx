"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Video, CalendarClock, ExternalLink } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { JOIN_OPENS_MINUTES, classClock, classDay, classPhase, durationLabel, joinOpensAt, type ClassPhase } from "@/lib/live-classes";
import { cn } from "@/lib/utils";

/** What the screens need to know about a class. Dates travel as ISO strings. */
export interface LiveClassSummary {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  status: string;
  /** Whether a meeting link exists. The link itself stays on the server. */
  hasLink: boolean;
  course: string;
  batch?: string | null;
  host?: string | null;
  /** For teachers: how many students the class is for. */
  students?: number | null;
}

type Role = "student" | "teacher";

/** Further away than this, the hint names the rule instead of a clock time that would need its day. */
const SAME_DAY_MS = 12 * 60 * 60 * 1000;

/**
 * The current time, kept in step with the server's clock (a phone with the
 * wrong time would otherwise unlock Join early or never). `serverNow` is the
 * server's time when the page was rendered.
 */
function useClassClock(serverNow: number): number {
  const [now, setNow] = React.useState(serverNow);
  React.useEffect(() => {
    const skew = serverNow - Date.now();
    const sync = () => setNow(Date.now() + skew);
    const timer = setInterval(sync, 15_000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [serverNow]);
  return now;
}

/** Reloads the page's data when a class moves on (join unlocks, class starts, class ends). */
function useRefreshOnPhaseChange(phase: ClassPhase) {
  const router = useRouter();
  const previous = React.useRef(phase);
  React.useEffect(() => {
    if (previous.current === phase) return;
    previous.current = phase;
    router.refresh();
  }, [phase, router]);
}

/** The one thing to do about a class right now: join it, start it, or wait. */
export function LiveClassAction({ liveClass, role, now: serverNow, size = "md", className }: { liveClass: LiveClassSummary; role: Role; now: number; size?: ButtonProps["size"]; className?: string }) {
  const now = useClassClock(serverNow);
  const phase = classPhase(liveClass, now);
  useRefreshOnPhaseChange(phase);
  const hint = (text: string) => <span className={cn("text-caption text-fg-subtle", className)}>{text}</span>;

  if (phase === "cancelled") return hint("Cancelled");
  if (phase === "ended") return hint("This class has ended");

  if (role === "teacher") {
    if (!liveClass.hasLink) return hint("No meeting link yet. Add one in Details.");
    return (
      <Button asChild size={size} variant={phase === "upcoming" ? "secondary" : "primary"} className={className}>
        <a href={`/instructor/live-classes/${liveClass.id}/start`} target="_blank" rel="noopener">
          <Video /> {phase === "live" ? "Open class" : "Start class"}
        </a>
      </Button>
    );
  }

  if (phase === "upcoming") {
    const opens = joinOpensAt(liveClass.startsAt);
    return hint(opens.getTime() - now > SAME_DAY_MS ? `Join opens ${JOIN_OPENS_MINUTES} minutes before the start` : `Join opens at ${classClock(opens)}`);
  }
  if (!liveClass.hasLink) return hint("Your teacher hasn't added the meeting link yet");
  return (
    <Button asChild size={size} className={className}>
      <a href={`/student/live-classes/${liveClass.id}/join`} target="_blank" rel="noopener">
        <Video /> Join class <ExternalLink className="opacity-70" />
      </a>
    </Button>
  );
}

const PHASE_LABEL: Record<ClassPhase, string> = { upcoming: "Next live class", open: "Starting soon", live: "Live now", ended: "Ended", cancelled: "Cancelled" };

/**
 * The next class, front and centre on a dashboard: what it is, when it is,
 * a countdown and the button to get in.
 */
export function LiveClassCard({ liveClass, role, now: serverNow, detailsHref, className }: { liveClass: LiveClassSummary; role: Role; now: number; detailsHref?: string; className?: string }) {
  const now = useClassClock(serverNow);
  const phase = classPhase(liveClass, now);
  const starts = new Date(liveClass.startsAt).getTime();
  const ends = new Date(liveClass.endsAt).getTime();
  const live = phase === "live";
  const waiting = phase === "upcoming" || phase === "open";
  const meta = [liveClass.course, liveClass.batch, role === "student" && liveClass.host ? `with ${liveClass.host}` : null, role === "teacher" && liveClass.students != null ? `${liveClass.students} student${liveClass.students === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ");

  return (
    <section aria-label={PHASE_LABEL[phase]} className={cn("surface-raised relative overflow-hidden", live && "border-success/40", className)}>
      {live || phase === "open" ? <div className="glow-brand pointer-events-none absolute inset-0 opacity-60" aria-hidden /> : null}
      <div className="relative flex flex-col gap-5 p-5 sm:p-6 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <p className={cn("inline-flex items-center gap-2 text-label", live ? "text-success" : "text-accent")}>
            {live ? (
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full rounded-full bg-success opacity-75 motion-safe:animate-ping" />
                <span className="relative inline-flex size-2 rounded-full bg-success" />
              </span>
            ) : (
              <CalendarClock className="size-3.5" />
            )}
            {PHASE_LABEL[phase]}
          </p>
          <h2 className="text-h3 text-fg">{detailsHref ? <Link href={detailsHref} className="hover:underline">{liveClass.title}</Link> : liveClass.title}</h2>
          <p className="text-body-sm text-fg-muted">{meta}</p>
          <p className="text-body-sm text-fg">
            {classDay(liveClass.startsAt)} · {classClock(liveClass.startsAt)} – {classClock(liveClass.endsAt)}
          </p>
        </div>
        <div className="flex shrink-0 flex-col gap-3 md:items-end md:text-end">
          {waiting ? (
            <div>
              <p className="text-caption text-fg-muted">Starts in</p>
              <p className="text-h2 tabular-nums text-fg">{durationLabel(starts - now)}</p>
            </div>
          ) : live ? (
            <div>
              <p className="text-caption text-fg-muted">In session</p>
              <p className="text-h2 tabular-nums text-fg">{now < ends ? `${durationLabel(ends - now)} left` : "Running over"}</p>
            </div>
          ) : null}
          <LiveClassAction liveClass={liveClass} role={role} now={serverNow} size="lg" />
        </div>
      </div>
    </section>
  );
}
