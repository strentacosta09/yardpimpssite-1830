/** Display helpers shared across pages. */

export function fmtDate(d: string | null | undefined, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) {
  if (!d) return null;
  const dt = new Date(d.length === 10 ? `${d}T12:00:00` : d);
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString("en-US", opts);
}

export function fmtDateTime(d: string | number | Date | null | undefined) {
  if (d === null || d === undefined) return null;
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return String(d);
  return dt.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function fmtHcp(h: number | null | undefined, digits = 1) {
  if (h === null || h === undefined) return "—";
  return h.toFixed(digits);
}

export function money(n: number | null | undefined) {
  if (n === null || n === undefined) return "—";
  return `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
}

export function errMsg(e: unknown) {
  if (!e) return null;
  if (typeof e === "object" && e && "message" in e) return String((e as { message: unknown }).message);
  return String(e);
}

export const MATCH_STATUS: Record<string, string> = {
  scheduled: "Scheduled",
  in_progress: "In progress",
  reviewing: "Reviewing cards",
  awaiting_signoff: "Awaiting sign-off",
  signed: "Final",
  decided: "Decided",
};

export const isLiveStatus = (s: string) => s === "in_progress" || s === "reviewing" || s === "awaiting_signoff";

export function teamShort(t: { label: string }) {
  return t.label;
}
