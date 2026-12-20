import { NextResponse } from "next/server";
import { getSession } from "@/server/auth/session";
import { prisma } from "@/server/db/prisma";
import { AppError } from "@/server/errors";
import { instructorScope } from "@/server/services/instructor-scope";
import { startLiveClass } from "@/server/services/live-classes";
import { can } from "@/lib/rbac";
import { absoluteUrl } from "@/lib/utils";

export const dynamic = "force-dynamic";

/**
 * GET /instructor/live-classes/:id/start — the Start class button.
 *
 * Opens the meeting room for the teacher and, close to class time, marks the
 * class live so students can join. A plain link for the same reason as the
 * students' Join button.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const back = (reason: string) => NextResponse.redirect(absoluteUrl(`/instructor/live-classes?error=${reason}`));

  const user = await getSession();
  if (!user) return NextResponse.redirect(absoluteUrl(`/sign-in?next=${encodeURIComponent("/instructor/live-classes")}`));
  if (!can(user, "liveclasses.manage")) return NextResponse.redirect(absoluteUrl("/403"));

  const lc = await prisma.liveClass.findUnique({ where: { id }, select: { courseId: true } });
  if (!lc) return back("missing");
  try {
    const scope = await instructorScope(user);
    await scope.assertCourse(lc.courseId);
    return NextResponse.redirect(await startLiveClass(id));
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return back(error.code === "UNAVAILABLE" ? "nolink" : error.code === "FORBIDDEN" ? "denied" : "cancelled");
  }
}
