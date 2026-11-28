// Dev helper: renders the staged screenshot scenes in Chromium and writes JPEGs
// into screenshots/. Files are served from game/ by request interception, since
// this sandboxed Chromium cannot reach a local HTTP port.
//
//   node tools/shoot.mjs            # all four scenes
//   node tools/shoot.mjs bridge     # just the one whose name matches
//
// Each capture is checked against the hand-in caps (1280x720, at most 256 KiB)
// and re-encoded at a lower quality if it comes out too heavy, so a scene that
// suddenly gains detail can never push the entry over the screenshot limit.
import { readFile, mkdir, stat } from 'node:fs/promises';
import { chromium } from '/home/annisaazzahra/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs';

const ROOT = new URL('../game/', import.meta.url).pathname;
const MAX_BYTES = 262144;
const WIDTH = 1280;
const HEIGHT = 720;

const shotList = [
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

async function serveFromDisk(page) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.host !== 'skyfall.local') {
      await route.abort();
      return;
    }
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = ROOT + path.slice(1);
    try {
      const body = await readFile(file);
      const ext = file.split('.').pop();
      await route.fulfill({
        status: 200,
        body,
        headers: { 'content-type': TYPES[ext] ?? 'application/octet-stream' },
      });
    } catch {
      console.log('missing', path);
      await route.fulfill({ status: 404, body: 'not found' });
    }
  });
}

await mkdir('screenshots', { recursive: true });
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const only = process.argv[2];
let failed = false;

for (const [name, query] of shotList) {
  if (only && !name.includes(only)) continue;
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await serveFromDisk(page);
  await page.goto('http://skyfall.local/index.html' + query, { waitUntil: 'load', timeout: 30000 });
  try {
    await page.waitForFunction('window.__shotReady === true', null, { timeout: 30000 });
  } catch {
    errors.push('scene never signalled ready');
  }
  // One extra beat so the first frame's particles and light settle.
  await page.waitForTimeout(600);

  let quality = 84;
  let bytes = 0;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await page.screenshot({ path: `screenshots/${name}`, type: 'jpeg', quality });
    bytes = (await stat(`screenshots/${name}`)).size;
    if (bytes <= MAX_BYTES) break;
    quality -= 8;
  }
  const over = bytes > MAX_BYTES;
  if (over) failed = true;
  const tag = errors.length ? errors.slice(0, 6) : `${bytes} bytes, q${quality}`;
  console.log(name, over ? `TOO LARGE at ${bytes} bytes` : 'ok', tag);
  await page.close();
}

await browser.close();
if (failed) process.exitCode = 1;
