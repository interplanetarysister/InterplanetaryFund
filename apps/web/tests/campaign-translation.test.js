import assert from "node:assert/strict";
import test from "node:test";
import { preferredCampaignLanguage, translateCampaign } from "../src/lib/campaignTranslation.js";

test("uses the first supported browser preference and preserves Traditional Chinese", () => {
  assert.equal(preferredCampaignLanguage(["bad_locale", "zz-ZZ", "zh-TW", "en-US"]), "zh-Hant");
  assert.equal(preferredCampaignLanguage(["fr-CA", "en-US"]), "fr");
});

test("translates public copy only and requires user action before a model download", async (t) => {
  let created = 0;
  const originalDetector = globalThis.LanguageDetector;
  const originalTranslator = globalThis.Translator;
  t.after(() => {
    globalThis.LanguageDetector = originalDetector;
    globalThis.Translator = originalTranslator;
  });
  globalThis.LanguageDetector = {
    availability: async () => "available",
    create: async () => ({
      detect: async () => [{ detectedLanguage: "en" }],
      destroy() {},
    }),
  };
  globalThis.Translator = {
    availability: async () => "downloadable",
    create: async () => {
      created++;
      return { translate: async (value) => "[" + value + "]", destroy() {} };
    },
  };
  const campaign = { id: "demo", title: "Title", summary: "Summary", story: "Story", goal_amount: 500 };
  assert.equal(await translateCampaign(campaign, "fr", { allowDownload: false }), null);
  assert.equal(created, 0);
  assert.deepEqual(await translateCampaign(campaign, "fr", { allowDownload: true }), {
    ...campaign, title: "[Title]", summary: "[Summary]", story: "[Story]", language: "fr",
  });
});
