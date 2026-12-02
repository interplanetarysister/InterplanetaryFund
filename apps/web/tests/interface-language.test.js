import assert from "node:assert/strict";
import test from "node:test";
import { interfaceMessage, resolveInterfaceLanguage } from "../src/locales/locale.js";

test("a visitor override wins over the ordered browser languages", () => {
  assert.equal(resolveInterfaceLanguage("en", ["es-MX", "fr-CA"]), "en");
  assert.equal(resolveInterfaceLanguage("", ["ja", "fr-CA", "en"]), "fr");
  assert.equal(resolveInterfaceLanguage("", ["es-MX", "fr-CA"]), "es");
  assert.equal(resolveInterfaceLanguage("", ["ar"]), "en");
});

test("unknown strings and languages use the original English copy", () => {
  assert.equal(interfaceMessage("es", "Language"), "Idioma");
  assert.equal(interfaceMessage("fr", "Language"), "Langue");
  assert.equal(interfaceMessage("en", "Language"), "Language");
  assert.equal(interfaceMessage("fr", "Uncatalogued text"), "Uncatalogued text");
  assert.equal(interfaceMessage("fr", "constructor"), "constructor");
});
