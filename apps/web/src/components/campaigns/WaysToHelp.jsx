import React from "react";
import { groupedSupportNeeds, supportNeed } from "@/lib/supportNeeds.mjs";

/**
 * "Ways to help" — rendered only from stored support_types, never from a
 * guess. Empty or "Not sure yet" renders nothing: an unanswered selector
 * is not a classification, and no value is invented for it.
 *
 * Full variant: the chosen options grouped under Cash / Financial, Social
 * Networking and Material / Items, with each option's examples. A grocery
 * list renders verbatim as "Requested items" — owner-typed text only, never
 * a USD valuation, quantity or price.
 * Compact variant: first chosen label plus "+N more", for campaign cards.
 */
export function WaysToHelp({ supportTypes = [], groceryList = "", variant = "full" }) {
  const ids = (Array.isArray(supportTypes) ? supportTypes : [])
    .map((id) => supportNeed(id).id)
    .filter((id) => id !== "unspecified");
  if (!ids.length) return null;

  if (variant === "compact") {
    const first = supportNeed(ids[0]);
    return (
      <p className="mt-2 text-sm text-muted-foreground">
        Ways to help: {first.label}{ids.length > 1 ? ` +${ids.length - 1} more` : ""}
      </p>
    );
  }

  const groups = groupedSupportNeeds()
    .map((group) => ({ ...group, items: group.items.filter((item) => ids.includes(item.id)) }))
    .filter((group) => group.items.length > 0);
  const requestedItems = ids.includes("groceries") && typeof groceryList === "string"
    ? groceryList.split(/\n/).map((line) => line.trim()).filter(Boolean)
    : [];

  return (
    <div className="space-y-4">
      <h3 className="font-display text-xl text-stone-900">Ways to help</h3>
      {groups.map((group) => (
        <div key={group.id}>
          <h4 className="text-sm font-semibold uppercase tracking-wide text-stone-500">{group.label}</h4>
          <ul className="mt-2 space-y-2">
            {group.items.map((item) => (
              <li key={item.id} className="text-sm leading-relaxed text-stone-700">
                <span className="font-semibold">{item.label}</span>
                {item.examples && <span className="block text-stone-500">{item.examples}</span>}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {requestedItems.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold uppercase tracking-wide text-stone-500">Requested items</h4>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-stone-700">
            {requestedItems.map((item, index) => <li key={index}>{item}</li>)}
          </ul>
          <p className="mt-1 text-xs text-stone-500">Listed by the campaign owner, exactly as typed. No prices or quantities.</p>
        </div>
      )}
    </div>
  );
}

export default WaysToHelp;
