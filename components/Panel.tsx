"use client";

import { useEffect, useRef, type ReactNode } from "react";

interface PanelProps {
  open: boolean;
  onClose: () => void;
  role: "complementary" | "dialog";
  label: string;
  /** CSS selector to return focus to when the panel closes */
  returnFocusTo?: string;
  children: ReactNode;
}

/** Responsive surface: full-screen modal on phones (<sm), floating right card ≥sm. */
export default function Panel({ open, onClose, role, label, returnFocusTo, children }: PanelProps) {
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Focus moves in on open and back to the opener on close, however it closes.
  // returnFocusTo changes with the person shown, so the next one is read out too.
  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      if (!returnFocusTo) return;
      // The add button exists twice, one of them hidden at this screen size.
      [...document.querySelectorAll<HTMLElement>(returnFocusTo)]
        .find((el) => el.getClientRects().length > 0)
        ?.focus({ preventScroll: true });
    };
  }, [open, returnFocusTo]);

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      role={role}
      aria-label={label}
      aria-hidden={!open}
      className={`absolute inset-0 z-30 flex flex-col bg-surface outline-none pb-[env(safe-area-inset-bottom)] shadow-card-raised transition-transform duration-300 ease-out sm:inset-auto sm:top-4 sm:right-4 sm:bottom-4 sm:w-88 sm:rounded-2xl sm:border sm:border-border sm:pb-0 ${
        open
          ? "translate-y-0 sm:translate-x-0"
          : "translate-y-full sm:translate-x-[calc(100%+1.5rem)] sm:translate-y-0"
      }`}
    >
      {open && children}
    </aside>
  );
}
