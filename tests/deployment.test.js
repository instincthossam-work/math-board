"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");
const html = read("index.html"), docker = read("Dockerfile"), app = read("app.js");
const local = [...html.matchAll(/\b(?:src|href)="([^"]+\.(?:js|css))"/g)]
  .map(m => m[1]).filter(p => !/^(https?:|\/\/)/.test(p));
const workerFiles = [...app.matchAll(/new Worker\("([^"]+)"\)/g)].map(m => m[1]);
for (const w of workerFiles) local.push(w, ...[...read(w).matchAll(/importScripts\("([^"]+)"\)/g)].map(m => m[1]));
local.push("index.html");
const copyLines = docker.split(/\n/).filter(line => /^COPY\s/.test(line));
const sources = copyLines.flatMap(line => line.trim().split(/\s+/).slice(1, -1));
for (const asset of new Set(local)) {
  assert.ok(fs.existsSync(path.join(root, asset)), `Missing local asset ${asset}`);
  assert.ok(sources.some(copy => copy === asset || (copy.endsWith("/") && asset.startsWith(copy))),
    `Docker image omits browser asset ${asset}`);
}
assert.ok(sources.includes("vendor/"), "vendor license notices must be shipped");
console.log(`Deployment asset checks: ${new Set(local).size} passed`);
