const PROBE = "http://same-site.invalid";

/**
 * The page a `next` address from a query string points to, when that page is
 * on this site; otherwise null.
 *
 * "//host", "/\host", "/<tab>/host" and "/.//host" all begin with a slash and
 * all lead to another site, because of how browsers and Next.js read
 * addresses. So the address is read the way a browser reads it, and what is
 * handed on is the result of that reading, never the text that came in.
 */
export function sameSitePath(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/")) return null;
  let url: URL;
  try {
    url = new URL(next, PROBE);
  } catch {
    return null;
  }
  // A path that itself begins with "//" is read as another host the next time it is resolved.
  if (url.origin !== PROBE || url.pathname.startsWith("//")) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}
