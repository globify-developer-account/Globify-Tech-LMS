"use client";

/*
 * The loading mark: the logo from the end of the opening film, looping, shown
 * in the middle of the screen while the next page is being fetched.
 *
 * It comes up as soon as a page change is not instant, and then stays long
 * enough to be seen instead of flashing. src/instrumentation-client.ts
 * announces that a navigation has started; the loader goes away when the
 * address changes, which is when the new page is on screen. The page
 * underneath stays usable throughout.
 */

import * as React from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

/** The event src/instrumentation-client.ts sends. Its detail is the address being opened. */
export const NAVIGATE_EVENT = "gt:navigate";

/** Pages that arrive faster than this show no loader. */
const SHOW_AFTER = 120;
/** Once it is up, it stays at least this long. */
const STAY_FOR = 700;
/** A navigation that never arrives (cancelled, or back to the same page) must not leave it up. */
const GIVE_UP = 12000;
/** The clip is fetched this long after the page has loaded, so the first page change already has it. */
const FETCH_AFTER = 1500;

export function PageLoader() {
  const [armed, setArmed] = React.useState(false); // the clip is in the page only once it may be needed
  const [visible, setVisible] = React.useState(false);
  const video = React.useRef<HTMLVideoElement>(null);
  const timers = React.useRef<{ show?: number; hide?: number; giveUp?: number }>({});
  const shownAt = React.useRef(0);
  const address = React.useRef<string | null>(null); // the last address the page reported, null until it has

  const clear = React.useCallback(() => {
    window.clearTimeout(timers.current.show);
    window.clearTimeout(timers.current.hide);
    window.clearTimeout(timers.current.giveUp);
  }, []);
  const stop = React.useCallback(() => {
    clear();
    shownAt.current = 0;
    setVisible(false);
  }, [clear]);
  // The new page is here: take the loader down, but not before it has been up long enough to be seen.
  const arrive = React.useCallback(() => {
    clear();
    const left = shownAt.current ? STAY_FOR - (performance.now() - shownAt.current) : 0;
    if (left > 0) timers.current.hide = window.setTimeout(stop, left);
    else stop();
  }, [clear, stop]);
  // Only a change of address is an arrival. The first report is the page that was already
  // there, and it can come late: after a link was clicked while the page was still starting up.
  const onAddress = React.useCallback(
    (now: string) => {
      const before = address.current;
      address.current = now;
      if (before !== null && before !== now) arrive();
    },
    [arrive],
  );

  React.useEffect(() => {
    const fetchClip = window.setTimeout(() => setArmed(true), FETCH_AFTER);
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
      // Should the page not have reported its address yet, this is where the navigation leaves from.
      address.current ??= `${window.location.pathname}?${window.location.search.slice(1)}`;
      // This runs inside the navigation itself, where React holds state changes back until
      // the new page is ready. So state is only ever changed from timers here, which apply now.
      window.setTimeout(() => setArmed(true), 0);
      timers.current.show = window.setTimeout(() => {
        shownAt.current = performance.now();
        setVisible(true);
      }, SHOW_AFTER);
      timers.current.giveUp = window.setTimeout(stop, GIVE_UP);
    };
    window.addEventListener(NAVIGATE_EVENT, onNavigate);
    return () => {
      window.clearTimeout(fetchClip);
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
        <Address report={onAddress} />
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

/** Reports the address the page is showing, at first and whenever it changes. Kept apart and inside Suspense, because reading the query string would otherwise stop pages being prepared ahead of time. */
function Address({ report }: { report: (address: string) => void }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  React.useEffect(() => report(`${pathname}?${search}`), [pathname, search, report]);
  return null;
}
