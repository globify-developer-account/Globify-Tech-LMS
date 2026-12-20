"use client";

/*
 * A rim of light that travels round the element it is placed in.
 *
 * The lights and their motion come from "Glow Button" by Louis Studios
 * (https://studios.lou15.com/?ref=21st-code). That component draws them on a
 * pill-shaped button of its own. Here the same drawing is fitted to any rounded
 * box, so it runs round our own buttons and the course cards, and its colours
 * come from CSS: --glow-core, --glow-a, --glow-b and --glow-blend (see
 * globals.css).
 *
 * Put <GlowRim /> inside a positioned element. It measures that element,
 * follows its corner radius and never takes pointer events.
 */

import * as React from "react";
import { cn } from "@/lib/utils";

// Motion, measured from the reference at 30 fps: 163 frames per loop.
// Each light is placed at a conic angle around the centre (0 = top, clockwise),
// so it drifts along the long edges and whips round the corners.
const FRAMES = 163;

// prettier-ignore
const TRACKS = {
  // White light: rests at the top, eases into a lap, whips over the top corner, lingers, laps again, settles.
  white: [[0, 10], [12, 15], [20, 33], [30, 87], [40, 166], [48, 206], [56, 274], [62, 351], [66, 363], [70, 381],
          [80, 513], [88, 567], [96, 630], [104, 689], [110, 707], [124, 716], [140, 722], [152, 727]],
  // How far the coloured light runs ahead of the white one, in degrees.
  lead: [[0, 89], [16, 91], [24, 88], [32, 76], [40, 64], [48, 60], [56, 56], [64, 49], [72, 47], [80, 46], [88, 38],
         [96, 26], [110, 30], [140, 42], [148, 46], [152, 62], [156, 80], [160, 90]],
  // Coloured light fades into the white one for the hold, then splits off again.
  tint: [[0, 1], [30, 1], [50, 0.85], [54, 0.7], [57, 0.9], [62, 0.5], [68, 0.45], [76, 0.7], [84, 0.22], [94, 0.1],
         [100, 0], [142, 0], [148, 0.3], [154, 0.75], [160, 1]],
  // White light lengthens and picks up fringes once it gets going, and keeps them through the hold.
  bright: [[0, 0], [14, 0.05], [24, 0.5], [36, 1], [140, 1], [150, 0.6], [158, 0.15], [162, 0]],
} satisfies Record<string, number[][]>;

// Light along the rim. Rows are [distance in units, core, colour a, colour b];
// positive distance is clockwise (ahead). One unit is the height of a button.
// prettier-ignore
const REST = [
  [0, 1, 0, 0], [0.165, 1, 0, 0], [0.22, 0.8, 0.15, 0], [0.27, 0.62, 0.18, 0], [0.32, 0.48, 0.15, 0.05],
  [0.37, 0.38, 0.15, 0.07], [0.42, 0.28, 0.2, 0.1], [0.47, 0.2, 0.2, 0.1], [0.52, 0.15, 0.2, 0.08],
  [0.62, 0.1, 0.2, 0.05], [0.72, 0.07, 0.17, 0.03], [0.87, 0.03, 0.15, 0.02], [1.03, 0, 0.14, 0.01],
  [1.2, 0, 0.08, 0], [1.32, 0, 0, 0],
];
// prettier-ignore
const BRIGHT = [
  [0, 1.2, 0, 0], [0.31, 1.2, 0, 0], [0.37, 0.85, 0.05, 0.2], [0.42, 0.55, 0.05, 0.45], [0.47, 0.32, 0.15, 0.5],
  [0.52, 0.18, 0.3, 0.45], [0.57, 0.1, 0.4, 0.35], [0.62, 0.06, 0.55, 0.2], [0.67, 0.05, 0.45, 0.12],
  [0.72, 0.06, 0.25, 0.08], [0.77, 0.08, 0.1, 0.03], [0.82, 0.06, 0.07, 0.02], [0.88, 0.04, 0.05, 0],
  [0.99, 0.015, 0.01, 0], [1.07, 0, 0, 0],
];
// Lead-in in colour a, hot core in colour b, a trail and a long faint tail.
// prettier-ignore
const TINT = [
  [-1.1, 0, 0, 0], [-0.96, 0, 0.27, 0], [-0.83, 0, 0.6, 0], [-0.69, 0, 0.95, 0], [-0.56, 0, 1, 0],
  [-0.43, 0, 1, 0.12], [-0.36, 0, 0.9, 0.3], [-0.3, 0, 0.5, 0.6], [-0.23, 0, 0.3, 0.8], [-0.165, 0.03, 0.05, 1],
  [0.23, 0.03, 0.05, 1], [0.3, 0, 0.15, 0.8], [0.36, 0, 0.3, 0.6], [0.43, 0, 0.45, 0.35], [0.5, 0, 0.55, 0.22],
  [0.56, 0, 0.45, 0.18], [0.69, 0, 0.37, 0.17], [0.83, 0, 0.33, 0.15], [0.96, 0, 0.17, 0.15], [1.09, 0, 0.17, 0.1],
  [1.36, 0, 0.12, 0.07], [1.62, 0, 0.07, 0.04], [2.15, 0, 0, 0],
];

