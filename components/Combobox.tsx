"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface ComboboxOption {
  value: string;
  label: string;
  hint?: string;
}

interface ComboboxProps {
  id: string;
  options: ComboboxOption[];
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  placeholder: string;
  className: string;
  invalid: boolean;
  describedBy: string;
}

/** Punctuation and accents are ignored, so "maruf" finds "Ma'ruf". */
const plain = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[^\p{L}\p{N}\s]/gu, "");

/** A select you can type in. Every typed word must appear, in any order. */
export default function Combobox({
  id,
  options,
  value,
  onChange,
  onBlur,
  placeholder,
  className,
  invalid,
  describedBy,
}: ComboboxProps) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const selected = options.find((o) => o.value === value);
  const words = plain(query).split(/\s+/).filter(Boolean);
  const matches = options.filter((o) => {
    const text = plain(`${o.label} ${o.hint ?? ""}`);
    return words.every((w) => text.includes(w));
  });

  // The panel scrolls, so the list can open below its visible edge.
  useEffect(() => {
    if (open) listRef.current?.scrollIntoView({ block: "nearest" });
  }, [open]);

  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, listId]);

  function openList() {
    if (open) return;
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  }

  function choose(option: ComboboxOption | undefined) {
    if (!option) return;
    onChange(option.value);
    setOpen(false);
    // Typing again should replace the chosen name, not add to it.
    requestAnimationFrame(() => inputRef.current?.select());
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return openList();
      const step = e.key === "ArrowDown" ? 1 : -1;
      if (matches.length) setActive((active + step + matches.length) % matches.length);
    } else if (e.key === "Enter" && open) {
      e.preventDefault(); // pick a name, do not submit the form
      choose(matches[active]);
    } else if (e.key === "Escape" && open) {
      e.stopPropagation(); // close the list, not the whole panel
      setOpen(false);
    }
  }

  return (
    <div className="relative">
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && matches.length ? `${listId}-${active}` : undefined}
        aria-required
        aria-invalid={invalid}
        aria-describedby={describedBy}
        className={`${className} truncate pr-10`}
        placeholder={(open && selected?.label) || placeholder}
        value={open ? query : (selected?.label ?? "")}
        onFocus={(e) => e.target.select()}
        onClick={openList}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setOpen(false);
          onBlur();
        }}
      />
      <ChevronDown
        aria-hidden
        className={`pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground transition-transform duration-200 ${
          open ? "rotate-180" : ""
        }`}
      />
      {open && (
        <div
          ref={listRef}
          // Keep focus in the input, or its blur would close the list before the click lands.
          onMouseDown={(e) => e.preventDefault()}
          className="absolute inset-x-0 top-full z-40 mt-2 max-h-60 scroll-mb-4 overflow-y-auto rounded-xl border border-border bg-surface shadow-card-raised"
        >
          <ul id={listId} role="listbox">
            {matches.map((o, i) => (
              <li
                key={o.value}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={o.value === value}
                className={`flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm ${
                  i === active ? "bg-primary/10" : ""
                }`}
                onMouseMove={() => setActive(i)}
                onClick={() => choose(o)}
              >
                <span className={`flex-1 font-medium ${o.value === value ? "text-primary" : ""}`}>{o.label}</span>
                {o.hint && <span className="shrink-0 text-xs text-muted-foreground">{o.hint}</span>}
                {o.value === value && <Check aria-hidden className="size-4 shrink-0 text-primary" />}
              </li>
            ))}
          </ul>
          {matches.length === 0 && (
            <p role="status" className="px-3 py-3 text-sm text-muted-foreground">
              No one matches “{query.trim()}”.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
