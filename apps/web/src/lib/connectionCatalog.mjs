// Independent member catalog, curated from the Base44 reference. UI-only catalog:
// no imported credentials, connection claims, provider authorizations, or fees.
export const CONNECTION_PLATFORMS = Object.freeze([
  {
    "id": "justgiving",
    "name": "JustGiving",
    "kind": "crowdfunding",
    "method": "link",
    "site": "https://www.justgiving.com",
    "accent": "#ee2b63",
    "icon": "justgiving"
  },
  {
    "id": "gofundme",
    "name": "GoFundMe",
    "kind": "crowdfunding",
    "method": "link",
    "site": "https://www.gofundme.com",
    "accent": "#00b964",
    "icon": "gofundme"
  },
  {
    "id": "kickstarter",
    "name": "Kickstarter",
    "kind": "crowdfunding",
    "method": "link",
    "site": "https://www.kickstarter.com",
    "accent": "#05ce78",
    "icon": "kickstarter"
  },
  {
    "id": "indiegogo",
    "name": "Indiegogo",
    "kind": "crowdfunding",
    "method": "link",
    "site": "https://www.indiegogo.com",
    "accent": "#eb1478",
    "icon": "indiegogo"
  },
  {
    "id": "fundrazr",
    "name": "FundRazr",
    "kind": "crowdfunding",
    "method": "link",
    "site": "https://fundrazr.com",
    "accent": "#0066cc",
    "icon": "fundrazr"
  },
  {
    "id": "fundly",
    "name": "Fundly",
    "kind": "crowdfunding",
    "method": "link",
    "site": "https://fundly.com",
    "accent": "#00a651",
    "icon": "fundly"
  },
  {
    "id": "givesendgo",
    "name": "GiveSendGo",
    "kind": "crowdfunding",
    "method": "link",
    "site": "https://www.givesendgo.com",
    "accent": "#3b82f6",
    "icon": "givesendgo"
  },
  {
    "id": "kofi",
    "name": "Ko-fi",
    "kind": "crowdfunding",
    "method": "link",
    "site": "https://ko-fi.com",
    "accent": "#ff5e5b",
    "icon": "kofi"
  },
  {
    "id": "buymeacoffee",
    "name": "Buy Me a Coffee",
    "kind": "crowdfunding",
    "method": "link",
    "site": "https://www.buymeacoffee.com",
    "accent": "#ffdd00",
    "icon": "buymeacoffee"
  },
  {
    "id": "patreon",
    "name": "Patreon",
    "kind": "crowdfunding",
    "method": "secure",
    "site": "https://www.patreon.com",
    "accent": "#ff424d",
    "icon": "patreon"
  },
  {
    "id": "spotfund",
    "name": "Spotfund",
    "kind": "crowdfunding",
    "method": "link",
    "site": "https://www.spotfund.com",
    "accent": "#8b5cf6",
    "icon": "spotfund"
  },
  {
    "id": "eventbrite",
    "name": "Eventbrite",
    "kind": "crowdfunding",
    "method": "secure",
    "site": "https://www.eventbrite.com",
    "accent": "#f05537",
    "icon": "eventbrite"
  },
  {
    "id": "gumroad",
    "name": "Gumroad",
    "kind": "crowdfunding",
    "method": "link",
    "site": "https://gumroad.com",
    "accent": "#ff90e8",
    "icon": "gumroad"
  },
  {
    "id": "custom",
    "name": "Custom Campaign URL",
    "kind": "crowdfunding",
    "method": "link",
    "site": "",
    "accent": "#64748b",
    "icon": "custom"
  },
  {
    "id": "givebutter",
    "name": "Givebutter",
    "kind": "crowdfunding",
    "method": "link",
    "site": "https://givebutter.com",
    "accent": "#00b0ff",
    "icon": "givebutter"
  },
  {
    "id": "donorbox",
    "name": "Donorbox",
    "kind": "crowdfunding",
    "method": "link",
    "site": "https://donorbox.org",
    "accent": "#1a2b4b",
    "icon": "donorbox"
  },
  {
    "id": "wordpress_com",
    "name": "WordPress.com",
    "kind": "social",
    "method": "link",
    "site": "https://wordpress.com",
    "accent": "#21759b",
    "icon": "wordpress"
  },
  {
    "id": "bluesky",
    "name": "Bluesky",
    "kind": "social",
    "method": "link",
    "site": "https://bsky.app",
    "accent": "#0085ff",
    "icon": "bluesky"
  },
  {
    "id": "mastodon",
    "name": "Mastodon",
    "kind": "social",
    "method": "link",
    "site": "https://joinmastodon.org",
    "accent": "#6364ff",
    "icon": "mastodon"
  },
  {
    "id": "facebook",
    "name": "Facebook",
    "kind": "social",
    "method": "secure",
    "site": "https://www.facebook.com",
    "accent": "#1877f2",
    "icon": "facebook"
  },
  {
    "id": "instagram",
    "name": "Instagram",
    "kind": "social",
    "method": "secure",
    "site": "https://www.instagram.com",
    "accent": "#e1306c",
    "icon": "instagram"
  },
  {
    "id": "threads",
    "name": "Threads",
    "kind": "social",
    "method": "link",
    "site": "https://www.threads.com",
    "accent": "#101010",
    "icon": "threads"
  },
  {
    "id": "x",
    "name": "X (Twitter)",
    "kind": "social",
    "method": "secure",
    "site": "https://x.com",
    "accent": "#000000",
    "icon": "x"
  },
  {
    "id": "linkedin",
    "name": "LinkedIn",
    "kind": "social",
    "method": "secure",
    "site": "https://www.linkedin.com",
    "accent": "#0a66c2",
    "icon": "linkedin"
  },
  {
    "id": "tiktok",
    "name": "TikTok",
    "kind": "social",
    "method": "secure",
    "site": "https://www.tiktok.com",
    "accent": "#010101",
    "brand": "#FE2C55",
    "icon": "tiktok"
  },
  {
    "id": "pinterest",
    "name": "Pinterest",
    "kind": "social",
    "method": "secure",
    "site": "https://www.pinterest.com",
    "accent": "#e60023",
    "icon": "pinterest"
  },
  {
    "id": "reddit",
    "name": "Reddit",
    "kind": "social",
    "method": "secure",
    "site": "https://www.reddit.com",
    "accent": "#ff4500",
    "icon": "reddit"
  },
  {
    "id": "youtube",
    "name": "YouTube",
    "kind": "social",
    "method": "secure",
    "site": "https://www.youtube.com",
    "accent": "#ff0000",
    "icon": "youtube"
  },
  {
    "id": "telegram",
    "name": "Telegram",
    "kind": "social",
    "method": "link",
    "site": "https://telegram.org",
    "accent": "#2aabee",
    "icon": "telegram"
  },
  {
    "id": "twitch",
    "name": "Twitch",
    "kind": "social",
    "method": "secure",
    "site": "https://www.twitch.tv",
    "accent": "#9146ff",
    "icon": "twitch"
  },
  {
    "id": "discord",
    "name": "Discord",
    "kind": "social",
    "method": "secure",
    "site": "https://discord.com",
    "accent": "#5865f2",
    "icon": "discord"
  },
  {
    "id": "gmail",
    "name": "Gmail",
    "kind": "app",
    "method": "guide",
    "site": "https://mail.google.com",
    "accent": "#64748b",
    "brand": "#EA4335",
    "icon": "gmail"
  },
  {
    "id": "googledrive",
    "name": "Google Drive",
    "kind": "app",
    "method": "guide",
    "site": "https://drive.google.com",
    "accent": "#64748b",
    "brand": "#188038",
    "icon": "googledrive"
  },
  {
    "id": "googlecalendar",
    "name": "Google Calendar",
    "kind": "app",
    "method": "guide",
    "site": "https://calendar.google.com",
    "accent": "#64748b",
    "brand": "#4285F4",
    "icon": "googlecalendar"
  },
  {
    "id": "google_contacts",
    "name": "Google Contacts",
    "kind": "app",
    "method": "guide",
    "site": "https://contacts.google.com",
    "accent": "#64748b",
    "brand": "#4285F4",
    "icon": "googlecontacts"
  },
  {
    "id": "google_photos",
    "name": "Google Photos",
    "kind": "app",
    "method": "guide",
    "site": "https://photos.google.com",
    "accent": "#64748b",
    "brand": "#F9AB00",
    "icon": "googlephotos"
  },
  {
    "id": "googlesheets",
    "name": "Google Sheets",
    "kind": "app",
    "method": "guide",
    "site": "https://sheets.google.com",
    "accent": "#64748b",
    "brand": "#34A853",
    "icon": "googlesheets"
  },
  {
    "id": "googledocs",
    "name": "Google Docs",
    "kind": "app",
    "method": "guide",
    "site": "https://docs.google.com",
    "accent": "#64748b",
    "brand": "#4285F4",
    "icon": "googledocs"
  },
  {
    "id": "googleforms",
    "name": "Google Forms",
    "kind": "app",
    "method": "guide",
    "site": "https://forms.google.com",
    "accent": "#64748b",
    "brand": "#7248B9",
    "icon": "googleforms"
  },
  {
    "id": "googletasks",
    "name": "Google Tasks",
    "kind": "app",
    "method": "guide",
    "site": "https://tasks.google.com",
    "accent": "#64748b",
    "brand": "#4285F4",
    "icon": "googletasks"
  },
  {
    "id": "slack",
    "name": "Slack",
    "kind": "app",
    "method": "secure",
    "site": "https://slack.com",
    "accent": "#64748b",
    "brand": "#4A154B",
    "icon": "slack"
  },
  {
    "id": "notion",
    "name": "Notion",
    "kind": "app",
    "method": "secure",
    "site": "https://www.notion.com",
    "accent": "#64748b",
    "brand": "#000000",
    "icon": "notion"
  },
  {
    "id": "todoist",
    "name": "Todoist",
    "kind": "app",
    "method": "secure",
    "site": "https://todoist.com",
    "accent": "#64748b",
    "brand": "#E44332",
    "icon": "todoist"
  },
  {
    "id": "outlook",
    "name": "Outlook",
    "kind": "app",
    "method": "guide",
    "site": "https://outlook.live.com",
    "accent": "#64748b",
    "brand": "#0078D4",
    "icon": "microsoftoutlook"
  },
  {
    "id": "microsoft_teams",
    "name": "Microsoft Teams",
    "kind": "app",
    "method": "guide",
    "site": "https://teams.microsoft.com",
    "accent": "#64748b",
    "brand": "#6264A7",
    "icon": "microsoftteams"
  },
  {
    "id": "one_drive",
    "name": "OneDrive",
    "kind": "app",
    "method": "guide",
    "site": "https://onedrive.live.com",
    "accent": "#64748b",
    "brand": "#0078D4",
    "icon": "onedrive"
  },
  {
    "id": "dropbox",
    "name": "Dropbox",
    "kind": "app",
    "method": "guide",
    "site": "https://www.dropbox.com",
    "accent": "#64748b",
    "brand": "#0061FF",
    "icon": "dropbox"
  },
  {
    "id": "github",
    "name": "GitHub",
    "kind": "app",
    "method": "secure",
    "site": "https://github.com",
    "accent": "#64748b",
    "brand": "#181717",
    "icon": "github"
  },
  {
    "id": "gitlab",
    "name": "GitLab",
    "kind": "app",
    "method": "guide",
    "site": "https://gitlab.com",
    "accent": "#64748b",
    "brand": "#FC6D26",
    "icon": "gitlab"
  },
  {
    "id": "google",
    "name": "Google Account",
    "kind": "app",
    "method": "secure",
    "site": "https://accounts.google.com",
    "accent": "#4285F4",
    "icon": "google"
  }
].map(row=>Object.freeze(row)));
export const OAUTH_PLATFORM_IDS = Object.freeze({
 facebook:"facebook_pages",instagram:"instagram",youtube:"youtube",linkedin:"linkedin",tiktok:"tiktok",x:"x",google:"google",
 discord:"discord",github:"github",twitch:"twitch",slack:"slack",patreon:"patreon",eventbrite:"eventbrite",
 pinterest:"pinterest",reddit:"reddit",notion:"notion",todoist:"todoist"
});
export const CONNECTION_PROVIDER_ALIASES = Object.freeze({
 facebook_pages:["facebook_pages","facebook"],instagram:["instagram","instagram_business"],
 youtube:["youtube","youtube_channel"],google:["google","google_account"],
 linkedin:["linkedin"],tiktok:["tiktok"],x:["x","twitter"],
 discord:["discord"],github:["github"],twitch:["twitch"],slack:["slack"],
 patreon:["patreon"],eventbrite:["eventbrite"],pinterest:["pinterest"],reddit:["reddit"],notion:["notion"],todoist:["todoist"]
});
export function matchesStoredConnection(row,providerId) {
 return Boolean(row && (CONNECTION_PROVIDER_ALIASES[providerId] || [providerId]).includes(row.provider));
}
export const PLATFORM_KIND_NAMES = Object.freeze({all:"All platforms",crowdfunding:"Fundraising",social:"Social & sharing",app:"Apps & productivity"});
export function selectedConnectionPlatform(id) { return CONNECTION_PLATFORMS.find(row=>row.id===id)||null; }
export function connectionSteps(platform,{secure=false,hasSavedLink=false}={}) {
 if (!platform) return [];
 if (secure) return ["Select Connect securely below.", "Sign in on "+platform.name+" with your own account.", "Review the request on "+platform.name+" and approve only what you wish to share.", "Return to IFund to see your connected account."];
 if (platform.kind==="app") return ["Select Open "+platform.name+" below.", "Sign in on "+platform.name+" using your own account.", "Return to IFund to manage your campaigns. This shortcut does not share account access."];
 return ["Open your existing "+platform.name+" "+(platform.kind==="crowdfunding"?"fundraiser":"profile")+" page.", "Copy its public page address.", hasSavedLink?"Use Update link below to replace the saved address.":"Paste the page address below and choose Save link.", "Your link will be saved privately in IFund. Account access and publishing are separate choices."];
}