// Frame where the coloured light starts to move; hover playback begins here.
const HOVER_START = 8;

// Fritsch–Carlson monotone cubic over one periodic loop: smooth, no overshoot, no seam.
function periodic(points: number[][], lap = 0) {
  const p = [...points.slice(-2).map(([x, y]) => [x! - FRAMES, y! - lap]), ...points, ...points.slice(0, 2).map(([x, y]) => [x! + FRAMES, y! + lap])] as Array<[number, number]>;
  const n = p.length;
  const h = p.slice(0, -1).map((q, i) => p[i + 1]![0] - q[0]);
  const d = p.slice(0, -1).map((q, i) => (p[i + 1]![1] - q[1]) / h[i]!);
  const m = p.map((_, i) => {
    if (i === 0) return d[0]!;
    if (i === n - 1) return d[n - 2]!;
    if (d[i - 1]! * d[i]! <= 0) return 0;
    return (3 * (h[i - 1]! + h[i]!)) / ((2 * h[i]! + h[i - 1]!) / d[i - 1]! + (h[i]! + 2 * h[i - 1]!) / d[i]!);
  });
  return (x: number) => {
    let i = 0;
    while (i < n - 2 && p[i + 1]![0] <= x) i++;
    const t = (x - p[i]![0]) / h[i]!;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p[i]![1] + (t3 - 2 * t2 + t) * h[i]! * m[i]! + (-2 * t3 + 3 * t2) * p[i + 1]![1] + (t3 - t2) * h[i]! * m[i + 1]!;
  };
}

const CURVES = {
  white: periodic(TRACKS.white, 720),
  lead: periodic(TRACKS.lead),
  tint: periodic(TRACKS.tint),
  bright: periodic(TRACKS.bright),
};

// Linear lookup in a light table; zero outside it.
function light(table: number[][], d: number, out: number[], k: number) {
  if (d <= table[0]![0]! || d >= table[table.length - 1]![0]!) return;
  let i = 1;
  while (table[i]![0]! < d) i++;
  const a = table[i - 1]!;
  const b = table[i]!;
  const t = (d - a[0]!) / (b[0]! - a[0]!);
  for (let c = 1; c < 4; c++) out[c - 1]! += k * (a[c]! + (b[c]! - a[c]!) * t);
}

interface Rim {
  /** Length of the rim. */
  P: number;
  /** How much the box is a pill: 1 for a pill, near 0 for a card. */
  pill: number;
  /** The point at arc length s, clockwise from the top centre, relative to the centre. */
  point(s: number): [number, number];
  /** Where the ray from the centre at `deg` (0 = up, clockwise) meets the rim, as an arc length. */
  along(deg: number): number;
}

