/*
 * The opening film: the student who turns into the Globify logo, shown full
 * screen once per visit on desktop-sized screens.
 *
 * The markup is in every page but hidden (see .intro-film in globals.css). The
 * script below runs as the browser reads the page, before anything is painted,
 * so the site never flashes up ahead of the film. It is plain JavaScript in a
 * string, and it does everything itself: the film can be skipped from its very
 * first frame, without waiting for the rest of the page's code to load.
 *
 * The film plays when all of these hold:
 *  - it has not played yet in this visit (per browser tab, until it is closed);
 *  - the screen is desktop-sized (1024px and wider);
 *  - the visitor has not asked for reduced motion or for data saving;
 *  - the page is part of the public site, not a dashboard or a sign-in page.
 *
 * It ends when the film finishes, or as soon as the visitor clicks, scrolls or
 * presses a key. It also gives way if no picture has appeared after 3 seconds,
 * and after 9 seconds whatever happens. Should the script itself fail, the CSS
 * fades the film out on its own.
 */
const SCRIPT = `(function () {
  try {
    var root = document.documentElement, seen = "gt-intro";
    if (sessionStorage.getItem(seen)) return;
    if (!matchMedia("(min-width: 1024px)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (navigator.connection && navigator.connection.saveData) return;
    if (/^\\/(admin|employer|instructor|student|sign-in|sign-up|forgot-password|reset-password|verify-email|403|o|r)(\\/|$)/.test(location.pathname)) return;
    var film = document.querySelector(".intro-film"), video = film && film.querySelector("video");
    if (!video) return;

    sessionStorage.setItem(seen, "1");
    root.setAttribute("data-intro", "play");
    var over = false, timers = [];
    function clear() {
      over = true;
      removeEventListener("keydown", onKey);
      removeEventListener("wheel", end);
      timers.forEach(clearTimeout);
    }
    function end() {
      if (over) return;
      clear();
      root.setAttribute("data-intro", "done");
      setTimeout(function () { root.removeAttribute("data-intro"); video.pause(); }, 600);
    }
    function onKey(e) { if (!e.metaKey && !e.ctrlKey && !e.altKey) end(); }

    video.addEventListener("ended", end);
    video.addEventListener("error", end);
    film.addEventListener("pointerdown", end);
    addEventListener("keydown", onKey);
    addEventListener("wheel", end, { passive: true });
    timers.push(setTimeout(function () { if (video.currentTime < 0.1) end(); }, 3000), setTimeout(end, 9000));

    video.muted = true;
    var playing = video.play();
    // A browser that refuses to play gets the site at once.
    if (playing && playing.catch) playing.catch(function () { if (!over) { clear(); root.removeAttribute("data-intro"); } });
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
