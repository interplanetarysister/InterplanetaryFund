import { useEffect, useState } from "react";

// Nature backdrops are code-split base64 modules (UTF-8 snapshot push
// cannot carry binary files). Each image loads on demand only where a
// card/hero actually renders it; the motif gradient paints first, so
// there is no layout shift while the chunk arrives.
//
// Fit-to-size: every backdrop ships an 800w variant and a 1600w retina
// variant (re-sourced from the credited original, or an honestly
// labeled AI-recreated adaptation where the original high-res file is
// unavailable — see NATURE_CREDITS). Retina/large viewports load the
// 1600w module so placements up to ~800 CSS px never upscale; smaller
// viewports keep the lighter 800w module.
const LOADERS = {
  canopy: () => import("./nature/canopy.mjs"),
  seedling: () => import("./nature/seedling.mjs"),
  aurora: () => import("./nature/aurora.mjs"),
  milky: () => import("./nature/milky.mjs"),
  garden: () => import("./nature/garden.mjs"),
  harvest: () => import("./nature/harvest.mjs"),
  shelter: () => import("./nature/shelter.mjs"),
  creative: () => import("./nature/creative.mjs"),
};
const LOADERS_1600 = {
  canopy: () => import("./nature/canopy-1600.mjs"),
  seedling: () => import("./nature/seedling-1600.mjs"),
  aurora: () => import("./nature/aurora-1600.mjs"),
  milky: () => import("./nature/milky-1600.mjs"),
  garden: () => import("./nature/garden-1600.mjs"),
  harvest: () => import("./nature/harvest-1600.mjs"),
  shelter: () => import("./nature/shelter-1600.mjs"),
  creative: () => import("./nature/creative-1600.mjs"),
};
const cache = new Map();

export function natureVariant() {
  if (typeof window === "undefined") return "800";
  const dpr = window.devicePixelRatio || 1;
  return window.innerWidth * dpr > 900 ? "1600" : "800";
}

export function useNatureImage(key) {
  const variant = natureVariant();
  const cacheKey = key ? `${key}-${variant}` : key;
  const [image, setImage] = useState(() => ({ cacheKey, src: cache.get(cacheKey) || "" }));
  useEffect(() => {
    if (!LOADERS[key]) { setImage({ cacheKey, src: "" }); return undefined; }
    if (cache.has(cacheKey)) { setImage({ cacheKey, src: cache.get(cacheKey) }); return undefined; }
    let alive = true;
    const loader = variant === "1600" ? LOADERS_1600[key] : LOADERS[key];
    loader()
      .then((mod) => { cache.set(cacheKey, mod.default); if (alive) setImage({ cacheKey, src: mod.default }); })
      .catch(() => {
        // Retina chunk failed: fall back to the 800w variant rather
        // than leaving the placement empty.
        if (variant !== "1600") { if (alive) setImage({ cacheKey, src: "" }); return; }
        LOADERS[key]()
          .then((mod) => { cache.set(cacheKey, mod.default); if (alive) setImage({ cacheKey, src: mod.default }); })
          .catch(() => { if (alive) setImage({ cacheKey, src: "" }); });
      });
    return () => { alive = false; };
  }, [key, variant, cacheKey]);
  return image.cacheKey === cacheKey ? image.src : (cache.get(cacheKey) || "");
}
