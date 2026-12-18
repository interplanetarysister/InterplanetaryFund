import { plural } from "./plural.mjs";

// Atlas only accepts campaign-provided, explicitly approved broad locations.
// No inferred street, geocoding, payment, donation or demographic fields.
function coordinate(value, max) {
  const text = typeof value === "string" ? value.trim() : "";
  if (typeof value !== "number" && !/^[+-]?\d+(?:\.\d+)?$/u.test(text)) return null;
  const number = typeof value === "number" ? value : Number(text);
  if (!Number.isFinite(number) || Math.abs(number) > max) return null;
  // The storage contract publishes at most one decimal place. Do not round
  // a more precise upstream value into an apparent organizer-approved pin.
  const tenths = Math.round(number * 10);
  return Math.abs(number * 10 - tenths) <= 1e-9 ? tenths / 10 : null;
}

export function mapAtlasCampaign(row = {}) {
  const approved = row.map_opt_in === true;
  const label = approved && typeof row.public_location_label === "string"
    ? row.public_location_label.trim() : "";
  const lat = approved ? coordinate(row.map_latitude, 90) : null;
  const lng = approved ? coordinate(row.map_longitude, 180) : null;
  const canShow = approved && isBroadPublicLocationLabel(label) && lat !== null && lng !== null;
  return {
    id:String(row.id || ""),
    title:String(row.title || "Untitled campaign"),
    summary:String(row.summary || ""),
    category:String(row.category || "other"),
    status:String(row.status || "draft"),
    map_opt_in:approved,
    location:canShow ? label : "",
    latitude:canShow ? lat : null,
    longitude:canShow ? lng : null,
  };
}
export function mapPublicAtlasRows(rows) {
  return rows.filter(row => row?.status === "active").map(mapAtlasCampaign);
}
export function isApprovedAtlasLocation(row) {
  return row?.map_opt_in === true &&
    typeof row.location === "string" && isBroadPublicLocationLabel(row.location) &&
    coordinate(row.latitude,90) !== null && coordinate(row.longitude,180) !== null;
}
export function atlasLocationRows(campaigns = []) {
  const counts = new Map();
  for (const campaign of campaigns) {
    if (campaign.status !== "active" || !isApprovedAtlasLocation(campaign)) continue;
    const label=campaign.location.trim().replace(/\s+/gu," ");
    const key=label.toLocaleLowerCase("en-US");
    const entry=counts.get(key);
    if (entry) entry.value++;
    else counts.set(key,{name:label,value:1});
  }
  return [...counts.values()].sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name))
    .map(entry=>({...entry,label:plural(entry.value, "campaign")}));
}
export function atlasLocationSummary(campaigns = []) {
  const published=campaigns.filter(c=>c.status==="active");
  const mapped=published.filter(isApprovedAtlasLocation).length;
  return {published:published.length,mapped,unmapped:published.length-mapped,nonPublic:campaigns.length-published.length};
}

/**
 * Advisory client-side privacy screening for an organizer's public location label.
 * This is not geocoding or proof that a label is a safe/public place. The owner
 * must approve a broad city/region. These patterns reject obvious address/ZIP
 * strings without disallowing common locations such as "District 9, Seattle".
 */
export function isBroadPublicLocationLabel(value) {
  const label=String(value??"").trim();
  if(label.length<2||label.length>80)return false;
  if(/\b\d{5}(?:-\d{4})?\b/u.test(label))return false;
  if(/\b(?:p\.?\s*o\.?\s*box|apartment|apt\.?\s*#?\d+|suite\s*\d+|unit\s*#?\d+)\b/iu.test(label))return false;
  if(/^\s*\d{1,6}\s+(?:(?:[\p{L}'-]+|[NSEW])\s+){0,5}(?:street|st\.?|avenue|ave\.?|road|rd\.?|boulevard|blvd\.?|drive|dr\.?|lane|ln\.?|court|ct\.?|way|place|pl\.?)\b/iu.test(label))return false;
  return true;
}
