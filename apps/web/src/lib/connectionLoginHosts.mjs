// Trusted provider sign-in hosts for the OAuth start redirect.
//
// Moved verbatim from apps/web/src/pages/Connections.jsx so the onboarding
// connections step reuses the exact same check. A start URL is only opened
// when it is https, carries no embedded credentials, and belongs to the
// provider's allow-listed host (or a subdomain of it).
export const TRUSTED_LOGIN_HOSTS = Object.freeze({
  facebook_pages: ["facebook.com"],
  instagram: ["instagram.com"],
  youtube: ["accounts.google.com"],
  google: ["accounts.google.com"],
  linkedin: ["linkedin.com"],
  tiktok: ["tiktok.com"],
  x: ["x.com", "twitter.com"],
  discord: ["discord.com"],
  github: ["github.com"],
  twitch: ["twitch.tv"],
  slack: ["slack.com"],
  patreon: ["patreon.com"],
  eventbrite: ["eventbrite.com"],
  pinterest: ["pinterest.com"],
  reddit: ["reddit.com"],
  notion: ["notion.com"],
  todoist: ["todoist.com"],
});

export function hostIsTrusted(provider, url) {
  const hosts = TRUSTED_LOGIN_HOSTS[provider] || [];
  try {
    const u = new URL(url);
    return (
      u.protocol==="https:" &&
      !u.username &&
      !u.password &&
      hosts.some((host) => u.hostname === host || u.hostname.endsWith("." + host))
    );
  } catch {
    return false;
  }
}
