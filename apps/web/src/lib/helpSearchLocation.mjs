// Reset the search controls, not the whole Help Center deep link.
export function clearHelpSearchLocation({ pathname, search, hash }) {
  const params = new URLSearchParams(search);
  params.delete("q");
  params.delete("category");
  const remaining = params.toString();
  return { pathname, search: remaining ? "?" + remaining : "", hash };
}
