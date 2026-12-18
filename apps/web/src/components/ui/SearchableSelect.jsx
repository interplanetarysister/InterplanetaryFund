import React, { useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { filterListOptions } from "@/lib/listSearch.mjs";

// Future-forward list picker (owner directive 2026-12-17): a dropdown menu
// the member can type into to find an answer. Combobox pattern: input
// filters options live, arrow keys + Enter select, Esc closes, 44px+
// targets, listbox semantics for screen readers.
export default function SearchableSelect({ id, label, value, options, onChange, placeholder = "Type to find…", className = "", disabled = false }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const generatedId = useId();
  const listId = id || generatedId;
  const expanded = open && !disabled;
  const selected = options.find((o) => o.value === value);
  const visible = useMemo(() => filterListOptions(options, query), [options, query]);

  function choose(option) {
    if (disabled || !option) return;
    onChange(option.value);
    setQuery("");
    setOpen(false);
    inputRef.current?.blur();
  }
  function onKeyDown(event) {
    if (disabled) return;
    if (event.key === "ArrowDown") {
      event.preventDefault(); setOpen(true);
      setActive((a) => !expanded || !visible.length ? 0 : Math.min(a + 1, visible.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault(); setOpen(true);
      setActive((a) => !expanded ? Math.max(0, visible.length - 1) : Math.max(a - 1, 0));
    } else if (event.key === "Enter" && expanded) {
      event.preventDefault(); choose(visible[active]);
    }
    else if (event.key === "Escape") { setOpen(false); setQuery(""); }
  }
  return (
    <div className={`relative ${className}`}>
      <label className="mb-1 block text-sm font-semibold" htmlFor={listId}>{label}</label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input id={listId} ref={inputRef} type="text" role="combobox" aria-expanded={expanded} disabled={disabled}
          aria-controls={`${listId}-list`} aria-autocomplete="list"
          aria-activedescendant={expanded && visible[active] ? `${listId}-${visible[active].value}` : undefined}
          value={expanded ? query : (selected?.label ?? "")}
          placeholder={selected ? selected.label : placeholder}
          onFocus={() => { setOpen(true); setQuery(""); setActive(Math.max(0, options.findIndex((o) => o.value === value))); }}
          onBlur={() => setTimeout(() => { setOpen(false); setQuery(""); }, 150)}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
          onKeyDown={onKeyDown}
          className="min-h-12 w-full rounded-xl border border-input bg-background py-2 pl-9 pr-10 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" />
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      </div>
      {expanded && (
        <ul id={`${listId}-list`} role="listbox" aria-label={label}
          className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-xl">
          {visible.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground" role="presentation">No matches — try fewer words.</li>}
          {visible.map((option, index) => (
            <li key={option.value} id={`${listId}-${option.value}`} role="option"
              aria-selected={option.value === value}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(option)}
              onMouseEnter={() => setActive(index)}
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
