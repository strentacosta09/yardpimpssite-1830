import { useCallback, useState } from "react";

/** A show/hide toggle remembered in this browser (localStorage), e.g. collapsed panels. */
export function useStoredToggle(key: string, initial: boolean) {
  const storageKey = `yp_pref_${key}`;
  const [on, setOn] = useState(() => {
    try {
      const v = localStorage.getItem(storageKey);
      return v === null ? initial : v === "1";
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (next: boolean) => {
      setOn(next);
      try {
        localStorage.setItem(storageKey, next ? "1" : "0");
      } catch {
        // private mode etc. — the toggle still works for this visit
      }
    },
    [storageKey],
  );
  return [on, set] as const;
}
