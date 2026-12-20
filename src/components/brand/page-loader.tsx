"use client";

/*
 * The loading mark: the logo from the end of the opening film, looping, shown
 * in the middle of the screen while the next page is being fetched.
 *
 * It appears only when a page takes a moment, so quick navigations show
 * nothing. src/instrumentation-client.ts announces that a navigation has
 * started; the loader goes away when the address changes, which is when the
 * new page is on screen. The page underneath stays usable throughout.
 */

import * as React from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

/** The event src/instrumentation-client.ts sends. Its detail is the address being opened. */
export const NAVIGATE_EVENT = "gt:navigate";

/** Pages that arrive faster than this show no loader. */
const SHOW_AFTER = 350;
/** A navigation that never arrives (cancelled, or back to the same page) must not leave it up. */
const GIVE_UP = 12000;

export function PageLoader() {
  const [armed, setArmed] = React.useState(false); // the clip is only fetched once a navigation has happened
  const [visible, setVisible] = React.useState(false);
  const video = React.useRef<HTMLVideoElement>(null);
  const timers = React.useRef<{ show?: number; giveUp?: number }>({});

  const clear = React.useCallback(() => {
    window.clearTimeout(timers.current.show);
    window.clearTimeout(timers.current.giveUp);
  }, []);
  const stop = React.useCallback(() => {
    clear();
    setVisible(false);
  }, [clear]);

  React.useEffect(() => {
    const onNavigate = (e: Event) => {
      let to: URL;
      try {
        to = new URL(String((e as CustomEvent<string>).detail), window.location.href);
      } catch {
        return;
      }
      // A link to a place on the same page changes no address this loader could wait for.
      if (to.origin !== window.location.origin || (to.pathname === window.location.pathname && to.search === window.location.search)) return;
      clear();
      // This runs inside the navigation itself, where React holds state changes back until
      // the new page is ready. So state is only ever changed from timers here, which apply now.
      window.setTimeout(() => setArmed(true), 0);
      timers.current.show = window.setTimeout(() => setVisible(true), SHOW_AFTER);
      timers.current.giveUp = window.setTimeout(stop, GIVE_UP);
    };
    window.addEventListener(NAVIGATE_EVENT, onNavigate);
    return () => {
      window.removeEventListener(NAVIGATE_EVENT, onNavigate);
      stop();
    };
  }, [clear, stop]);

  // Play only while it can be seen.
  React.useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (visible) {
      el.currentTime = 0;
      el.play().catch(() => {}); // the still picture stays if the browser will not play it
    } else {
      const t = window.setTimeout(() => el.pause(), 250);
      return () => window.clearTimeout(t);
    }
  }, [visible]);

  return (
    <>
      <React.Suspense fallback={null}>
        <Arrived onArrive={stop} />
      </React.Suspense>
      <div className={cn("page-loader", visible && "is-on")} role="status" aria-live="polite">
        {armed ? (
          <div className="page-loader-tile">
            <video ref={video} muted loop playsInline preload="auto" disablePictureInPicture poster="/brand/loader.webp" src="/brand/loader.mp4" aria-hidden tabIndex={-1} />
          </div>
        ) : null}
        {visible ? <span className="sr-only">Loading page</span> : null}
      </div>
    </>
  );
}

/** Calls onArrive when the address changes. Kept apart and inside Suspense, because reading the query string would otherwise stop pages being prepared ahead of time. */
function Arrived({ onArrive }: { onArrive: () => void }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  React.useEffect(onArrive, [pathname, search, onArrive]);
  return null;
}
