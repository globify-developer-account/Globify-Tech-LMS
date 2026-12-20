import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// /sign-in?next=… sends someone who is already signed in straight on to `next`.
// That must never be a way to send them to another site.

const jwt = vi.hoisted(() => ({ getToken: vi.fn() }));
vi.mock("next-auth/jwt", () => jwt);

import proxy from "@/proxy";
import { sameSitePath } from "@/lib/same-site-path";

const SITE = "https://globifytech.com";
/** Every one of these was sent on to evil.com, or would not be a page here at all. */
const ELSEWHERE = [
  "//evil.com",
  "///evil.com",
  "/\\evil.com",
  "/\\\\evil.com",
  "/\t/evil.com",
  "/\n/evil.com",
  "/\r\\evil.com",
  // The path these come to is "//evil.com", which is another host the next time it is read.
  "/.//evil.com",
  "/..//evil.com",
  "/x/..//evil.com",
  "/%2e//evil.com",
  "/.\\/evil.com",
  "/./\\evil.com",
  "https://evil.com",
  "\\\\evil.com",
  " //evil.com",
  "javascript:alert(1)",
  "student/dashboard",
];

/** Where a visit to /sign-in ends up, or null when the page is simply shown. */
const landing = async (next?: string, page = "/sign-in") => {
  const res = await proxy(new NextRequest(`${SITE}${page}${next === undefined ? "" : `?next=${encodeURIComponent(next)}`}`));
  return res.headers.get("location");
};

beforeEach(() => vi.clearAllMocks());

describe("sameSitePath", () => {
  it("hands on addresses on this site", () => {
    for (const path of ["/", "/student/dashboard", "/courses/ai-agents?ref=friend#fees", "/@handle", "/a//b", "/programs/growth/", "/%2Fevil.com", "/%5Cevil.com"]) expect(sameSitePath(path), path).toBe(path);
  });

  it("hands on the address as a browser reads it, not as it was typed", () => {
    expect(sameSitePath("/a/./b/../c?x=1#y")).toBe("/a/c?x=1#y");
    expect(sameSitePath("/student\\courses")).toBe("/student/courses");
    expect(sameSitePath("/stu\tdent")).toBe("/student");
  });

  it("refuses anything that leads elsewhere, however it is spelt", () => {
    for (const path of [null, undefined, "", ...ELSEWHERE]) expect(sameSitePath(path), JSON.stringify(path)).toBeNull();
  });
});

describe("a signed-in visit to the sign-in page", () => {
  beforeEach(() => jwt.getToken.mockResolvedValue({ roles: ["STUDENT"] }));

  it("goes to the person's own home when no page was asked for", async () => {
    expect(await landing()).toBe(`${SITE}/student/dashboard`);
    expect(await landing(undefined, "/sign-up")).toBe(`${SITE}/student/dashboard`);
  });

  it("goes on to the page that was asked for", async () => {
    expect(await landing("/student/courses?tab=live")).toBe(`${SITE}/student/courses?tab=live`);
  });

  it("never leaves the site", async () => {
    for (const next of ELSEWHERE) expect(await landing(next), JSON.stringify(next)).toBe(`${SITE}/student/dashboard`);
  });
});

describe("a signed-out visit to the sign-in page", () => {
  it("shows the page, whatever `next` says", async () => {
    jwt.getToken.mockResolvedValue(null);
    expect(await landing("//evil.com")).toBeNull();
  });
});
