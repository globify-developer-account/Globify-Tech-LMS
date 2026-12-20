import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlayCircle, Sparkles } from "lucide-react";
import { requireStudentProfile } from "@/server/auth/session";
import { liveClassForStudent } from "@/server/services/live-classes";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { LiveClassCard } from "@/components/lms/live-class-card";
import { JOIN_OPENS_MINUTES, classPhase } from "@/lib/live-classes";
import { enumLabel, epochMs } from "@/lib/utils";

export const metadata: Metadata = { title: "Live class" };
export const dynamic = "force-dynamic";

/** Why the Join link sent the student back here. */
const JOIN_ERRORS: Record<string, string> = {
  early: `It's too early to join. The room opens ${JOIN_OPENS_MINUTES} minutes before the class starts.`,
  ended: "This class has already ended.",
  cancelled: "This class was cancelled.",
  nolink: "Your teacher hasn't added the meeting link yet. Try again in a few minutes.",
  denied: "This class isn't part of your course or batch.",
};

export default async function LiveClassRoomPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const [{ id }, sp, { studentId }] = await Promise.all([params, searchParams, requireStudentProfile()]);
  const c = await liveClassForStudent(id, studentId);
  if (!c) notFound();
  const now = epochMs();
  const phase = classPhase(c, now);
  const attended = c.attendance.length > 0;
  const over = phase === "ended" || phase === "cancelled";
  const error = sp.error ? JOIN_ERRORS[sp.error] : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader breadcrumbs={[{ label: "Live classes", href: "/student/live-classes" }, { label: c.title }]} title={c.title} description={`${c.course.title}${c.batch ? ` · ${c.batch.name}` : ""}`} />
      {error ? <Alert variant="warning" title={error} /> : null}

      <LiveClassCard
        role="student"
        now={now}
        liveClass={{ id: c.id, title: c.title, startsAt: c.startsAt.toISOString(), endsAt: c.endsAt.toISOString(), status: c.status, hasLink: !!c.meetingUrl, course: c.course.title, batch: c.batch?.name, host: c.host?.name }}
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="flex flex-col gap-4 lg:col-span-7">
          {c.description ? (
            <div className="surface flex flex-col gap-2 p-5">
              <h2 className="text-label text-fg-subtle">About this class</h2>
              <p className="whitespace-pre-wrap text-body-sm text-fg">{c.description}</p>
            </div>
          ) : null}
          {over ? (
            <div className="surface flex flex-col gap-4 p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-label text-fg-subtle">After the class</h2>
                {phase === "cancelled" ? <Badge variant="danger">Cancelled</Badge> : attended ? <Badge variant="success">Attended</Badge> : <Badge>Missed</Badge>}
              </div>
              {c.recordings.length ? (
                <div className="flex flex-wrap gap-2">
                  {c.recordings.map((r) => (
                    <a key={r.id} href={r.media?.url ?? r.url ?? "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-border px-3.5 py-1.5 text-sm hover:bg-bg-muted">
                      <PlayCircle className="size-4" /> Watch recording
                    </a>
                  ))}
                </div>
              ) : phase === "ended" ? (
                <p className="text-body-sm text-fg-muted">No recording has been added for this class yet.</p>
              ) : null}
              {c.aiSummary ? (
                <div className="rounded-lg bg-bg-subtle p-3">
                  <p className="mb-1 inline-flex items-center gap-1.5 text-label text-fg-subtle"><Sparkles className="size-3.5 text-accent" /> AI summary</p>
                  <p className="whitespace-pre-wrap text-body-sm">{c.aiSummary}</p>
                </div>
              ) : null}
              {c.notes ? <p className="whitespace-pre-wrap text-body-sm text-fg-muted">{c.notes}</p> : null}
            </div>
          ) : null}
        </section>

        <aside className="lg:col-span-5">
          <div className="surface flex flex-col gap-3 p-5 text-body-sm">
            <h2 className="text-label text-fg-subtle">How it works</h2>
            <p className="text-fg-muted">
              The Join class button unlocks {JOIN_OPENS_MINUTES} minutes before the start. It opens the class in {c.provider === "MANUAL" ? "a new tab" : enumLabel(c.provider)} and marks you present.
            </p>
            {c.meetingPasscode ? (
              <p className="text-fg-muted">
                Passcode: <span className="font-mono text-fg">{c.meetingPasscode}</span>
              </p>
            ) : null}
            {attended && !over ? <p className="text-success">You are marked present for this class.</p> : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
