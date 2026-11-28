// Renders the game's own staged scenes in Chromium and writes the four
// screenshots. game/ is served through request interception, so no local HTTP
// port is needed and the browser stays offline.
//
//   node tools/shoot.mjs           # all four scenes
//   node tools/shoot.mjs crystal   # one scene by name
//
// Each capture is checked against the hand-in caps (1280x720, JPEG, at most
// 256 KiB) and re-encoded at a lower quality if it comes out too heavy.

import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { statSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = new URL('../game/', import.meta.url).pathname;
const MAX_BYTES = 262144;
const WIDTH = 1280;
const HEIGHT = 720;

const SCENES = [
  ['1-cover.jpg', '?shot=title&seed=7731'],
  ['2-gameplay.jpg', '?shot=bridge&seed=7731'],
  ['3-crystals.jpg', '?shot=crystal&seed=7731'],
  ['4-fall.jpg', '?shot=fall&seed=7731'],
];

const TYPES = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  json: 'application/json',
};

function serveFrom(gameRoot, page) {
  return page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.host !== 'skyfall.local') {
      await route.abort();
      return;
    }
    const name = url.pathname === '/' ? '/index.html' : url.pathname;
    try {
      const body = await readFile(gameRoot + name.slice(1));
      await route.fulfill({
        status: 200,
        body,
        headers: { 'content-type': TYPES[name.split('.').pop()] ?? 'application/octet-stream' },
      });
    } catch {
      await route.fulfill({ status: 404, body: 'not found' });
    }
  });
}

const only = process.argv[2];
await mkdir(new URL('../screenshots/', import.meta.url).pathname, { recursive: true });

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});

for (const [file, query] of SCENES) {
  if (only && !file.includes(only) && !query.includes(only)) continue;
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  const problems = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  await serveFrom(ROOT, page);
  await page.goto(`http://skyfall.local/index.html${query}`, { waitUntil: 'load' });
  try {
    await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 45000 });
  } catch {
    problems.push('scene never signalled readiness');
  }
  const out = new URL(`../screenshots/${file}`, import.meta.url).pathname;
  let buffer = await page.screenshot({ type: 'jpeg', quality: 84 });
  if (buffer.byteLength > MAX_BYTES) buffer = await page.screenshot({ type: 'jpeg', quality: 62 });
  const { writeFile } = await import('node:fs/promises');
  await writeFile(out, buffer);
  const size = statSync(out).size;
  console.log(`${file}  ${(size / 1024).toFixed(1)} KiB  ${query}`);
  if (size > MAX_BYTES) problems.push('screenshot is over 256 KiB');
  for (const problem of problems) console.log(`  ! ${problem}`);
  await page.close();
}

await browser.close();
