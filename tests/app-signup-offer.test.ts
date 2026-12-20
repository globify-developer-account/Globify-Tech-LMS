import { beforeEach, describe, expect, it, vi } from "vitest";

// The app sign-up offer: whoever creates their account in the mobile app while
// it runs gets one course free, in its next batch that still has room.

const settings = vi.hoisted(() => ({ values: {} as Record<string, unknown> }));
const db = vi.hoisted(() => ({
  course: { findFirst: vi.fn() },
  batch: { findMany: vi.fn() },
  user: { findUnique: vi.fn() },
  enrollment: { findUnique: vi.fn(), findFirst: vi.fn() },
  auditLog: { findFirst: vi.fn() },
}));
const enrollStudent = vi.hoisted(() => vi.fn());
const audit = vi.hoisted(() => vi.fn());
const principal = vi.hoisted(() => ({ getApiPrincipal: vi.fn() }));

vi.mock("@/server/services/settings", () => ({ getSetting: async (key: string) => settings.values[key] }));
vi.mock("@/server/db/prisma", () => ({ prisma: db }));
vi.mock("@/server/services/courses", () => ({ COURSE_CARD_SELECT: {} }));
vi.mock("@/server/services/enrollments", () => ({ enrollStudent }));
vi.mock("@/server/audit", () => ({ audit }));
vi.mock("@/server/api/principal", () => principal);

import { appSignupOfferState, grantAppSignupOffer, grantAppSignupOfferSafely, offerEnd } from "@/server/services/app-signup-offer";
import { GET } from "@/app/api/v1/offers/app-signup/route";

const NOW = new Date("2027-01-10T08:00:00Z");
const course = { id: "c-ai", slug: "ai-chatbot-course", title: "AI Chatbot Course", subtitle: null, shortDescription: null, level: "BEGINNER", mode: "ONLINE", durationWeeks: 4, price: 15000, discountPrice: null, currency: "PKR", ratingAvg: 0, ratingCount: 0, studentCount: 0, artwork: null, category: null, instructors: [], skills: [] };
const batch = (id: string, students: number, capacity = 2) => ({ id, code: id.toUpperCase(), name: `Weekend ${id}`, mode: "ONLINE", capacity, startDate: new Date("2027-01-16T10:00:00Z"), endDate: new Date("2027-02-07T12:00:00Z"), schedule: [{ dayOfWeek: 6, startTime: "15:00", endTime: "17:00" }, { dayOfWeek: 0, startTime: "15:00", endTime: "17:00" }], _count: { students } });

const running = (over: Record<string, unknown> = {}) => {
  settings.values = { "offers.appSignupEnabled": true, "offers.appSignupCourseSlug": "ai-chatbot-course", "offers.appSignupHeadline": "Sign up and get it free", "offers.appSignupDetails": "Weekend classes for one month", "offers.appSignupEndsOn": "", ...over };
};

beforeEach(() => {
  vi.clearAllMocks();
  running();
  db.course.findFirst.mockResolvedValue(course);
  db.batch.findMany.mockResolvedValue([batch("b1", 0)]);
  db.user.findUnique.mockResolvedValue({ createdAt: NOW, studentProfile: { id: "s1" } });
  db.enrollment.findUnique.mockResolvedValue(null);
  db.enrollment.findFirst.mockResolvedValue(null);
  db.auditLog.findFirst.mockResolvedValue(null);
  enrollStudent.mockResolvedValue({ id: "e1" });
});

describe("the offer's last day", () => {
  it("ends with the day in Pakistan, five hours before it ends in UTC", () => {
    expect(offerEnd("2027-01-31")?.toISOString()).toBe("2027-01-31T18:59:59.999Z");
  });

  it("refuses anything that is not a real YYYY-MM-DD day", () => {
    for (const bad of ["31-01-2027", "2027-1-31", "2027-02-31", "next month", "2027-13-01"]) expect(offerEnd(bad)).toBeNull();
  });
});

