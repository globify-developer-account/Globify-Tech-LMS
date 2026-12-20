import { handle, jsonOk } from "@/lib/api/respond";
import { requireApiUser } from "@/server/api/principal";
import { posterFiles } from "@/config/course-posters";
import { getStudentCockpit } from "@/server/services/students";

export const dynamic = "force-dynamic";

/** GET /api/v1/student/dashboard — the whole student cockpit in one call. */
export const GET = handle(async (req) => {
  const user = await requireApiUser(req);
  const cockpit = await getStudentCockpit(user.id);
  const { current } = cockpit;
  return jsonOk({
    ...cockpit,
    current: current && { ...current, course: { ...current.course, poster: posterFiles(current.course.slug) } },
    // Like /student/live-classes: whether there is a meeting link, never the link.
    upcomingClasses: cockpit.upcomingClasses.map((c) => ({
      id: c.id,
      title: c.title,
      startsAt: c.startsAt,
      endsAt: c.endsAt,
      status: c.status,
      provider: c.provider,
      hasLink: !!c.meetingUrl,
      course: c.course,
      batch: c.batch,
      host: c.host,
    })),
  });
});
