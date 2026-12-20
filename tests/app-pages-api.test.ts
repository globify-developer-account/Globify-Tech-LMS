import { beforeEach, describe, expect, it, vi } from "vitest";

// What the mobile app shows before anyone signs in: About us and Our programs.

const cms = vi.hoisted(() => ({ getPublishedPage: vi.fn(), getPublicInstructors: vi.fn(), getFaqs: vi.fn(), getPublishedPrograms: vi.fn(), getPublishedProgramBySlug: vi.fn() }));
vi.mock("@/server/services/cms", () => cms);

import { GET as about } from "@/app/api/v1/about/route";
import { GET as programs } from "@/app/api/v1/programs/route";
import { GET as program } from "@/app/api/v1/programs/[slug]/route";

const req = new Request("http://localhost/api/v1");
const data = async (res: Response) => ((await res.json()) as { data: never }).data as never;

beforeEach(() => vi.clearAllMocks());

describe("GET /api/v1/about", () => {
  it("sends the built-in page while the CMS has none", async () => {
    cms.getPublishedPage.mockResolvedValue(null);
    const body = (await data(await about(req, undefined))) as { hero: { title: string } | null; sections: Array<{ type: string }>; contact: { email: string } };
    expect(body.hero?.title).toContain("serious institute");
    expect(body.sections.map((s) => s.type)).toEqual(["STATS", "FEATURES", "TIMELINE", "CTA"]);
    expect(body.contact.email).toContain("@");
  });

  it("follows the CMS page in order, resolves instructors and leaves out what the app can't show", async () => {
    cms.getPublishedPage.mockResolvedValue({
      sections: [
        { id: "a", type: "TEXT", data: { title: "Our story", body: "<p>Hello</p>" } },
        { id: "b", type: "GALLERY", data: { mediaIds: ["x"] } },
        { id: "c", type: "INSTRUCTOR_GRID", data: { title: "The people who teach", limit: 2, featuredOnly: false } },
      ],
    });
    cms.getPublicInstructors.mockResolvedValue([{ id: "i1", slug: "zeeshan", title: "Head of AI", expertise: ["a", "b", "c", "d"], user: { name: "Zeeshan", avatar: null, email: "private@example.com" }, courses: [{ course: { status: "PUBLISHED" } }, { course: { status: "DRAFT" } }] }]);
    const body = (await data(await about(req, undefined))) as { hero: unknown; sections: Array<{ type: string; items?: unknown[] }> };
    expect(body.hero).toBeNull();
    expect(body.sections.map((s) => s.type)).toEqual(["TEXT", "INSTRUCTOR_GRID"]);
    expect(cms.getPublicInstructors).toHaveBeenCalledWith(2, false);
    expect(body.sections[1]!.items).toEqual([{ id: "i1", slug: "zeeshan", name: "Zeeshan", title: "Head of AI", avatar: null, expertise: ["a", "b", "c"], courseCount: 1 }]);
  });
});

describe("GET /api/v1/programs", () => {
  it("lists programs with the posters of their courses", async () => {
    cms.getPublishedPrograms.mockResolvedValue([{ id: "p1", slug: "growth", title: "Growth", subtitle: null, outcomes: ["Run ads"], durationWeeks: 24, price: null, currency: "PKR", artwork: null, courses: [{ course: { slug: "digital-marketing-mastery", title: "Digital Marketing", category: { artworkKey: "marketing" } } }] }]);
    const body = (await data(await programs(req, undefined))) as Array<Record<string, unknown>>;
    expect(body[0]).toMatchObject({ slug: "growth", price: null, artworkKey: "marketing", courses: [{ slug: "digital-marketing-mastery", poster: { small: "/courses/advanced-digital-marketing-sm.webp" } }] });
  });

  it("answers 404 for a program that isn't published", async () => {
    cms.getPublishedProgramBySlug.mockResolvedValue(null);
    expect((await program(req, { params: Promise.resolve({ slug: "nope" }) })).status).toBe(404);
  });
});
