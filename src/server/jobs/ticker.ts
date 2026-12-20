import "server-only";
import { log } from "@/server/log";

/**
 * A once-a-minute timer inside the web process, for work that cannot wait for
 * the daily job: the reminders 30 minutes before a live class.
 *
 * It only runs in production. A development server pointed at the live
 * database would otherwise claim the reminders and "send" them with its
 * console drivers, and nobody would be told.
 *
 * A host that stops the process when the site is idle stops the timer too, so
 * production should also call /api/internal/cron?task=reminders from a
 * scheduler every few minutes. Running both is safe: each class is claimed in
 * the database before anything is sent.
 */
const KEY = Symbol.for("globify.ticker");
const EVERY_MS = 60_000;

async function tick() {
  try {
    const { sendDueClassReminders } = await import("@/server/services/live-classes");
    await sendDueClassReminders();
  } catch (error) {
    log.warn("ticker failed", { error: (error as Error).message });
  }
}

export function startTicker() {
  const g = globalThis as unknown as Record<symbol, unknown>;
  if (g[KEY]) return;
  const timer = setInterval(() => void tick(), EVERY_MS);
  // Never the reason the process stays alive.
  timer.unref?.();
  g[KEY] = timer;
  // A process that was just woken should not wait a minute to catch up.
  setTimeout(() => void tick(), 10_000).unref?.();
  log.info("ticker started", { everySeconds: EVERY_MS / 1000 });
}
