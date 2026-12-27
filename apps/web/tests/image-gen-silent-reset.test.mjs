import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const video = read("../src/pages/AIVideoStudio.jsx");
const image = read("../src/pages/AIImageStudio.jsx");

// 2026-12-20 Orbital Dispatch: Media Studio image generation silently
// reset twice. Root cause: the unified editor wrapped the embedded
// AIImageStudio (which owns a <form>) in its own <form id="studio-image-form" onSubmit={video
// generate}>. The image submit bubbled into video validation, which
// switched the editor to the Video tab with an empty prompt — reading
// as the image form clearing with no error and no image.
test("unified editor is not a form wrapping the image studio form", () => {
  assert.doesNotMatch(video, /<form\s+(onSubmit|className|aria-label)/);
  assert.match(video, /<div className="ifund-unified-editor" role="group"/);
  assert.match(image, /<form id="studio-image-form" onSubmit=\{generate\}/);
});

test("video Generate is an explicit button, not a form submit", () => {
  assert.match(video, /<button type="button" onClick=\{generate\}[^>]*>\s*\{busy === "generate" \? "Generating…" : "Generate"\}/);
  assert.doesNotMatch(video, /type="submit"/);
});

test("video generate ignores submits bubbling from nested forms", () => {
  assert.match(video, /event\.target !== event\.currentTarget\) return;/);
});

test("image generate stops its submit from bubbling to a parent handler", () => {
  assert.match(image, /event\?\.stopPropagation\(\);/);
});

test("image studio stays visible when video generation is unavailable", () => {
  const gate = video.slice(video.indexOf('availability !== "enabled"'), video.indexOf('availability !== "enabled"') + 1600);
  assert.match(gate, /\{imageStudio\}/);
});

test("image feedback renders above the form, before the image form", () => {
  const feedback = image.indexOf('{error && <p role="alert"');
  const form = image.indexOf('<form id="studio-image-form" onSubmit={generate}');
  assert.ok(feedback > -1 && form > -1 && feedback < form);
});