/** The rim of a w × h box with corner radius r. With r = h / 2 it is a pill. */
function roundedRim(w: number, h: number, radius: number): Rim {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const a = Math.max(w - 2 * r, 0); // straight run of the top and bottom
  const b = Math.max(h - 2 * r, 0); // straight run of the sides
  const q = (Math.PI * r) / 2; // one corner
  const P = Math.max(2 * a + 2 * b + 4 * q, 1);

  function point(s: number): [number, number] {
    s = ((s % P) + P) % P;
    if (s < a / 2) return [s, -h / 2];
    s -= a / 2;
    if (s < q) return [a / 2 + r * Math.sin(s / r), -b / 2 - r * Math.cos(s / r)];
    s -= q;
    if (s < b) return [w / 2, -b / 2 + s];
    s -= b;
    if (s < q) return [a / 2 + r * Math.cos(s / r), b / 2 + r * Math.sin(s / r)];
    s -= q;
    if (s < a) return [a / 2 - s, h / 2];
    s -= a;
    if (s < q) return [-a / 2 - r * Math.sin(s / r), b / 2 + r * Math.cos(s / r)];
    s -= q;
    if (s < b) return [-w / 2, b / 2 - s];
    s -= b;
    if (s < q) return [-a / 2 - r * Math.cos(s / r), -b / 2 - r * Math.sin(s / r)];
    s -= q;
    return [-a / 2 + s, -h / 2];
  }

  // The angle of every point on the rim, sampled once. The box is convex and
  // centred, so the angle only ever grows along the rim and can be looked up backwards.
  const K = Math.min(1440, Math.max(120, Math.ceil(P / 2)));
  const angle = new Float64Array(K + 1);
  for (let i = 1; i < K; i++) {
    const [x, y] = point((i / K) * P);
    angle[i] = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
  }
  angle[K] = 360;

  function along(deg: number) {
    const lap = Math.floor(deg / 360);
    const d = deg - lap * 360;
    let lo = 0;
    let hi = K;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (angle[mid]! <= d) lo = mid;
      else hi = mid;
    }
    const span = angle[hi]! - angle[lo]!;
    return ((lo + (span > 0 ? (d - angle[lo]!) / span : 0)) / K + lap) * P;
  }

  return {
    P,
    pill: Math.min(w, h) > 0 ? (2 * r) / Math.min(w, h) : 1,
    point,
    along,
  };
}

type Rgb = [number, number, number];

interface Colours {
  core: Rgb;
  a: Rgb;
  b: Rgb;
  /** True when the lights are added to what is behind them (dark surfaces); false when they are painted over it. */
  additive: boolean;
}

function hex(value: string, fallback: Rgb): Rgb {
  const m = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(value.trim());
  if (!m) return fallback;
  const v = m[1]!.length === 3 ? m[1]!.replace(/./g, "$&$&") : m[1]!;
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)) as Rgb;
}

// Where a light sits on the rim at frame f, and how it is drawn there. On a pill, arcs run
// a little shorter round the ends; everywhere they stretch and dim as they whip past, like a streak.
function shape(rim: Rim, unit: number, f: number, which: 0 | 1) {
  const deg = (t: number) => CURVES.white(t) + (which ? CURVES.lead(t) : 0);
  const a = deg(f);
  const v = Math.abs(rim.along(deg(f + 0.5)) - rim.along(deg(f - 0.5))) / unit; // units per frame
  const ends = 1 - 0.35 * rim.pill * (1 - Math.abs(Math.cos((a * Math.PI) / 180)));
  return {
    s: rim.along(a),
    scale: ends * (1 + 1.6 * v),
    gain: 1 / (1 + (v / 0.5) ** 4),
  };
}

// One frame of the glow as a conic-gradient: the rim is sampled evenly by length and each
// sample's stop sits at its exact angle, so arcs keep their length on any shape.
function paint(rim: Rim, unit: number, f: number, col: Colours) {
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const bright = clamp(CURVES.bright(f));
  const tint = clamp(CURVES.tint(f));
  const A = shape(rim, unit, f, 0);
  const B = shape(rim, unit, f, 1);
  const n = Math.min(640, Math.ceil(rim.P / (unit / 20)));
  const wrap = (d: number) => ((((d + rim.P / 2) % rim.P) + rim.P) % rim.P) - rim.P / 2;
  const colors: string[] = [];
  const lit: boolean[] = [];
  const deg: number[] = [];
  const c = [0, 0, 0];
  for (let i = 0; i <= n; i++) {
    const s = (i / n) * rim.P;
    const [x, y] = rim.point(s);
    deg.push(i === n ? 360 : ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360);
    c[0] = c[1] = c[2] = 0;
    const dA = Math.abs(wrap(s - A.s)) / (unit * A.scale);
    light(REST, dA, c, (1 - bright) * A.gain);
    light(BRIGHT, dA, c, bright * A.gain);
    light(TINT, wrap(s - B.s) / (unit * B.scale), c, tint * B.gain);
    const mix = (k: number) => col.core[k]! * c[0]! + col.a[k]! * c[1]! + col.b[k]! * c[2]!;
    let alpha: number;
    let rgb: number[];
    if (col.additive) {
      // Light as colour + alpha: adds up under plus-lighter, stays transparent where dark.
      const sum = [0, 1, 2].map((k) => Math.min(255, mix(k)));
      alpha = Math.max(...sum) / 255;
      rgb = sum.map((v) => v / alpha);
    } else {
      // Painted over a light surface: the strength of the light is how opaque the ink is.
      const total = c[0]! + c[1]! + c[2]!;
      alpha = Math.min(1, total);
      rgb = [0, 1, 2].map((k) => mix(k) / total);
    }
    const on = alpha > 0.004;
    lit.push(on);
    colors.push(on ? `rgb(${rgb.map((v) => Math.round(v)).join(" ")} / ${alpha.toFixed(3)})` : "transparent");
  }
  const stops: string[] = [];
  for (let i = 0; i <= n; i++) {
    if (i === 0 || i === n || lit[i] || lit[i - 1] || lit[i + 1]) stops.push(`${colors[i]} ${deg[i]!.toFixed(2)}deg`);
  }
  return `conic-gradient(${stops.join(",")})`;
}

