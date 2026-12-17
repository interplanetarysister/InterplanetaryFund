// Type-to-find filtering for dropdown lists (owner directive 2026-12-17):
// every list a member picks from must be searchable by typing, not just
// scrollable. Pure + testable; SearchableSelect renders it.
export function normalizeListText(value) {
  return String(value ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").trim();
}
export function filterListOptions(options, query) {
  const tokens = normalizeListText(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return [...options];
  return options.filter((option) => {
    const hay = normalizeListText(`${option.label ?? option.value ?? ""} ${option.hint ?? ""} ${option.value ?? ""}`);
    return tokens.every((token) => hay.includes(token));
  });
}
