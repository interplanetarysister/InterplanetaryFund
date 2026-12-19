import { COSMIC_PHOTOS } from "@/lib/cosmicPhotos.mjs";
import React from "react";

export default function CosmicPhotoCredit({ photoKey, className = "" }) {
  const photo = COSMIC_PHOTOS[photoKey];
  if (!photo) return null;
  return <p className={"ifund-photo-credit " + className}>
    <a href={photo.source} target="_blank" rel="noopener noreferrer">{photo.title} · {photo.credit}</a>
    {" · "}<a href={photo.licenseUrl} target="_blank" rel="noopener noreferrer">{photo.license}</a>
    {" · Display cropped and shaded."}
  </p>;
}
