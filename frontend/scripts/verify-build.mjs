import fs from "node:fs";
import path from "node:path";

const distDir = path.resolve(process.cwd(), process.env.NEXT_DIST_DIR || ".next");
const buildIdPath = path.join(distDir, "BUILD_ID");
const chunksDir = path.join(distDir, "static", "chunks");

function fail(message) {
  console.error(`[build:verify] FAIL: ${message}`);
  process.exit(1);
}

if (!fs.existsSync(distDir)) {
  fail(`Build directory not found: ${distDir}`);
}

if (!fs.existsSync(buildIdPath)) {
  fail(`Missing BUILD_ID at ${buildIdPath}`);
}

const buildId = fs.readFileSync(buildIdPath, "utf8").trim();
if (!buildId) {
  fail(`BUILD_ID is empty at ${buildIdPath}`);
}

if (!fs.existsSync(chunksDir)) {
  fail(`Missing static chunks directory: ${chunksDir}`);
}

const chunkFiles = fs.readdirSync(chunksDir);
const cssFiles = chunkFiles.filter((f) => f.endsWith(".css"));
const jsFiles = chunkFiles.filter((f) => f.endsWith(".js"));

if (cssFiles.length === 0) {
  fail(`No CSS chunks found in ${chunksDir}`);
}
if (jsFiles.length === 0) {
  fail(`No JS chunks found in ${chunksDir}`);
}

const htmlCandidates = ["index.html", "login.html"]
  .map((name) => path.join(distDir, "server", "app", name))
  .filter((filePath) => fs.existsSync(filePath));

if (htmlCandidates.length === 0) {
  fail(`No prerendered HTML files found in ${path.join(distDir, "server", "app")}`);
}

const assetRegex = /\/_next\/static\/([^"'\s<>\\]+)/g;
let totalChecked = 0;

for (const htmlFile of htmlCandidates) {
  const html = fs.readFileSync(htmlFile, "utf8");
  const matches = new Set();
  for (const match of html.matchAll(assetRegex)) {
    matches.add(match[1]);
  }

  for (const relAsset of matches) {
    const assetPath = path.join(distDir, "static", relAsset);
    if (!fs.existsSync(assetPath)) {
      fail(`Referenced asset missing on disk: ${relAsset} (from ${path.basename(htmlFile)})`);
    }
    totalChecked += 1;
  }
}

console.log(
  `[build:verify] OK: BUILD_ID=${buildId}, CSS=${cssFiles.length}, JS=${jsFiles.length}, verified ${totalChecked} HTML asset references in ${path.basename(distDir)}.`
);