// Brand-colored icons and the glowing connected card (Connections page).
// Every platform carries its real brand color in `brand` where `accent` was a
// generic placeholder, falling back to `accent` otherwise. The only platforms
// whose display color stays near-black are the ones whose brand genuinely is
// monochrome (X, Threads, GitHub, Notion); "Custom Campaign URL" has no brand
// and keeps the neutral slate. Never invent a color for those.
export function platformBrandColor(platform) {
  return (platform?.brand || platform?.accent || "#64748b").toUpperCase();
}
function hexChannels(hex) {
  const clean = String(hex || "").replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const value = parseInt(clean, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}
export function relativeLuminance(hex) {
  const channels = hexChannels(hex);
  if (!channels) return 0;
  const linear = channels.map(channel => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}
// Brand glyphs sit on a white chip in both themes, so very light brand colors
// (yellow, light pink, amber) are darkened toward black until they stay
// visible. Hue is preserved; only the lightness changes. Dark brand colors
// are returned unchanged.
export function brandIconColor(hex) {
  const channels = hexChannels(hex);
  if (!channels) return "#64748B";
  if (relativeLuminance(hex) <= 0.35) return ("#" + channels.map(c => c.toString(16).padStart(2, "0")).join("")).toUpperCase();
  return ("#" + channels.map(c => Math.round(c * 0.55).toString(16).padStart(2, "0")).join("")).toUpperCase();
}
export function hexToRgba(hex, alpha) {
  const channels = hexChannels(hex);
  if (!channels) return "rgba(100,116,139," + alpha + ")";
  return "rgba(" + channels[0] + "," + channels[1] + "," + channels[2] + "," + alpha + ")";
}
// Honest icon state for one platform on the Connections page:
// - "connected": a verified stored record exists for this platform.
// - "available": the member can start connecting now — a public-link or
//   guide shortcut always can; secure sign-in only when the provider app is
//   registered (providerReady). Nothing is shown as available that is not.
// - "unavailable": secure sign-in is not set up yet (or readiness is unknown
//   because the member is signed out). It keeps the muted icon treatment.
export function connectionIconState(platform, { connected = false, providerReady = {} } = {}) {
  if (!platform) return "unavailable";
  if (connected) return "connected";
  if (platform.method !== "secure") return "available";
  const oauthId = OAUTH_PLATFORM_IDS[platform.id];
  return oauthId && providerReady[oauthId] === true ? "available" : "unavailable";
}
// Brand-color glow for a connected icon card. Static (no animation, so no
// reduced-motion or layout-shift concern): a solid brand ring plus a soft
// outer glow in the same brand color. It reads differently from the small
// green/blue status dots and from the cyan selected-platform outline.
// Near-black brands (X, Threads, GitHub, Notion) would vanish on the dark
// card, so their glow is lifted to a light neutral — the icon itself keeps
// the true brand color.
export function connectedGlowStyle(platform) {
  const brand = platformBrandColor(platform);
  const glow = relativeLuminance(brand) < 0.05 ? "#E2E8F0" : brand;
  return { boxShadow: "0 0 0 2px " + glow + ", 0 0 18px 3px " + hexToRgba(glow, 0.45) + ", 0 0 42px 6px " + hexToRgba(glow, 0.22) };
}
