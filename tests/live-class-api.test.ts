import { beforeEach, describe, expect, it, vi } from "vitest";

// The mobile app's Join button. Joining marks the student present, so the
// server has to hold the line on when a class can be joined.

const services = vi.hoisted(() => ({ joinLiveClass: vi.fn(async () => "https://meet.google.com/abc-defg-hij"), liveClassForStudent: vi.fn(), liveClassesForStudent: vi.fn() }));
vi.mock("@/server/services/live-classes", () => services);
vi.mock("@/server/api/principal", () => ({ requireApiUser: async () => ({ id: "u-1" }) }));
vi.mock("@/server/db/prisma", () => ({ prisma: { studentProfile: { findUnique: async () => ({ id: "s-1" }) } } }));

import { GET, POST } from "@/app/api/v1/student/live-classes/route";

const MIN = 60_000;
const ID = "3f0e8f43-7f5e-4e0e-9d0a-1f2b3c4d5e6f";
const classStartingIn = (minutes: number, status = "SCHEDULED") => ({ id: ID, startsAt: new Date(Date.now() + minutes * MIN), endsAt: new Date(Date.now() + (minutes + 60) * MIN), status });
const join = async () => {
  const res = await POST(new Request("http://localhost/api/v1/student/live-classes", { method: "POST", body: JSON.stringify({ liveClassId: ID }) }), undefined);
  return { status: res.status, body: (await res.json()) as { data?: string; error?: { message: string } } };
};

beforeEach(() => vi.clearAllMocks());

describe("joining a live class from the app", () => {
  it("refuses before the room opens, and does not mark attendance", async () => {
    services.liveClassForStudent.mockResolvedValue(classStartingIn(16));
    const { status, body } = await join();
    expect(status).toBe(422);
    expect(body.error?.message).toContain("15 minutes before");
    expect(services.joinLiveClass).not.toHaveBeenCalled();
  });

  it("opens from 15 minutes before the start until the end", async () => {
    for (const minutes of [14, 0, -59]) {
      services.liveClassForStudent.mockResolvedValue(classStartingIn(minutes));
      expect(await join()).toEqual({ status: 200, body: { data: "https://meet.google.com/abc-defg-hij" } });
    }
  });

  it("refuses classes that are over, cancelled or not this student's", async () => {
    for (const c of [classStartingIn(-61), classStartingIn(5, "COMPLETED"), classStartingIn(5, "CANCELLED")]) {
      services.liveClassForStudent.mockResolvedValue(c);
      expect((await join()).status).toBe(422);
    }
    services.liveClassForStudent.mockResolvedValue(null);
    expect((await join()).status).toBe(404);
    expect(services.joinLiveClass).not.toHaveBeenCalled();
  });

  it("lists classes without giving the meeting link away", async () => {
    services.liveClassesForStudent.mockResolvedValue([
      { ...classStartingIn(60), title: "React", description: null, provider: "GOOGLE_MEET", meetingUrl: "https://meet.google.com/abc-defg-hij", meetingPasscode: null, course: { id: "c", title: "Web" }, batch: null, host: null, attendance: [], recordings: [{ id: "r1", url: null, media: { url: "/rec.mp4" } }, { id: "r2", url: null, media: null }], aiSummary: null, notes: null },
    ]);
    const text = await (await GET(new Request("http://localhost/api/v1/student/live-classes"), undefined)).text();
    expect(text).not.toContain("meet.google.com");
    expect(JSON.parse(text).data[0]).toMatchObject({ hasLink: true, attended: false, recordings: [{ id: "r1", url: "/rec.mp4" }] });
  });
});
