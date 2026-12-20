import { handle, jsonOk } from "@/lib/api/respond";
import { getApiPrincipal } from "@/server/api/principal";
import { courseCardJson } from "@/server/api/course-card";
import { getAppSignupOffer, offerCourseOf, type OfferClasses } from "@/server/services/app-signup-offer";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/offers/app-signup — the course people get free for creating
 * their account in the mobile app, or `null` while no offer is running.
 * Public. `batch` is the one a new sign-up joins. With a session, `claimed`
 * says whether the offer gave this person the course and `yourBatch` is the
 * batch whose classes they then attend (null until they are placed in one).
 */
const classes = (b: OfferClasses) => ({ id: b.id, code: b.code, name: b.name, mode: b.mode, startDate: b.startDate, endDate: b.endDate, schedule: b.schedule });

export const GET = handle(async (req) => {
  const offer = await getAppSignupOffer();
  if (!offer) return jsonOk(null);
  const user = await getApiPrincipal(req);
  const mine = user ? await offerCourseOf(user.id, offer.course.id) : null;
  const gift = mine?.fromOffer ? mine : null;
  const { batch } = offer;
  return jsonOk({
    headline: offer.headline,
    details: offer.details,
    endsOn: offer.endsOn,
    course: courseCardJson(offer.course),
    batch: batch && { ...classes(batch), seatsLeft: batch.seatsLeft },
    claimed: !!gift,
    yourBatch: gift?.batch ? classes(gift.batch) : null,
  });
});