describe("whether the offer is running", () => {
  const reason = async (now = NOW) => {
    const state = await appSignupOfferState(now);
    return state.live ? "live" : state.reason;
  };

  it("is off until it is switched on and has a course", async () => {
    running({ "offers.appSignupEnabled": false });
    expect(await reason()).toBe("switched-off");
    running({ "offers.appSignupCourseSlug": "  " });
    expect(await reason()).toBe("no-course");
    expect(db.course.findFirst).not.toHaveBeenCalled();
  });

  it("stays off when the course is not published, and finds a slug typed with capitals", async () => {
    running({ "offers.appSignupCourseSlug": " AI-Chatbot-Course " });
    expect(await reason()).toBe("live");
    expect(db.course.findFirst.mock.calls[0]![0].where).toMatchObject({ slug: "ai-chatbot-course", status: "PUBLISHED", deletedAt: null });
    db.course.findFirst.mockResolvedValue(null);
    expect(await reason()).toBe("course-not-published");
  });

  it("runs through its last day in Pakistan and stops after it", async () => {
    running({ "offers.appSignupEndsOn": "2027-01-10" });
    expect(await reason(new Date("2027-01-10T18:30:00Z"))).toBe("live"); // 23:30 in Pakistan
    expect(await reason(new Date("2027-01-10T19:30:00Z"))).toBe("ended"); // 00:30 the next day
  });

  it("stays off rather than run forever when the last day can't be read", async () => {
    running({ "offers.appSignupEndsOn": "31/01/2027" });
    expect(await reason()).toBe("bad-end-date");
  });

  it("puts new sign-ups in the first batch that still has room", async () => {
    db.batch.findMany.mockResolvedValue([batch("b1", 2), batch("b2", 1)]);
    const state = await appSignupOfferState(NOW);
    expect(state.live && state.offer.batch).toMatchObject({ id: "b2", seatsLeft: 1 });
    db.batch.findMany.mockResolvedValue([batch("b1", 2)]);
    const full = await appSignupOfferState(NOW);
    expect(full.live && full.offer.batch).toBeNull();
  });
});

describe("giving the course", () => {
  it("enrols a new app sign-up in the batch, free, without paying out a referral", async () => {
    expect(await grantAppSignupOffer("u1", { now: NOW })).toEqual({ courseId: "c-ai", slug: "ai-chatbot-course", title: "AI Chatbot Course", batchId: "b1" });
    expect(enrollStudent).toHaveBeenCalledWith({ studentId: "s1", courseId: "c-ai", batchId: "b1", source: "DIRECT", referralReward: false });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ actorId: "u1", action: "offer.app_signup", entityId: "e1" }));
  });

  it("enrols without a batch when every batch is full", async () => {
    db.batch.findMany.mockResolvedValue([batch("b1", 2)]);
    expect(await grantAppSignupOffer("u1", { now: NOW })).toMatchObject({ batchId: null });
    expect(enrollStudent).toHaveBeenCalledWith(expect.objectContaining({ batchId: null }));
  });

  it("gives nothing while the offer is off, to someone who has the course, or to someone who is not a student", async () => {
    running({ "offers.appSignupEnabled": false });
    expect(await grantAppSignupOffer("u1", { now: NOW })).toBeNull();
    running();
    db.enrollment.findUnique.mockResolvedValue({ id: "e0" });
    expect(await grantAppSignupOffer("u1", { now: NOW })).toBeNull();
    db.enrollment.findUnique.mockResolvedValue(null);
    db.user.findUnique.mockResolvedValue({ createdAt: NOW, studentProfile: null });
    expect(await grantAppSignupOffer("u1", { now: NOW })).toBeNull();
    expect(enrollStudent).not.toHaveBeenCalled();
  });

  it("counts a Google sign-in as a sign-up only when the account is new", async () => {
    db.user.findUnique.mockResolvedValue({ createdAt: new Date(NOW.getTime() - 31 * 60_000), studentProfile: { id: "s1" } });
    expect(await grantAppSignupOffer("u1", { newAccountMinutes: 30, now: NOW })).toBeNull();
    db.user.findUnique.mockResolvedValue({ createdAt: new Date(NOW.getTime() - 5 * 60_000), studentProfile: { id: "s1" } });
    expect(await grantAppSignupOffer("u1", { newAccountMinutes: 30, now: NOW })).toMatchObject({ slug: "ai-chatbot-course" });
  });

  it("never fails the sign-up it is part of", async () => {
    enrollStudent.mockRejectedValue(new Error("database went away"));
    await expect(grantAppSignupOfferSafely("u1")).resolves.toBeNull();
  });
});

