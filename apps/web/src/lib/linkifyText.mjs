// Split plain text into text/link parts for article bodies (B9).
// A URL written at the end of a sentence ("…see https://…/discover.")
// must not swallow the sentence punctuation into the href — that produced
// dead "/discover." links. Trailing .,;:!? and unmatched closing brackets
// stay as plain text after the link.
const URL_PATTERN = /(https?:\/\/[^\s<]+)/g;

export function splitLinkedText(text) {
  const parts = [];
  for (const chunk of String(text || "").split(URL_PATTERN)) {
    if (!chunk) continue;
    if (!/^https?:\/\//i.test(chunk)) {
      parts.push({ type: "text", value: chunk });
      continue;
    }
    let href = chunk;
    let trailing = "";
    while (href.length > 0) {
      const last = href.at(-1);
      if (".,;:!?".includes(last)) {
        trailing = last + trailing;
        href = href.slice(0, -1);
      } else if (last === ")" && !href.includes("(")) {
        trailing = last + trailing;
        href = href.slice(0, -1);
      } else if (last === "]" && !href.includes("[")) {
        trailing = last + trailing;
        href = href.slice(0, -1);
      } else break;
    }
    // Never linkify a bare scheme left after stripping.
    if (/^https?:\/\/[^/\s]+/i.test(href)) parts.push({ type: "link", value: href });
    else parts.push({ type: "text", value: href });
    if (trailing) parts.push({ type: "text", value: trailing });
  }
  return parts;
}
