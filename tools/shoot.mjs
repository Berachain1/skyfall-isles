// Dev helper: renders the staged screenshot scenes in Chromium and writes JPEGs
// into screenshots/. Files are served from game/ by request interception, since
// this sandboxed Chromium cannot reach a local HTTP port.
import { readFile } from 'node:fs/promises';
import { chromium } from '/home/annisaazzahra/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs';

const ROOT = new URL('../game/', import.meta.url).pathname;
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

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const only = process.argv[2];
for (const [name, query] of shotList) {
  if (only && !name.includes(only)) continue;
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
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
  await page.waitForTimeout(600);
  await page.screenshot({ path: `screenshots/${name}`, type: 'jpeg', quality: 84 });
  console.log(name, errors.length ? errors.slice(0, 6) : 'ok');
  await page.close();
}
await browser.close();
