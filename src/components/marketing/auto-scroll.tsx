"use client";

/*
 * A row that moves sideways on its own and never ends.
 *
 * It is an ordinary scrolling row, so swiping, a trackpad, the keyboard and
 * dragging with the mouse all still work. It only adds a slow drift while
 * nobody is touching it, and a second copy of the items so the end joins the
 * start. With reduced motion, or when everything already fits, it stays a
 * plain row.
 *
 *   <AutoScroll>
 *     … heading … <AutoScrollToggle />
 *     <AutoScrollTrack listClassName="flex gap-4 pe-4">{items}</AutoScrollTrack>
 *   </AutoScroll>
 */

import * as React from "react";
import { Pause, Play } from "lucide-react";
import { IconButton } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface AutoScrollState {
  /** True once the row is drifting, so the pause control has something to pause. */
  moving: boolean;
  setMoving: (moving: boolean) => void;
  paused: boolean;
  setPaused: (paused: boolean) => void;
}

const AutoScrollContext = React.createContext<AutoScrollState | null>(null);

export function AutoScroll({ children }: { children: React.ReactNode }) {
  const [moving, setMoving] = React.useState(false);
  const [paused, setPaused] = React.useState(false);
  const value = React.useMemo(() => ({ moving, setMoving, paused, setPaused }), [moving, paused]);
  return <AutoScrollContext value={value}>{children}</AutoScrollContext>;
}

/** Pause and play for the row. Anything that moves by itself needs a way to stop it. */
export function AutoScrollToggle({ pauseLabel = "Pause the moving row", playLabel = "Play the moving row", className }: { pauseLabel?: string; playLabel?: string; className?: string }) {
  const state = React.useContext(AutoScrollContext);
  if (!state?.moving) return null;
  return (
    <IconButton label={state.paused ? playLabel : pauseLabel} variant="secondary" className={className} onClick={() => state.setPaused(!state.paused)}>
      {state.paused ? <Play /> : <Pause />}
    </IconButton>
  );
}

