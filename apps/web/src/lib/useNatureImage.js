import { useEffect, useState } from "react";

// Nature backdrops are code-split base64 modules (UTF-8 snapshot push
// cannot carry binary files). Each image loads on demand only where a
// card/hero actually renders it; the motif gradient paints first, so
// there is no layout shift while the chunk arrives.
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
const cache = new Map();

export function useNatureImage(key) {
  const [image, setImage] = useState(() => ({ key, src: cache.get(key) || "" }));
  useEffect(() => {
    if (!LOADERS[key]) { setImage({ key, src: "" }); return undefined; }
    if (cache.has(key)) { setImage({ key, src: cache.get(key) }); return undefined; }
    let alive = true;
    LOADERS[key]()
      .then((mod) => { cache.set(key, mod.default); if (alive) setImage({ key, src: mod.default }); })
      .catch(() => { if (alive) setImage({ key, src: "" }); });
    return () => { alive = false; };
  }, [key]);
  return image.key === key ? image.src : (cache.get(key) || "");
}
