import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FUELING_AMOUNT_CHIPS, feeScheduleLabel, fuelingPayload } from "../src/lib/fuelingBay.mjs";
import { parseDonationCents } from "../src/lib/donationAmount.mjs";
import { NATURE_CREDITS } from "../src/lib/sectorThemes.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const dialog = read("src/components/payments/CampaignDonationDialog.jsx");
const support = read("src/components/payments/PlatformSupportDonationDialog.jsx");
const donate = read("src/pages/Donate.jsx");

test("Fueling Bay chips and custom amount limits match existing checkout", () => {
  assert.deepEqual([...FUELING_AMOUNT_CHIPS], [5, 10, 25, 50, 100, 250]);
  assert.equal(parseDonationCents("1"), 100);
  assert.equal(parseDonationCents("1000000"), 100000000);
  assert.equal(parseDonationCents("0.99"), null);
  assert.equal(parseDonationCents("1000000.01"), null);
  assert.match(dialog, /FUELING_AMOUNT_CHIPS\.map/);
  assert.match(support, /FUELING_AMOUNT_CHIPS\.map/);
});

test("Mission Payload math is exact, planets $1 points-only line included", () => {
  const payload = fuelingPayload({ giftCents: 2500, supportCents: 250, coverCents: 108, planetCount: 3 });
  assert.equal(payload.planetsCents, 300);
  assert.equal(payload.totalCents, 2500 + 250 + 108 + 300);
  assert.equal(payload.lines.reduce((sum, line) => sum + line.cents, 0), payload.totalCents);
  assert.match(payload.lines.at(-1).label, /points only, no cash value/);
  assert.equal(fuelingPayload({ giftCents: -1 }), null);
  assert.equal(fuelingPayload({ giftCents: 25.5 }), null);
  // Dialog total stays gift + support + cover: planets are separate.
  assert.match(dialog, /not added to this total/);
});

test("defaults preserved: Station Support unchecked, fee cover pre-selected to $0 slider", () => {
  assert.match(dialog, /const \[support,setSupport\]=useState\(false\)/);
  assert.match(dialog, /const \[coverOn,setCoverOn\]=useState\(true\)/);
  assert.match(support, /const \[coverOn, setCoverOn\] = useState\(true\)/);
  for (const src of [dialog, support]) {
    // Shared slide-to-choose component (2026-12-20, typing removed).
    assert.match(src, /<FeeCoverSlider/);
    assert.match(src, /PayPal fees &amp; handling/);
  }
  const slider = read("src/components/payments/FeeCoverSlider.jsx");
  assert.match(slider, /type="range" min="0" max=\{suggestedFee\}/);
  assert.match(slider, /slide from zero to the full fee/);
  assert.equal(feeScheduleLabel({ percent: 2.89, fixedCents: 29 }), "2.89% + $0.29");
  assert.equal(feeScheduleLabel(null), null);
});

test("renames with plain sublabels, routes unchanged", () => {
  for (const label of ["Fueling Bay", "Fuel This Mission", "Station Support",
    "Mission Payload", "Confirm Fueling", "Fuel costs", "Shields"]) {
    assert.ok(dialog.includes(label) || donate.includes(label), label);
  }
  assert.match(donate, /Planet Vault/);
  assert.match(donate, /id="planet-vault"/);
  assert.match(donate, /<PlanetPurchase \/>/);
  assert.match(read("src/lib/pageMeta.mjs"), /"\/donate": "Fueling Bay — Donate \/ Checkout"/);
  assert.match(dialog, /aria-label="Confirm card payment"/);
});

test("no fake monthly, crypto, or donor PII fields in checkout", () => {
  assert.match(dialog, /monthly donations are not offered yet/);
  assert.doesNotMatch(dialog, /type="email"|Crew name|Transmission email/);
  assert.doesNotMatch(dialog + support, /Pay with crypto|Crypto checkout/);
});

test("image credits complete with eclipse artwork disclosure", () => {
  assert.equal(NATURE_CREDITS.length, 8);
  for (const credit of NATURE_CREDITS) {
    assert.ok(credit.author && credit.license && credit.source.startsWith("https://"), credit.key);
  }
  const credits = read("src/components/campaigns/SectorFilter.jsx");
  assert.match(credits, /lunar eclipse is original CSS artwork/);
  // Mikki 2026-12-20: image credits live in Help, not the Fueling Bay.
  assert.doesNotMatch(donate, /NatureCredits/);
  assert.doesNotMatch(dialog, /Nature scenery:/);
  assert.match(credits, /export function ImageCredits/);
  assert.match(credits, /HUBBLE_SCENES/);
  assert.match(read("src/pages/HelpArticle.jsx"), /image-credits.*<ImageCredits \/>/s);
  // Home cards show the same nature fallbacks, so credits render there.
  assert.match(read("src/components/home/HomeCampaignCards.jsx"), /<NatureCredits \/>/);
  // Fueling nature strip: taller, focal point raised (2026-12-20 refit).
  assert.match(read("src/styles/ifund-next-cosmic.css"),
    /\.ifund-fueling-backdrop \{[^}]*height: 128px;[^}]*background-position: center 42%;/s);
});

test("money logic untouched: server-validated total and payout absence", () => {
  assert.match(dialog, /data\.amount_cents!==gift\+tip\+data\.fee_cents/);
  assert.doesNotMatch(dialog + support + donate, /IFUND_PAYOUT_EXECUTION_ENABLED/);
});
