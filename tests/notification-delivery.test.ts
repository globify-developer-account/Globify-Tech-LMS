import { beforeEach, describe, expect, it, vi } from "vitest";

// What actually leaves the building for a queued notification: the WhatsApp
// template payload and the button in the email.

const db = vi.hoisted(() => ({
  notification: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
  notificationTemplate: { findMany: vi.fn() },
  user: { findUnique: vi.fn() },
}));
const whatsapp = vi.hoisted(() => ({ send: vi.fn<(message: unknown) => Promise<{ id: string }>>(async () => ({ id: "wamid.1" })) }));
const email = vi.hoisted(() => ({ send: vi.fn<(message: { html: string; text: string }) => Promise<{ id: string }>>(async () => ({ id: "email-1" })) }));
const enqueue = vi.hoisted(() => vi.fn<(name: string, payload: unknown, opts?: { delayMs?: number }) => Promise<undefined>>(async () => undefined));

vi.mock("@/server/db/prisma", () => ({ prisma: db }));
vi.mock("@/server/jobs", () => ({ enqueue }));
vi.mock("@/server/providers/whatsapp", () => ({ whatsappProvider: () => whatsapp, normalizePhone: (v: string) => v.replace(/[^0-9]/g, "") }));
vi.mock("@/server/providers/email", () => ({ emailProvider: () => email, emailLayout: ({ title, body, cta }: { title: string; body: string; cta?: { label: string; href: string } }) => `${title}|${body}|${cta ? `${cta.label}>${cta.href}` : ""}` }));
vi.mock("@/server/providers/sms", () => ({ smsProvider: () => ({ send: vi.fn() }) }));
vi.mock("@/server/services/devices", () => ({ canPush: vi.fn(async () => false), pushToUser: vi.fn() }));
vi.mock("@/server/log", () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

import { dispatchNotification, notify, notificationExtras } from "@/server/services/notifications";

const template = { name: "class_reminder", language: "en", params: ["Sara", "React fundamentals", "Full Stack · Evening A", "6:00 pm, Mon 21 Dec"] };
const queued = (over: Record<string, unknown>) => ({ id: "n-1", userId: "u-1", status: "QUEUED", title: "React fundamentals starts in about 30 minutes", body: "Your live class is at 6:00 pm.", href: "/student/live-classes/class-1", data: {}, user: { email: "sara.khan@gmail.com", whatsapp: "+92 300 1234567", phone: null, name: "Sara Khan" }, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  db.notification.update.mockResolvedValue({});
});

describe("delivering a notification", () => {
  it("sends WhatsApp as the approved template, one text parameter per variable", async () => {
    db.notification.findUnique.mockResolvedValue(queued({ channel: "WHATSAPP", data: { whatsappTemplate: template } }));
    await dispatchNotification("n-1");
    expect(whatsapp.send).toHaveBeenCalledWith({
      to: "923001234567",
      template: { name: "class_reminder", language: "en", components: [{ type: "body", parameters: template.params.map((text) => ({ type: "text", text })) }] },
    });
    expect(db.notification.update.mock.calls[0][0].data.status).toBe("SENT");
  });

  it("falls back to plain text on WhatsApp when no template is attached", async () => {
    db.notification.findUnique.mockResolvedValue(queued({ channel: "WHATSAPP" }));
    await dispatchNotification("n-1");
    const sent = whatsapp.send.mock.calls[0][0] as { text: string; template?: unknown };
    expect(sent.template).toBeUndefined();
    expect(sent.text).toContain("React fundamentals starts in about 30 minutes");
    expect(sent.text).toContain("http://localhost:3000/student/live-classes/class-1");
  });

  it("labels the email button and links it to the class", async () => {
    db.notification.findUnique.mockResolvedValue(queued({ channel: "EMAIL", data: { ctaLabel: "Join class" } }));
    await dispatchNotification("n-1");
    expect(email.send.mock.calls[0][0].html).toContain("Join class>http://localhost:3000/student/live-classes/class-1");
  });

  it("marks a notification failed when the provider refuses it", async () => {
    db.notification.findUnique.mockResolvedValue(queued({ channel: "WHATSAPP", data: { whatsappTemplate: template } }));
    whatsapp.send.mockRejectedValueOnce(new Error("WhatsApp error 400: template not found"));
    await dispatchNotification("n-1");
    expect(db.notification.update.mock.calls[0][0].data).toMatchObject({ status: "FAILED", error: "WhatsApp error 400: template not found" });
  });

  it("ignores delivery options that are not well formed", () => {
    expect(notificationExtras(null)).toEqual({});
    expect(notificationExtras(["x"])).toEqual({});
    expect(notificationExtras({ whatsappTemplate: { name: 5 }, ctaLabel: 7 })).toEqual({ ctaLabel: undefined, whatsappTemplate: undefined });
    expect(notificationExtras({ whatsappTemplate: { name: "t", params: ["a", 2] } }).whatsappTemplate).toEqual({ name: "t", language: "en", params: ["a", "2"] });
  });
});

describe("queueing a notification", () => {
  it("stores the template only with the WhatsApp copy and holds the send back when asked", async () => {
    db.user.findUnique.mockResolvedValue({ id: "u-1", name: "Sara Khan", email: "sara.khan@gmail.com", whatsapp: "+923001234567", phone: null, locale: "en" });
    db.notificationTemplate.findMany.mockResolvedValue([]);
    db.notification.create.mockImplementation(async ({ data }: { data: { channel: string } }) => ({ id: `n-${data.channel}` }));
    await notify({ userId: "u-1", event: "CLASS_REMINDER", channels: ["IN_APP", "EMAIL", "WHATSAPP"], data: { title: "React fundamentals" }, href: "/student/live-classes/class-1", fallback: { title: "T", body: "B" }, whatsappTemplate: template, ctaLabel: "Join class", delayMs: 1200 });
    const rows = Object.fromEntries(db.notification.create.mock.calls.map((c) => [c[0].data.channel, c[0].data]));
    expect(rows.WHATSAPP.data).toEqual({ title: "React fundamentals", ctaLabel: "Join class", whatsappTemplate: template });
    expect(rows.EMAIL.data).toEqual({ title: "React fundamentals", ctaLabel: "Join class" });
    expect(rows.IN_APP.status).toBe("SENT");
    // The in-app notice is immediate; email and WhatsApp wait their turn.
    expect(enqueue.mock.calls.map((c) => [c[1], c[2]])).toEqual([[{ notificationId: "n-EMAIL" }, { delayMs: 1200 }], [{ notificationId: "n-WHATSAPP" }, { delayMs: 1200 }]]);
  });
});
