// Cyberpunk-nature Phase 2: Star Chart sectors, category re-skins,
// nature-image credits, and milestone blooms.
//
// Sectors group the REAL campaign categories (categoryLabels in
// CampaignCard.jsx) for the Missions in Orbit / Star Chart filters.
// Every category belongs to exactly one sector, so sector filtering is
// real category filtering — never a separate invented taxonomy.
//   Care       violet  — medical, memorial, animals
//   Renewal    emerald — environment, community
//   Innovation cyan    — education, business, other
//   Shelter    copper/warmth (defined Phase 2; preview left it open)
//              — emergency, disaster_relief
//   Creative   pink (defined Phase 2; preview left it open) — creative
export const SECTORS = Object.freeze([
  { id: "all", label: "All", sub: "Every mission", accent: "#72E8F3", ink: "#0E7490", motif: "constellation", image: "milky", categories: null },
  { id: "care", label: "Care", sub: "Medical, memorial & animals", accent: "#A48BFF", ink: "#6D28D9", motif: "leaf-vein", image: "seedling", categories: ["medical", "memorial", "animals"] },
  { id: "renewal", label: "Renewal", sub: "Planet & community", accent: "#45D9A8", ink: "#047857", motif: "vine-circuit", image: "canopy", categories: ["environment", "community"] },
  { id: "innovation", label: "Innovation", sub: "Education, business & ideas", accent: "#72E8F3", ink: "#0E7490", motif: "aurora-mesh", image: "aurora", categories: ["education", "business", "other"] },
  { id: "shelter", label: "Shelter", sub: "Emergency & disaster relief", accent: "#E0653A", ink: "#9A3412", motif: "topographic", image: "shelter", categories: ["emergency", "disaster_relief"] },
  { id: "creative", label: "Creative", sub: "Art & creative work", accent: "#E77AC4", ink: "#BE185D", motif: "constellation", image: "creative", categories: ["creative"] },
]);

export function sectorForCategory(category) {
  return SECTORS.find((s) => s.categories?.includes(category)) || SECTORS[3];
}

export function sectorById(id) {
  return SECTORS.find((s) => s.id === id) || SECTORS[0];
}

// Real filtering: a sector shows exactly the campaigns whose stored
// category belongs to it. "all" (or an unknown sector) shows everything.
export function filterBySector(campaigns, sectorId) {
  const sector = sectorById(sectorId);
  if (!sector.categories) return [...(campaigns || [])];
  return (campaigns || []).filter((c) => sector.categories.includes(c.category));
}

// Context-matched nature backdrop per category. This is template
// scenery only — a campaign's own cover image always takes precedence
// and the backdrop is never presented as the campaign's photo.
export const CATEGORY_IMAGE = Object.freeze({
  medical: "seedling", memorial: "seedling", animals: "seedling",
  environment: "canopy", community: "harvest",
  education: "milky", business: "aurora", other: "garden",
  emergency: "shelter", disaster_relief: "shelter",
  creative: "creative",
});

export function natureImageForCategory(category) {
  return CATEGORY_IMAGE[category] || "garden";
}

// Provenance for every bundled nature photograph. Each ships 800w and
// 1600w retina variants (lib/nature/*.mjs base64 modules, code-split);
// no hotlinks. Retina variants re-verified 2026-12-20: five re-sourced
// from the Wikimedia original at full resolution; three Unsplash
// originals are not retrievable at high resolution (source pages no
// longer carry them), so those retina variants are AI-recreated
// adaptations from the credited reference and are labeled as such
// wherever credits render. Credit lines render in the Photo credits
// collapsible on Discover and campaign pages and in full in Help
// (/help/image-credits) — not in the Fueling Bay (Mikki 2026-12-20).
export const NATURE_CREDITS = Object.freeze([
  { key: "canopy", title: "Trees and sunshine (Muir Woods sequoias)", author: "Richs5812", license: "Public domain", source: "https://commons.wikimedia.org/wiki/File:Trees_and_sunshine.JPG", retina: "1600x1200, re-sourced from the 2048x1536 original" },
  { key: "seedling", title: "Hands holding soil and a young seedling", author: "Madara", license: "Unsplash License", source: "https://ksda1.net/development", retina: "1600x856 AI-recreated adaptation of the credited image (original high-res unavailable)" },
  { key: "aurora", title: "Aurora Borealis, Tromsø, Norway", author: "Andi Gentsch", license: "CC BY-SA 2.0", source: "https://commons.wikimedia.org/wiki/File:Aurora_Borealis_Troms%C3%B8_Norway.jpg", retina: "1600x1060, re-sourced from the 4634x3069 original" },
  { key: "milky", title: "Milky Way above trees, Blue Rock Estate", author: "Andy Schneider", license: "CC0 1.0", source: "https://commons.wikimedia.org/wiki/File:Milky_Way_above_trees_1_(Unsplash).jpg", retina: "1600x1067, re-sourced from the 5760x3840 original" },
  { key: "garden", title: "UBC Botanical Garden, Vancouver", author: "Daderot", license: "CC0 1.0", source: "https://commons.wikimedia.org/wiki/File:General_view_-_UBC_Botanical_Garden_-_Vancouver,_Canada_-_DSC08307.jpg", retina: "1600x1067, re-sourced from the 5472x3648 original" },
  { key: "harvest", title: "Organic farming in Richmond, Virginia (Amy Hicks harvesting greens)", author: "U.S. Department of Agriculture", license: "Public domain (U.S. federal work)", source: "https://commons.wikimedia.org/wiki/File:Organic_farming_in_Richmond%2C_Virginia_%289284%29.jpg", retina: "1600x1062, re-sourced from the 4288x2848 original" },
  { key: "shelter", title: "House at dusk behind wildflowers", author: "Valentina Locatelli", license: "Unsplash License", source: "https://unsplash.com/photos/P8bsrm8KbM0", retina: "1600x1072 AI-recreated adaptation inspired by the credited image (original high-res unavailable)" },
  { key: "creative", title: "Colorful street mural", author: "Javier Bosch", license: "Unsplash License", source: "https://learninginstitute.implement.dk/insights", retina: "1600x1200 AI-recreated adaptation of the credited image (original high-res unavailable)" },
]);

// Milestone blooms for Transmissions: computed from the same real
// verified raised/goal progress as the orbit ring and progress vine.
// A bloom is shown as reached only when real progress reaches it.
export const MILESTONES = Object.freeze([25, 50, 75, 100]);

export function milestoneBlooms(percentage) {
  const pct = percentage === null || percentage === undefined || percentage === "" || !Number.isFinite(Number(percentage)) ? null : Math.max(0, Math.min(100, Number(percentage)));
  return MILESTONES.map((mark) => ({ mark, reached: pct !== null && pct >= mark, known: pct !== null }));
}
