import { z } from "zod";
import { handle, jsonOk, readJson } from "@/lib/api/respond";
import { requireApiUser } from "@/server/api/principal";
import { prisma } from "@/server/db/prisma";
import { AppError } from "@/server/errors";
import { JOIN_OPENS_MINUTES, canJoin, classPhase } from "@/lib/live-classes";
import { joinLiveClass, liveClassForStudent, liveClassesForStudent } from "@/server/services/live-classes";

export const dynamic = "force-dynamic";

async function studentId(userId: string) {
  const s = await prisma.studentProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!s) throw AppError.forbidden("Only students can use this endpoint.");
  return s.id;
}

/**
 * GET /api/v1/student/live-classes — this student's live classes, oldest first.
 * The meeting link stays on the server (`hasLink` says whether there is one);
 * joining with POST returns it.
 */
export const GET = handle(async (req) => {
  const user = await requireApiUser(req);
  const classes = await liveClassesForStudent(await studentId(user.id));
  return jsonOk(
    classes.map((c) => {
      const recordings = c.recordings.flatMap((r) => {
        const url = r.media?.url ?? r.url;
        return url ? [{ id: r.id, url }] : [];
      });
      return {
        id: c.id,
        title: c.title,
        description: c.description,
        startsAt: c.startsAt,
        endsAt: c.endsAt,
        status: c.status,
        provider: c.provider,
        hasLink: !!c.meetingUrl,
        passcode: c.meetingPasscode,
        course: c.course,
        batch: c.batch,
        host: c.host,
        attended: c.attendance.length > 0,
        recordings,
        // App versions up to 1.0.11 read a single recording from here.
        recordingUrl: recordings[0]?.url ?? null,
        aiSummary: c.aiSummary,
        notes: c.notes,
      };
    }),
  );
});

/**
 * POST /api/v1/student/live-classes — join one class: marks the student
 * present and returns the meeting link. Same rule as the website's Join
 * button: only from 15 minutes before the start until the class ends.
 */
export const POST = handle(async (req) => {
  const user = await requireApiUser(req);
  const id = await studentId(user.id);
  const { liveClassId } = z.object({ liveClassId: z.string().uuid() }).parse(await readJson(req));
  const liveClass = await liveClassForStudent(liveClassId, id);
  if (!liveClass) throw AppError.notFound("Live class");
  const phase = classPhase(liveClass, Date.now());
  if (!canJoin(phase)) {
    throw AppError.validation(
      phase === "upcoming" ? `It's too early to join. The room opens ${JOIN_OPENS_MINUTES} minutes before the class starts.` : phase === "cancelled" ? "This class was cancelled." : "This class has already ended.",
    );
  }
  return jsonOk(await joinLiveClass(liveClassId, id));
});
