// Pages Functions import resolution (regression: deploy 9da573a7, 2026-11-28).
// The Cloudflare Pages Functions build bundles every file under
// apps/web/functions/ with esbuild, resolving relative imports from the
// importing file's directory. A relative import that climbs one level too
// few resolves to a path that does not exist in the repo (e.g. the captions
// entrypoint imported "../../../../../worker/captionGeneration.js" from
// apps/web/functions/api/ai/captions/, which lands in apps/worker/ —
// missing) and fails the whole production build, even though the vite
// build and every unit test pass. This test pins the invariant: every
// static relative import in every Pages Function file must resolve to a
// file that exists in the repo.
import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const functionsDir = path.join(repoRoot, "apps", "web", "functions");

async function listFunctionFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await listFunctionFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".js")) files.push(full);
  }
  return files;
}

test("every static relative import in a Pages Function resolves to a repo file", async () => {
  const files = await listFunctionFiles(functionsDir);
  assert.ok(files.length > 0, "expected at least one Pages Function file");
  const broken = [];
  for (const file of files) {
    const source = await readFile(file, "utf8");
    for (const match of source.matchAll(/from\s+['"](\.\.?\/[^'"]+)['"]/g)) {
      const specifier = match[1];
      const target = path.resolve(path.dirname(file), specifier);
      if (!existsSync(target)) broken.push(`${path.relative(repoRoot, file)} -> ${specifier} (resolves to ${path.relative(repoRoot, target)}, missing)`);
    }
  }
  assert.deepEqual(broken, [], `unresolvable Pages Function imports:\n${broken.join("\n")}`);
});

test("the captions entrypoint reaches the worker module", async () => {
  const entry = path.join(functionsDir, "api", "ai", "captions", "[[path]].js");
  const source = await readFile(entry, "utf8");
  assert.match(source, /from\s+['"]\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/worker\/captionGeneration\.js['"]/);
  assert.ok(existsSync(path.join(repoRoot, "worker", "captionGeneration.js")));
});
