// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Markus Weimer
import { build, context } from "esbuild";
import { cpSync, mkdirSync, existsSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const watch = process.argv.includes("--watch");

const outdir = "dist";
mkdirSync(outdir, { recursive: true });

// Copy static assets (manifest + icons).
cpSync("public", outdir, { recursive: true });

// Copy InboxSDK's pageWorld script so it can be declared as a web-accessible
// resource and injected into the page's MAIN world (required under MV3).
const pageWorld = require.resolve("@inboxsdk/core/pageWorld.js");
if (existsSync(pageWorld)) {
  cpSync(pageWorld, `${outdir}/pageWorld.js`);
} else {
  console.warn("Could not locate @inboxsdk/core/pageWorld.js");
}

// Copy InboxSDK's background helper. It listens for the extension's
// `inboxsdk__injectPageWorld` message and injects pageWorld.js into the page's
// MAIN world via chrome.scripting (MV3). Without this the SDK's load() hangs.
const background = require.resolve("@inboxsdk/core/background.js");
if (existsSync(background)) {
  cpSync(background, `${outdir}/background.js`);
} else {
  console.warn("Could not locate @inboxsdk/core/background.js");
}

const options = {
  entryPoints: ["src/content.ts", "src/options.ts"],
  bundle: true,
  format: "iife",
  target: "es2020",
  outdir,
  // Minify production builds (shrinks the InboxSDK-heavy content bundle).
  // In watch mode, skip minification and emit sourcemaps for easier debugging.
  minify: !watch,
  sourcemap: watch,
  logLevel: "info",
};

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  console.log("Watching for changes...");
} else {
  await build(options);
}
