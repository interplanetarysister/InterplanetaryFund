import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const receiptName = "ifund-build-receipt.json";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

// Deployment IDs are eight hexadecimal characters; aliases such as preview
// or main and arbitrary pages.dev projects are not acceptance evidence.
export function verifiedPreviewOrigin(value) {
  if (typeof value !== "string" ||
      !/^https:\/\/[a-f0-9]{8}\.interplanetaryfund-migration\.pages\.dev\/?$/.test(value))
    throw new Error("Expected the immutable IFund Pages preview URL");
  return new URL(value).origin;
}

export function entryAssets(html) {
  const files = [...new Set(Array.from(html.matchAll(/\b(?:src|href)=["'](\/assets\/[A-Za-z0-9_.-]+\.(?:m?js|css))["']/g), (m) => m[1]))];
  if (!files.some((file) => /\.m?js$/.test(file))) throw new Error("No JavaScript entry asset found");
  return files;
}

export async function verifyPagesPreview({ origin, dist, request = fetch }) {
  const preview = verifiedPreviewOrigin(origin);
  const html = await readFile(resolve(dist, "index.html"), "utf8");
  const assets = entryAssets(html);
  const local = await readFile(resolve(dist, receiptName));
  const receipt = JSON.parse(local);
  if (!/^[a-f0-9]{40}$/.test(receipt?.revision) || !/^[a-f0-9]{64}$/.test(receipt?.artifact_sha256))
    throw new Error("Malformed local build receipt");
  const remote = async (path) => {
    const response = await request(preview + path, {
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error("Preview asset unavailable: " + path);
    return Buffer.from(await response.arrayBuffer());
  };
  if (!local.equals(await remote("/" + receiptName)))
    throw new Error("Preview receipt differs from the tested build");
  const served = entryAssets((await remote("/")).toString("utf8"));
  if (served.length !== assets.length || assets.some((path) => !served.includes(path)))
    throw new Error("Preview entry refers to a different set of bundled assets");
  for (const path of assets) {
    const expected = await readFile(resolve(dist, "." + path));
    if (digest(expected) !== digest(await remote(path)))
      throw new Error("Preview serves different bytes for " + path);
  }
  return { preview, revision: receipt.revision, checkedAssets: assets.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 4) throw new Error("Usage: verify-pages-preview-artifact.mjs URL DIST");
    console.log(JSON.stringify(await verifyPagesPreview({ origin: process.argv[2], dist: process.argv[3] })));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
