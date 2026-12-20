import type { Metadata } from "next";
import { Video } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { instructorScope } from "@/server/services/instructor-scope";
import { classRemindersSent, liveClassesForInstructor } from "@/server/services/live-classes";
import { prisma } from "@/server/db/prisma";
import { env } from "@/config/env";
import { googleMeetConnection } from "@/server/providers/live-class/google-meet";
import { PageHeader } from "@/components/layout/page-header";
import { Badge, statusVariant } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Alert } from "@/components/ui/alert";
import { LiveClassAction } from "@/components/lms/live-class-card";
import { classClock, classPhase, classTimeLabel } from "@/lib/live-classes";
import { ScheduleLiveClassDialog, LiveClassActions } from "@/components/studio/live-class-forms";
import { enumLabel, epochMs } from "@/lib/utils";

export const metadata: Metadata = { title: "Live classes" };
export const dynamic = "force-dynamic";

/** Why the Start class link sent the teacher back here. */
const START_ERRORS: Record<string, string> = {
  nolink: "That class has no meeting link yet. Open Details and add one, or schedule it again with Google Meet.",
  cancelled: "That class was cancelled.",
  denied: "That class belongs to a course you don't teach.",
  missing: "That class no longer exists.",
};

export default async function InstructorLiveClassesPage({ searchParams }: { searchParams: Promise<{ new?: string; batch?: string; error?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireUser()]);
  const scope = await instructorScope(user);
  const [classes, courses, batches, meet] = await Promise.all([
    liveClassesForInstructor(scope.instructorId, scope.bypass),
    prisma.course.findMany({ where: { deletedAt: null, ...scope.courseWhere }, orderBy: { title: "asc" }, select: { id: true, title: true } }),
    prisma.batch.findMany({ where: { deletedAt: null, status: { in: ["PLANNED", "OPEN", "RUNNING"] }, course: scope.courseWhere }, select: { id: true, name: true, courseId: true } }),
    googleMeetConnection(),
  ]);
  const reminded = await classRemindersSent(classes);
  const now = epochMs();
  // A class nobody ended moves to Past once its time is over.
  const isUpcoming = (c: (typeof classes)[number]) => ["upcoming", "open", "live"].includes(classPhase(c, now));
  const upcoming = classes.filter(isUpcoming).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const past = classes.filter((c) => !isUpcoming(c));
  // The badge follows the clock: a class nobody closed reads "Ended", not "Scheduled".
  const badge = (c: (typeof classes)[number]) => {
    const phase = classPhase(c, now);
    if (phase === "live") return <Badge variant={statusVariant("LIVE")}>Live</Badge>;
    if (phase === "ended" && c.status !== "COMPLETED") return <Badge>Ended</Badge>;
    return <Badge variant={statusVariant(c.status)}>{enumLabel(c.status)}</Badge>;
  };
  const row = (c: (typeof classes)[number]) => (
    <li key={c.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent"><Video className="size-4" /></span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{c.title}</p>
        <p className="text-caption text-fg-muted">{c.course.title}{c.batch ? ` · ${c.batch.name} (${c.batch._count.students} students)` : " · all students"} · {classTimeLabel(c.startsAt)} – {classClock(c.endsAt)} · {enumLabel(c.provider)}{c.meetingUrl ? "" : " · no link yet"} · {c._count.attendance} joined{reminded.has(c.id) ? ` · reminder sent ${classClock(reminded.get(c.id)!)}` : ""}</p>
      </div>
      {badge(c)}
      {isUpcoming(c) ? <LiveClassAction role="teacher" now={now} size="sm" liveClass={{ id: c.id, title: c.title, startsAt: c.startsAt.toISOString(), endsAt: c.endsAt.toISOString(), status: c.status, hasLink: !!c.meetingUrl, course: c.course.title }} /> : null}
      <LiveClassActions liveClass={{ id: c.id, status: c.status, notes: c.notes, hasRecording: c.recordings.length > 0 }} />
    </li>
  );
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Live classes" description="Schedule sessions, share links, attach recordings and let AI summarise." actions={<ScheduleLiveClassDialog courses={courses} batches={batches} defaultOpen={sp.new === "1"} defaultBatchId={sp.batch} liveDriver={env().LIVE_CLASS_DRIVER} meetConnected={!!meet} />} />
      {sp.error && START_ERRORS[sp.error] ? <Alert variant="warning" title={START_ERRORS[sp.error]} /> : null}
      {!meet ? (
        <Alert variant="info" title="Google Meet isn't connected">
          Until an admin connects a Google account in Admin → Settings, paste a meeting link when you schedule a class. Once it is connected, the Meet link is created for you.
        </Alert>
      ) : null}
      <section className="flex flex-col gap-2">
        <h2 className="text-label text-fg-subtle">Upcoming</h2>
        {upcoming.length ? <ul className="surface divide-y divide-border">{upcoming.map(row)}</ul> : <EmptyState compact icon={<Video />} title="Nothing scheduled." />}
      </section>
      {past.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-label text-fg-subtle">Past</h2>
          <ul className="surface divide-y divide-border">{past.slice(0, 30).map(row)}</ul>
        </section>
      ) : null}
    </div>
  );
}
