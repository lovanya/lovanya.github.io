#!/usr/bin/env node
// Ping IndexNow with every URL from the built sitemap.
// Covers Bing / Yandex / Naver / Seznam / DuckDuckGo in one shot.
// Docs: https://www.indexnow.org/
//
// Runs in CI AFTER the Pages deploy (see .github/workflows/deploy.yml), so the
// URLs we notify about are already live. Locally it can be run with
// `npm run indexnow` after `npm run build`.

import { readFileSync, existsSync, readdirSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

// Find the key file in public/ (Bing naming: {key}.txt)
const publicDir = join(ROOT, 'public');
if (!existsSync(publicDir)) {
  console.log('[indexnow] public/ not found, skipping');
  process.exit(0);
}
const keyFile = readdirSync(publicDir).find((f) => /^[a-f0-9]{32}\.txt$/.test(f));
if (!keyFile) {
  console.log('[indexnow] no key file in public/, skipping');
  process.exit(0);
}
const KEY = readFileSync(join(publicDir, keyFile), 'utf-8').trim();

/** Recursively look for sitemap-*.xml (works for dist/ or a downloaded artifact) */
function findSitemap(dir, depth = 0) {
  if (depth > 3 || !existsSync(dir)) return null;
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return null;
  }
  for (const e of entries) {
    const p = join(dir, e);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      const hit = findSitemap(p, depth + 1);
      if (hit) return hit;
    } else if (/^sitemap-?\d*\.xml$/.test(e)) {
      return p;
    }
  }
  return null;
}

const SITEMAP = findSitemap(join(ROOT, 'dist')) || findSitemap(ROOT);
if (!SITEMAP) {
  console.log('[indexnow] no sitemap-*.xml found, skipping');
  process.exit(0);
}

const sitemap = readFileSync(SITEMAP, 'utf-8');
const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

if (urls.length === 0) {
  console.log('[indexnow] no URLs in sitemap, skipping');
  process.exit(0);
}

const host = new URL(urls[0]).host;

try {
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ host, key: KEY, urlList: urls }),
  });

  // 200 = all OK, 202 = accepted (some URLs unknown), 4xx = bad request
  if (res.status === 200) {
    console.log(`[indexnow] ✓ submitted ${urls.length} URLs to Bing/Yandex/Naver`);
  } else if (res.status === 202) {
    console.log(`[indexnow] ✓ accepted ${urls.length} URLs (202 — some may be unknown to this engine)`);
  } else {
    console.log(`[indexnow] ✗ ${res.status} ${res.statusText}: ${await res.text()}`);
  }
} catch (e) {
  console.log(`[indexnow] ✗ fetch failed: ${e.message}`);
}
