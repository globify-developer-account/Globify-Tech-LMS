/**
 * Runs in the browser before the app becomes interactive.
 *
 * Next.js calls onRouterTransitionStart whenever a navigation inside the app
 * begins, by a link or by Back and Forward. It is passed on as a window event
 * so the page loader (components/brand/page-loader.tsx) can show itself while
 * the next page loads, and so the opening film (components/brand/intro.tsx)
 * can play when that page is the home page. The event name is repeated here,
 * not imported, to keep this file free of component code.
 */
export function onRouterTransitionStart(url: string) {
  window.dispatchEvent(new CustomEvent("gt:navigate", { detail: url }));
}
