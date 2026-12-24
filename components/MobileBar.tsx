"use client";

import { useEffect, useRef } from "react";
import { Maximize, Minus, Plus, Search, UserPlus, X } from "lucide-react";
import SearchBox from "./SearchBox";

interface MobileBarProps {
  searchOpen: boolean;
  onSearchOpenChange: (open: boolean) => void;
  onZoom: (factor: number) => void;
  onFit: () => void;
  onJumpTo: (personId: string) => void;
  onAdd: () => void;
}

const item =
  "flex h-13 flex-col items-center justify-center gap-1 rounded-xl text-[11px] leading-none font-semibold transition-colors duration-150";
const btn = `${item} text-muted-foreground active:bg-primary/10 active:text-foreground`;

/** 1e — phone chrome: five equal actions, with a drop-up search row. */
export default function MobileBar({
  searchOpen,
  onSearchOpenChange,
  onZoom,
  onFit,
  onJumpTo,
  onAdd,
}: MobileBarProps) {
  const searchBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!searchOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      onSearchOpenChange(false);
      searchBtn.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchOpen, onSearchOpenChange]);

  return (
    <div className="absolute inset-x-0 bottom-0 z-20 sm:hidden">
      {searchOpen && (
        <div className="border-t border-border bg-surface p-3">
          <SearchBox id="person-search-m" dropUp autoFocus onJumpTo={onJumpTo} />
        </div>
      )}
      <div className="grid grid-cols-5 gap-2 border-t border-border bg-surface px-3 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
        <button
          ref={searchBtn}
          type="button"
          aria-label={searchOpen ? "Close search" : "Search family members"}
          aria-expanded={searchOpen}
          className={searchOpen ? `${item} bg-primary/10 text-primary` : btn}
          onClick={() => onSearchOpenChange(!searchOpen)}
        >
          {searchOpen ? <X aria-hidden className="size-5" /> : <Search aria-hidden className="size-5" />}
          {searchOpen ? "Close" : "Search"}
        </button>
        <button type="button" className={btn} onClick={() => onZoom(1 / 1.25)}>
          <Minus aria-hidden className="size-5" />
          Zoom out
        </button>
        <button type="button" className={btn} onClick={() => onZoom(1.25)}>
          <Plus aria-hidden className="size-5" />
          Zoom in
        </button>
        <button type="button" aria-label="Fit tree to view" className={btn} onClick={onFit}>
          <Maximize aria-hidden className="size-5" />
          Fit
        </button>
        <button
          type="button"
          aria-label="Add person"
          data-add-button
          onClick={onAdd}
          className={`${item} bg-primary text-on-primary active:opacity-90`}
        >
          <UserPlus aria-hidden className="size-5" />
          Add
        </button>
      </div>
    </div>
  );
}