export function AutoScrollTrack({
  children,
  className,
  listClassName,
  speed = 42,
}: {
  /** The items, as <li> elements. */
  children: React.ReactNode;
  className?: string;
  /** Classes for the list. Give it the same gap after the last item as between items (e.g. "gap-4 pe-4"), so the join is invisible. */
  listClassName?: string;
  /** Pixels per second. */
  speed?: number;
}) {
  const state = React.useContext(AutoScrollContext);
  const setMoving = state?.setMoving;
  const paused = state?.paused ?? false;
  const scroller = React.useRef<HTMLDivElement>(null);
  const pausedRef = React.useRef(paused);
  const [loop, setLoop] = React.useState(false);

  React.useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  // Loop only when motion is welcome and there is more than fits on screen.
  React.useEffect(() => {
    const el = scroller.current;
    const first = el?.firstElementChild as HTMLElement | null;
    if (!el || !first) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const decide = () => {
      const next = !motion.matches && first.offsetWidth > el.clientWidth;
      setLoop(next);
      setMoving?.(next);
    };
    const sizes = new ResizeObserver(decide); // also runs once when it starts observing
    sizes.observe(el);
    sizes.observe(first);
    motion.addEventListener("change", decide);
    return () => {
      sizes.disconnect();
      motion.removeEventListener("change", decide);
      setMoving?.(false);
    };
  }, [setMoving]);

  React.useEffect(() => {
    const el = scroller.current;
    const first = el?.children[0] as HTMLElement | undefined;
    const copy = el?.children[1] as HTMLElement | undefined;
    if (!loop || !el || !first || !copy) return;

    // The copy is for the eye only: keep it out of the tab order.
    copy.querySelectorAll<HTMLElement>("a, button, [tabindex]").forEach((node) => (node.tabIndex = -1));

    const sign = getComputedStyle(el).direction === "rtl" ? -1 : 1; // scrollLeft runs negative in right-to-left pages
    let span = 0; // the length of one set of items
    const measure = () => {
      span = Math.abs(copy.offsetLeft - first.offsetLeft);
    };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(first);

    let pos = Math.abs(el.scrollLeft);
    let last = 0;
    let raf = 0;
    let hover = false;
    let focused = false;
    let touching = false;
    let resumeAt = 0;
    let drag: { x: number; from: number; moved: boolean; id: number } | null = null;
    let swallowClick = false;

    const held = () => pausedRef.current || hover || focused || touching || drag !== null || performance.now() < resumeAt;

    let wrote = pos; // where this loop last put the row, to notice when something else moves it
    const write = () => {
      el.scrollLeft = sign * pos;
      wrote = pos;
    };
    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      const dt = Math.min(now - last, 200); // a busy browser must not slow the row down, a sleeping tab must not make it leap
      last = now;
      if (span <= 0) return;
      const at = Math.abs(el.scrollLeft);
      const hold = held();
      // Whatever else moved the row (a swipe, a drag, the keyboard), carry on from where it left it.
      if (hold || Math.abs(at - wrote) > 2) pos = wrote = at;
      if (hold) {
        // Past the join: fold back, but never in the middle of a gesture.
        if (pos >= span && !touching && !drag) {
          pos -= span;
          write();
        }
        return;
      }
      pos += (speed * dt) / 1000;
      if (pos >= span) pos -= span;
      write();
    };

    const onScreen = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting && !raf) {
        last = performance.now();
        raf = requestAnimationFrame(step);
      } else if (!entry?.isIntersecting && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    });
    onScreen.observe(el);

    const later = (ms: number) => {
      resumeAt = Math.max(resumeAt, performance.now() + ms);
    };
    const onEnter = (e: PointerEvent) => {
      if (e.pointerType === "mouse") hover = true;
    };
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType === "mouse") hover = false;
    };
    const onFocusIn = () => {
      focused = el.matches(":has(:focus-visible)");
    };
    const onFocusOut = () => {
      focused = false;
    };
    const onTouchStart = () => {
      touching = true;
    };
    const onTouchEnd = () => {
      touching = false;
      later(2500); // let the swipe coast to a stop first
    };
    const onWheel = (e: WheelEvent) => {
      if (e.deltaX !== 0 || e.shiftKey) later(1500);
    };

    // Dragging with the mouse, since the scrollbar is hidden while the row moves.
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button === 0)
        drag = {
          x: e.clientX,
          from: el.scrollLeft,
          moved: false,
          id: e.pointerId,
        };
    };
    const onMove = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved) {
        if (Math.abs(dx) < 5) return;
        drag.moved = true;
        el.setPointerCapture(drag.id);
        el.classList.add("is-dragging");
      }
      let to = drag.from - dx;
      // Keep inside one set, so the row can be dragged round and round.
      if (sign * to < 0) drag.from += sign * span;
      else if (sign * to >= span) drag.from -= sign * span;
      to = drag.from - dx;
      el.scrollLeft = to;
    };
    const onUp = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.moved) {
        swallowClick = true;
        window.setTimeout(() => (swallowClick = false), 0);
        el.classList.remove("is-dragging");
        if (el.hasPointerCapture(drag.id)) el.releasePointerCapture(drag.id);
        later(1200);
      }
      drag = null;
    };
    const onClick = (e: MouseEvent) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
    };
    const onDragStart = (e: DragEvent) => e.preventDefault(); // no ghost image of a poster or link

    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("focusin", onFocusIn);
    el.addEventListener("focusout", onFocusOut);
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchEnd);
    el.addEventListener("wheel", onWheel, { passive: true });
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("click", onClick, true);
    el.addEventListener("dragstart", onDragStart);

    return () => {
      cancelAnimationFrame(raf);
      sizes.disconnect();
      onScreen.disconnect();
      el.classList.remove("is-dragging");
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("focusin", onFocusIn);
      el.removeEventListener("focusout", onFocusOut);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("click", onClick, true);
      el.removeEventListener("dragstart", onDragStart);
    };
  }, [loop, speed]);

  return (
    <div ref={scroller} className={cn("auto-rail flex overflow-x-auto overscroll-x-contain", loop ? "scrollbar-none" : "scrollbar-thin snap-x snap-proximity", className)}>
      <ul className={cn("flex shrink-0", listClassName)}>{children}</ul>
      {loop ? (
        <ul aria-hidden="true" className={cn("flex shrink-0", listClassName)}>
          {children}
        </ul>
      ) : null}
    </div>
  );
}
