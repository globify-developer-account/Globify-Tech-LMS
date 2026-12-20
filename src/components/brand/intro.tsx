/*
 * The opening film: the student who turns into the Globify logo, shown full
 * screen on desktop-sized screens every time the home page is opened.
 *
 * The markup is in every page but hidden (see .intro-film in globals.css). The
 * script below runs as the browser reads the page, before anything is painted,
 * so the site never flashes up ahead of the film. It is plain JavaScript in a
 * string, and it does everything itself: the film can be skipped from its very
 * first frame, without waiting for the rest of the page's code to load.
 *
 * The film plays:
 *  - on every visit to the home page: when it is loaded, when a link or the
 *    Back button leads to it (src/instrumentation-client.ts announces those),
 *    and when the browser brings it back from memory;
 *  - on any other public page, only as the opening of a visit (once per
 *    browser tab, until it is closed), never on a dashboard or a sign-in page.
 * And only when the screen is desktop-sized (1024px and wider) and the visitor
 * has not asked for reduced motion or for data saving.
 *
 * When a link starts it, it is on screen from the click, so it also covers the
 * wait for the home page.
 *
 * It ends when the film finishes, or as soon as the visitor clicks, scrolls or
 * presses a key. It also gives way if no picture has appeared after 3 seconds,
 * and after 9 seconds whatever happens. Should the script itself fail, the CSS
 * fades the film out on its own.
 */
const SCRIPT = `(function () {
  try {
    var root = document.documentElement, seen = "gt-intro";
    var film = document.querySelector(".intro-film"), video = film && film.querySelector("video");
    if (!video) return;
    var live = false, timers = [], runs = 0, began = 0, grace = 0, here = location.pathname;

    function wanted(path, opening) {
      if (!matchMedia("(min-width: 1024px)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
      if (navigator.connection && navigator.connection.saveData) return false;
      if (path === "/") return true;
      if (!opening || sessionStorage.getItem(seen)) return false;
      return !/^\\/(admin|employer|instructor|student|sign-in|sign-up|forgot-password|reset-password|verify-email|403|o|r)(\\/|$)/.test(path);
    }
    function stop() {
      live = false;
      removeEventListener("keydown", onKey);
      removeEventListener("wheel", onWheel);
      timers.forEach(clearTimeout);
      timers = [];
    }
    function end() {
      if (!live) return;
      stop();
      root.setAttribute("data-intro", "done");
      timers.push(setTimeout(function () { root.removeAttribute("data-intro"); video.pause(); }, 600));
    }
    function onKey(e) { if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) end(); }
    // The tail of a scroll can follow the click that opened the home page, and must not skip the film it started.
    function onWheel() { if (performance.now() - began > grace) end(); }
    function start(fromLink) {
      stop();
      var run = ++runs;
      live = true;
      began = performance.now();
      grace = fromLink ? 600 : 0;
      try { sessionStorage.setItem(seen, "1"); } catch (e) {}
      // Off and on again, so the CSS failsafe counts from this start and not from an earlier one.
      root.removeAttribute("data-intro");
      void film.offsetWidth;
      root.setAttribute("data-intro", "play");
      addEventListener("keydown", onKey);
      addEventListener("wheel", onWheel, { passive: true });
      timers.push(setTimeout(function () { if (video.currentTime < 0.1) end(); }, 3000), setTimeout(end, 9000));
      video.muted = true;
      try { if (video.readyState) video.currentTime = 0; } catch (e) {}
      var playing = video.play();
      // A browser that refuses to play gets the site at once.
      if (playing && playing.catch) playing.catch(function () { if (live && run === runs) { stop(); root.removeAttribute("data-intro"); } });
    }

    video.addEventListener("ended", end);
    video.addEventListener("error", end);
    film.addEventListener("pointerdown", end);
    // A link or the Back button inside the site. "here" is kept by hand, because with Back the address has already changed.
    addEventListener("gt:navigate", function (e) {
      try {
        var to = new URL(String(e.detail), location.href);
        if (to.origin !== location.origin) return;
        var from = here;
        here = to.pathname;
        if (to.pathname === "/" && from !== "/" && wanted("/", false)) start(true);
      } catch (err) {}
    });
    // The home page brought back from the browser's memory, for instance on returning from another site.
    addEventListener("pageshow", function (e) {
      try { if (e.persisted && location.pathname === "/" && wanted("/", false)) start(false); } catch (err) {}
    });

    if (wanted(here, true)) start(false);
  } catch (e) {}
})();`;

/** The opening film and the script that runs it. Place it first in <body>, in the root layout. */
export function Intro() {
  return (
    <>
      <div className="intro-film">
        {/* Nothing is fetched until the script calls play(), so phones never download the film. */}
        <video muted playsInline preload="none" disablePictureInPicture aria-hidden tabIndex={-1}>
          <source src="/brand/opening.mp4" type="video/mp4" />
        </video>
        <button type="button" className="intro-skip">
          Skip intro
        </button>
      </div>
      <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
    </>
  );
}
