import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { filterListOptions, nextListOptionIndex } from "@/lib/listSearch.mjs";

// Future-forward list picker (owner directive 2026-12-17): a dropdown menu
// the member can type into to find an answer. Combobox pattern: input
// filters options live, arrow keys + Enter select, Esc closes, 44px+
// targets, listbox semantics for screen readers.
export default function SearchableSelect({ label, value, options, onChange, placeholder = "Type to find…", className = "", disabled = false }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const optionRef = useRef(null);
  const keyboardNav = useRef(false);
  const listId = useId();
  const selected = options.find((o) => o.value === value);
  const visible = useMemo(() => filterListOptions(options, query), [options, query]);

  useEffect(() => {
    if (open && keyboardNav.current) optionRef.current?.scrollIntoView({ block: "nearest" });
  }, [open, active, visible]);

  function choose(option) {
    onChange(option.value);
    setQuery("");
    setOpen(false);
    inputRef.current?.blur();
  }
  function onKeyDown(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      keyboardNav.current = true;
      setActive((a) => nextListOptionIndex(a, visible.length, event.key === "ArrowDown" ? 1 : -1, open));
      setOpen(true);
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      if (visible[active]) choose(visible[active]);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setQuery("");
    }
  }
  return (
    <div className={`relative ${className}`}>
      <label className="mb-1 block text-sm font-semibold" htmlFor={listId}>{label}</label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input id={listId} ref={inputRef} type="text" role="combobox" aria-expanded={open} disabled={disabled}
          aria-controls={`${listId}-list`} aria-autocomplete="list"
          aria-activedescendant={open && visible[active] ? `${listId}-${visible[active].value}` : undefined}
          value={open ? query : (selected?.label ?? "")}
          placeholder={selected ? selected.label : placeholder}
          onFocus={() => { keyboardNav.current = false; setOpen(true); setQuery(""); setActive(Math.max(0, options.findIndex((o) => o.value === value))); }}
          onBlur={() => { setOpen(false); setQuery(""); }}
          onChange={(e) => { keyboardNav.current = false; setQuery(e.target.value); setOpen(true); setActive(0); }}
          onKeyDown={onKeyDown}
          className="min-h-12 w-full rounded-xl border border-input bg-background py-2 pl-9 pr-10 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" />
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      </div>
      {open && (
        <ul id={`${listId}-list`} role="listbox" aria-label={label}
          className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-xl">
          {visible.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground" role="presentation">No matches — try fewer words.</li>}
          {visible.map((option, index) => (
            <li key={option.value} id={`${listId}-${option.value}`} role="option"
              ref={index === active ? optionRef : null}
              aria-selected={option.value === value}
              onMouseDown={(e) => { e.preventDefault(); }}
              onClick={() => choose(option)}
              onMouseEnter={() => { keyboardNav.current = false; setActive(index); }}
              className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm ${index === active ? "bg-cyan-600/15" : ""}`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{option.label}</span>
                {option.hint ? <span className="block truncate text-xs text-muted-foreground">{option.hint}</span> : null}
              </span>
              {option.value === value && <Check className="size-4 shrink-0" aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
