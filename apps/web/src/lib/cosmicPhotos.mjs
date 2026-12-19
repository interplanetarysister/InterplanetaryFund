// Local, credited photographs. Event names are navigation themes, NOT
// claims that the photo depicts that event. No third-party image requests.
import { eventForPath } from "./cosmicEvents.js";
export const COSMIC_PHOTOS = Object.freeze({
  eclipse: { title: "Total solar eclipse, 8 April 2024", credit: "NASA / Keegan Barber", source: "https://science.nasa.gov/image-detail/amf-nhq202404080101/", license: "NASA media guidelines", licenseUrl: "https://www.nasa.gov/nasa-brand-center/images-and-media/" },
  nebula: { title: "Pillars of Creation, Eagle Nebula", credit: "NASA, ESA/Hubble and the Hubble Heritage Team", source: "https://esahubble.org/images/heic1501a/", license: "CC BY 4.0", licenseUrl: "https://creativecommons.org/licenses/by/4.0/" },
  milky: { title: "Milky Way above trees", credit: "Andy Schneider", source: "https://en.wikiquote.org/wiki/File:Milky_Way_above_trees_1_(Unsplash).jpg", license: "CC0", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/" },
  aurora: { title: "Aurora borealis, Tromsø", credit: "Andi Gentsch", source: "https://en.wikivoyage.org/wiki/File:Aurora_Borealis_Troms%C3%B8_Norway.jpg", license: "CC BY-SA 2.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/" },
});
export function photoForEvent(event) {
  if (!event || event === "none") return null;
  if (["eclipse", "lunar-eclipse"].includes(event)) return "eclipse";
  if (["nebula", "supernova", "solar-flare", "black-hole"].includes(event)) return "nebula";
  if (event === "aurora") return "aurora";
  return "milky";
}
export function photoForPath(pathname = "/") {
  // Dense policy, consent, security and money views remain quiet.
  if (/^\/(?:embed|terms|privacy|health-privacy|delete-account|legal|community-guidelines|ai-use-disclosure|oauth|auth|permissions|devices|finances|withdrawals|ledger|admin\/(?:finance|audit|deletions))(?:\/|$)/.test(pathname)) return null;
  if (pathname === "/") return "eclipse";
  if (pathname === "/create") return "eclipse";
  return photoForEvent(eventForPath(pathname));
}
