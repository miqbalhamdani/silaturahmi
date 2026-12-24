"use client";

import { useEffect, useReducer, useRef } from "react";

/**
 * Browser Back (the phone's back button or swipe) closes what is open instead
 * of leaving the page. While something is open there is one extra history
 * entry; Back uses it up and is then treated as Escape, which every panel,
 * list and menu already handles, one layer at a time.
 */
export function useBackToClose(open: boolean) {
  const hasEntry = useRef(false);
  const leaving = useRef(false); // our own history.back() has not finished yet
  const [turn, settle] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    function onPopState() {
      if (leaving.current) leaving.current = false;
      else if (hasEntry.current) {
        hasEntry.current = false;
        (document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
      } else return;
      settle(); // still open (Back only closed a list or the crop)? Then add the entry again.
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // No cleanup on purpose: leaving the page by a link must not trigger back().
  useEffect(() => {
    if (leaving.current) return;
    if (open && !hasEntry.current) {
      hasEntry.current = true;
      window.history.pushState(null, "");
    } else if (!open && hasEntry.current) {
      hasEntry.current = false;
      leaving.current = true;
      window.history.back();
    }
  }, [open, turn]);
}
