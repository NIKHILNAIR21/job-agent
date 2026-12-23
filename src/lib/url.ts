// Client-safe helper (no Node imports) used by the UI, API routes and Excel code.
export function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    [...u.searchParams.keys()]
      .filter((k) => k.startsWith("utm_") || k === "ref")
      .forEach((k) => u.searchParams.delete(k));
    u.hash = "";
    return u.toString().replace(/\/$/, "").toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
}