// One animation frame callback drives every rim on the page.
const playing = new Set<(now: number) => void>();
let raf = 0;

// A device that cannot keep up should not be made to try. If frames stay slower than 24 a
// second for a couple of seconds, the rims round cards (the costly ones) come to rest for
// the rest of the visit. Buttons keep their light. `strain` rises on a slow frame and falls on a good one.
let overloaded = false;
let strain = 0;
let lastFrame = 0;
let watchFrom = 0;
const onOverload = new Set<() => void>();

function loop(now: number) {
  raf = 0;
  if (!overloaded) {
    const took = now - lastFrame;
    watchFrom ||= now + 3000; // the first seconds of a page are always busy
    if (lastFrame && now > watchFrom && took < 500) strain = took > 42 ? strain + 1 : Math.max(0, strain - 1);
    if (strain > 45) {
      overloaded = true;
      onOverload.forEach((f) => f());
    }
  }
  lastFrame = now;
  for (const step of playing) step(now);
  if (playing.size) raf = requestAnimationFrame(loop);
}
function play(step: (now: number) => void) {
  playing.add(step);
  if (!raf) raf = requestAnimationFrame(loop);
}

// The colours depend on the theme, so every rim re-reads them when the theme class changes.
const themed = new Set<() => void>();
let themeWatch: MutationObserver | null = null;
function onTheme(refresh: () => void) {
  themed.add(refresh);
  if (!themeWatch) {
    themeWatch = new MutationObserver(() => themed.forEach((f) => f()));
    themeWatch.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
  }
  return () => {
    themed.delete(refresh);
    if (!themed.size) {
      themeWatch?.disconnect();
      themeWatch = null;
    }
  };
}

export interface GlowRimProps {
  /** "always" loops the lights while the element is on screen. "hover" holds them still and plays while it is hovered or focused. */
  trigger?: "always" | "hover";
  /** Seconds per loop. Each loop is two laps of the rim, a hold at the top and a split. */
  duration?: number;
  /** Where in the loop to start, from 0 to 1, so neighbours do not move in step. */
  phase?: number;
  /** "card" draws a slightly heavier line for large boxes. */
  size?: "button" | "card";
  className?: string;
}

