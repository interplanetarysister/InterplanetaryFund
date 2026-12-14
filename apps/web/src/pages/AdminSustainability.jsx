import PlanetaryImpact from "./PlanetaryImpact";

/**
 * Admin Console sustainability tab (AdminHub, /admin?tab=sustainability).
 * Renders the same public Planetary Impact page inside the admin console —
 * the reporting itself is public data only (see PlanetaryImpact.jsx).
 * Admin-only content, if ever added, goes HERE, outside PlanetaryImpact:
 * the public /planetary-impact route renders PlanetaryImpact directly and
 * ungated, so anything added to that component is public by definition.
 * This wrapper is the seam that keeps future admin-only reporting from
 * leaking through the public route (repo audit gap #17).
 */
export default function AdminSustainability() {
  return <PlanetaryImpact embedded />;
}