describe("GET /api/v1/offers/app-signup", () => {
  const body = async (res: Response) => ((await res.json()) as { data: Record<string, unknown> | null }).data;
  const req = new Request("http://localhost/api/v1/offers/app-signup");

  it("answers null while no offer runs", async () => {
    running({ "offers.appSignupEnabled": false });
    expect(await body(await GET(req, undefined))).toBeNull();
  });

  it("shows a guest the course, its poster-ready card and the weekend batch", async () => {
    principal.getApiPrincipal.mockResolvedValue(null);
    const data = await body(await GET(req, undefined));
    expect(data).toMatchObject({ headline: "Sign up and get it free", details: "Weekend classes for one month", endsOn: null, claimed: false, yourBatch: null, course: { slug: "ai-chatbot-course", price: 15000 }, batch: { id: "b1", seatsLeft: 2, schedule: [{ dayOfWeek: 6 }, { dayOfWeek: 0 }] } });
    expect(db.enrollment.findFirst).not.toHaveBeenCalled();
  });

  it("tells a student the offer gave the course to, and which batch's classes they attend", async () => {
    principal.getApiPrincipal.mockResolvedValue({ id: "u1" });
    const theirs = { id: "b9", code: "AI-W9", name: "Their weekend batch", mode: "LIVE_ONLINE", startDate: new Date("2027-01-02T06:00:00Z"), endDate: null, schedule: [{ dayOfWeek: 6, startTime: "11:00", endTime: "13:00" }] };
    db.enrollment.findFirst.mockResolvedValue({ id: "e1", batch: theirs });
    db.auditLog.findFirst.mockResolvedValue({ id: "a1" });
    // Their own batch, which need not be the one still open to new sign-ups.
    expect(await body(await GET(req, undefined))).toMatchObject({ claimed: true, batch: { id: "b1" }, yourBatch: { id: "b9", name: "Their weekend batch", schedule: [{ dayOfWeek: 6 }] } });
    expect(db.enrollment.findFirst.mock.calls[0]![0].where).toEqual({ courseId: "c-ai", student: { userId: "u1" } });
    expect(db.auditLog.findFirst.mock.calls[0]![0].where).toEqual({ entityType: "Enrollment", entityId: "e1", action: "offer.app_signup" });

    db.enrollment.findFirst.mockResolvedValue({ id: "e1", batch: null });
    expect(await body(await GET(req, undefined))).toMatchObject({ claimed: true, yourBatch: null });
  });

  it("does not call the course a gift for someone who has it another way, or not at all", async () => {
    principal.getApiPrincipal.mockResolvedValue({ id: "u1" });
    db.enrollment.findFirst.mockResolvedValue({ id: "e2", batch: { id: "b9", code: "AI-W9", name: "Paid batch", mode: "ON_CAMPUS", startDate: new Date("2027-01-02T06:00:00Z"), endDate: null, schedule: [] } });
    expect(await body(await GET(req, undefined))).toMatchObject({ claimed: false, yourBatch: null });
    db.enrollment.findFirst.mockResolvedValue(null);
    expect(await body(await GET(req, undefined))).toMatchObject({ claimed: false, yourBatch: null });
    expect(db.auditLog.findFirst).toHaveBeenCalledTimes(1);
  });
});
