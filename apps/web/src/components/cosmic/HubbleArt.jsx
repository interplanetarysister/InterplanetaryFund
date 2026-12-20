import React, { useEffect, useState } from "react";
import { hubbleSurface, loadHubbleArt, loadHubbleVariant, HUBBLE_LICENSE } from "@/lib/hubbleArt.mjs";

// One coordinated-art surface: a credited ESA/Hubble scene crop with
// its full, visible, linked CC BY 4.0 credit rendered with the image
// (never hidden or disassociated — see lib/hubbleArt.mjs). The crop
// loads lazily as its own chunk; aspect ratio is preserved via the
// intrinsic width/height so layout never shifts. Decorative uses pass
// decorative (empty alt) but the credit still renders.
export default function HubbleArt({
  surface,
  className = "",
  imgClassName = "",
  decorative = false,
  eager = false,
  creditClassName = "",
  children,
}) {
  const info = hubbleSurface(surface);
  const [src, setSrc] = useState(null);
  useEffect(() => {
    if (!info) return undefined;
    let active = true;
    (info.variantInfo ? loadHubbleVariant(info.variantInfo.file) : loadHubbleArt(info.scene, info.crop))
      .then((url) => { if (active) setSrc(url); })
      .catch(() => { if (active) setSrc(null); });
    return () => { active = false; };
  }, [info?.scene, info?.crop, info?.variantInfo?.file]);
  if (!info) return null;
  const { sceneInfo, cropInfo } = info;
  return (
    <figure className={`ifund-hubble-art ${className}`} data-art-surface={surface} data-art-scene={info.scene}>
      <span className="ifund-hubble-art-frame" style={{ aspectRatio: `${cropInfo.width} / ${cropInfo.height}` }}>
        {src && (
          <img
            src={src}
            alt={decorative ? "" : sceneInfo.alt}
            width={cropInfo.width}
            height={cropInfo.height}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            className={imgClassName}
            style={{ objectPosition: info.position || "center" }}
          />
        )}
        {children}
      </span>
      <figcaption className={`ifund-hubble-credit ${creditClassName}`}>
        {sceneInfo.title}:{" "}
        <a href={sceneInfo.source} target="_blank" rel="noopener noreferrer">{sceneInfo.credit}</a>
        {" · "}
        <a href={HUBBLE_LICENSE.url} target="_blank" rel="noopener noreferrer">{HUBBLE_LICENSE.name}</a>
        {info.variantInfo?.kind === "ai" ? " · AI-recreated adaptation of the credited image, cropped/resized" : " · cropped/resized"}
      </figcaption>
    </figure>
  );
}
