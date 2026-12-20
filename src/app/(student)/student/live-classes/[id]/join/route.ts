import { NextResponse } from "next/server";
import { getSession, getStudentProfileId } from "@/server/auth/session";
import { prisma } from "@/server/db/prisma";
import { AppError } from "@/server/errors";
import { joinLiveClass } from "@/server/services/live-classes";
import { canJoin, classPhase } from "@/lib/live-classes";
import { absoluteUrl } from "@/lib/utils";

export const dynamic = "force-dynamic";

/**
 * GET /student/live-classes/:id/join — the Join class button.
 *
 * A plain link, not a button that opens a window from script: browsers block
 * those on phones. It checks the student may attend, records that they joined
 * (which marks them present) and sends them on to the meeting. Anything that
 * stops it lands back on the class page with the reason.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const room = `/student/live-classes/${id}`;
  const back = (reason: string) => NextResponse.redirect(absoluteUrl(`${room}?error=${reason}`));

  const user = await getSession();
  if (!user) return NextResponse.redirect(absoluteUrl(`/sign-in?next=${encodeURIComponent(room)}`));
  const studentId = await getStudentProfileId(user.id);
  if (!studentId) return NextResponse.redirect(absoluteUrl("/403"));

  const lc = await prisma.liveClass.findUnique({ where: { id }, select: { startsAt: true, endsAt: true, status: true } });
  if (!lc) return NextResponse.redirect(absoluteUrl("/student/live-classes"));
  const phase = classPhase(lc, Date.now());
  if (!canJoin(phase)) return back(phase === "upcoming" ? "early" : phase);

  try {
    return NextResponse.redirect(await joinLiveClass(id, studentId));
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return back(error.code === "UNAVAILABLE" ? "nolink" : error.code === "FORBIDDEN" ? "denied" : "cancelled");
  }
}
