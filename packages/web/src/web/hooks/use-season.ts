import { useLocation, useSearch } from "wouter";

/** Selected season id kept in the URL (?season=ID) so views are shareable. null = current season. */
export function useSeasonParam(): [number | null, (id: number | null) => void] {
  const search = useSearch();
  const [loc, nav] = useLocation();
  const raw = new URLSearchParams(search).get("season");
  const id = raw ? Number(raw) : null;
  const set = (next: number | null) => {
    const p = new URLSearchParams(search);
    if (next) p.set("season", String(next));
    else p.delete("season");
    const q = p.toString();
    nav(q ? `${loc}?${q}` : loc, { replace: true });
  };
  return [Number.isFinite(id) ? id : null, set];
}