export function GlowRim({ trigger = "always", duration = 5.4, phase = 0, size = "button", className }: GlowRimProps) {
  const ref = React.useRef<HTMLSpanElement>(null);

  React.useEffect(() => {
    const root = ref.current;
    const host = root?.parentElement;
    if (!root || !host) return;
    // The link or button the rim belongs to: hovering or focusing any part of it counts.
    const target = host.closest<HTMLElement>("a, button") ?? host;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const fps = FRAMES / Math.max(duration, 0.5); // reference frames per second
    // Large rims are redrawn 30 times a second: the lights move slowly enough there, and it halves the painting.
    const gap = size === "card" ? 1000 / 31 : 0;

    let rim = roundedRim(1, 1, 0.5);
    let unit = 1;
    let colours: Colours = {
      core: [255, 255, 255],
      a: [47, 107, 255],
      b: [176, 77, 255],
      additive: true,
    };
    let frame = trigger === "always" ? (((phase % 1) + 1) % 1) * FRAMES : 0; // position in the loop, in reference frames (may run past FRAMES)
    let from = 0; // frame and clock time when playback last started
    let start = 0;
    let drawn = 0;
    let running = false;
    let hovered = false;
    let visible = false;
    let stopAt = Infinity; // hover mode: frame to settle on after the pointer leaves

    const draw = () => root.style.setProperty("--glow-arcs", paint(rim, unit, frame % FRAMES, colours));

    function tick(now: number) {
      frame = from + (now - start) * 0.001 * fps;
      if (frame >= stopAt) {
        frame = 0;
        stopAt = Infinity;
        running = false;
        playing.delete(tick);
        draw();
        return;
      }
      if (now - drawn < gap) return;
      drawn = now;
      draw();
    }

    function sync() {
      const still = motion.matches || host!.matches(":disabled, [aria-disabled='true']");
      const go = !still && visible && !(overloaded && size === "card") && (trigger === "always" || hovered || stopAt < Infinity);
      if (still) frame = 0;
      if (go && !running) {
        from = frame;
        start = performance.now();
        running = true;
        play(tick);
      }
      if (!go && running) {
        running = false;
        playing.delete(tick);
      }
      if (!running) draw();
    }

    // Hover mode starts from rest and, on leave, finishes the loop so the glow settles home.
    const enter = () => {
      hovered = true;
      if (trigger === "hover" && frame % FRAMES === 0) frame = HOVER_START;
      stopAt = Infinity;
      sync();
    };
    const leave = () => {
      hovered = target.matches(":hover") || target.matches(":focus-visible");
      if (!hovered && trigger === "hover" && running) stopAt = Math.ceil(frame / FRAMES) * FRAMES;
      sync();
    };

    const measure = () => {
      const style = getComputedStyle(host);
      const w = host.offsetWidth || 1;
      const h = host.offsetHeight || 1;
      const raw = style.borderTopLeftRadius;
      const radius = raw.endsWith("%") ? (parseFloat(raw) / 100) * w : parseFloat(raw) || 0;
      rim = roundedRim(w, h, radius);
      // A button's lights are sized by its height, as in the reference. A card's are sized by its rim.
      unit = Math.min(132, Math.max(20, Math.min(h, rim.P / 9)));
      // An absolutely placed child starts inside the border; step out onto it.
      root.style.setProperty("--glow-out", `${parseFloat(style.borderTopWidth) || 0}px`);
      if (!running) draw();
    };

    const recolour = () => {
      const style = getComputedStyle(root);
      colours = {
        core: hex(style.getPropertyValue("--glow-core"), [255, 255, 255]),
        a: hex(style.getPropertyValue("--glow-a"), [47, 107, 255]),
        b: hex(style.getPropertyValue("--glow-b"), [176, 77, 255]),
        additive: style.getPropertyValue("--glow-blend").trim() !== "normal",
      };
      if (!running) draw();
    };

    target.addEventListener("pointerenter", enter);
    target.addEventListener("pointerleave", leave);
    target.addEventListener("focus", enter);
    target.addEventListener("blur", leave);
    motion.addEventListener("change", sync);
    onOverload.add(sync);
    const offTheme = onTheme(recolour);
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      sync();
    });
    io.observe(host);
    recolour();
    measure();
    sync();

    return () => {
      playing.delete(tick);
      target.removeEventListener("pointerenter", enter);
      target.removeEventListener("pointerleave", leave);
      target.removeEventListener("focus", enter);
      target.removeEventListener("blur", leave);
      motion.removeEventListener("change", sync);
      onOverload.delete(sync);
      offTheme();
      ro.disconnect();
      io.disconnect();
    };
  }, [trigger, duration, phase, size]);

  return (
    <span ref={ref} aria-hidden className={cn("glow-rim", className)} data-size={size}>
      {/* Cards get two layers, neither blurred (see globals.css): blurring something that large on every frame slows a page down. */}
      {size === "button" ? (
        <span data-layer="haze">
          <span />
        </span>
      ) : null}
      <span data-layer="bloom">
        <span />
      </span>
      <span>
        <span />
      </span>
    </span>
  );
}
