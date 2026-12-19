import { useEffect, useState } from "react";

// Nature backdrops are code-split base64 modules (UTF-8 snapshot push
// cannot carry binary files). Each image loads on demand only where a
// card/hero actually renders it; the motif gradient paints first, so
// there is no layout shift while the chunk arrives.
const LOADERS = {
  eclipse: () => import("./nature/eclipse.mjs"),
  nebula: () => import("./nature/nebula.mjs"),
  canopy: () => import("./nature/canopy.mjs"),
  seedling: () => import("./nature/seedling.mjs"),
  aurora: () => import("./nature/aurora.mjs"),
  milky: () => import("./nature/milky.mjs"),
  garden: () => import("./nature/garden.mjs"),
  harvest: () => import("./nature/harvest.mjs"),
  shelter: () => import("./nature/shelter.mjs"),
  creative: () => import("./nature/creative.mjs"),
};
const cache = new Map();

export function useNatureImage(key) {
  const [loaded, setLoaded] = useState(() => ({ key, src: cache.get(key) || "" }));
  const setSrc = (src) => setLoaded({ key, src });
  useEffect(() => {
    if (!LOADERS[key]) { setSrc(""); return undefined; }
    if (cache.has(key)) { setSrc(cache.get(key)); return undefined; }
    let alive = true;
    LOADERS[key]()
      .then((mod) => { cache.set(key, mod.default); if (alive) setSrc(mod.default); })
      .catch(() => { if (alive) setSrc(""); });
    return () => { alive = false; };
  }, [key]);
  return loaded.key === key ? loaded.src : (cache.get(key) || "");
}
