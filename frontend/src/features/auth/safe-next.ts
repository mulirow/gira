const DEFAULT_NEXT = "/dashboard";
// Backslash, whitespace and control chars: browsers strip or rewrite them ("/" + TAB + "/x.com" becomes "//x.com").
const UNSAFE_CHARS = /[\\\s\u0000-\u001f\u007f]/;

export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || UNSAFE_CHARS.test(next)) {
    return DEFAULT_NEXT;
  }
  try {
    const { origin } = window.location;
    return new URL(next, origin).origin === origin ? next : DEFAULT_NEXT;
  } catch {
    return DEFAULT_NEXT;
  }
}
