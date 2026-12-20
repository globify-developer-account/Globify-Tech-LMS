import type { Metadata } from "next";
import Link from "next/link";
import { Video, PlayCircle, Sparkles } from "lucide-react";
import { requireStudentProfile } from "@/server/auth/session";
import { liveClassesForStudent } from "@/server/services/live-classes";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { LiveClassAction, LiveClassCard, type LiveClassSummary } from "@/components/lms/live-class-card";
import { classClock, classPhase, classTimeLabel } from "@/lib/live-classes";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { epochMs } from "@/lib/utils";

export const metadata: Metadata = { title: "Live classes" };
export const dynamic = "force-dynamic";

export default async function LiveClassesPage() {
  const { studentId } = await requireStudentProfile();
  const classes = await liveClassesForStudent(studentId);
  const now = epochMs();
  const phaseOf = (c: (typeof classes)[number]) => classPhase(c, now);
  const upcoming = classes.filter((c) => ["upcoming", "open", "live"].includes(phaseOf(c)));
  const past = classes.filter((c) => !upcoming.includes(c)).reverse();
  const summary = (c: (typeof classes)[number]): LiveClassSummary => ({ id: c.id, title: c.title, startsAt: c.startsAt.toISOString(), endsAt: c.endsAt.toISOString(), status: c.status, hasLink: !!c.meetingUrl, course: c.course.title, batch: c.batch?.name, host: c.host?.name });
  const [next, ...later] = upcoming;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Live classes" description="Join your classes here, catch up on recordings and read the AI summary if you missed one." />
      {next ? <LiveClassCard role="student" now={now} liveClass={summary(next)} detailsHref={`/student/live-classes/${next.id}`} /> : null}
      <section className="flex flex-col gap-3">
        <h2 className="text-label text-fg-subtle">{next ? "After that" : "Upcoming"}</h2>
        {later.length ? (
          <ul className="surface divide-y divide-border">
            {later.map((c) => {
              return (
                <li key={c.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent"><Video className="size-5" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium"><Link href={`/student/live-classes/${c.id}`} className="hover:underline">{c.title}</Link></p>
                    <p className="text-caption text-fg-muted">{c.course.title}{c.batch ? ` · ${c.batch.name}` : ""} · {classTimeLabel(c.startsAt)} – {classClock(c.endsAt)}{c.host ? ` · ${c.host.name}` : ""}</p>
                  </div>
                  <LiveClassAction role="student" now={now} liveClass={summary(c)} size="sm" />
                </li>
              );
            })}
          </ul>
        ) : next ? (
          <p className="text-body-sm text-fg-subtle">Nothing else is scheduled yet.</p>
        ) : (
          <EmptyState compact icon={<Video />} title="No upcoming live classes." description="When your teacher schedules a class it shows up here, and you get a reminder 30 minutes before it starts." />
        )}
      </section>
      {past.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-label text-fg-subtle">Past sessions</h2>
          <Accordion type="multiple" className="surface divide-y divide-border px-4">
            {past.map((c) => (
              <AccordionItem key={c.id} value={c.id}>
                <AccordionTrigger>
                  <span className="flex min-w-0 flex-1 items-center gap-3 pe-3">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{c.title}</span>
                      <span className="block text-caption font-normal text-fg-muted">{c.course.title} · {classTimeLabel(c.startsAt)}</span>
                    </span>
                    {c.status === "CANCELLED" ? <Badge variant="danger">Cancelled</Badge> : c.attendance.length ? <Badge variant="success">Attended</Badge> : <Badge>Missed</Badge>}
                  </span>
                </AccordionTrigger>
                <AccordionContent className="flex flex-col gap-3">
                  {c.recordings.length ? (
                    <div className="flex flex-wrap gap-2">
                      {c.recordings.map((r) => (
                        <a key={r.id} href={r.media?.url ?? r.url ?? "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm hover:border-accent hover:text-accent">
                          <PlayCircle className="size-4" /> Watch recording
                        </a>
                      ))}
                    </div>
                  ) : (
                    <p className="text-caption text-fg-subtle">No recording was added for this session.</p>
                  )}
                  {c.aiSummary ? (
                    <div className="rounded-lg bg-bg-subtle p-3">
                      <p className="mb-1 inline-flex items-center gap-1.5 text-label text-fg-subtle"><Sparkles className="size-3.5 text-accent" /> AI summary</p>
                      <p className="whitespace-pre-wrap text-body-sm">{c.aiSummary}</p>
                    </div>
                  ) : null}
                  {c.notes ? <p className="whitespace-pre-wrap text-body-sm text-fg-muted">{c.notes}</p> : null}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
      ) : null}
    </div>
  );
}
