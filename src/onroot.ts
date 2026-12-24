// Tells the whole page's styles about something further in, such as whether the bar holds the cover.
// CSS could look for that itself, with `:root:has(…)`, but then every row that comes into a list makes
// the browser work out the style of everything on the page again.
import { useInsertionEffect } from "react";

const users = new Map<string, number>();
/** Puts `data-<name>` on the root for as long as `on`. Before anything on the page is measured. */
export function useOnRoot(name: string, on: boolean) {
  useInsertionEffect(() => {
    if (!on) return;
    const put = (by: number) => {
      const n = (users.get(name) ?? 0) + by;
      users.set(name, n);
      document.documentElement.toggleAttribute(`data-${name}`, n > 0);
    };
    put(1);
    return () => put(-1);
  }, [name, on]);
}
