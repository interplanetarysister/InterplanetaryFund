// Grammar sweep helper (B7): "1 request", "2 requests" — never "1 requests".
export function plural(count, singular, pluralForm = `${singular}s`) {
  const n = Number(count);
  return `${Number.isFinite(n) ? n : 0} ${n === 1 ? singular : pluralForm}`;
}
