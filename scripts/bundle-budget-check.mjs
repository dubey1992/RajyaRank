#!/usr/bin/env node
// OL-10 part 2: fails the build if the tutor or My subjects screen's own
// First Load JS (every chunk needed to render that route, shared chunks
// included — the same thing `next build`'s own output table reports)
// passes 200 KB gzipped. Run after `pnpm --filter @rajyarank/web build`.
import { createRequire } from 'node:module';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, '../apps/web');
const BUDGET_BYTES = 200 * 1024;
// Every screen OL-10 sets a budget for. Add a page here (and it's checked
// from then on) rather than relying on someone to notice in review.
const PAGES = {
  '/[locale]/tutor/page': 'the tutor screen',
  '/[locale]/my-subjects/page': 'My subjects',
};

const manifest = require(path.join(WEB_DIR, '.next/app-build-manifest.json'));

function gzipSizeOf(file) {
  const buf = require('node:fs').readFileSync(path.join(WEB_DIR, '.next', file));
  return zlib.gzipSync(buf, { level: 9 }).length;
}

let anyOver = false;
for (const [key, label] of Object.entries(PAGES)) {
  const files = manifest.pages[key];
  if (!files) throw new Error(`No build output for ${key} — did the route move? Update scripts/bundle-budget-check.mjs.`);
  const total = files.reduce((sum, f) => sum + gzipSizeOf(f), 0);
  const kb = (total / 1024).toFixed(1);
  const over = total > BUDGET_BYTES;
  anyOver ||= over;
  console.log(`${label} (${key}): ${kb} KB${over ? `  *** OVER the 200 KB budget ***` : ''}`);
}

if (anyOver) {
  console.error('\nOne or more OL-10 screens are over their 200 KB JS budget.');
  process.exit(1);
}
