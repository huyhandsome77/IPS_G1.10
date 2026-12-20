import { isRouteAllowed } from "./api/auth";

/** Only navigate to known local application routes after signing in. */
export function loginDestination(next: string | null, permissions: readonly string[]): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || /[\\\s\u0000-\u001f]/.test(next)) {
    return "/permissions";
  }
  try {
    const url = new URL(next, "https://local.invalid");
    const pathname = decodeURIComponent(url.pathname);
    const known = [
      "/permissions",
      "/assets",
      "/allocations",
      "/handovers",
      "/movements",
      "/qr",
      "/notifications",
    ];
    if (url.origin !== "https://local.invalid" || /[\\\s\u0000-\u001f]/.test(pathname)
      || !known.some(route => pathname === route || pathname.startsWith(`${route}/`))
      || !isRouteAllowed(pathname, permissions)) return "/permissions";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/permissions";
  }
}
